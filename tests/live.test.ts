import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeLive, filterLive, type LiveRow } from '../server/live';

const REAL = 'aaaaaaaa-0000-4000-8000-000000000001';
const TEAM = 'aaaaaaaa-0000-4000-8000-000000000002';
const GONE = 'aaaaaaaa-0000-4000-8000-000000000003';
const cfg = { teamIds: new Set([TEAM]), excludedIds: new Set([GONE]), countFrom: '2026-11-05T20:48:16Z' };
const row = (id: string, user: string, at: string, extra: Partial<LiveRow> = {}): LiveRow => ({ id, kind: 'chat_message', user, at, ...extra });

test('live feed: same people rules as the dashboard', () => {
  const rows = [
    row('1', REAL, '2026-11-06T09:00:00Z'),
    row('2', TEAM, '2026-11-06T09:00:01Z'),
    row('3', GONE, '2026-11-06T09:00:02Z'),
    row('4', REAL, '2026-11-05T20:00:00Z'), // before COUNT_FROM
    row('5', REAL.toUpperCase(), '2026-11-06T09:00:03Z'),
  ];
  assert.deepEqual(filterLive(rows, cfg, 'external', () => null).map((r) => r.id), ['1', '5']);
  assert.deepEqual(filterLive(rows, cfg, 'internal', () => null).map((r) => r.id), ['2']);
});

test('live feed: plain words, and one line per thing that happened', () => {
  const at = '2026-11-06T09:00:00Z';
  const says = (extra: Partial<LiveRow>) => describeLive(row('a', REAL, at, extra))?.text ?? null;
  assert.equal(says({ kind: 'overlay_call' }), null);
  assert.equal(says({ kind: 'overlay_failed' }), null); // the reply's own row tells it
  assert.equal(says({ kind: 'overlay_draft', status: 'ok', latency: 1420, app: 'com.whatsapp' }), 'got a reply in WhatsApp after 1.4s');
  assert.equal(says({ kind: 'overlay_inserted', app: 'com.whatsapp' }), 'used a reply in WhatsApp');
  assert.equal(says({ kind: 'app_event', event: 'onboarding_step', screen: 'TryKeefie' }), 'is on “Try Keefie”');
  assert.equal(describeLive(row('b', REAL, at, { kind: 'overlay_draft', status: 'needs_target' }))?.tone, 'plain'); // asking which message is not a fault
  assert.equal(describeLive(row('c', REAL, at, { kind: 'overlay_draft', status: 'failed' }))?.tone, 'bad');
});

test('22 Dec: our test phones never show as "Someone new" under Real people', () => {
  const at = '2026-11-06T09:00:00Z';
  const kinds: Record<string, 'real' | 'team' | 'excluded'> = { anon_real: 'real', anon_ours: 'team', anon_bot: 'excluded', [REAL]: 'team' };
  const classOf = (id: string) => kinds[id] ?? null;
  const rows = ['anon_real', 'anon_ours', 'anon_bot', 'anon_unknown', REAL].map((u) => row(u, u, at));
  assert.deepEqual(filterLive(rows, cfg, 'external', classOf).map((r) => r.id), ['anon_real']);
  assert.deepEqual(filterLive(rows, cfg, 'internal', classOf).map((r) => r.id), ['anon_ours', REAL]); // an account our own traffic marked as team
});
