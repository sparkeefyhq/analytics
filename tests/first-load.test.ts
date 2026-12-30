import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeBoard } from '../server/board';
import { getDataset } from '../server/dataset';
import { resetLedger } from '../server/ledger';

/**
 * A busy day: the first load needs many pages, twenty people open the dashboard at once, and the backend fails half way.
 * Nothing may be lost, counted twice, read twice, or shown as whole when it is not.
 */
const START = Date.parse('2026-12-27T00:00:00+05:30');
const iso = (ms: number) => new Date(ms).toISOString();
const uid = (n: number) => `${n.toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`;
const OC = ['id', 'user', 'at', 'recorded', 'action', 'app', 'tc', 'status', 'latency', 'panel'];
const PEOPLE = 900;
const PAGE = 100;
// One tap each, one second apart.
const rows = Array.from({ length: PEOPLE }, (_, i) => [`o${i}`, uid(i + 1), iso(START + i * 1000), iso(START + i * 1000), 'draft', 'com.whatsapp', 'external', 'ok', 1500, `p${i}`]);
const members = rows.map((r, i) => ({ id: r[1], name: `P${i}`, firstOpen: r[2] }));
const cfg = { posthogHost: '', posthogProjectId: '', posthogApiKey: '', posthogProjectApiKey: '', posthogIngestHost: '', backendUrl: 'https://backend.test', backendAdminKey: 'test', teamIds: new Set<string>(), excludedIds: new Set<string>(), dataStart: '2026-09-11', countFrom: iso(START), iphoneFrom: null };

test('a long first load, twenty viewers at once and a failure half way', async (t) => {
  t.mock.method(console, 'error', () => undefined);
  resetLedger();
  const asked: string[] = [];
  let failAt = 5;
  t.mock.method(globalThis, 'fetch', async (input: string | URL) => {
    const url = new URL(String(input));
    if (url.hostname !== 'backend.test') throw new Error('PostHog is down');
    await new Promise((r) => setTimeout(r, 5));
    if (!url.pathname.endsWith('/events')) return Response.json({ data: { members, facts: [], overlay: [] } });
    const since = url.searchParams.get('since')!;
    asked.push(since);
    if (asked.length === failAt) { failAt = -1; return new Response('busy', { status: 503 }); }
    const after = rows.filter((r) => String(r[3]) > since);
    const page = after.slice(0, PAGE);
    return Response.json({ data: { until: page.length ? page[page.length - 1][3] : since, more: after.length > PAGE, columns: { overlay: OC, funnel: [], links: [] }, overlay: page, funnel: [], links: [] } });
  });
  const now = START + 3_600_000;

  const first = await Promise.all(Array.from({ length: 20 }, () => getDataset(cfg as never)));
  assert.equal(asked.length, 5, 'twenty viewers share one read');
  const part = computeBoard(first[0], { audience: 'external', version: 'all', platform: 'all' }, now);
  assert.equal(part.sources.backend, 'stale', 'half a read is never shown as up to date');

  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 6_000 });
  const second = computeBoard(await getDataset(cfg as never), { audience: 'external', version: 'all', platform: 'all' }, now);
  assert.deepEqual([second.overlay.all.taps, second.overlay.all.people, second.usersTotal, second.sources.backend], [PEOPLE, PEOPLE, PEOPLE, 'live']);
  assert.ok(asked.length <= 5 + 6, `goes on from where it stopped (${asked.length} reads)`);

  t.mock.timers.tick(6_000);
  const before = asked.length;
  const third = computeBoard(await getDataset(cfg as never), { audience: 'external', version: 'all', platform: 'all' }, now);
  assert.deepEqual([third.overlay.all.taps, asked.length - before], [PEOPLE, 1], 'after that, one small read');
});
