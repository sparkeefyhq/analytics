import { STARTS_AT, startFrom } from '../server/config';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyCountFrom } from '../server/count-from';
import { computeBoard } from '../server/board';
import type { Dataset } from '../server/types';

const CUT = '2026-11-06T00:00:00+05:30'; // 2026-11-05T18:30Z
const NOW = Date.parse('2026-11-06T06:30:00.000Z'); // 12:00 IST on 6 Nov
const before = '2026-11-05T10:00:00.000Z';
const afterTs = '2026-11-06T02:00:00.000Z';

function dataset(): Dataset {
  return {
    generatedAt: new Date(NOW).toISOString(),
    sourceError: null,
    dataStart: '2026-09-11',
    iphoneFrom: null,
    phoneKinds: new Map(),
    people: [
      { id: 'old-quiet', name: 'A', signupAt: '2026-10-01T00:00:00.000Z', team: false },
      { id: 'old-back', name: 'B', signupAt: '2026-10-02T00:00:00.000Z', team: false },
      { id: 'new', name: 'C', signupAt: afterTs, team: false },
    ],
    activity: [
      { id: 'old-quiet', hour: '2026-11-05T10:00:00.000Z', surface: 'app', n: 3 },
      { id: 'old-back', hour: '2026-11-05T10:00:00.000Z', surface: 'app', n: 1 },
      { id: 'old-back', hour: '2026-11-06T02:00:00.000Z', surface: 'overlay', n: 2 },
      { id: 'new', hour: '2026-11-06T02:00:00.000Z', surface: 'app', n: 1 },
    ],
    overlay: [
      { id: 'old-quiet', ts: before, action: 'draft', status: 'ok', app: 'com.whatsapp', latency: 900, cost: 0.001, panel: '' },
      { id: 'old-back', ts: afterTs, action: 'draft', status: 'ok', app: 'com.whatsapp', latency: 900, cost: 0.001, panel: '' },
    ],
    sessions: [],
    aiCost: [
      { id: 'old-quiet', at: before, cost: 0.5 },
      { id: 'new', at: afterTs, cost: 0.01 },
    ],
    versions: [
      { id: 'old-quiet', version: '1.2.2' },
      { id: 'new', version: '1.2.3' },
    ],
    onboarding: [
      { id: 'old-back', screen: 'name' },
      { id: 'new', screen: 'name' },
    ],
    chatReplies: [
      { id: 'old-quiet', at: before },
      { id: 'new', at: afterTs },
    ],
    overlayCalls: [{ id: 'old-quiet', at: before, request: 'r1', ok: true, latency: 900, cost: 0.001 }],
    sources: { posthogAt: new Date(NOW).toISOString(), backendAt: new Date(NOW).toISOString(), overlayCallsFrom: before },
  };
}

test('unset COUNT_FROM changes nothing', () => {
  const d = dataset();
  assert.equal(applyCountFrom(d, null), d);
  assert.equal(applyCountFrom(d, 'not a date'), d);
});

test('every row before the cutoff is dropped, from every source', () => {
  const d = applyCountFrom(dataset(), CUT);
  assert.ok(d.activity.every((r) => Date.parse(r.hour) >= Date.parse(CUT)));
  assert.deepEqual(d.overlay.map((r) => r.id), ['old-back']);
  assert.deepEqual(d.aiCost.map((r) => r.id), ['new']);
  assert.deepEqual(d.chatReplies.map((r) => r.id), ['new']);
  assert.deepEqual(d.overlayCalls, []);
  assert.equal(d.sources.overlayCallsFrom, null);
  assert.equal(d.dataStart, '2026-11-06');
  assert.equal(d.countFrom, '2026-11-05T18:30:00.000Z');
});

test('quiet old accounts disappear; returning ones count as active but never as signups', () => {
  const d = applyCountFrom(dataset(), CUT);
  assert.deepEqual(d.people.map((p) => [p.id, p.returning === true]), [['old-back', true], ['new', false]]);
  assert.deepEqual(d.onboarding.map((r) => r.id), ['new']);
  assert.deepEqual(d.versions.map((r) => r.id), ['new']);

  const s = computeBoard(d, { audience: 'external', version: 'all', platform: 'all' }, NOW);
  assert.equal(s.users.length, 2);
  assert.equal(s.retention.active.today, 2); // the returning user and the new one
  assert.equal(s.retention.active.month, 2);
  assert.deepEqual(s.retention.joined.map((c) => c.people), [1]); // only the account created after the reset
  assert.equal(s.today.overview.day.accounts.now, 1);
  assert.equal(s.today.path[0].n, 1);
  assert.equal(s.countFrom, '2026-11-05T18:30:00.000Z');
});

test('a phone installed before the reset is never a new install, even when it keeps sending', () => {
  const d = dataset();
  const e = (install: string, ts: string, event: string, screen: string | null = null) => ({ id: null, install, ts, event, team: false, platform: 'android' as const, version: '1.3.6', screen, permission: null, granted: null, d: {} });
  d.phone = [e('i-old', before, 'first_open'), e('i-old', afterTs, 'screen_viewed', 'Welcome'), e('i-new', afterTs, 'first_open'), e('i-new', afterTs, 'screen_viewed', 'Welcome')];
  const s = computeBoard(applyCountFrom(d, CUT), { audience: 'external', version: 'all', platform: 'all' }, NOW);
  assert.equal(s.neverSignedIn, 1);
  assert.equal(s.onboarding.all.started, 1);
});

test('the hour that contains the cutoff never makes someone active on pre-cutoff activity alone', () => {
  const cut = '2026-11-05T20:14:09Z';
  const d = dataset();
  d.people.push({ id: 'early-only', name: 'D', signupAt: '2026-10-03T00:00:00.000Z', team: false }, { id: 'stays', name: 'E', signupAt: '2026-10-04T00:00:00.000Z', team: false });
  d.activity.push(
    { id: 'early-only', hour: '2026-11-05T20:00:00.000Z', surface: 'app', n: 1 }, // only the mixed hour: dropped
    { id: 'stays', hour: '2026-11-05T20:00:00.000Z', surface: 'app', n: 1 },
    { id: 'stays', hour: '2026-11-05T22:00:00.000Z', surface: 'app', n: 1 }, // later hour: kept, and the mixed one too
  );
  const out = applyCountFrom(d, cut);
  assert.equal(out.activity.some((r) => r.id === 'early-only'), false);
  assert.equal(out.people.some((p) => p.id === 'early-only'), false);
  assert.equal(out.activity.filter((r) => r.id === 'stays').length, 2);
});

test('half-hour (IST) buckets that straddle the cutoff need post-cutoff evidence too', () => {
  const cut = '2026-11-05T20:48:16Z';
  const d = dataset();
  d.people.push({ id: 'ist-only', name: 'F', signupAt: '2026-10-05T00:00:00.000Z', team: true }, { id: 'ist-proven', name: 'G', signupAt: '2026-10-06T00:00:00.000Z', team: true });
  d.activity.push(
    { id: 'ist-only', hour: '2026-11-05T20:30:00.000Z', surface: 'app', n: 1 }, // 20:30–21:30 straddles 20:48: dropped
    { id: 'ist-only', hour: '2026-11-05T20:00:00.000Z', surface: 'overlay', n: 1 }, // 20:00–21:00 straddles: dropped
    { id: 'ist-proven', hour: '2026-11-05T20:30:00.000Z', surface: 'overlay', n: 1 },
  );
  d.overlayCalls.push({ id: 'ist-proven', at: '2026-11-05T20:49:27.000Z', request: 'r9', ok: true, latency: 900, cost: 0.001 });
  const out = applyCountFrom(d, cut);
  assert.equal(out.people.some((p) => p.id === 'ist-only'), false);
  assert.equal(out.activity.filter((r) => r.id === 'ist-proven').length, 1);
  assert.equal(out.people.some((p) => p.id === 'ist-proven'), true);
});

test('the dashboard starts at the fixed moment, and COUNT_FROM can only move it later', () => {
  assert.equal(startFrom(undefined), STARTS_AT);
  assert.equal(startFrom('2026-11-06T00:00:00+05:30'), STARTS_AT); // an older setting cannot bring old numbers back
  assert.equal(startFrom('not a date'), STARTS_AT);
  assert.equal(startFrom('2027-01-05T10:00:00+05:30'), '2027-01-05T10:00:00+05:30');
});

test('an older account back after the reset is counted as active even when only its phone says so', () => {
  const d = dataset();
  const BACK = 'dddddddd-0000-4000-8000-00000000000d';
  d.people.push({ id: BACK, name: 'Back', signupAt: before, team: false });
  d.phone = [{ id: BACK, install: 'i-back', ts: afterTs, event: 'first_open' }, { id: BACK, install: 'i-back', ts: afterTs, event: 'screen_viewed' }]
    .map((e) => ({ ...e, team: false, platform: 'android' as const, version: '1.3.6', screen: null, permission: null, granted: null, d: {} }));
  const plain = computeBoard(applyCountFrom(dataset(), CUT), { audience: 'external', version: 'all', platform: 'all' }, NOW);
  const s = computeBoard(applyCountFrom(d, CUT), { audience: 'external', version: 'all', platform: 'all' }, NOW);
  assert.equal(s.users.find((u) => u.id === BACK)?.returning, true);
  assert.equal(s.retention.active.today, plain.retention.active.today + 1);
  assert.equal(s.today.path[0].n, plain.today.path[0].n); // a reinstall, not a new install
});
