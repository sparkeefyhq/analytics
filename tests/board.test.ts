import { buildVisits } from '../server/visits';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeBoard, computePerson } from '../server/board';
import { IPHONE_FROM, iphoneFrom } from '../server/config';
import { platformAsked } from '../server/handler';
import { applyCountFrom } from '../server/count-from';
import { assemble, classOf, platformOf, withLedger } from '../server/dataset';
import { applyPage, ledgerView, resetLedger } from '../server/ledger';
import { notNew, startedFresh } from '../server/phones';
import { findProblems, type Signals } from '../server/problems';
import { pickJoined, rate, rateBetween, readyOn, rowsOf } from '../src/returns';

/**
 * Launch week with six phones, sent exactly as the backend sends it and read by the same code as the live
 * site: ledger page -> dataset -> reset -> pages. Every number below was worked out by hand.
 */
const START = '2026-12-27T00:00:00+05:30';
const NOW = Date.parse('2026-12-28T12:00:00+05:30');
const day1 = (hm: string) => new Date(`2026-12-27T${hm}:00+05:30`).toISOString();
const day2 = (hm: string) => new Date(`2026-12-28T${hm}:00+05:30`).toISOString();
const id = (n: number) => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const [ASHA, BO, CHI, OLD, TEAM] = [1, 2, 3, 4, 5].map(id);
const OC = ['id', 'user', 'at', 'recorded', 'action', 'app', 'tc', 'status', 'latency', 'panel', 'moodApplied', 'relationship', 'failReason'];
const FC = ['id', 'distinct', 'user', 'event', 'at', 'recorded', 'tc', 'screen', 'permission', 'granted', 'appVersion', 'outcome', 'details'];
let n = 0;
const row = (cols: string[], r: Record<string, unknown>) => cols.map((c) => ({ id: `r${++n}`, tc: 'external', recorded: r.at, ...r } as Record<string, unknown>)[c] ?? null);

type Phone = (install: string, maker: string, extra?: Record<string, unknown>) => (at: string, event: string, r?: Record<string, unknown>, d?: Record<string, unknown>, user?: string | null) => unknown;
function load(from: string | null = START, more: (phone: Phone) => void = () => {}, extraMembers: string[][] = [], iphoneFrom: string | null = null) {
  const funnel: unknown[][] = [];
  const overlay: unknown[][] = [];
  const phone = (install: string, maker: string, extra: Record<string, unknown> = {}) => (at: string, event: string, r: Record<string, unknown> = {}, d: Record<string, unknown> = {}, user: string | null = null) =>
    funnel.push(row(FC, { distinct: user ?? `anon_${install}`, user, event, at, appVersion: '1.3.6', ...r, details: { platform: 'android', install_id: install, device_maker: maker, ...extra, ...d } }));
  const view = (p: ReturnType<typeof phone>, at: string, screen: string, ms: number | null = null, user: string | null = null) => {
    p(at, 'screen_viewed', { screen }, {}, user);
    if (ms !== null) p(new Date(Date.parse(at) + ms).toISOString(), 'screen_left', { screen }, { duration_ms: ms, exit: 'next' }, user);
  };
  const use = (user: string, at: string, action: string, r: Record<string, unknown> = {}) => overlay.push(row(OC, { user, at, action, app: 'com.whatsapp', status: action === 'draft' ? 'ok' : null, latency: action === 'draft' ? 1500 : null, ...r }));

  // Asha, day 1: whole setup, uses replies on both days.
  const a = phone('ia', 'samsung');
  a(day1('10:00'), 'first_open'); a(day1('10:00'), 'install_source_received', {}, { install_source: 'google-play', install_creator: 'link_a' });
  view(a, day1('10:00'), 'IntroVideo', 10_000); view(a, day1('10:01'), 'Permissions', 40_000);
  a(day1('10:02'), 'accessibility_permission_granted');
  a(day1('10:03'), 'login_completed', {}, { method: 'google' }, ASHA);
  view(a, day1('10:04'), 'Pledge', 6_000, ASHA); view(a, day1('10:05'), 'Home', null, ASHA);
  view(a, day1('10:30'), 'IntroVideo', 90_000, ASHA); // watched again after setup: not setup time
  a(day1('11:00'), 'overlay_opened', {}, { app: 'com.whatsapp', panel: 'a1' }, ASHA);
  use(ASHA, day1('11:00'), 'draft', { panel: 'a1', moodApplied: 'playful', relationship: 'romantic' }); use(ASHA, day1('11:01'), 'inserted', { panel: 'a1' });
  a(day2('09:00'), 'overlay_opened', {}, { app: 'com.instagram.android', panel: 'a2' }, ASHA);
  use(ASHA, day2('09:00'), 'draft', { panel: 'a2', app: 'com.instagram.android' }); use(ASHA, day2('09:01'), 'draft', { panel: 'a2', app: 'com.instagram.android' }); use(ASHA, day2('09:02'), 'copied', { panel: 'a2', app: 'com.instagram.android' });
  // Bo, day 1: finished setup, both taps failed or were closed.
  const b = phone('ib', 'Redmi');
  b(day1('12:00'), 'first_open'); view(b, day1('12:00'), 'IntroVideo', 20_000); view(b, day1('12:01'), 'Permissions', 60_000);
  b(day1('12:03'), 'login_completed', {}, {}, BO); view(b, day1('12:04'), 'Home', null, BO);
  b(day2('10:00'), 'overlay_opened', {}, { app: 'com.whatsapp', panel: 'b1' }, BO); b(day2('10:00'), 'overlay_reply_failed', {}, { app: 'com.whatsapp', panel: 'b1', reason: 'offline', wait_ms: 200 }, BO);
  b(day2('10:05'), 'overlay_opened', {}, { app: 'com.whatsapp', panel: 'b2' }, BO);
  // Chi, day 2: signed in, stopped at notifications two hours ago.
  const c = phone('ic', 'samsung');
  c(day2('09:50'), 'first_open'); view(c, day2('09:50'), 'IntroVideo', 30_000); view(c, day2('09:51'), 'Permissions', 20_000); c(day2('09:52'), 'login_completed', {}, {}, CHI); view(c, day2('09:53'), 'NotificationPermission', null, CHI);
  // Never signed in: one stopped at Permissions, one is on it right now.
  const d = phone('id', 'vivo');
  d(day2('08:00'), 'first_open'); view(d, day2('08:00'), 'IntroVideo', 5_000); view(d, day2('08:01'), 'Permissions');
  const e = phone('ie', 'vivo');
  e(day2('11:50'), 'first_open'); view(e, day2('11:50'), 'IntroVideo', 5_000); view(e, day2('11:55'), 'Permissions');
  // A team test phone, before and after sign-in; and an older account back from before the start.
  const t = phone('it', 'google', { test_device: true });
  funnel.push(row(FC, { distinct: 'anon_it2', event: 'first_open', at: day2('08:00'), tc: 'internal', details: { platform: 'android', install_id: 'it2', test_device: true } }));
  t(day2('08:00'), 'first_open'); t(day2('08:01'), 'login_completed', {}, {}, TEAM); use(TEAM, day2('08:10'), 'draft', { panel: 't1' });
  phone('io', 'oppo')(day2('08:30'), 'app_open', {}, {}, OLD);
  more(phone);
  // In-app chat.
  for (const [at, outcome] of [[day1('13:00'), 'answered'], [day2('11:00'), 'answered'], [day2('11:01'), 'failed']]) funnel.push(row(FC, { distinct: ASHA, user: ASHA, event: 'chat_turn', at, outcome }));
  a(day2('11:02'), 'chat_reply_copied', {}, { surface: 'chat' }, ASHA); b(day2('11:03'), 'limit_reached', {}, { surface: 'chat' }, BO); view(a, day2('11:04'), 'AIChat', 9_000, ASHA);

  resetLedger();
  applyPage({ until: day2('12:00'), more: false, columns: { overlay: OC, funnel: FC, links: ['distinct', 'user', 'recorded'] }, overlay, funnel, links: [] });
  const v = ledgerView();
  const members = [[ASHA, 'Asha', day1('10:03')], [BO, 'Bo', day1('12:03')], [CHI, 'Chi', day2('09:52')], [OLD, 'Old', '2026-11-10T00:00:00.000Z'], [TEAM, 'Tee', day2('08:01')], ...extraMembers].map(([i, name, firstOpen]) => ({ id: i, name, firstOpen }));
  const cfg = { posthogHost: '', posthogProjectId: '', posthogApiKey: '', posthogProjectApiKey: '', posthogIngestHost: '', backendUrl: '', backendAdminKey: '', teamIds: new Set([TEAM]), excludedIds: new Set<string>(), dataStart: '2026-09-11', countFrom: from, iphoneFrom };
  const overlayCalls = [{ user: ASHA, at: day1('11:00'), request: 'q1', ok: true, latency: 1400, cost: 0.002 }, { user: ASHA, at: day2('09:00'), request: 'q2', ok: true, latency: 1400, cost: 0.004 }];
  const data = assemble(cfg, '2026-09-11', { members, facts: [], overlay: overlayCalls }, withLedger({ overlay: [], sessions: [], activity: [], steps: [] }, v), { posthogAt: null, backendAt: day2('12:00'), error: null, ledgerFrom: v.funnelFrom, newestAt: day2('11:55') });
  return applyCountFrom(data, from);
}
const board = (from?: string | null) => computeBoard(load(from), { audience: 'external', version: 'all', platform: 'android' }, NOW);

test('Today: the path from install to using it again, including people who never signed in', () => {
  const b = board();
  assert.deepEqual(b.today.path.map((s) => [s.key, s.n]), [['installed', 5], ['signed', 3], ['setup', 2], ['tapped', 2], ['reply', 1], ['used', 1], ['again', 1]]);
  assert.deepEqual([b.today.usedWeek, b.today.usedWeekNew, b.neverSignedIn], [1, 1, 2]);
  assert.deepEqual(b.today.installs, [{ label: '27 Dec', n: 2 }, { label: '28 Dec', n: 3 }]);
});

test('Today so far is compared with yesterday up to the same time, not the whole day', () => {
  const c = board().today.overview.day;
  assert.deepEqual(c.installs, { now: 3, before: 1 }); // Bo installed at 12:00 sharp yesterday: after "this time"
  assert.deepEqual(c.accounts, { now: 1, before: 1 });
  assert.deepEqual(c.taps, { now: 3, before: 1 });
  assert.deepEqual(c.used, { now: 1, before: 1 });
  assert.deepEqual(c.active, { now: 4, before: 1 }); // Asha, Bo, Chi and the returning account; yesterday only Asha by now
});

test('Today: everything about one period, with nothing to compare when counting had not started', () => {
  const o = board().today.overview;
  assert.deepEqual([o.day.setup, o.day.chats, o.day.failed, o.day.limited], [{ now: 0, before: 1 }, { now: 2, before: 0 }, { now: 1, before: 0 }, 0]);
  assert.deepEqual([o.yesterday.installs, o.yesterday.taps, o.week.installs, o.week.active], [{ now: 2, before: null }, { now: 1, before: null }, { now: 5, before: null }, { now: 4, before: null }]);
  assert.deepEqual(o.week.path, board().today.path);
  // Today: Asha tapped once and used it, Bo tapped twice. Yesterday only Asha. The week: Asha 2 taps on 2 days, Bo 2 on one.
  assert.deepEqual([o.day.each, o.yesterday.each, o.week.each], [
    { people: 2, perDay: { now: 1.5, before: 1 }, middle: 1.5, usedPerDay: 0.5, times: 1.5, days: 1, top: 2, usedBy: 1 },
    { people: 1, perDay: { now: 1, before: null }, middle: 1, usedPerDay: 1, times: 1, days: 1, top: 1, usedBy: 1 },
    { people: 2, perDay: { now: 4 / 3, before: null }, middle: 1.5, usedPerDay: 2 / 3, times: 2, days: 1.5, top: 2, usedBy: 1 },
  ]);
  assert.deepEqual(o.month, o.week); // counting is two days old
  assert.deepEqual(o.week.chart, [{ label: '27 Dec', installs: 2, taps: 1, failed: 0 }, { label: '28 Dec', installs: 3, taps: 3, failed: 1 }]);
  assert.deepEqual([o.day.chart.length, o.yesterday.chart.length], [13, 24]); // up to now (12:00), and the whole day
  assert.deepEqual(o.day.chart.filter((x) => x.installs || x.taps), [{ label: '8:00', installs: 1, taps: 0, failed: 0 }, { label: '9:00', installs: 1, taps: 1, failed: 0 }, { label: '10:00', installs: 0, taps: 2, failed: 1 }, { label: '11:00', installs: 1, taps: 0, failed: 0 }]);
  assert.deepEqual(o.day.path.map((s) => s.n), [3, 1, 0, 0, 0, 0, 0]);
  assert.deepEqual(o.week.newPeople.map((p) => [p.name, p.phone, p.where, p.tone]), [
    [null, 'Vivo', 'In setup now, at “Turn on accessibility”', 'plain'], ['Chi', 'Samsung', 'Stopped at “Turn on notifications”', 'bad'], [null, 'Vivo', 'Stopped at “Turn on accessibility”', 'bad'],
    ['Bo', 'Xiaomi', 'Tapped the bubble, no reply yet', 'plain'], ['Asha', 'Samsung', 'Put a reply in a chat', 'good'],
  ]);
});

test('Day 1, 7 and 30: only finished days count, and the filters add up', () => {
  const no = (n: number) => Array<number | null>(30).fill(null).map((_, i) => (i < n ? 1 : null));
  // Today is day 110. Joined on day 100 (4 people), 105 (2) and 109 (1); one person of each came back every day so far.
  const joined = [[100, 4, 10], [105, 2, 5], [109, 1, 1]].map(([day, people, k]) => ({ label: String(day), day, people, app: no(k), bubble: no(k).map((x) => (x === null ? null : 0)) }));
  assert.deepEqual(rate(joined, 110, 'app', 1), { n: 2, d: 6 }); // day 109's next day is today
  assert.deepEqual(rate(joined, 110, 'app', 7), { n: 1, d: 4 });
  assert.deepEqual(rate(joined, 110, 'app', 30), { n: 0, d: 0 });
  assert.deepEqual(rate(joined, 110, 'bubble', 1), { n: 0, d: 6 });
  assert.deepEqual([readyOn(joined, 7), readyOn(joined, 30), readyOn([], 1)], [108, 131, null]);
  // The buttons on Today: whose day k was today, yesterday, or in the last 7 days without today.
  assert.deepEqual([rateBetween(joined, 110, 110, 'app', 1), rateBetween(joined, 109, 109, 'app', 1), rateBetween(joined, 104, 109, 'app', 1), rateBetween(joined, 104, 109, 'app', 7)], [{ n: 1, d: 1 }, { n: 0, d: 0 }, { n: 1, d: 2 }, { n: 1, d: 4 }]);
  assert.deepEqual(['all', '30', '7'].map((s) => pickJoined(joined, 110, s as 'all').length), [3, 3, 2]);
  const weeks = rowsOf(joined, 110, 'app', 'week', [1, 7], String);
  assert.deepEqual(weeks.map((r) => [r.label, r.people, r.cells.map((c) => c.rate), r.cells.map((c) => c.soFar)]), [['109 – 110', 1, [{ n: 1, d: 1 }, null], [true, false]], ['102 – 108', 2, [{ n: 1, d: 2 }, null], [false, false]], ['95 – 101', 4, [{ n: 1, d: 4 }, { n: 1, d: 4 }], [false, false]]]);
});

test('someone who deletes their account and starts fresh is one person, not two', () => {
  const r = (install: string, at: string, event: string, screen: string | null = null, user: string | null = null, model = 'M1') => ({ install, id: user, ts: day1(at), event, screen, d: { device_model: model, os_version: '14' } });
  const old = [r('old', '09:00', 'first_open'), r('old', '09:05', 'screen_viewed', 'StartJourney')]; // what is left of it
  const fresh = [r('new', '10:00', 'first_open'), r('new', '10:05', 'screen_viewed', 'FoundAccount', BO), r('new', '10:06', 'signup_completed', null, BO)];
  assert.deepEqual([...startedFresh([...old, ...fresh])], ['old']);
  assert.deepEqual([...startedFresh([...old.map((x) => ({ ...x, d: { ...x.d, device_model: 'M2' } })), ...fresh])], []); // another phone
  assert.deepEqual([...startedFresh([...old, ...fresh.filter((x) => x.event !== 'signup_completed')])], []); // kept the account they had
  assert.deepEqual([...startedFresh([old[0], ...fresh])], []); // never got as far as signing in: someone else
  assert.deepEqual([...startedFresh([...old, ...fresh.filter((x) => x.screen !== 'FoundAccount')])], []); // a plain new person
});

test('Onboarding: reached, stopped and time per screen; someone still on a screen has not stopped', () => {
  const o = board().onboarding.all;
  assert.deepEqual([o.started, o.finished, o.stillGoing, o.older], [5, 2, 1, 0]);
  assert.deepEqual(o.screens.map((s) => [s.screen, s.reached, s.stopped, s.ms]), [
    ['IntroVideo', 5, 0, 10_000], ['Permissions', 5, 1, 40_000], ['NotificationPermission', 1, 1, null], ['Pledge', 1, 0, 6_000], ['Home', 2, 0, null],
  ]);
  assert.equal(o.usualMs, 4.5 * 60_000); // 5 and 4 minutes
  assert.deepEqual(o.phones, [{ maker: 'Samsung', reached: 2, on: 1 }, { maker: 'Vivo', reached: 2, on: 0 }, { maker: 'Xiaomi', reached: 1, on: 0 }]);
  assert.deepEqual(o.sources, [{ name: 'Not known', installs: 4, finished: 1 }, { name: 'Creator: link a', installs: 1, finished: 1 }]);
  assert.equal(board().onboarding.day.started, 3);
  assert.deepEqual(o.dropped.map((p) => [p.name, p.id, p.phone, p.where, p.last, p.why, p.ms]), [
    ['Chi', CHI, 'Samsung', 'Turn on notifications', null, 'Left the app here. No problem was recorded', null],
    [null, null, 'Vivo', 'Turn on accessibility', null, 'Never tapped Enable for accessibility', null],
  ]);
});

test('Overlay: every tap ends one way, so the numbers add up', () => {
  const o = board().overlay.all;
  assert.deepEqual([o.taps, o.replies, o.failed, o.noAnswer, o.closed, o.people], [4, 2, 1, 0, 1, 2]);
  assert.equal(o.taps, o.replies + o.failed + o.noAnswer + o.closed);
  assert.deepEqual([o.used, o.first, o.inserted, o.copied], [2, 1, 1, 1]);
  assert.deepEqual(o.why, [{ label: 'No internet', n: 1 }]);
  assert.deepEqual(o.apps, [{ app: 'WhatsApp', people: 2, taps: 3, failed: 1, replies: 1, used: 1 }, { app: 'Instagram', people: 1, taps: 1, failed: 0, replies: 1, used: 1 }]);
  assert.equal(o.apps.reduce((a, x) => a + x.taps, 0), o.taps);
  assert.ok(Math.abs(o.costTotal - 0.006) < 1e-9 && Math.abs(o.costPerReply! - 0.003) < 1e-9);
});

test('how often each person uses it: per day, per 30 days', () => {
  const h = board().habit;
  assert.deepEqual([h.todayPerPerson, h.perPerson, h.daysUsed, h.people], [1.5, 2, 1.5, 2]); // today: Asha 1, Bo 2
  assert.ok(Math.abs(h.perDayUsed! - 4 / 3) < 1e-9);
  assert.deepEqual(h.often.map((x) => x.n), [0, 2, 0, 0, 0]);
});

test('In-app and Retention', () => {
  const b = board();
  assert.deepEqual([b.inapp.all.messages, b.inapp.all.answered, b.inapp.all.failed, b.inapp.all.copied, b.inapp.all.limit], [3, 2, 1, 1, 1]);
  assert.deepEqual(b.inapp.all.screens, [{ label: 'Home', n: 2 }, { label: 'Chat with Keefie', n: 1 }]);
  assert.deepEqual(b.retention.active, { today: 4, week: 4, month: 4 });
  assert.deepEqual(b.retention.joined.map((j) => [j.label, j.people, j.app[0], j.bubble[0], j.app[1]]), [['27 Dec', 2, 2, 2, null], ['28 Dec', 1, null, null, null]]);
  assert.deepEqual(rate(b.retention.joined, b.retention.today, 'app', 1), { n: 0, d: 0 }); // yesterday's joiners' next day is not over yet
  assert.deepEqual(b.retention.again, { n: 1, d: 1 });
});

test('Users: one group each, and the last thing they did', () => {
  const u = new Map(board().users.map((x) => [x.name, x]));
  assert.deepEqual([...u.values()].map((x) => [x.name, x.stage]).sort(), [['Asha', 'regular'], ['Bo', 'noreply'], ['Chi', 'setup'], ['Old', 'nobubble']]);
  assert.equal(u.get('Chi')!.last, 'Stopped at “Turn on notifications”');
  assert.deepEqual(u.get('Asha')!.days, [0, 0, 0, 0, 0, 2, 2]);
  assert.equal(u.get('Old')!.returning, true);
});

test('one person: their steps in order, never what they wrote', () => {
  const p = computePerson(load(), ASHA, NOW)!;
  assert.deepEqual([p.times, p.perDayUsed, p.used, p.mood, p.writesTo, p.phone], [2, 1, 2, 'playful', 'someone they like or love', 'Samsung']);
  const text = p.timeline.map((x) => x.text);
  assert.equal(text[0], 'Installed Keefie (Creator: link a)');
  assert.ok(text.indexOf('Turned on accessibility') < text.indexOf('Finished setup'));
  assert.ok(text.includes('Put a reply in WhatsApp (answered in 1.5s)'));
  assert.equal(computePerson(load(), id(9), NOW), null);
});

test('a returning person\'s phone is named properly, with its model', () => {
  const data = load();
  data.phone!.push({ id: OLD, install: 'io', ts: day2('08:31'), event: 'screen_viewed', team: false, platform: 'android' as const, version: '1.3.6', screen: 'Home', permission: null, granted: null, d: { device_maker: 'samsung', device_model: 'SM-A528B' } });
  assert.equal(computePerson(data, OLD, NOW)!.phone, 'Samsung SM-A528B');
});

test('the add person steps count once as "Add a person", and only after Home', () => {
  const data = load();
  const view = (id: string, at: string, screen: string) => ({ id, install: `i-${id}`, ts: day2(at), event: 'screen_viewed', team: false, platform: 'android' as const, version: '1.3.6', screen, permission: null, granted: null, d: {} });
  const row = () => computeBoard(data, { audience: 'external', version: 'all', platform: 'android' }, NOW).inapp.all.screens.find((s) => s.label === 'Add a person');
  data.phone = [view(OLD, '08:31', 'PersonName')];
  assert.equal(row(), undefined);
  data.phone = [view(OLD, '08:30', 'Home'), view(OLD, '08:31', 'RelationshipSelect'), view(OLD, '08:32', 'PersonName'), view(OLD, '08:33', 'Traits')];
  assert.equal(row()?.n, 1);
});

test('our own team and test phones are only under "Our team"', () => {
  const b = computeBoard(load(), { audience: 'internal', version: 'all', platform: 'android' }, NOW);
  assert.deepEqual(b.users.map((u) => u.name), ['Tee']);
  assert.equal(b.today.path[0].n, 2); // the signed-in one and the one before sign-in
  assert.equal(b.overlay.all.taps, 1);
});

const ROBOT = '7a000000-0000-4000-8000-0000000000a1';
const IPHONE = '7a000000-0000-4000-8000-0000000000a2';
const visitors = (phone: Phone) => {
  const play = { device_model: 'OnePlus8Pro', platform: 'android' };
  // Google Play opens every upload on its own phones: one gives up, one signs in.
  const r1 = phone('r1', 'OnePlus', play); r1(day2('09:00'), 'first_open'); r1(day2('09:01'), 'screen_viewed', { screen: 'IntroVideo' });
  const r2 = phone('r2', 'OnePlus', play); r2(day2('09:00'), 'first_open'); r2(day2('09:03'), 'login_completed', {}, {}, ROBOT); r2(day2('09:04'), 'app_open', {}, {}, ROBOT);
  // An iPhone build being tried out, before and after sign-in.
  phone('i1', 'Apple', { platform: 'ios' })(day2('09:10'), 'first_open');
  const i2 = phone('i2', 'Apple', { platform: 'ios' }); i2(day2('09:10'), 'first_open'); i2(day2('09:12'), 'app_open', {}, {}, IPHONE);
};
const visitorAccounts = [[ROBOT, 'Robot', day2('09:03')], [IPHONE, 'Apple', day2('09:12')]];

test('Google Play\'s own test phones and iPhones change no Android number', () => {
  for (const audience of ['external', 'internal'] as const) {
    const pick = { audience, version: 'all', platform: 'android' };
    // How many phones there were in all is told on purpose; everything else stays the same.
    const same = (d: ReturnType<typeof load>) => { const { counting, platforms, ...b } = computeBoard(d, { ...pick, platform: 'android' }, NOW); return { ...b, people: counting.people, android: platforms.android }; };
    assert.deepEqual(same(load(START, visitors, visitorAccounts)), same(load()));
  }
  const data = load(START, visitors, visitorAccounts);
  assert.deepEqual(data.notPeople, [ROBOT]);
  assert.deepEqual(['anon_r1', 'anon_i1', ROBOT, IPHONE].map(classOf), ['excluded', 'team', 'excluded', 'team']);
  assert.deepEqual(['anon_i1', IPHONE, 'anon_ia', ASHA].map(platformOf), ['ios', 'ios', 'android', 'android']);
});

test('before the App Store release every iPhone is one of our testers, after it a real person', () => {
  const on = (iphoneFrom: string | null, audience: 'external' | 'internal', platform: 'android' | 'ios' | 'all') => computeBoard(load(START, visitors, visitorAccounts, iphoneFrom), { audience, version: 'all', platform }, NOW);
  assert.deepEqual([on(null, 'external', 'ios').counting.people, on(null, 'internal', 'ios').users.map((u) => u.name)], [0, ['Apple']]);
  const released = on(START, 'external', 'ios');
  assert.deepEqual([released.platforms, released.usersTotal, released.neverSignedIn], [{ unknown: 0, android: 6, ios: 2 }, 1, 1]);
  assert.equal(on(START, 'external', 'all').counting.people, 8);
  assert.equal(on(START, 'external', 'android').counting.people, 6);
  assert.deepEqual(on(START, 'internal', 'ios').users, []);
});

test('someone on both kinds of phone: each thing they did belongs to the phone they were on', () => {
  const both = (phone: Phone) => { const i = phone('i3', 'Apple', { platform: 'ios' }); i(day2('10:30'), 'first_open', { appVersion: '1.0' }); i(day2('10:31'), 'login_completed', { appVersion: '1.0' }, {}, ASHA); };
  const on = (platform: 'android' | 'ios' | 'all') => computeBoard(load(START, both, [], START), { audience: 'external', version: 'all', platform }, NOW);
  // Asha sent one chat on day 1 (Android) and two on day 2 after moving to the iPhone.
  assert.deepEqual([on('all'), on('android'), on('ios')].map((b) => b.inapp.all.messages), [3, 1, 2]);
  assert.deepEqual([on('all'), on('android'), on('ios')].map((b) => b.overlay.all.taps), [4, 4, 0]);
  // One person: new once, on Android, and never a second install.
  assert.deepEqual([on('all'), on('android'), on('ios')].map((b) => b.today.path[0].n), [5, 5, 0]);
  assert.deepEqual([on('all'), on('android'), on('ios')].map((b) => b.counting.people), [6, 6, 1]);
});

test('a phone that does not say what it is counts as unknown, never as Android', () => {
  const odd = '7a000000-0000-4000-8000-0000000000b1';
  const more = (phone: Phone) => {
    const p = phone('odd', 'Nokia', { platform: undefined }); p(day2('08:15'), 'first_open'); p(day2('08:16'), 'login_completed', {}, {}, odd);
    phone('odd2', 'Nokia', { platform: 'web' })(day2('08:20'), 'first_open');
  };
  const on = (platform: 'android' | 'ios' | 'all') => computeBoard(load(START, more, [[odd, 'Odd', day2('08:16')]], START), { audience: 'external', version: 'all', platform }, NOW);
  assert.deepEqual(on('android').platforms, { unknown: 2, android: 6, ios: 0 });
  assert.deepEqual([on('android'), on('ios'), on('all')].map((b) => b.counting.people), [6, 0, 8]);
  assert.equal(platformOf(odd), 'unknown');
});

test('someone whose phone named itself only before the start is not unknown', () => {
  // The older account opened the app on Android before the start; since then only its bubble has been heard from.
  const more = (phone: Phone) => phone('io2', 'oppo')('2026-12-20T10:00:00.000Z', 'app_open', {}, {}, CHI2);
  const CHI2 = '7a000000-0000-4000-8000-0000000000c1';
  const data = load(START, more, [[CHI2, 'Back', '2026-12-01T00:00:00.000Z']]);
  assert.equal(data.phone!.some((e) => e.id === CHI2), false);
  data.people.push({ id: CHI2, name: 'Back', signupAt: '2026-12-01T00:00:00.000Z', team: false, returning: true });
  data.overlay.push({ id: CHI2, ts: day2('09:30'), action: 'draft', status: 'ok', app: 'com.whatsapp', latency: 900, cost: null, panel: 'z' });
  const b = computeBoard(data, { audience: 'external', version: 'all', platform: 'android' }, NOW);
  assert.equal(b.platforms.unknown, 0);
  assert.equal(b.users.find((u) => u.id === CHI2)?.times, 1);
});

test('a wrong setting or request is refused, not guessed', () => {
  assert.equal(iphoneFrom(undefined), IPHONE_FROM);
  assert.equal(iphoneFrom(START), START);
  assert.throws(() => iphoneFrom('5 Jan at noon-ish'));
  const asked = (q: string) => platformAsked(new URL(`https://x.test/api/dashboard${q}`));
  assert.deepEqual(['', '?platform=iphone', '?platform=ios', '?platform=all'].map(asked), [null, null, 'ios', 'all']);
});

test('from phones to people: every step adds up to the number on the page', () => {
  const again = (phone: Phone) => {
    visitors(phone);
    const v = { device_model: 'V9', os_version: '15' }; // installed twice within minutes
    phone('v1', 'vivo', v)(day2('07:00'), 'first_open'); phone('v2', 'vivo', v)(day2('07:03'), 'first_open');
    phone('gone', 'oppo')(day2('07:30'), 'first_open', {}, {}, '7a000000-0000-4000-8000-0000000000a9');
  };
  for (const platform of ['android', 'ios', 'all'] as const) {
    const b = computeBoard(load(START, again, visitorAccounts, START), { audience: 'external', version: 'all', platform }, NOW);
    const c = b.counting;
    assert.equal(c.opened - c.robots - c.ours - c.gone - c.again + c.noOpen, c.new);
    assert.equal(c.new + c.before, c.people);
    assert.equal(b.usersTotal + b.neverSignedIn, c.people);
  }
  const c = computeBoard(load(START, again, visitorAccounts), { audience: 'external', version: 'all', platform: 'android' }, NOW).counting;
  assert.deepEqual(c, { opened: 12, robots: 2, ours: 2, gone: 1, ads: 0, again: 1, new: 6, noOpen: 0, before: 1, people: 7, quick: 1 });
});

test('someone with an iPhone and an Android phone still counts, and so does a real OnePlus 8 Pro', () => {
  const both = (phone: Phone) => { phone('i3', 'Apple', { platform: 'ios' })(day2('09:10'), 'app_open', {}, {}, ASHA); phone('op', 'OnePlus', { device_model: 'IN2023' })(day2('09:20'), 'first_open'); };
  const b = computeBoard(load(START, both), { audience: 'external', version: 'all', platform: 'android' }, NOW);
  assert.equal(b.today.path[0].n, 6);
  assert.ok(b.users.some((u) => u.name === 'Asha'));
});

test('someone who installs Keefie again within minutes is one person', () => {
  const s = (install: string, at: string, event: string, model: string | null, id: string | null = null) => ({ install, id, ts: day2(at), event, screen: null, d: model ? { device_model: model, os_version: '35' } : {} });
  const rows = [
    s('a', '09:00', 'first_open', 'V1'), s('a', '09:02', 'screen_viewed', 'V1'), s('b', '09:06', 'first_open', 'V1', ASHA), // again after 4 minutes
    s('c', '10:00', 'first_open', 'V2'), s('d', '10:06', 'first_open', 'V2'), // 6 minutes: someone else
    s('e', '11:00', 'first_open', 'V3'), s('e', '11:05', 'screen_viewed', 'V3'), s('f', '11:03', 'first_open', 'V3'), // both in use at once: two phones
    s('g', '12:00', 'first_open', null), s('h', '12:01', 'first_open', null), // phone not known
    s('i', '13:00', 'first_open', 'V4', BO), s('j', '13:02', 'first_open', 'V4'), // the first one has an account
  ];
  assert.deepEqual([...notNew(rows)], ['a']);
  assert.deepEqual([...notNew([{ ...s('x', '09:00', 'first_open', null), ts: '2026-12-23T17:25:59.400Z' }])], ['x']); // listed by hand
});

test('a wiped phone of ours that never signed in is ours; the same model on another day is a person', () => {
  const galaxy = { device_model: 'SM-A528B', os_version: '34' };
  const more = (phone: Phone) => {
    phone('t2', 'samsung', galaxy)(day2('08:20'), 'app_open', {}, {}, TEAM);
    phone('w1', 'samsung', galaxy)(day2('09:00'), 'first_open'); // ours, wiped 40 minutes later
    phone('w2', 'samsung', galaxy)(day1('09:00'), 'first_open'); // the day before: someone else
    phone('w3', 'samsung', { ...galaxy, os_version: '33' })(day2('09:00'), 'first_open'); // another Android: someone else
  };
  const count = (audience: 'external' | 'internal') => computeBoard(load(START, more), { audience, version: 'all', platform: 'android' }, NOW).today.path[0].n;
  assert.deepEqual([count('external'), count('internal')], [5 + 2, 2 + 1]);
  assert.deepEqual(['anon_w1', 'anon_w2', 'anon_w3'].map(classOf), ['team', 'real', 'real']);
});

test('a reply Keefie turned down is not "the server was waking up"', () => {
  const at = day2('09:30');
  const tap = (reason: string, status: string | null) => buildVisits({
    sessions: [], overlay: status ? [{ id: BO, ts: at, action: 'draft', status, app: 'com.whatsapp', latency: null, cost: null, panel: 'p' }] : [],
    phone: [{ id: BO, install: 'ib', ts: at, event: 'overlay_reply_failed', team: false, platform: 'android' as const, version: '1.3.7', screen: null, permission: null, granted: null, d: { panel: 'p', reason } }],
  })[0].reason;
  assert.deepEqual([tap('sleeping', 'failed'), tap('sleeping', null), tap('offline', 'failed'), tap('sleeping', 'limit_reached')], ['server', 'sleeping', 'offline', 'limit']);
});

test('put in a chat is not sent: sent only when it was seen, and never for a reply nobody took', () => {
  const at = (s: number) => new Date(Date.parse(day2('09:30')) + s * 1000).toISOString();
  const tap = (...rows: [string, string?][]) => {
    const [v] = buildVisits({ sessions: [], phone: [], overlay: rows.map(([action, sentOutcome], i) => ({ id: BO, ts: at(i), action, status: action === 'draft' ? 'ok' : '', app: 'com.whatsapp', latency: null, cost: null, panel: 'p', ...(sentOutcome ? { sentOutcome } : {}) })) });
    return [v.used, v.sent];
  };
  assert.deepEqual(tap(['draft'], ['inserted']), [true, null]);
  assert.deepEqual(tap(['draft'], ['inserted'], ['sent', 'as_is']), [true, 'keefie']);
  assert.deepEqual(tap(['draft'], ['copied'], ['sent', 'edited']), [true, 'keefie']);
  assert.deepEqual(tap(['draft'], ['inserted'], ['sent', 'own']), [true, 'own']);
  assert.deepEqual(tap(['draft'], ['inserted'], ['sent', 'own'], ['sent', 'as_is']), [true, 'keefie']);
  assert.deepEqual(tap(['draft'], ['inserted'], ['sent', 'as_is'], ['sent', 'own']), [true, 'keefie']);
  assert.deepEqual(tap(['draft'], ['sent', 'as_is']), [false, null]);
});

test('coming back to Home inside the app is not opening the app again', () => {
  const home = (at: string) => ({ id: OLD, install: 'io', ts: day2(at), event: 'app_open', team: false, platform: 'android' as const, version: '1.3.7', screen: null, permission: null, granted: null, d: {} });
  const data = load();
  data.phone = ['08:31', '08:33', '08:37', '08:55'].map(home);
  const opened = computePerson(data, OLD, NOW)!.timeline.filter((i) => i.text === 'Opened the app');
  assert.equal(opened.reduce((n, i) => n + (i.times ?? 1), 0), 2); // 08:31 and 08:55
});

test('a reached limit is part of the tap it stopped, not another tap', () => {
  // As app 1.3.6 and 1.3.7 send it: no panel id on limit_reached.
  const data = load();
  const at = (s: number) => new Date(Date.parse(day2('08:40')) + s * 1000).toISOString();
  const phone = (s: number, event: string, d: Record<string, unknown>) => ({ id: OLD, install: 'io', ts: at(s), event, team: false, platform: 'android' as const, version: '1.3.7', screen: null, permission: null, granted: null, d });
  const before = buildVisits(data).length;
  data.phone = [...(data.phone ?? []), phone(0, 'overlay_opened', { panel: 'L1', app: 'com.whatsapp' }), phone(2, 'limit_reached', { surface: 'overlay' })];
  const now = buildVisits(data);
  assert.equal(now.length, before + 1);
  assert.deepEqual(now.filter((v) => v.id === OLD).map((v) => [v.result, v.reason, v.app]), [['failed', 'limit', 'com.whatsapp']]);
  // Nothing else is known about the tap: it still counts once.
  data.phone = [phone(0, 'limit_reached', { surface: 'overlay' })];
  assert.equal(buildVisits({ ...data, overlay: [], sessions: [] }).length, 1);
});

test('Onboarding and Today agree on who finished setup, also when an old app never reported Home', () => {
  const ZED = id(9);
  const add = (phone: Phone) => {
    const z = phone('iz', 'vivo');
    z(day2('07:00'), 'first_open'); z(day2('07:01'), 'onboarding_step', { screen: 'IntroVideo' }); z(day2('07:02'), 'onboarding_step', { screen: 'StartJourney' });
    z(day2('07:03'), 'login_completed', {}, {}, ZED); z(day2('07:30'), 'overlay_opened', {}, { app: 'com.whatsapp', panel: 'z1' }, ZED);
  };
  const b = computeBoard(load(START, add, [[ZED, 'Zed', day2('07:03')]]), { audience: 'external', version: 'all', platform: 'android' }, NOW);
  const o = b.onboarding.all;
  assert.equal(o.finished, b.today.path.find((s) => s.key === 'setup')!.n);
  assert.equal(o.finished, 3);
  assert.equal(o.screens.find((s) => s.screen === 'StartJourney')!.stopped, 0);
  assert.equal(o.started, o.finished + o.stillGoing + o.screens.reduce((n, s) => n + s.stopped, 0));
  assert.equal(o.usualMs, 4.5 * 60_000); // the time to Home still comes only from phones that reported it
});

test('the live feed sorts phones like the numbers do, before and after sign-in', () => {
  load();
  assert.deepEqual(['anon_it2', 'anon_it', 'anon_id', 'anon_ia', TEAM, ASHA, 'anon_never_seen'].map(classOf), ['team', 'team', 'real', 'real', 'team', 'real', null]);
});

test('day zero: a reset at this moment leaves every number at zero and nothing breaks', () => {
  const b = board(new Date(NOW).toISOString());
  assert.deepEqual([b.today.path[0].n, b.overlay.all.taps, b.inapp.all.messages, b.users.length, b.neverSignedIn, b.retention.active.month], [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(b.today.problems, []);
  assert.doesNotMatch(JSON.stringify(b), /NaN|undefined/);
});

test('signing out and in again, or reinstalling with an old account, is not a new install', () => {
  const data = load();
  const e = (install: string, user: string, at: string, event: string) => ({ id: user, install, ts: at, event, team: false, platform: 'android' as const, version: '1.3.6', screen: null, permission: null, granted: null, d: {} });
  data.phone!.push(e('after-sign-out', ASHA, day2('11:30'), 'app_open'), e('new-phone', ASHA, day2('11:40'), 'first_open'));
  assert.equal(computeBoard(data, { audience: 'external', version: 'all', platform: 'android' }, NOW).today.path[0].n, 5);
});

const calm: Signals = {
  silentMin: 1, daytime: true, activeWeek: 100, feedError: false, screens: [], phones: [], login: { people: 0, tries: 0, failed: 0 },
  setup: { started: 0, left: 0, because: { accessibility: 0, login: 0, back: 0 } },
  taps: { when: 'today', people: 0, taps: 0, failed: 0, topReason: null, before: null }, speed: { when: 'in the last 24 hours', people: 0, p95: null, p50: null }, use: { people: 0, used: 0, first: 0 },
};
const levels = (s: Partial<Signals>) => findProblems({ ...calm, ...s }).map((p) => `${p.key} ${p.level}`);

test('problems: the agreed limits, and never on fewer than 20 people', () => {
  assert.deepEqual(levels({}), []);
  const taps = (people: number, failed: number) => ({ taps: { ...calm.taps, people, taps: 100, failed } });
  assert.deepEqual([levels(taps(20, 3)), levels(taps(20, 4)), levels(taps(20, 9)), levels(taps(19, 50))], [[], ['fail watch'], ['fail fix'], []]);
  const stop = (reached: number, stopped: number) => ({ screens: [{ screen: 'Permissions', name: 'Turn on accessibility', reached, stopped, ms: 48_000 }] });
  assert.deepEqual([levels(stop(100, 15)), levels(stop(100, 16)), levels(stop(100, 26)), levels(stop(19, 19))], [[], ['stop:Permissions watch'], ['stop:Permissions fix'], []]);
  const setup = (started: number, left: number) => ({ setup: { started, left, because: { accessibility: 6, login: 1, back: 3 } } });
  assert.deepEqual([levels(setup(9, 9)), levels(setup(10, 3)), levels(setup(10, 4)), levels(setup(18, 11))], [[], [], ['setup watch'], ['setup fix']]);
  assert.equal(findProblems({ ...calm, ...setup(18, 11) })[0].title, '61% of new people leave before they finish setup');
  assert.equal(findProblems({ ...calm, ...setup(18, 11) })[0].see, '11 of 18 people in the last 7 days. 6 never turned on accessibility, 3 went back out, 1 got stuck at login.');
  const speed = (p95: number) => ({ speed: { ...calm.speed, people: 20, p95, p50: 1500 } });
  assert.deepEqual([levels(speed(3000)), levels(speed(3100)), levels(speed(6100))], [[], ['slow watch'], ['slow fix']]);
  const login = (failed: number) => ({ login: { people: 50, tries: 100, failed } });
  assert.deepEqual([levels(login(10)), levels(login(11)), levels(login(16))], [[], ['login watch'], ['login fix']]);
  const brand = (on: number) => ({ phones: [{ maker: 'Samsung', reached: 50, on: 45 }, { maker: 'Xiaomi', reached: 50, on }] });
  assert.deepEqual([levels(brand(38)), levels(brand(37)), levels(brand(29))], [[], ['brand:Xiaomi watch'], ['brand:Xiaomi fix']]);
  assert.deepEqual([levels({ silentMin: 16 }), levels({ silentMin: 31 }), levels({ silentMin: 31, daytime: false }), levels({ silentMin: 31, activeWeek: 5 })], [['silent watch'], ['silent fix'], [], []]);
  assert.deepEqual(levels({ feedError: true }), ['feed fix']);
});

test('problems: worst first, good news last, and the words carry the numbers', () => {
  const p = findProblems({ ...calm, taps: { when: 'today', people: 60, taps: 245, failed: 22, topReason: 'Took too long', before: 5 }, speed: { ...calm.speed, people: 40, p95: 3500, p50: 1600 }, use: { people: 30, used: 100, first: 70 } });
  assert.deepEqual(p.map((x) => x.level), ['fix', 'watch', 'good']);
  assert.equal(p[0].title, '9% of bubble taps failed today, up from 5% yesterday');
  assert.equal(p[0].see, '22 of 245 taps got no reply. The most common reason: “Took too long”.');
});

test('Source filter: only one source, or everyone but it; the two always add up to all', () => {
  const pick = (source: string) => computeBoard(load(), { audience: 'external', version: 'all', source, platform: 'android' }, NOW);
  const all = pick('all');
  const only = pick('Creator: link a');
  const without = pick('-Creator: link a');
  assert.deepEqual(all, board()); // no filter changes nothing
  assert.deepEqual(only.users.map((u) => u.name), ['Asha']);
  assert.ok(!without.users.some((u) => u.name === 'Asha'));
  assert.deepEqual([only.onboarding.all.started, without.onboarding.all.started], [1, 4]);
  const sums: ((b: typeof all) => number)[] = [(b) => b.usersTotal, (b) => b.neverSignedIn, (b) => b.onboarding.all.started, (b) => b.onboarding.all.finished, (b) => b.overlay.all.taps, (b) => b.inapp.all.messages, (b) => b.retention.active.month, (b) => b.today.overview.month.installs.now];
  for (const f of sums) assert.equal(f(only) + f(without), f(all));
  // Every source stays in the list to pick from.
  assert.deepEqual(only.sourceNames, [{ label: 'Not known', n: 4 }, { label: 'Creator: link a', n: 1 }]);
  assert.deepEqual(without.sourceNames, only.sourceNames);
  assert.equal(pick('No such source').usersTotal, 0);
});

test('people from the first ads are counted nowhere, and the page says how many', () => {
  const at = (d: number, hm: string) => new Date(`2026-12-${d}T${hm}:00+05:30`).toISOString();
  const AD = id(7), LATER = id(8), BEFORE = id(9);
  const now = Date.parse('2027-01-03T12:00:00+05:30');
  const people = [[AD, 'Ad', at(28, '16:05')], [LATER, 'Later', '2027-01-02T10:00:00.000Z'], [BEFORE, 'Before', at(27, '09:00')]];
  const data = load(START, (phone) => {
    const open = (key: string, when: string, d: Record<string, unknown>, user: string | null = null) => {
      const p = phone(key, 'vivo', { device_model: key });
      p(when, 'first_open'); p(when, 'install_source_received', {}, d); p(when, 'screen_viewed', { screen: 'IntroVideo' });
      if (user) { const t2 = new Date(Date.parse(when) + 300_000).toISOString(); p(t2, 'login_completed', {}, {}, user); p(t2, 'overlay_opened', {}, { app: 'com.whatsapp', panel: key }, user); }
    };
    open('ad1', at(28, '16:00'), {}); open('ad2', at(31, '19:00'), {}); open('ad3', at(28, '16:00'), {}, AD);
    open('play', at(28, '16:00'), { install_source: 'google-play' }); // the same days, from the store
    open('named', at(29, '16:00'), { install_campaign: 'new_year' }); // an ad with a name
    open('early', at(28, '14:59'), {}); open('late', '2027-01-02T09:55:00.000Z', {}, LATER); // no name, other days
    phone('old', 'oppo')(at(27, '09:00'), 'app_open', {}, {}, BEFORE); // had an account before the ad
    open('known', at(29, '10:00'), {}, BEFORE);
  }, people);
  // The live feed sorts people by the same rule.
  assert.deepEqual(['anon_ad1', 'anon_play', AD, LATER, BEFORE].map(classOf), ['excluded', 'real', 'excluded', 'real', 'real']);
  const b = computeBoard(data, { audience: 'external', version: 'all', platform: 'android' }, now);
  const base = computeBoard(load(), { audience: 'external', version: 'all', platform: 'android' }, now);
  assert.equal(b.counting.ads, 3);
  assert.deepEqual([b.counting.people - base.counting.people, b.platforms.android - base.platforms.android], [5, 5]);
  const c = b.counting;
  assert.equal(c.opened, c.robots + c.ours + c.gone + c.ads + c.again + c.new - c.noOpen);
  assert.ok(!b.users.some((u) => u.name === 'Ad') && b.users.some((u) => u.name === 'Later') && b.users.some((u) => u.name === 'Before'));
  assert.equal(b.onboarding.all.started - base.onboarding.all.started, b.today.overview.month.installs.now - base.today.overview.month.installs.now);
  // Team phones and the iPhone pages never see it.
  assert.equal(computeBoard(data, { audience: 'external', version: 'all', platform: 'ios' }, now).counting.ads, 0);
});

test('an old app that changes its id during setup is one person, only when it is clear who', () => {
  const OLD_APP = { appVersion: '1.2.2' };
  const half = (phone: Phone, key: string, os: string) => phone(key, 'x', { device_maker: undefined, os_version: os });
  const first = (phone: Phone, key: string, at: string, os = '30') => { const p = half(phone, key, os); p(day2(at), 'first_open', OLD_APP); p(day2(at), 'onboarding_step', { ...OLD_APP, screen: 'IntroVideo' }); p(day2(at), 'onboarding_step', { ...OLD_APP, screen: 'Welcome' }); };
  const A = id(7), B = id(8);
  const second = (phone: Phone, key: string, at: string, user: string, os = '30') => {
    const p = half(phone, key, os);
    p(day2(at), 'onboarding_step', { ...OLD_APP, screen: 'StartJourney' }, {}, user);
    // After sign-in: no install id, only the account.
    p(day2(at), 'signup_completed', { ...OLD_APP, screen: 'StartJourney' }, { install_id: undefined }, user);
    p(new Date(Date.parse(day2(at)) + 60_000).toISOString(), 'onboarding_step', { ...OLD_APP, screen: 'PhotoUpload' }, { install_id: undefined }, user);
  };
  const people = [[A, 'Two halves', day2('07:01')], [B, 'Other', day2('07:02')]];
  const at = (more: (p: Phone) => void, members = people.slice(0, 1)) => computeBoard(load(START, more, members), { audience: 'external', version: 'all', platform: 'android' }, NOW);
  const base = at(() => {}, []);
  const plus = (b: typeof base) => [b.onboarding.all.started - base.onboarding.all.started, b.counting.new - base.counting.new, b.counting.noOpen - base.counting.noOpen];
  const one = at((p) => { first(p, 'h1', '07:00'); second(p, 'h2', '07:01', A); });
  assert.deepEqual(plus(one), [1, 1, 0]);
  assert.deepEqual(one.onboarding.all.dropped.filter((d) => d.version === '1.2.2').map((d) => [d.name, d.screen]), [['Two halves', 'PhotoUpload']]);
  const c = one.counting;
  assert.equal(c.opened - c.robots - c.ours - c.gone - c.ads - c.again + c.noOpen, c.new);
  // The second half may say "first open" again: still one person.
  const twice = at((p) => { first(p, 'h1', '07:00'); half(p, 'h2', '30')(day2('07:01'), 'first_open', OLD_APP); second(p, 'h2', '07:01', A); });
  assert.deepEqual([plus(twice), twice.counting.opened, twice.counting.again], [[1, 1, 0], one.counting.opened, one.counting.again]);
  // Too late, another Android, or a phone that names its model: two people, as before.
  assert.equal(plus(at((p) => { first(p, 'h1', '07:00'); second(p, 'h2', '07:06', A); }))[1], 2);
  assert.equal(plus(at((p) => { first(p, 'h1', '07:00'); second(p, 'h2', '07:01', A, '31'); }))[1], 2);
  assert.equal(plus(at((p) => { first(p, 'h1', '07:00'); p('h2', 'vivo', { device_model: 'V9', os_version: '30' })(day2('07:01'), 'first_open', OLD_APP, {}, A); }))[1], 2);
  // Two people who could both be the other half: nothing is guessed.
  assert.equal(plus(at((p) => { first(p, 'h1', '07:00'); first(p, 'h3', '07:00'); second(p, 'h2', '07:01', A); }))[1], 3);
  assert.equal(plus(at((p) => { first(p, 'h1', '07:00'); second(p, 'h2', '07:01', A); second(p, 'h4', '07:02', B); }, people))[1], 3);
});
