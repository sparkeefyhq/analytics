import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeBoard, computePerson } from '../server/board';
import { applyCountFrom } from '../server/count-from';
import { assemble, withLedger } from '../server/dataset';
import { rate, rowsOf } from '../src/returns';
import { stepsOf } from '../src/steps';
import { applyPage, ledgerView, resetLedger } from '../server/ledger';

/**
 * Real phones are messy: events arrive late, twice, out of order, in small pages, or never. Here people whose every
 * tap is known in advance send exactly the rows app 1.3.7 and the backend send (copied from a live phone test on
 * 24 Dec 2026), and the board must still say what really happened.
 */
const START = Date.parse('2026-12-27T00:00:00+05:30');
const NOW = START + 40 * 3_600_000;
const iso = (at: number) => new Date(at).toISOString();
const uid = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
type Rec = Record<string, unknown>;
const OC = ['id', 'user', 'at', 'recorded', 'action', 'app', 'tc', 'status', 'latency', 'panel', 'drafts', 'used', 'firstTry', 'taps', 'failReason'];
const FC = ['id', 'distinct', 'user', 'event', 'at', 'recorded', 'tc', 'screen', 'permission', 'granted', 'appVersion', 'outcome', 'details'];
interface Sent { kind: 'overlay' | 'funnel'; row: Rec }

const dice = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
};
const shuffle = <T>(xs: T[], r: () => number) => {
  for (let i = xs.length - 1; i > 0; i -= 1) { const j = Math.floor(r() * (i + 1)); [xs[i], xs[j]] = [xs[j], xs[i]]; }
  return xs;
};

type Truth = { taps: number; reply: number; failed: number; noAnswer: number; closed: number; used: number; inserted: number; copied: number; chats: number; installs: number };
const zero = (): Truth => ({ taps: 0, reply: 0, failed: 0, noAnswer: 0, closed: 0, used: 0, inserted: 0, copied: 0, chats: 0, installs: 0 });
const ENDS = ['used', 'unused', 'closedEarly', 'offline', 'offlineThenUsed', 'limit', 'needsTarget', 'server', 'rewritten', 'copiedInstead'] as const;

/** People, team phones, Google's phones and taps from before the start, all mixed. Only the people after the start count. */
function world(seed: number) {
  const r = dice(seed);
  const sent: Sent[] = [];
  const total = zero();
  const each = new Map<string, Truth>();
  const members: { id: string; name: string; firstOpen: string }[] = [];
  let n = 0;
  const people = 6 + Math.floor(r() * 10);
  for (let p = 1; p <= people; p += 1) {
    const kind = p === 1 ? 'team' : p === 2 ? 'robot' : p === 3 ? 'old' : 'person';
    const user = uid(p);
    const counts = kind === 'person' || kind === 'old';
    const me = zero();
    each.set(user, me);
    const add = (k: keyof Truth) => { me[k] += 1; if (counts) total[k] += 1; };
    const from = START + r() * 20 * 3_600_000;
    members.push({ id: user, name: `P${p}`, firstOpen: iso(kind === 'old' ? START - 9 * 86_400_000 : from + 60_000) });
    const phones = r() < 0.2 ? 2 : 1;
    for (let k = 0; k < phones; k += 1) {
      const install = `install-${p}-${k}`;
      const details = { install_id: install, device_maker: 'x', device_model: kind === 'robot' ? 'OnePlus8Pro' : `M${p}${k}`, os_version: '14' };
      const tc = kind === 'team' ? 'internal' : 'external';
      const phone = (at: number, event: string, d: Rec = {}, signed = true) =>
        sent.push({ kind: 'funnel', row: { id: `f${++n}`, distinct: signed ? user : `anon-${install}`, user: signed ? user : null, event, at: iso(at), recorded: iso(at), tc, appVersion: '1.3.7', details: { ...details, ...d } } });
      const server = (at: number, action: string, d: Rec = {}) =>
        sent.push({ kind: 'overlay', row: { id: `o${++n}`, user, at: iso(at), recorded: iso(at), action, app: 'com.whatsapp', tc, ...d } });
      const opens = kind === 'old' ? START - 9 * 86_400_000 : from;
      phone(opens, 'first_open', {}, false);
      // One person is one install: a second phone or a reinstall is not a new one.
      if (kind === 'person' && k === 0) add('installs');
      phone(opens + 60_000, 'login_completed');
      // Google's phones walk through the whole app: the quietest one so far sent 48 rows.
      if (kind === 'robot') for (let i = 0; i < 40; i += 1) phone(opens + 61_000 + i * 500, 'app_open');

      let at = from + 120_000;
      const tap = (counted: boolean) => {
        const end = ENDS[Math.floor(r() * ENDS.length)];
        const panel = `panel-${++n}`;
        const base = { app: 'com.whatsapp', panel };
        const note = (t: number, shown: number, used: boolean) => server(t, 'session', { panel, drafts: shown, used, firstTry: used ? end !== 'rewritten' : null, taps: 2 });
        const got = (k: keyof Truth) => { if (counted) add(k); };
        phone(at, 'overlay_opened', base);
        got('taps');
        if (end === 'used') { server(at + 2_000, 'draft', { panel, status: 'ok', latency: 1_500 }); server(at + 6_000, 'inserted', { panel }); note(at + 6_100, 1, true); got('reply'); got('used'); got('inserted'); }
        if (end === 'unused') { server(at + 2_000, 'draft', { panel, status: 'ok', latency: 1_500 }); note(at + 12_000, 1, false); got('reply'); }
        // The reply was ready only after the bubble was gone: nobody saw it.
        if (end === 'closedEarly') { server(at + 900, 'closed', { panel }); note(at + 901, 0, false); server(at + 1_800, 'draft', { panel, status: 'ok', latency: 1_500 }); got('closed'); }
        if (end === 'offline') { phone(at + 100, 'overlay_reply_failed', { ...base, reason: 'offline', wait_ms: 100 }); note(at + 9_000, 0, false); got('failed'); }
        if (end === 'offlineThenUsed') { phone(at + 100, 'overlay_reply_failed', { ...base, reason: 'offline', wait_ms: 100 }); server(at + 30_000, 'draft', { panel, status: 'ok', latency: 1_500 }); server(at + 33_000, 'inserted', { panel }); note(at + 33_100, 1, true); got('reply'); got('used'); got('inserted'); }
        if (end === 'limit') { server(at + 300, 'draft', { panel, status: 'limit_reached' }); phone(at + 400, 'limit_reached', { surface: 'overlay' }); /* the app does not say which tap */ note(at + 5_000, 0, false); got('failed'); }
        if (end === 'needsTarget') { server(at + 700, 'draft', { panel, status: 'needs_target' }); note(at + 5_000, 0, false); got('noAnswer'); }
        if (end === 'server') { server(at + 2_500, 'draft', { panel, status: 'failed' }); phone(at + 2_600, 'overlay_reply_failed', { ...base, reason: 'sleeping', wait_ms: 2_500 }); note(at + 7_000, 0, false); got('failed'); }
        if (end === 'rewritten') { server(at + 2_000, 'draft', { panel, status: 'ok', latency: 1_500 }); server(at + 8_000, 'refine', { panel, status: 'ok', latency: 1_200 }); server(at + 11_000, 'inserted', { panel }); note(at + 11_100, 2, true); got('reply'); got('used'); got('inserted'); }
        if (end === 'copiedInstead') { server(at + 2_000, 'draft', { panel, status: 'ok', latency: 1_500 }); phone(at + 5_000, 'overlay_insert_failed', { ...base, reason: 'no_field' }); server(at + 5_100, 'copied', { panel }); note(at + 5_200, 1, true); got('reply'); got('used'); got('copied'); }
        at += 35_000 + r() * 40 * 60_000;
      };
      const taps = Math.floor(r() * 14);
      for (let i = 0; i < taps; i += 1) tap(true);
      const chats = Math.floor(r() * 6);
      for (let i = 0; i < chats; i += 1) {
        sent.push({ kind: 'funnel', row: { id: `f${++n}`, distinct: user, user, event: 'chat_turn', at: iso(at), recorded: iso(at), tc, outcome: 'answered', details: null } });
        add('chats');
        at += 20_000;
      }
      if (kind === 'old') { at = START - 3 * 86_400_000; tap(false); tap(false); } // before the start: never counted
    }
  }
  return { sent, total, each, members, r };
}

/** Delivers rows in random pages, some of them again, and reads the board from them. */
function deliver(w: ReturnType<typeof world>, rows: Sent[]) {
  const queue = shuffle([...rows, ...rows.filter(() => w.r() < 0.25)], w.r);
  resetLedger();
  while (queue.length) {
    const page = queue.splice(0, 1 + Math.floor(w.r() * 60));
    const cells = (kind: Sent['kind'], cols: string[]) => page.filter((s) => s.kind === kind).map((s) => cols.map((c) => s.row[c] ?? null));
    applyPage({ until: iso(NOW), more: queue.length > 0, columns: { overlay: OC, funnel: FC, links: ['distinct', 'user', 'recorded'] }, overlay: cells('overlay', OC), funnel: cells('funnel', FC), links: [] });
  }
  const v = ledgerView();
  const cfg = { posthogHost: '', posthogProjectId: '', posthogApiKey: '', posthogProjectApiKey: '', posthogIngestHost: '', backendUrl: '', backendAdminKey: '', teamIds: new Set([uid(1)]), excludedIds: new Set<string>(), dataStart: '2026-09-11', countFrom: iso(START), iphoneFrom: null } as unknown as Parameters<typeof assemble>[0];
  const sources = { posthogAt: null, backendAt: iso(NOW), error: null, ledgerFrom: v.funnelFrom, newestAt: iso(NOW) } as unknown as Parameters<typeof assemble>[4];
  const data = applyCountFrom(assemble(cfg, '2026-09-11', { members: w.members, facts: [], overlay: [] } as unknown as Parameters<typeof assemble>[2], withLedger({ overlay: [], sessions: [], activity: [], steps: [] }, v), sources), iso(START));
  const b = computeBoard(data, { audience: 'external', version: 'all', platform: 'all' }, NOW);
  const o = b.overlay.all;
  const seen: Truth = { taps: o.taps, reply: o.replies, failed: o.failed, noAnswer: o.noAnswer, closed: o.closed, used: o.used, inserted: o.inserted, copied: o.copied, chats: b.inapp.all.messages, installs: b.today.path.find((s) => s.key === 'installed')!.n };
  return { data, board: b, seen };
}

const WORLDS = Number(process.env.CHAOS ?? 60);
const FIRST = Number(process.env.CHAOS_FROM ?? 1);

test(`late, doubled and shuffled events never change a number (${WORLDS} made-up launches)`, () => {
  for (let seed = FIRST; seed < FIRST + WORLDS; seed += 1) {
    const w = world(seed);
    const { seen, data, board } = deliver(w, w.sent);
    assert.deepEqual(seen, w.total, `launch ${seed}`);
    for (const [user, mine] of w.each) {
      const u = board.users.find((x) => x.id === user);
      if (user === uid(1) || user === uid(2)) { assert.equal(u, undefined, `launch ${seed}: a phone that is not a person is listed`); continue; }
      assert.deepEqual([u?.times ?? 0, u?.used ?? 0], [mine.taps, mine.used], `launch ${seed}, ${user}`);
    }
    assert.ok(computePerson(data, uid(4), NOW), `launch ${seed}`);
    for (const o of Object.values(board.today.overview)) assert.ok(o.sent.now + o.ownWords <= o.used.now, `launch ${seed}: more sent than put in a chat`);
    // Everyone who started setup has finished, stopped at one screen, or is still busy.
    for (const o of [board.onboarding.all, board.onboarding.day]) {
      const steps = stepsOf(o);
      steps.reduce((before, x) => { assert.ok(x.left <= before, `launch ${seed}: still in setup went up at ${x.screen}`); return x.left; }, o.started);
      assert.equal(o.started - (steps[steps.length - 1]?.lost ?? 0), o.finished + o.stillGoing, `launch ${seed}: setup adds up`);
      for (const s of o.screens) assert.equal(o.dropped.filter((p) => p.screen === s.screen).length, s.stopped, `launch ${seed}: the list of people who left at ${s.screen}`);
    }
    // How much each person uses it, from what was made up. A made-up launch is shorter than a week.
    const people = [...w.each].filter(([user, mine]) => user !== uid(1) && user !== uid(2) && mine.taps > 0).map(([, mine]) => mine);
    const taps = people.map((p) => p.taps).sort((a, b) => a - b);
    const all = taps.reduce((a, b) => a + b, 0);
const e = board.today.overview.week.each;
    assert.deepEqual([e.people, e.times, e.top, e.usedBy], [taps.length, taps.length ? all / taps.length : null, taps[taps.length - 1] ?? 0, people.filter((p) => p.used > 0).length], `launch ${seed}: use per person`);
    assert.ok(taps.length === 0 || Math.abs(e.usedPerDay! * e.people * e.days! - people.reduce((a, p) => a + p.used, 0)) < 1e-6, `launch ${seed}: replies used a day`);

    // Retention, worked out here from what was sent: who used Keefie on which India day.
    const istDay = (at: unknown) => Math.floor((Date.parse(String(at)) + 5.5 * 3_600_000) / 86_400_000);
    const days = new Map<string, Set<number>>();
    for (const { kind, row } of w.sent) {
      if (Date.parse(String(row.at)) < START || !(kind === 'overlay' || row.event === 'chat_turn' || row.event === 'overlay_opened')) continue;
      const user = String(row.user);
      (days.get(user) ?? days.set(user, new Set()).get(user)!).add(istDay(row.at));
    }
    const real = w.members.filter((m) => m.id !== uid(1) && m.id !== uid(2));
    const today = istDay(iso(NOW));
    const on = (day: number) => real.filter((m) => days.get(m.id)?.has(day)).length;
    assert.equal(board.retention.active.today, on(today), `launch ${seed}: active today`);
    assert.equal(board.retention.active.week, real.filter((m) => days.get(m.id)?.size).length, `launch ${seed}: active this week`);
    const joined = new Map<number, string[]>();
    for (const m of real) if (m.id !== uid(3)) (joined.get(istDay(m.firstOpen)) ?? joined.set(istDay(m.firstOpen), []).get(istDay(m.firstOpen))!).push(m.id);
    assert.deepEqual(
      board.retention.joined.map((c) => [c.people, c.app[0]]),
      [...joined].sort((a, b) => a[0] - b[0]).map(([day, ids]) => [ids.length, day + 1 > today ? null : ids.filter((i) => days.get(i)?.has(day + 1)).length]),
      `launch ${seed}: came back the next day`,
    );
  }
});

test(`lost events only ever make the numbers too low, by no more than what was lost (${WORLDS} made-up launches)`, () => {
  for (let seed = FIRST; seed < FIRST + WORLDS; seed += 1) {
    const w = world(seed);
    const kept = w.sent.filter(() => w.r() > 0.05);
    const lost = w.sent.length - kept.length;
    const { seen } = deliver(w, kept);
    const installs = new Map<unknown, boolean>();
    for (const { kind, row } of kept) if (kind === 'funnel' && row.details) { const i = (row.details as Rec).install_id; installs.set(i, !!installs.get(i) || row.user !== null); }
    const nameless = [...installs.values()].filter((signed) => !signed).length;
    for (const k of ['taps', 'used', 'chats', 'installs'] as const) {
      // A phone whose every signed-in event was lost cannot be joined to its account, so it can count beside it.
      const most = w.total[k] + (k === 'installs' ? nameless : 0);
      assert.ok(seen[k] <= most, `launch ${seed}: ${k} ${seen[k]} is more than the real ${most}`);
      assert.ok(seen[k] >= w.total[k] - lost, `launch ${seed}: ${k} fell by more than was lost`);
    }
    assert.equal(seen.taps, seen.reply + seen.failed + seen.noAnswer + seen.closed, `launch ${seed}`);
  }
});

/**
 * Ten weeks after launch: people join on random days and come back on random days, late at night and just after
 * midnight too, on the app only or on the bubble. Day 1 to day 30 are worked out here from what was made up, one person
 * at a time, and must be what the Retention page shows for every filter.
 */
test(`day 1, day 7 and day 30 are right for every filter (${WORLDS} made-up launches)`, () => {
  const DAY = 86_400_000;
  for (let seed = FIRST; seed < FIRST + WORLDS; seed += 1) {
    const r = dice(seed + 900_000);
    const length = 1 + Math.floor(r() * 70);
    const now = START + length * DAY + r() * (DAY - 60_000);
    const today = Math.floor((now + 5.5 * 3_600_000) / DAY);
    const first = Math.floor((START + 5.5 * 3_600_000) / DAY);
    const sent: Sent[] = [];
    const members: { id: string; name: string; firstOpen: string }[] = [];
    const taps: { user: string; at: number; used: boolean }[] = [];
    const lives: { join: number; app: Set<number>; bubble: Set<number> }[] = [];
    let n = 0;
    const people = 5 + Math.floor(r() * 25);
    for (let p = 1; p <= people; p += 1) {
      const user = uid(p);
      const join = first + Math.floor(r() * (length + 1));
      // The very first or last minute of an India day is where a wrong time zone would show.
      const clock = (day: number) => { const x = r(); return day * DAY - 5.5 * 3_600_000 + (x < 0.2 ? 1_000 : x < 0.4 ? DAY - 1_000 : r() * (DAY - 2_000)); };
      const joinedAt = Math.min(clock(join), now - 1_000);
      const team = p === 1;
      members.push({ id: user, name: `P${p}`, firstOpen: iso(joinedAt) });
      const life = { join, app: new Set<number>(), bubble: new Set<number>() };
      if (!team) lives.push(life);
      for (let day = join + 1; day <= today; day += 1) {
        if (r() > 0.35) continue;
        const at = clock(day);
        if (at > now) continue;
        const base = { user, at: iso(at), recorded: iso(at), tc: 'external', app: 'com.whatsapp' };
        if (r() < 0.5) {
          const tap = (when: number) => {
            const row = { ...base, at: iso(when), recorded: iso(when), panel: `p${++n}` };
            const used = r() < 0.4;
            sent.push({ kind: 'overlay', row: { ...row, id: `o${n}`, action: 'draft', status: 'ok', latency: 1_200 } });
            if (used) sent.push({ kind: 'overlay', row: { ...row, id: `u${n}`, action: 'copied' } });
            if (!team) taps.push({ user, at: when, used });
          };
          tap(at);
          for (let more = Math.floor(r() * 4); more > 0; more -= 1) { const when = clock(day); if (when <= now) tap(when); }
          life.bubble.add(day);
        } else sent.push({ kind: 'funnel', row: { ...base, id: `f${++n}`, distinct: user, event: 'app_open', appVersion: '1.3.7', details: { install_id: `i${p}` } } });
        life.app.add(day);
      }
    }
    resetLedger();
    const cells = (kind: Sent['kind'], cols: string[]) => shuffle(sent.filter((s) => s.kind === kind), r).map((s) => cols.map((c) => s.row[c] ?? null));
    applyPage({ until: iso(now), more: false, columns: { overlay: OC, funnel: FC, links: ['distinct', 'user', 'recorded'] }, overlay: cells('overlay', OC), funnel: cells('funnel', FC), links: [] });
    const v = ledgerView();
    const cfg = { posthogHost: '', posthogProjectId: '', posthogApiKey: '', posthogProjectApiKey: '', posthogIngestHost: '', backendUrl: '', backendAdminKey: '', teamIds: new Set([uid(1)]), excludedIds: new Set<string>(), dataStart: '2026-09-11', countFrom: iso(START), iphoneFrom: null } as unknown as Parameters<typeof assemble>[0];
    const sources = { posthogAt: null, backendAt: iso(now), error: null, ledgerFrom: v.funnelFrom, newestAt: iso(now) } as unknown as Parameters<typeof assemble>[4];
    const data = applyCountFrom(assemble(cfg, '2026-09-11', { members, facts: [], overlay: [] } as unknown as Parameters<typeof assemble>[2], withLedger({ overlay: [], sessions: [], activity: [], steps: [] }, v), sources), iso(START));
    const whole = computeBoard(data, { audience: 'external', version: 'all', platform: 'all' }, now);
    const { joined, today: shownToday } = whole.retention;

    // The four buttons on Today, each from the made-up taps alone.
    const dayOf = (at: number) => Math.floor((at + 5.5 * 3_600_000) / DAY);
    for (const [period, from, to] of [['day', today, today], ['yesterday', today - 1, today - 1], ['week', today - 6, today], ['month', today - 29, today]] as const) {
      const mine = taps.filter((x) => dayOf(x.at) >= from && dayOf(x.at) <= to);
      const byUser = new Map<string, { n: number; days: Set<number> }>();
      for (const x of mine) { const p = byUser.get(x.user) ?? byUser.set(x.user, { n: 0, days: new Set() }).get(x.user)!; p.n += 1; p.days.add(dayOf(x.at)); }
      const each = [...byUser.values()];
      const personDays = each.reduce((a, p) => a + p.days.size, 0);
      const rates = each.map((p) => p.n / p.days.size).sort((a, b) => a - b);
      const o = whole.today.overview[period];
      const say = `launch ${seed}: ${period}`;
      const near = (a: number | null, b: number | null) => assert.ok(a === b || (a !== null && b !== null && Math.abs(a - b) < 1e-9), `${say}: ${a} is not ${b}`);
      assert.deepEqual([o.taps.now, o.used.now, o.each.people, o.each.usedBy, o.each.top], [mine.length, mine.filter((x) => x.used).length, each.length, new Set(mine.filter((x) => x.used).map((x) => x.user)).size, Math.max(0, ...each.map((p) => p.n))], say);
      near(o.each.perDay.now, personDays ? mine.length / personDays : null);
      near(o.each.middle, rates.length ? (rates[(rates.length - 1) >> 1] + rates[rates.length >> 1]) / 2 : null);
      near(o.each.times, each.length ? mine.length / each.length : null);
      near(o.each.days, each.length ? personDays / each.length : null);
      assert.deepEqual([o.chart.reduce((a, x) => a + x.taps, 0), o.chart.reduce((a, x) => a + x.installs, 0)], [o.taps.now, o.installs.now], `${say}: the bars add up`);
      assert.equal(o.installs.now, lives.filter((l) => l.join >= from && l.join <= to).length, `${say}: who joined`);
    }
    assert.equal(shownToday, today, `launch ${seed}`);
    for (const kind of ['app', 'bubble'] as const) {
      for (let k = 1; k <= 30; k += 1) {
        const due = lives.filter((l) => l.join + k < today);
        assert.deepEqual(rate(joined, today, kind, k), { n: due.filter((l) => l[kind].has(l.join + k)).length, d: due.length }, `launch ${seed}: ${kind} day ${k}`);
      }
      for (const by of ['day', 'week'] as const) {
        const rows = rowsOf(joined, today, kind, by, [1, 7, 30], String);
        assert.equal(rows.reduce((a, row) => a + row.people, 0), lives.length, `launch ${seed}: everyone is in one row`);
        for (const [i, k] of [1, 7, 30].entries()) {
          assert.equal(rows.reduce((a, row) => a + (row.cells[i].rate?.n ?? 0), 0), lives.filter((l) => l.join + k <= today && l[kind].has(l.join + k)).length, `launch ${seed}: ${by} table, day ${k}`);
        }
      }
    }
  }
});
