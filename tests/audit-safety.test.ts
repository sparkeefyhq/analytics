import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { assemble } from '../server/dataset';
import { ledgerError, refreshLedger, resetLedger } from '../server/ledger';
import { computeBoard } from '../server/board';
import { csvCell } from '../src/format';

// 7 Nov: fixes from Sarthak's pilot analytics audit (CSV formulas,
// ledger paging that never finishes, failed refreshes shown as live).

const cfg = {
  posthogHost: '', posthogProjectId: '', posthogApiKey: '', posthogProjectApiKey: '', posthogIngestHost: '',
  backendUrl: 'https://backend.test', backendAdminKey: 'k', teamIds: new Set<string>(), excludedIds: new Set<string>(),
  dataStart: '2026-09-11', countFrom: '', iphoneFrom: null,
};
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  resetLedger();
});

test('CSV cells that would run as a formula are neutralised; numbers stay numbers', () => {
  assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  assert.equal(csvCell('+91 98'), "'+91 98");
  assert.equal(csvCell('-cmd'), "'-cmd");
  assert.equal(csvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(csvCell(-5), '-5');
  assert.equal(csvCell('Asha'), 'Asha');
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell(null), '');
});

const page = (until: string, more: boolean) => ({
  data: { until, more, columns: { overlay: ['id'], funnel: ['id'], links: [] }, overlay: [], funnel: [], links: [] },
});

test('ledger: a page that does not move the cursor stops with an error instead of repeating', async () => {
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    return Response.json(page('1970-01-01T00:00:00.000Z', true));
  }) as typeof fetch;
  const result = await refreshLedger(cfg);
  assert.equal(result.ok, false);
  assert.match(result.error ?? '', /did not advance/);
  assert.equal(calls, 1);
  assert.match(ledgerError() ?? '', /did not advance/);
});

test('ledger: still more pages after the cap is reported as partial, not up to date', async () => {
  let n = 0;
  globalThis.fetch = (async () => {
    n += 1;
    return Response.json(page(new Date(Date.parse('2026-11-06T00:00:00Z') + n * 1000).toISOString(), true));
  }) as typeof fetch;
  const result = await refreshLedger(cfg);
  assert.equal(result.ok, false);
  assert.match(result.error ?? '', /partially read/);
});

test('ledger: a complete read clears the earlier error', async () => {
  globalThis.fetch = (async () => Response.json(page('1970-01-01T00:00:00.000Z', true))) as typeof fetch;
  await refreshLedger(cfg);
  globalThis.fetch = (async () => Response.json(page('2026-11-06T00:00:00.000Z', false))) as typeof fetch;
  const result = await refreshLedger(cfg);
  assert.equal(result.ok, true);
  assert.equal(ledgerError(), null);
});

test('a failed backend or ledger refresh marks the snapshot stale (never "live")', () => {
  const NOW = Date.parse('2026-11-07T12:00:00Z');
  const backend = { members: [], facts: [], overlay: [] };
  const raw = { overlay: [], sessions: [], activity: [], steps: [] };
  const base = { posthogAt: new Date(NOW).toISOString(), backendAt: new Date(NOW).toISOString(), error: null, ledgerFrom: null };
  const pick = { audience: 'external', version: 'all', platform: 'all' } as const;
  const ok = computeBoard(assemble(cfg, '2026-09-11', backend, raw, base), pick, NOW);
  assert.equal(ok.stale, false);
  assert.equal(ok.sources.backend, 'live');
  const down = computeBoard(assemble(cfg, '2026-09-11', backend, raw, { ...base, backendError: 'summary 503' }), pick, NOW);
  assert.equal(down.stale, true);
  assert.equal(down.sources.backend, 'stale');
  const partial = computeBoard(assemble(cfg, '2026-09-11', backend, raw, { ...base, ledgerError: 'ledger partially read' }), pick, NOW);
  assert.equal(partial.stale, true);
  assert.equal(partial.sources.backend, 'stale');
});

test('ledger: asks for small pages, so one read is never heavy for the server that answers users', async () => {
  const asked: string[] = [];
  globalThis.fetch = (async (url: string) => {
    asked.push(new URL(url).searchParams.get('limit') ?? '');
    return Response.json(page(new Date(Date.parse('2026-11-06T00:00:00Z') + asked.length * 1000).toISOString(), asked.length < 60));
  }) as typeof fetch;
  const result = await refreshLedger(cfg);
  assert.equal(result.ok, true);
  assert.equal(asked.length, 60);
  assert.deepEqual([...new Set(asked)], ['5000']);
});

test('a day with nobody at all: every page has numbers, none of them NaN or endless', () => {
  const NOW = Date.parse('2026-11-07T12:00:00Z');
  const base = { posthogAt: new Date(NOW).toISOString(), backendAt: new Date(NOW).toISOString(), error: null, ledgerFrom: null };
  const quiet = assemble(cfg, '2026-09-11', { members: [], facts: [], overlay: [] }, { overlay: [], sessions: [], activity: [], steps: [] }, base);
  for (const platform of ['android', 'ios', 'all'] as const) for (const audience of ['external', 'internal'] as const) {
    const board = computeBoard(quiet, { audience, version: 'all', platform }, NOW);
    assert.equal(board.counting.people, 0);
    const bad: string[] = [];
    const walk = (v: unknown, at: string) => {
      if (typeof v === 'number' && !Number.isFinite(v)) bad.push(at);
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${at}.${k}`);
    };
    walk(board, platform);
    assert.deepEqual(bad, []);
  }
});
