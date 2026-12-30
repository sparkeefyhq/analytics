import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildRequests, quantile } from '../server/metrics';
import { buildVisits } from '../server/visits';
import type { Dataset, PhoneEvent } from '../server/types';

const NOW = Date.parse('2026-12-28T06:30:00.000Z');
const MIN = 60_000;
const at = (minAgo: number) => new Date(NOW - minAgo * MIN).toISOString();
type Ev = Dataset['overlay'][number];
const ev = (minAgo: number, action: string, x: Partial<Ev> = {}): Ev => ({ id: 'u1', ts: at(minAgo), action, status: action === 'draft' ? 'ok' : '', app: 'com.whatsapp', latency: action === 'draft' ? 1200 : null, cost: null, panel: '', ...x });
const phone = (minAgo: number, event: string, d: Record<string, unknown>): PhoneEvent => ({ id: 'u1', install: 'i1', ts: at(minAgo), event, team: false, platform: 'android' as const, version: '1.3.6', screen: null, permission: null, granted: null, d });
const visits = (overlay: Ev[], p: PhoneEvent[] = [], sessions: Dataset['sessions'] = []) => buildVisits({ overlay, phone: p, sessions });

test('quantile interpolates', () => {
  assert.equal(quantile([], 0.5), null);
  assert.equal(quantile([1, 2, 3, 4], 0.5), 2.5);
  assert.equal(quantile([10], 0.95), 10);
});

test('taps: one per panel id; without one, a five-minute gap starts a new tap', () => {
  const v = visits([ev(60, 'draft'), ev(59, 'inserted'), ev(40, 'draft'), ev(39, 'draft', { panel: 'p1' }), ev(20, 'copied', { panel: 'p1' }), ev(38, 'draft', { panel: 'p2' })]);
  assert.equal(v.length, 4);
  assert.deepEqual(v.map((x) => x.used), [true, false, true, false]); // p1's late copy still belongs to p1
});

test('asking again before using a reply is not a first-try use', () => {
  assert.equal(visits([ev(10, 'draft'), ev(9, 'refine', { status: 'ok' }), ev(8, 'copied')])[0].first, false);
  assert.equal(visits([ev(10, 'draft'), ev(8, 'copied'), ev(7, 'draft')])[0].first, true);
});

test('a tap the phone reports and the reply the backend reports are one tap', () => {
  const v = visits([ev(9.9, 'draft', { panel: 'p' }), ev(9, 'inserted', { panel: 'p' })], [phone(10, 'overlay_opened', { panel: 'p', app: 'com.whatsapp' })]);
  assert.equal(v.length, 1);
  assert.deepEqual([v[0].result, v[0].used, v[0].first, v[0].waitMs], ['reply', true, true, 1200]);
});

test('how a tap ends: failed, no answer needed, closed', () => {
  const open = (p: string) => phone(10, 'overlay_opened', { panel: p, app: 'com.whatsapp' });
  const only = (o: Ev[], p: PhoneEvent[]) => visits(o, p)[0];
  assert.deepEqual([only([], [open('a'), phone(9, 'overlay_reply_failed', { panel: 'a', reason: 'offline', wait_ms: 300 })]).result], ['failed']);
  assert.equal(only([], [open('a'), phone(9, 'overlay_reply_failed', { panel: 'a', reason: 'offline', wait_ms: 300 })]).reason, 'offline');
  assert.equal(only([ev(9, 'draft', { panel: 'a', status: 'failed' })], [open('a')]).reason, 'server');
  assert.equal(only([ev(9, 'draft', { panel: 'a', status: 'needs_target' })], [open('a')]).result, 'no_answer');
  assert.equal(only([ev(9, 'draft', { panel: 'a', status: 'no_reply' })], [open('a'), phone(9, 'overlay_reply_failed', { panel: 'a', reason: 'no_reply', wait_ms: 900 })]).result, 'no_answer');
  assert.equal(only([], [open('a')]).result, 'closed');
  // Failed once, then worked: the person got their reply.
  assert.equal(only([ev(8, 'draft', { panel: 'a' })], [open('a'), phone(9, 'overlay_reply_failed', { panel: 'a', reason: 'slow', wait_ms: 8000 })]).result, 'reply');
});

test('a reply that finished after the phone gave up was never seen, so the tap failed', () => {
  // Asked 10 min ago, the phone gave up after 8 s, the backend finished at 9 s.
  const gaveUp = phone(10 - 8 / 60, 'overlay_reply_failed', { panel: 'a', reason: 'slow', wait_ms: 8_000 });
  const late = ev(10 - 9 / 60, 'draft', { panel: 'a', latency: 9_000 });
  assert.deepEqual([visits([late], [gaveUp])[0].result, visits([late], [gaveUp])[0].reason], ['failed', 'slow']);
});

test('an insert that did not reach the chat box is not a used reply', () => {
  assert.equal(visits([ev(10, 'draft'), ev(9, 'inserted', { reason: 'no_box' })])[0].used, false);
});

test('a late "sent" on its own is not another tap; a session summary fills in what the rows miss', () => {
  assert.equal(visits([ev(10, 'sent')]).length, 0);
  const v = visits([ev(10, 'draft', { panel: 'p' })], [], [{ id: 'u1', ts: at(9), panel: 'p', taps: 3, firstTry: true, used: true, app: 'com.whatsapp' }]);
  assert.deepEqual([v.length, v[0].used, v[0].first, v[0].touches], [1, true, true, 3]);
});

test('a reply prepared in the background but never on screen is a closed tap, not a reply', () => {
  const sum = (shown: number | null, used = false) => [{ id: 'u1', ts: at(9), panel: 'p', taps: 1, firstTry: false, used, app: 'com.whatsapp', shown }];
  const tap = (shown: number | null, used = false) => visits([ev(10, 'draft', { panel: 'p', latency: 900 })], [], sum(shown, used))[0];
  assert.deepEqual([tap(0).result, tap(0).waitMs], ['closed', null]);
  assert.deepEqual([tap(1).result, tap(1).waitMs], ['reply', 900]);
  assert.equal(tap(null).result, 'reply'); // older apps do not say
  assert.equal(tap(0, true).result, 'reply'); // used, so it was seen
});

test('cost: retries of one request are one request; older drafts are used only before the backend started', () => {
  const data = {
    overlay: [ev(1200, 'draft', { cost: 0.0003 }), ev(300, 'draft', { cost: 0.9 })],
    overlayCalls: [
      { id: 'u1', at: at(300), request: 'r1', ok: false, latency: null, cost: 0.0002 },
      { id: 'u1', at: at(299), request: 'r1', ok: true, latency: 1500, cost: 0.0004 },
      { id: 'u1', at: at(240), request: 'r2', ok: false, latency: null, cost: 0.0001 },
    ],
    sources: { posthogAt: null, backendAt: at(0), overlayCallsFrom: at(600) },
  } as unknown as Dataset;
  const r = buildRequests(data, new Set(['u1']));
  assert.deepEqual(r.map((x) => [x.ok, Number(x.cost!.toFixed(4))]), [[true, 0.0003], [true, 0.0006], [false, 0.0001]]);
});

test('a reply the phone could not put in the chat was copied instead, and says why', () => {
  const open = phone(10, 'overlay_opened', { panel: 'p', app: 'com.whatsapp' });
  const v = visits([ev(9.9, 'draft', { panel: 'p' }), ev(9, 'copied', { panel: 'p' })], [open, phone(9, 'overlay_insert_failed', { panel: 'p', app: 'com.whatsapp', reason: 'no_message_box' })])[0];
  assert.deepEqual([v.result, v.used, v.inserted, v.copied, v.notPut], ['reply', true, false, true, 'no_message_box']);
  assert.equal(visits([], [phone(9, 'overlay_insert_failed', { panel: 'q', reason: 'unknown' })]).length, 0); // the tail of an older tap
});
