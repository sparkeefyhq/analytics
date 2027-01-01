/**
 * Every number on the six pages, computed from the filtered Dataset. Pure functions only (no I/O).
 *
 * One definition each, used everywhere: a new install (installs.ts), a bubble tap and how it ended
 * (visits.ts), a request's cost (metrics.ts). Days are India days (IST, UTC+5:30).
 */
import { buildInstalls, type Install } from './installs';
import { appLabel, buildRequests, istDay, quantile } from './metrics';
import { findProblems, MIN_PEOPLE, type Problem, type Signals } from './problems';
import { ADD_PERSON, checkpointOf, CHECKPOINTS, failName, notPutName, makerName, isSetupScreen, screenName, setupOrder, SOME_PEOPLE, setupRow, NO_LINK_NAME } from './screens';
import { withoutAds } from './ads';
import { withOneId } from './phones';
import { countingOf, peopleOn, type Counting } from './counting';
import { onPlatform } from './platform';
import type { Audience, Dataset, Platform, PlatformPick, Sources } from './types';
import { buildVisits, type Visit } from './visits';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const IST = 5.5 * HOUR;
/** Someone on a setup screen in the last half hour may still be going, so they have not "stopped". */
const STILL_GOING_MS = 30 * 60_000;
const t = (iso: string) => Date.parse(iso);
const dayStart = (day: number) => day * DAY - IST;
const pct = (n: number, d: number) => (d > 0 ? (n / d) * 100 : null);
const uniq = <T>(rows: T[], id: (r: T) => string) => new Set(rows.map(id)).size;
const avg = (n: number, d: number) => (d > 0 ? n / d : null);
export const dayLabel = (day: number) => new Date(dayStart(day) + IST).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export type RangeKey = 'all' | 'day';
export interface Bar { label: string; n: number }
export type Period = 'day' | 'yesterday' | 'week' | 'month';
/** `before` is null when counting had not started for all of the time it would be compared with. */
export interface Compared { now: number; before: number | null }
export interface NewPerson { key: string; id: string | null; name: string | null; phone: string | null; at: string; where: string; tone: 'good' | 'plain' | 'bad' }
/** Everything that happened in one period, for the Today page. */
export interface Each {
  people: number;
  /** Times a day, on the days someone used it: taps / (person, day) pairs. */
  perDay: { now: number | null; before: number | null };
  /** The same for the person in the middle, so one heavy user can't pull it up. */
  middle: number | null;
  usedPerDay: number | null;
  /** Over the whole period. */
  times: number | null;
  days: number | null;
  /** Taps of the busiest person. */
  top: number;
  /** People who used at least one reply. */
  usedBy: number;
}
export interface Overview {
  installs: Compared; accounts: Compared; setup: Compared; active: Compared; taps: Compared; used: Compared; /** Put in a chat and seen being sent. */ sent: Compared; /** Put in a chat, but their own words were sent. */ ownWords: number; chats: Compared; failed: Compared;
  /** Of the failed taps, how many were stopped by the usage limit: nothing broke. */
  limited: number;
  /** Usual wait for a reply. */
  p50: number | null;
  /** Everyone who installed in the period, and how far each one is by now. */
  path: { key: string; label: string; n: number }[];
  newPeople: NewPerson[];
  /** How much the people who tapped the bubble in the period use it. */
  each: Each;
  /** Hour by hour for one day, day by day for more. */
  chart: { label: string; installs: number; taps: number; failed: number }[];

}
/** One joining day: how many of them were active k days later. null = that day has not come yet. */
export interface Joined { label: string; day: number; people: number; app: (number | null)[]; bubble: (number | null)[] }
export type Stage = 'setup' | 'nobubble' | 'noreply' | 'once' | 'regular';

/** Someone who started setup and gave up: where, and why as far as the app recorded it. */
export interface Dropped {
  key: string; id: string | null; name: string | null; phone: string | null; version: string | null;
  /** When they were last seen. */
  at: string;
  /** The screen that stopped them. */
  screen: string; where: string;
  /** The screen they were on when they left, when they had gone back from there. */
  last: string | null;
  why: string; sure: boolean;
  /** How long they were on the screen that stopped them. null = not measured. */
  ms: number | null;
}
export interface OnboardingBoard {
  started: number;
  finished: number;
  stillGoing: number;
  usualMs: number | null;
  /** Installs of app versions before 1.3.6: they send screens without times. */
  older: number;
  screens: { screen: string; name: string; checkpoint: number | null; reached: number; stopped: number; ms: number | null; some: boolean }[];
  phones: { maker: string; reached: number; on: number }[];
  sources: { name: string; installs: number; finished: number }[];
  /** Everyone counted in `stopped`, newest first, up to DROPPED_MAX. */
  dropped: Dropped[];
  /** Of everyone who left: how many never got accessibility on, could not log in, or went back out. */
  because: { accessibility: number; login: number; back: number };
}
export interface OverlayBoard {
  taps: number;
  people: number;
  failed: number;
  noAnswer: number;
  closed: number;
  replies: number;
  /** Put in the chat box, or copied. Not the same as sent. */
  used: number;
  sent: number;
  ownWords: number;
  first: number;
  inserted: number;
  copied: number;
  touches: number | null;
  p50: number | null;
  p95: number | null;
  costPerReply: number | null;
  costTotal: number;
  why: Bar[];
  /** Replies the phone could not put in the chat box, and why. Keefie copied these instead. */
  notPut: number;
  whyNotPut: Bar[];
  apps: { app: string; people: number; taps: number; failed: number; replies: number; used: number }[];
}
export interface InappBoard {
  people: number;
  messages: number;
  answered: number;
  safety: number;
  failed: number;
  copied: number;
  limit: number;
  screens: Bar[];
}
export interface BoardUser {
  id: string;
  name: string | null;
  returning: boolean;
  stage: Stage;
  last: string;
  lastAt: string | null;
  /** The last 7 India days, oldest first: 0 not active, 1 in the app only, 2 used the bubble. */
  days: number[];
  joinedAt: string;
  /** Bubble use in the last 30 days. */
  times: number;
  usedDays: number;
  used: number;
  sent: number;
  app: string | null;
  lastTapAt: string | null;
}

export interface Board {
  generatedAt: string;
  servedAt: string;
  stale: boolean;
  sources: Sources;
  audience: Audience;
  /** Only Android, only iPhone, or both added up. */
  platform: PlatformPick;
  /** Real people on each, whichever one is picked now. */
  platforms: Record<Platform, number>;
  /** null = the iPhone app is not on the App Store yet. */
  iphoneFrom: string | null;
  /** How the number of people comes about: real people, all versions and sources. */
  counting: Counting;
  version: string;
  /** Install source: 'all', a source name for only that one, or '-' and the name for everyone but it. */
  source: string;
  /** Every source there is to pick, whichever one is picked now. */
  sourceNames: Bar[];
  versions: string[];
  mainVersion: string | null;
  countFrom: string | null;
  today: {
    path: { key: string; label: string; n: number }[];
    usedWeek: number;
    usedWeekNew: number;
    installs: { label: string; n: number }[];
    problems: Problem[];
    minPeople: number;
    overview: Record<Period, Overview>;
  };
  onboarding: Record<RangeKey, OnboardingBoard>;
  overlay: Record<RangeKey, OverlayBoard>;
  habit: {
    todayPerPerson: number | null;
    perDayUsed: number | null;
    perPerson: number | null;
    daysUsed: number | null;
    people: number;
    often: Bar[];
  };
  overlayDays: { label: string; taps: number; failed: number; people: number }[];
  speed: { label: string; p95: number | null; n: number }[];
  inapp: Record<RangeKey, InappBoard>;
  retention: {
    again: { n: number; d: number };
    active: { today: number; week: number; month: number };
    days: { label: string; n: number }[];
    /** India day number of today; a day k is over once joined day + k is before it. */
    today: number;
    /** Every joining day of the last 90, oldest first. */
    joined: Joined[];
  };
  /** The people seen last, at most USERS_MAX: the whole answer must stay under the host's 4.5 MB. */
  users: BoardUser[];
  /** Everyone, also when the list is cut. */
  usersTotal: number;
  stages: Record<Stage, number>;
  neverSignedIn: number;
}

/** Phone events that mean a person was in the app (the rest can fire in the background). */
const PRESENCE = new Set(['app_open', 'wingman_opened', 'response_completed', 'screen_viewed', 'onboarding_step', 'chat_reply_copied', 'overlay_opened', 'recommendation_card_clicked', 'calendar_event_created', 'reminder_created']);
export const USERS_MAX = 5_000;
const LOGIN_OK = new Set(['login_completed', 'signup_completed']);
/** Day 1 to day 30, for everyone who joined in the last 90 days. */
const RETURN_DAYS = 30;
const JOINED_DAYS = 90;

interface World {
  data: Dataset;
  now: number;
  today: number;
  ids: Set<string>;
  people: Dataset['people'];
  joinedAt: Map<string, string>;
  installs: Install[];
  sourceNames: Bar[];
  visits: Visit[];
  phone: NonNullable<Dataset['phone']>;
  /** user -> India day -> 1 in the app, 2 used the bubble. */
  active: Map<string, Map<number, 1 | 2>>;
}

const NO_SOURCE = 'Not known';
/** Is someone from this source counted? See Board.source. */
const fromSource = (pick: string, name: string) => pick === 'all' || (pick.startsWith('-') ? name !== pick.slice(1) : name === pick);

function world(data: Dataset, audience: Audience, version: string, now: number, source = 'all'): World {
  const versionOf = new Map(data.versions.map((v) => [v.id, v.version]));
  const team = audience === 'internal';
  const everyone = data.people.filter((p) => p.team === team && (version === 'all' || versionOf.get(p.id) === version));
  const all = new Set(everyone.map((p) => p.id));
  const anySource = buildInstalls(data).filter((i) => i.team === team && (i.user ? all.has(i.user) : version === 'all' || i.version === version));
  const sourceNames = tally(anySource.map((i) => i.source ?? NO_SOURCE));
  // Someone from before the start has no install here, so where they came from is not known.
  const sourceOf = new Map(anySource.filter((i) => i.user).map((i) => [i.user!, i.source ?? NO_SOURCE]));
  const people = everyone.filter((p) => fromSource(source, sourceOf.get(p.id) ?? NO_SOURCE));
  const ids = new Set(people.map((p) => p.id));
  const installs = anySource.filter((i) => fromSource(source, i.source ?? NO_SOURCE));
  const mine = { overlay: data.overlay.filter((r) => ids.has(r.id)), sessions: data.sessions.filter((r) => ids.has(r.id)), phone: (data.phone ?? []).filter((r) => r.id !== null && ids.has(r.id)) };

  const active: World['active'] = new Map();
  const mark = (id: string, day: number, level: 1 | 2) => {
    const days = active.get(id) ?? active.set(id, new Map()).get(id)!;
    if ((days.get(day) ?? 0) < level) days.set(day, level);
  };
  const exactHours = new Set<string>();
  const exact = (id: string, ts: string, level: 1 | 2) => {
    if (!ids.has(id)) return;
    mark(id, istDay(t(ts)), level);
    exactHours.add(`${id}|${Math.floor(t(ts) / HOUR)}`);
  };
  for (const r of mine.overlay) exact(r.id, r.ts, 2);
  for (const r of mine.sessions) exact(r.id, r.ts, 2);
  for (const r of data.overlayCalls) exact(r.id, r.at, 2);
  for (const r of data.chatReplies) exact(r.id, r.at, 1);
  for (const r of data.chatTurns ?? []) exact(r.id, r.at, 1);
  for (const r of mine.phone) if (PRESENCE.has(r.event)) exact(r.id!, r.ts, r.event === 'overlay_opened' ? 2 : 1);
  // Hour buckets are only needed where no exact row exists: the hour around India midnight belongs to two days.
  for (const r of data.activity) if (ids.has(r.id) && !exactHours.has(`${r.id}|${Math.floor(t(r.hour) / HOUR)}`)) mark(r.id, istDay(t(r.hour)), r.surface === 'overlay' ? 2 : 1);

  return { data, now, today: istDay(now), ids, people, joinedAt: new Map(people.map((p) => [p.id, p.signupAt])), installs, sourceNames, visits: buildVisits(mine), phone: mine.phone, active };
}

/**
 * The screen that stopped someone. Many people press back a few times before they leave, so the last screen they saw is
 * not it: it is the furthest one they got to, or accessibility when that is what they could not or would not do.
 */
const stoppedAt = (i: Install) => (i.left?.about === 'accessibility' ? 'Permissions' : i.left?.far ?? i.screens[i.screens.length - 1].screen);

function onboarding(w: World, from: number): OnboardingBoard {
  const list = w.installs.filter((i) => i.at >= from && i.screens.length > 0);
  const rows = new Map<string, { reached: number; stopped: number; ms: number[] }>();
  const row = (s: string) => rows.get(s) ?? rows.set(s, { reached: 0, stopped: 0, ms: [] }).get(s)!;
  // Same rule as Today: someone who uses the bubble is through setup, even if an older app never said it reached Home.
  const tapped = new Set(w.visits.map((v) => v.id));
  const names = new Map(w.people.map((p) => [p.id, p.name]));
  const done = (i: Install) => i.homeAt !== null || (i.user !== null && tapped.has(i.user));
  let stillGoing = 0;
  let finished = 0;
  const gone: Install[] = [];
  for (const i of list) {
    for (const s of new Set(i.screens.map((x) => setupRow(x.screen)))) if (s !== 'Home') row(s).reached += 1;
    for (const s of i.screens) if (s.screen !== 'Home' && s.ms > 0) row(setupRow(s.screen)).ms.push(s.ms);
    if (done(i)) {
      finished += 1;
      row('Home').reached += 1;
    } else if (w.now - i.lastAt < STILL_GOING_MS) stillGoing += 1;
    else {
      row(setupRow(stoppedAt(i))).stopped += 1;
      gone.push(i);
    }
  }
  const about = (x: string) => gone.filter((i) => i.left?.about === x).length;
  const phones = new Map<string, { reached: number; on: number }>();
  for (const i of list) {
    if (!i.maker || !i.screens.some((s) => s.screen === 'Permissions')) continue;
    const p = phones.get(i.maker) ?? phones.set(i.maker, { reached: 0, on: 0 }).get(i.maker)!;
    p.reached += 1;
    if (i.accessibility) p.on += 1;
  }
  const sources = new Map<string, { installs: number; finished: number }>();
  for (const i of w.installs) {
    if (i.at < from) continue;
    const name = i.source ?? NO_SOURCE;
    const s = sources.get(name) ?? sources.set(name, { installs: 0, finished: 0 }).get(name)!;
    s.installs += 1;
    if (done(i)) s.finished += 1;
  }
  return {
    started: list.length, finished, stillGoing,
    usualMs: quantile(list.filter((i) => i.homeAt !== null).map((i) => i.homeAt! - i.at), 0.5),
    older: list.filter((i) => !i.timed).length,
    screens: [...rows.entries()]
      .sort((a, b) => setupOrder(a[0]) - setupOrder(b[0]) || b[1].reached - a[1].reached)
      .map(([screen, r]) => ({ screen, name: screenName(screen), checkpoint: checkpointOf(screen), reached: r.reached, stopped: r.stopped, ms: quantile(r.ms, 0.5), some: SOME_PEOPLE.has(screen) })),
    phones: [...phones.entries()].map(([maker, p]) => ({ maker, ...p })).sort((a, b) => b.reached - a.reached),
    sources: [...sources.entries()].map(([name, s]) => ({ name, ...s })).sort((a, b) => b.installs - a.installs),
    because: { accessibility: about('accessibility'), login: about('login'), back: about('back') },
    dropped: gone.sort((a, b) => b.lastAt - a.lastAt).slice(0, DROPPED_MAX).map((i) => {
      const last = i.screens[i.screens.length - 1];
      const stop = stoppedAt(i);
      const ms = i.screens.find((s) => s.screen === stop)?.ms ?? 0;
      return {
        key: i.key, id: i.user, name: i.user ? names.get(i.user) ?? null : null, phone: phoneName(i.maker, i.model), version: i.version,
        at: new Date(i.lastAt).toISOString(), screen: setupRow(stop), where: screenName(stop),
        last: stop !== last.screen ? screenName(last.screen) : null,
        why: i.left?.why ?? 'Left the app here. No problem was recorded', sure: i.left?.sure ?? false, ms: ms > 0 ? ms : null,
      };
    }),
  };
}

const waits = (visits: Visit[]) => visits.map((v) => v.waitMs).filter((n): n is number => n !== null);
const tally = (values: string[]): Bar[] => {
  const m = new Map<string, number>();
  for (const v of values) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m.entries()].map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label));
};

function overlay(w: World, from: number, requests: ReturnType<typeof buildRequests>): OverlayBoard {
  const v = w.visits.filter((x) => x.start >= from);
  const count = (f: (x: Visit) => boolean) => v.filter(f).length;
  const touches = v.map((x) => x.touches).filter((n): n is number => n !== null);
  const paid = requests.filter((r) => r.at >= from && r.cost !== null);
  const total = paid.reduce((a, r) => a + r.cost!, 0);
  const apps = new Map<string, Visit[]>();
  for (const x of v) (apps.get(x.app) ?? apps.set(x.app, []).get(x.app)!).push(x);
  return {
    taps: v.length, people: uniq(v, (x) => x.id),
    failed: count((x) => x.result === 'failed'), noAnswer: count((x) => x.result === 'no_answer'), closed: count((x) => x.result === 'closed'), replies: count((x) => x.result === 'reply'),
    used: count((x) => x.used), sent: count((x) => x.sent === 'keefie'), ownWords: count((x) => x.sent === 'own'), first: count((x) => x.used && x.first), inserted: count((x) => x.inserted), copied: count((x) => x.copied && !x.inserted),
    touches: touches.length ? touches.reduce((a, b) => a + b, 0) / touches.length : null,
    p50: quantile(waits(v), 0.5), p95: quantile(waits(v), 0.95),
    costPerReply: avg(total, paid.filter((r) => r.ok).length), costTotal: total,
    why: tally(v.filter((x) => x.result === 'failed').map((x) => failName(x.reason ?? 'server'))),
    notPut: count((x) => x.notPut !== null),
    whyNotPut: tally(v.filter((x) => x.notPut !== null).map((x) => notPutName(x.notPut!))),
    apps: [...apps.entries()]
      .map(([app, l]) => ({ app: appLabel(app), people: uniq(l, (x) => x.id), taps: l.length, failed: l.filter((x) => x.result === 'failed').length, replies: l.filter((x) => x.result === 'reply').length, used: l.filter((x) => x.used).length }))
      .sort((a, b) => b.taps - a.taps),
  };
}

function inapp(w: World, from: number): InappBoard {
  const turns = (w.data.chatTurns ?? []).filter((r) => w.ids.has(r.id) && t(r.at) >= from);
  const phone = w.phone.filter((e) => t(e.ts) >= from);
  // Setup screens are Onboarding's; Home counts here because people come back to it.
  const homeAt = new Map<string, number>();
  for (const e of w.phone) if (e.event === 'screen_viewed' && e.screen === 'Home') homeAt.set(e.id!, Math.min(homeAt.get(e.id!) ?? Infinity, t(e.ts)));
  const seen = new Map<string, Set<string>>();
  for (const e of phone) {
    if (e.event !== 'screen_viewed' || !e.screen) continue;
    const adding = ADD_PERSON.has(e.screen) && t(e.ts) >= (homeAt.get(e.id!) ?? Infinity);
    if (!adding && isSetupScreen(e.screen) && e.screen !== 'Home') continue;
    const label = adding ? 'Add a person' : screenName(e.screen);
    (seen.get(label) ?? seen.set(label, new Set()).get(label)!).add(e.id!);
  }
  return {
    people: uniq(turns, (r) => r.id), messages: turns.length,
    answered: turns.filter((r) => r.outcome === 'answered').length, safety: turns.filter((r) => r.outcome === 'safety').length, failed: turns.filter((r) => r.outcome === 'failed').length,
    copied: phone.filter((e) => e.event === 'chat_reply_copied').length,
    limit: uniq(phone.filter((e) => e.event === 'limit_reached' && e.d.surface !== 'overlay'), (e) => e.id!),
    screens: [...seen.entries()].map(([label, who]) => ({ label, n: who.size })).sort((a, b) => b.n - a.n),
  };
}

const activeBetween = (w: World, first: number, last: number) => [...w.active.values()].filter((days) => [...days.keys()].some((d) => d >= first && d <= last)).length;

/** The first day worth drawing: `days` ago, but never before counting started. */
function firstDay(w: World, days: number): number {
  const start = w.data.countFrom ? istDay(t(w.data.countFrom)) : istDay(t(`${w.data.dataStart}T00:00:00+05:30`));
  return Math.max(w.today - days + 1, start);
}
const eachDay = <T>(from: number, to: number, f: (day: number) => T): T[] => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => f(from + i));

function retention(w: World, repeatUse: { n: number; d: number }): Board['retention'] {
  const joined = new Map<number, string[]>();
  for (const p of w.people) {
    if (p.returning) continue;
    const day = istDay(t(p.signupAt));
    (joined.get(day) ?? joined.set(day, []).get(day)!).push(p.id);
  }
  const cameBack = (ids: string[], day: number, level: 1 | 2 = 1) => ids.filter((id) => (w.active.get(id)?.get(day) ?? 0) >= level).length;
  const after = (ids: string[], day: number, level: 1 | 2) => Array.from({ length: RETURN_DAYS }, (_, k) => (day + k + 1 > w.today ? null : cameBack(ids, day + k + 1, level)));
  return {
    again: repeatUse,
    active: { today: activeBetween(w, w.today, w.today), week: activeBetween(w, w.today - 6, w.today), month: activeBetween(w, w.today - 29, w.today) },
    days: eachDay(firstDay(w, 14), w.today, (day) => ({ label: dayLabel(day), n: activeBetween(w, day, day) })),
    today: w.today,
    joined: [...joined.entries()].filter(([day]) => day > w.today - JOINED_DAYS).sort((a, b) => a[0] - b[0])
      .map(([day, ids]) => ({ label: dayLabel(day), day, people: ids.length, app: after(ids, day, 1), bubble: after(ids, day, 2) })),
  };
}

type Sets = { hasTapped: Set<string>; gotReply: Set<string>; hasUsed: Set<string>; useDays: Map<string, Set<number>> };

/** How far a group of installs got. Each step needs the one before it, so the bars only go down. */
function pathOf(p0: Install[], { hasTapped, gotReply, hasUsed, useDays }: Sets) {
  const p1 = p0.filter((i) => i.user !== null);
  const p2 = p1.filter((i) => i.homeAt !== null || hasTapped.has(i.user!));
  const p3 = p2.filter((i) => hasTapped.has(i.user!));
  const p4 = p3.filter((i) => gotReply.has(i.user!));
  const p5 = p4.filter((i) => hasUsed.has(i.user!));
  const p6 = p5.filter((i) => (useDays.get(i.user!)?.size ?? 0) > 1);
  return ([['installed', 'Installed', p0], ['signed', 'Signed in', p1], ['setup', 'Finished setup', p2], ['tapped', 'Tapped the bubble', p3], ['reply', 'Got a reply', p4], ['used', 'Put a reply in a chat', p5], ['again', 'Used it again another day', p6]] as [string, string, Install[]][])
    .map(([key, label, l]) => ({ key, label, n: l.length }));
}

const NEW_PEOPLE_MAX = 40;
const DROPPED_MAX = 500;
/** Some makers already put their name in the model: "Infinix X6873", not "Infinix Infinix X6873". */
const phoneName = (maker: string | null, model: string | null) =>
  maker && model?.toLowerCase().startsWith(`${maker.toLowerCase()} `) ? model : [maker, model].filter(Boolean).join(' ') || null;

/** How much each person uses the bubble, over the taps of one period. */
function eachOf(visits: Visit[], before: Visit[] | null): Each {
  const people = [...groupBy(visits, (v) => v.id).values()].map((mine) => ({ taps: mine.length, days: new Set(mine.map((v) => istDay(v.start))).size }));
  const days = people.reduce((a, p) => a + p.days, 0);
  const used = visits.filter((v) => v.used);
  return {
    people: people.length,
    perDay: { now: avg(visits.length, days), before: before && avg(before.length, uniq(before, (v) => `${v.id}|${istDay(v.start)}`)) },
    middle: quantile(people.map((p) => p.taps / p.days), 0.5), usedPerDay: avg(used.length, days),
    times: avg(visits.length, people.length), days: avg(days, people.length),
    top: people.reduce((a, p) => Math.max(a, p.taps), 0), usedBy: uniq(used, (v) => v.id),
  };
}

function overviews(w: World, sets: Sets, moments: { id: string; at: number }[]): Record<Period, Overview> {
  const day = dayStart(w.today);
  const started = w.data.countFrom ? t(w.data.countFrom) : -Infinity;
  const names = new Map(w.people.map((p) => [p.id, p.name]));
  const joins = w.people.filter((p) => !p.returning).map((p) => t(p.signupAt));
  const firstTap = new Map<string, number>();
  for (const v of w.visits) firstTap.set(v.id, Math.min(firstTap.get(v.id) ?? Infinity, v.start));
  // Finished setup at the first Home, or at the first bubble tap where an older app never said it reached Home.
  const finished = w.installs.filter((i) => i.user !== null).map((i) => i.homeAt ?? (i.user === null ? undefined : firstTap.get(i.user))).filter((at): at is number => at !== undefined);
  const chats = (w.data.chatTurns ?? []).filter((r) => w.ids.has(r.id)).map((r) => t(r.at));
  const where = (i: Install): Pick<NewPerson, 'where' | 'tone'> => {
    if (i.user && sets.hasUsed.has(i.user)) return { where: 'Put a reply in a chat', tone: 'good' };
    if (i.user && sets.gotReply.has(i.user)) return { where: 'Got a reply, didn’t use it yet', tone: 'plain' };
    if (i.user && sets.hasTapped.has(i.user)) return { where: 'Tapped the bubble, no reply yet', tone: 'plain' };
    if (i.homeAt !== null) return { where: 'Finished setup, hasn’t tapped the bubble', tone: 'plain' };
    const last = i.screens[i.screens.length - 1];
    if (!last) return { where: i.user ? 'Signed in' : 'Opened the app', tone: 'plain' };
    return w.now - i.lastAt < STILL_GOING_MS ? { where: `In setup now, at “${screenName(last.screen)}”`, tone: 'plain' } : { where: `Stopped at “${screenName(stoppedAt(i))}”`, tone: 'bad' };
  };
  /** One bar per hour of a day, or per day; nothing after now, nothing before counting started. */
  const chartOf = (from: number, to: number, step: number, visits: Visit[], fresh: Install[]) => {
    const first = step === DAY && Number.isFinite(started) ? Math.max(from, dayStart(istDay(started))) : from;
    const bars = Array.from({ length: Math.max(0, Math.ceil((to - first) / step)) }, (_, i) => ({
      label: step === DAY ? dayLabel(istDay(first + i * step)) : `${i}:00`, installs: 0, taps: 0, failed: 0,
    }));
    const bar = (at: number) => bars[Math.floor((at - first) / step)];
    for (const i of fresh) { const b = bar(i.at); if (b) b.installs += 1; }
    for (const v of visits) { const b = bar(v.start); if (b) { b.taps += 1; if (v.result === 'failed') b.failed += 1; } }
    return bars;
  };
  const one = (from: number, to: number, bFrom: number, bTo: number, step = DAY): Overview => {
    const known = bFrom >= started;
    const within = (at: number, a: number, b: number) => at >= a && at < b;
    const count = (times: number[]): Compared => ({ now: times.filter((at) => within(at, from, to)).length, before: known ? times.filter((at) => within(at, bFrom, bTo)).length : null });
    const who = (a: number, b: number) => uniq(moments.filter((m) => within(m.at, a, b)), (m) => m.id);
    const visits = w.visits.filter((v) => within(v.start, from, to));
    const fresh = w.installs.filter((i) => within(i.at, from, to));
    return {
      installs: count(w.installs.map((i) => i.at)), accounts: count(joins), setup: count(finished),
      active: { now: who(from, to), before: known ? who(bFrom, bTo) : null },
      taps: count(w.visits.map((v) => v.start)), used: count(w.visits.filter((v) => v.used).map((v) => v.start)),
      sent: count(w.visits.filter((v) => v.sent === 'keefie').map((v) => v.start)), ownWords: visits.filter((v) => v.sent === 'own').length,
      chats: count(chats), failed: count(w.visits.filter((v) => v.result === 'failed').map((v) => v.start)),
      limited: visits.filter((v) => v.result === 'failed' && v.reason === 'limit').length,
      p50: quantile(waits(visits), 0.5),
      path: pathOf(fresh, sets),
      each: eachOf(visits, known ? w.visits.filter((v) => within(v.start, bFrom, bTo)) : null),
      chart: chartOf(from, to, step, visits, fresh),
      newPeople: [...fresh].sort((a, b) => b.at - a.at).slice(0, NEW_PEOPLE_MAX).map((i) => ({
        key: i.key, id: i.user, name: i.user ? names.get(i.user) ?? null : null, phone: phoneName(i.maker, i.model), at: new Date(i.at).toISOString(), ...where(i),
      })),
    };
  };
  const end = w.now + 1;
  return {
    // "So far today" against yesterday up to the same time, so a morning never looks like a bad day.
    day: one(day, end, day - DAY, w.now - DAY, HOUR),
    yesterday: one(day - DAY, day, day - 2 * DAY, day - DAY, HOUR),
    week: one(day - 6 * DAY, end, day - 13 * DAY, w.now - 7 * DAY),
    month: one(day - 29 * DAY, end, day - 59 * DAY, w.now - 30 * DAY),
  };
}

const appName = (v: Visit) => (v.app ? ` in ${appLabel(v.app)}` : '');
const visitText = (v: Visit) =>
  v.used ? `${v.sent === 'keefie' ? 'Sent a reply' : 'Put a reply'}${appName(v) || ' in the chat'}${v.sent === 'own' ? ', then sent their own words' : ''}`
    : v.result === 'failed' ? `Reply failed${appName(v)}: ${failName(v.reason ?? 'server').toLowerCase()}`
      : v.result === 'reply' ? `Got a reply${appName(v)}, didn’t use it` : `Tapped the bubble${appName(v)}, no reply`;

export interface TimelineItem { at: string; text: string; tone: 'good' | 'bad' | 'plain'; times?: number }

const AWAY_MS = 5 * 60_000;

/** What one person did, oldest first. Only ever what happened, never what was written. */
function timeline(w: World, id: string, install: Install | undefined, visits: Visit[], phone: World['phone'], turns: NonNullable<Dataset['chatTurns']>): TimelineItem[] {
  const items: { at: number; text: string; tone: TimelineItem['tone'] }[] = [];
  const add = (at: number, text: string, tone: TimelineItem['tone'] = 'plain') => items.push({ at, text, tone });
  if (install) {
    add(install.at, install.source && install.source !== NO_LINK_NAME ? `Installed Keefie (${install.source})` : 'Installed Keefie');
    let checkpoint = 0;
    for (const s of [...install.screens].sort((a, b) => a.at - b.at)) {
      const c = checkpointOf(s.screen);
      if (!c || c <= checkpoint || c === 1 || c === 9) continue;
      checkpoint = c;
      add(s.at, `Reached “${CHECKPOINTS[c]}” in setup`);
    }
    if (install.homeAt !== null) add(install.homeAt, 'Finished setup', 'good');
  }
  const joinedAt = w.joinedAt.get(id);
  if (joinedAt) add(t(joinedAt), 'Made an account', 'good');
  let accessibility = false;
  // The app says "open" every time Home comes back on screen. It was opened only if nothing came from it for a while.
  let inAppAt = -Infinity;
  for (const e of [...phone].sort((x, y) => t(x.ts) - t(y.ts))) {
    const at = t(e.ts);
    const away = at - inAppAt > AWAY_MS;
    if (!e.event.startsWith('overlay_')) inAppAt = at;
    if ((e.event === 'accessibility_permission_granted' || (e.event === 'onboarding_permission' && e.granted && e.permission === 'accessibility')) && !accessibility) {
      accessibility = true;
      add(at, 'Turned on accessibility', 'good');
    } else if (e.event === 'accessibility_disabled') {
      accessibility = false;
      add(at, 'Accessibility was turned off', 'bad');
    } else if (e.event === 'login_completed') add(at, `Signed in${e.d.method === 'google' ? ' with Google' : e.d.method === 'phone' ? ' with a phone number' : ''}`);
    else if (e.event === 'auth_failed') add(at, 'A login didn’t work', 'bad');
    else if (e.event === 'chat_reply_copied') add(at, 'Copied an answer in the app', 'good');
    else if (e.event === 'limit_reached' && e.d.surface !== 'overlay') add(at, 'Hit the limit in the app', 'bad');
    else if (e.event === 'app_open' && away) add(at, 'Opened the app');
  }
  for (const v of visits) add(v.end, visitText(v) + (v.waitMs ? ` (answered in ${(v.waitMs / 1000).toFixed(1)}s)` : ''), v.used ? 'good' : v.result === 'failed' ? 'bad' : 'plain');
  for (const r of turns) add(t(r.at), r.outcome === 'failed' ? 'Sent Keefie a message, the answer failed' : 'Chatted with Keefie in the app', r.outcome === 'failed' ? 'bad' : 'plain');
  items.sort((a, b) => a.at - b.at);
  const out: TimelineItem[] = [];
  for (const i of items) {
    const prev = out[out.length - 1];
    if (prev && prev.text === i.text && i.at - t(prev.at) < DAY) {
      prev.times = (prev.times ?? 1) + 1;
      prev.at = new Date(i.at).toISOString();
    } else out.push({ at: new Date(i.at).toISOString(), text: i.text, tone: i.tone });
  }
  return out;
}

const groupBy = <T>(rows: T[], id: (r: T) => string) => {
  const m = new Map<string, T[]>();
  for (const r of rows) (m.get(id(r)) ?? m.set(id(r), []).get(id(r))!).push(r);
  return m;
};

function users(w: World): { list: BoardUser[]; useDays: Map<string, Set<number>> } {
  const visitsBy = groupBy(w.visits, (v) => v.id);
  const phoneBy = groupBy(w.phone, (e) => e.id!);
  const turnsBy = groupBy(w.data.chatTurns ?? [], (r) => r.id);
  const repliesBy = groupBy(w.data.chatReplies, (r) => r.id);
  const installBy = new Map(w.installs.filter((i) => i.user).map((i) => [i.user!, i]));
  const useDays = new Map<string, Set<number>>();
  const monthFrom = dayStart(w.today - 29);
  const list = w.people.map((p): BoardUser => {
    const visits = visitsBy.get(p.id) ?? [];
    const install = installBy.get(p.id);
    const used = visits.filter((v) => v.used);
    useDays.set(p.id, new Set(used.map((v) => istDay(v.start))));
    // Someone already chatting or using the bubble is through setup, even if an older app never said so.
    const done = p.returning || install?.homeAt != null || visits.length > 0 || turnsBy.has(p.id) || repliesBy.has(p.id);
    const stage: Stage = !done ? 'setup' : !visits.length ? 'nobubble' : !used.length ? 'noreply' : useDays.get(p.id)!.size > 1 ? 'regular' : 'once';
    const line = timeline(w, p.id, install, visits, phoneBy.get(p.id) ?? [], turnsBy.get(p.id) ?? []);
    const newest = line[line.length - 1];
    const stuckOn = stage === 'setup' ? install?.screens[install.screens.length - 1] : undefined;
    const month = visits.filter((v) => v.start >= monthFrom);
    const app = tally(month.map((v) => v.app).filter(Boolean))[0]?.label;
    const days = w.active.get(p.id);
    return {
      id: p.id, name: p.name, returning: Boolean(p.returning), stage,
      last: stuckOn ? `Stopped at “${screenName(stuckOn.screen)}”` : newest?.text ?? 'Nothing yet',
      lastAt: stuckOn && install ? new Date(install.lastAt).toISOString() : newest?.at ?? null,
      days: Array.from({ length: 7 }, (_, i) => days?.get(w.today - 6 + i) ?? 0),
      joinedAt: p.signupAt,
      times: month.length, usedDays: uniq(month, (v) => String(istDay(v.start))), used: month.filter((v) => v.used).length, sent: month.filter((v) => v.sent === 'keefie').length,
      app: app ? appLabel(app) : null, lastTapAt: visits.length ? new Date(visits[visits.length - 1].start).toISOString() : null,
    };
  });
  return { list: list.sort((a, b) => (b.lastAt ?? '').localeCompare(a.lastAt ?? '')), useDays };
}

function signals(w: World, week: OnboardingBoard): Signals {
  const day = dayStart(w.today);
  const weekFrom = w.now - 7 * DAY;
  const todayVisits = w.visits.filter((v) => v.start >= day);
  const enough = (v: Visit[]) => uniq(v, (x) => x.id) >= MIN_PEOPLE;
  const taps = enough(todayVisits) ? todayVisits : w.visits.filter((v) => v.start >= weekFrom);
  const yesterday = w.visits.filter((v) => v.start >= day - DAY && v.start < day);
  const last24 = w.visits.filter((v) => v.start >= w.now - DAY && v.waitMs !== null);
  const speed = enough(last24) ? last24 : w.visits.filter((v) => v.start >= weekFrom && v.waitMs !== null);
  const failed = (v: Visit[]) => v.filter((x) => x.result === 'failed');
  const weekVisits = w.visits.filter((v) => v.start >= weekFrom);
  const team = new Set(w.installs.map((i) => i.key));
  const logins = (w.data.phone ?? []).filter((e) => t(e.ts) >= weekFrom && (e.id ? w.ids.has(e.id) : team.has(e.install)));
  const bad = logins.filter((e) => e.event === 'auth_failed' && e.d.error_category !== 'cancelled');
  // Every login sends one "completed" row; a first login adds a "signup" row that must not count twice.
  const good = logins.filter((e) => e.event === 'login_completed');
  const goodCount = good.length || logins.filter((e) => LOGIN_OK.has(e.event)).length;
  const hour = new Date(w.now + IST).getUTCHours();
  return {
    silentMin: w.data.newestAt ? (w.now - t(w.data.newestAt)) / 60_000 : null,
    daytime: hour >= 9 && hour < 23,
    activeWeek: activeBetween(w, w.today - 6, w.today),
    feedError: Boolean(w.data.sources.backendError || w.data.sources.ledgerError),
    screens: week.screens, phones: week.phones,
    setup: { started: week.started, left: week.screens.reduce((n, s) => n + s.stopped, 0), because: week.because },
    login: { people: uniq([...bad, ...good], (e) => e.install), tries: goodCount + bad.length, failed: bad.length },
    taps: {
      when: taps === todayVisits ? 'today' : 'in the last 7 days', people: uniq(taps, (v) => v.id), taps: taps.length, failed: failed(taps).length,
      topReason: tally(failed(taps).map((v) => failName(v.reason ?? 'server')))[0]?.label ?? null,
      before: taps === todayVisits && enough(yesterday) ? pct(failed(yesterday).length, yesterday.length) : null,
    },
    speed: { when: speed === last24 ? 'in the last 24 hours' : 'in the last 7 days', people: uniq(speed, (v) => v.id), p95: quantile(waits(speed), 0.95), p50: quantile(waits(speed), 0.5) },
    use: { people: uniq(weekVisits.filter((v) => v.used), (v) => v.id), used: weekVisits.filter((v) => v.used).length, first: weekVisits.filter((v) => v.used && v.first).length },
  };
}

export function computeBoard(raw: Dataset, pick: { audience: Audience; version: string; source?: string; platform: PlatformPick }, now = Date.now()): Board {
  const { platform } = pick;
  const everything = withoutAds(withOneId(raw));
  const data = onPlatform(everything, platform);
  const w = world(data, pick.audience, pick.version, now, pick.source);
  const day = dayStart(w.today);
  const weekFrom = dayStart(w.today - 6);
  const requests = buildRequests(data, w.ids);
  const { list, useDays } = users(w);
  const hasTapped = new Set(w.visits.map((v) => v.id));
  const gotReply = new Set(w.visits.filter((v) => v.result === 'reply').map((v) => v.id));
  const hasUsed = new Set(w.visits.filter((v) => v.used).map((v) => v.id));

  const sets: Sets = { hasTapped, gotReply, hasUsed, useDays };
  const p0 = w.installs.filter((i) => i.at >= weekFrom);

  const moments = [
    ...w.visits.map((v) => ({ id: v.id, at: v.start })),
    ...(data.chatTurns ?? []).filter((r) => w.ids.has(r.id)).map((r) => ({ id: r.id, at: t(r.at) })),
    ...w.phone.filter((e) => PRESENCE.has(e.event)).map((e) => ({ id: e.id!, at: t(e.ts) })),
  ];
  const month = w.visits.filter((v) => v.start >= dayStart(w.today - 29));
  const todayVisits = w.visits.filter((v) => v.start >= day);
  const perPerson = [...groupBy(month, (v) => v.id).values()].map((v) => v.length);
  const personDays = uniq(month, (v) => `${v.id}|${istDay(v.start)}`);
  const people = perPerson.length;
  const often = (lo: number, hi: number) => perPerson.filter((n) => n >= lo && n <= hi).length;
  const usedWeek = new Set(w.visits.filter((v) => v.used && v.start >= weekFrom).map((v) => v.id));

  const versionCounts = tally(data.versions.filter((v) => w.ids.has(v.id) && activeRecently(w, v.id)).map((v) => v.version)).filter((v) => /^\d+(\.\d+)*$/.test(v.label));
  return {
    generatedAt: data.generatedAt,
    servedAt: new Date(now).toISOString(),
    // PostHog only fills in time before our own records, so a pause there makes nothing here old.
    stale: Boolean(data.sources.backendError) || Boolean(data.sources.ledgerError),
    sources: {
      posthog: !data.sources.posthogAt ? 'down' : data.sourceError ? 'stale' : 'live',
      backend: data.sources.backendError || data.sources.ledgerError ? 'stale' : 'live',
      posthogAt: data.sources.posthogAt, backendAt: data.sources.backendAt, ledgerFrom: data.sources.ledgerFrom ?? null, newestAt: data.newestAt ?? null,
    },
    platform, platforms: peopleOn(everything), iphoneFrom: data.iphoneFrom, counting: countingOf(data),
    audience: pick.audience, version: pick.version, source: pick.source ?? 'all', sourceNames: w.sourceNames, countFrom: data.countFrom ?? null,
    versions: [...new Set(data.versions.map((v) => v.version).filter((v) => /^\d+(\.\d+)*$/.test(v)))].sort((a, b) => b.localeCompare(a, undefined, { numeric: true })),
    mainVersion: versionCounts[0]?.label ?? null,
    today: {
      path: pathOf(p0, sets),
      usedWeek: usedWeek.size, usedWeekNew: p0.filter((i) => i.user && usedWeek.has(i.user)).length,
      installs: eachDay(firstDay(w, 14), w.today, (d) => ({ label: dayLabel(d), n: w.installs.filter((i) => istDay(i.at) === d).length })),
      problems: findProblems(signals(w, onboarding(w, weekFrom))),
      minPeople: MIN_PEOPLE,
      overview: overviews(w, sets, moments),
    },
    onboarding: { all: onboarding(w, 0), day: onboarding(w, day) },
    overlay: { all: overlay(w, 0, requests), day: overlay(w, day, requests) },
    habit: {
      todayPerPerson: avg(todayVisits.length, uniq(todayVisits, (v) => v.id)), perDayUsed: avg(month.length, personDays), perPerson: avg(month.length, people), daysUsed: avg(personDays, people), people,
      often: [['Once', often(1, 1)], ['2 to 5 times', often(2, 5)], ['6 to 10 times', often(6, 10)], ['11 to 20 times', often(11, 20)], ['More than 20', often(21, Infinity)]].map(([label, n]) => ({ label: label as string, n: n as number })),
    },
    overlayDays: eachDay(firstDay(w, 14), w.today, (d) => {
      const v = w.visits.filter((x) => istDay(x.start) === d);
      return { label: dayLabel(d), taps: v.length, failed: v.filter((x) => x.result === 'failed').length, people: uniq(v, (x) => x.id) };
    }),
    speed: speedByHour(w),
    inapp: { all: inapp(w, 0), day: inapp(w, day) },
    retention: retention(w, { n: [...useDays.values()].filter((d) => d.size > 1).length, d: hasUsed.size }),
    users: list.slice(0, USERS_MAX), usersTotal: list.length,
    stages: list.reduce<Record<Stage, number>>((n, u) => ({ ...n, [u.stage]: n[u.stage] + 1 }), { setup: 0, nobubble: 0, noreply: 0, once: 0, regular: 0 }),
    neverSignedIn: w.installs.filter((i) => i.user === null).length,
  };
}

const activeRecently = (w: World, id: string) => [...(w.active.get(id)?.keys() ?? [])].some((d) => d > w.today - 30);

/** Twelve two-hour blocks ending now, on India clock hours. */
function speedByHour(w: World): Board['speed'] {
  const BLOCK = 2 * HOUR;
  const end = Math.floor((w.now + IST) / BLOCK) * BLOCK - IST;
  return Array.from({ length: 12 }, (_, i) => {
    const from = end - (11 - i) * BLOCK;
    const ms = waits(w.visits.filter((v) => v.start >= from && v.start < from + BLOCK));
    return { label: `${new Date(from + IST).getUTCHours()}:00`, p95: quantile(ms, 0.95), n: ms.length };
  });
}

export interface PersonBoard {
  id: string;
  name: string | null;
  joinedAt: string;
  returning: boolean;
  team: boolean;
  phone: string | null;
  version: string | null;
  times: number;
  perDayUsed: number | null;
  used: number;
  sent: number;
  app: string | null;
  mood: string | null;
  writesTo: string | null;
  timeline: TimelineItem[];
  /** Older items that were left out. */
  earlier: number;
}

const TIMELINE_MAX = 200;
const WRITES_TO: Record<string, string> = { romantic: 'someone they like or love', friend: 'friends', family: 'family', work: 'people at work' };

/** /api/user: one person's page. Built from data already in memory, so opening it reads nothing new. */
export function computePerson(raw: Dataset, id: string, now = Date.now()): PersonBoard | null {
  const data = withOneId(raw);
  const person = data.people.find((p) => p.id === id);
  if (!person) return null;
  const w = world(data, person.team ? 'internal' : 'external', 'all', now);
  const visits = w.visits.filter((v) => v.id === id);
  const month = visits.filter((v) => v.start >= dayStart(w.today - 29));
  const phone = w.phone.filter((e) => e.id === id);
  const install = w.installs.find((i) => i.user === id);
  const line = timeline(w, id, install, visits, phone, (data.chatTurns ?? []).filter((r) => r.id === id));
  const device = [...phone].reverse().find((e) => typeof e.d.device_maker === 'string');
  const top = (values: string[]) => tally(values.filter(Boolean))[0]?.label ?? null;
  const app = top(month.map((v) => v.app));
  const to = top(month.map((v) => v.relationship ?? ''));
  return {
    id, name: person.name, joinedAt: person.signupAt, returning: Boolean(person.returning), team: person.team,
    // The phone they use now; after a change of phone, not the one they first installed on.
    phone: device ? [makerName(String(device.d.device_maker)), typeof device.d.device_model === 'string' ? device.d.device_model.replaceAll('_', ' ') : ''].filter(Boolean).join(' ') : null,
    version: data.versions.find((v) => v.id === id)?.version ?? null,
    times: month.length, perDayUsed: avg(month.length, uniq(month, (v) => String(istDay(v.start)))), used: month.filter((v) => v.used).length, sent: month.filter((v) => v.sent === 'keefie').length,
    app: app ? appLabel(app) : null, mood: top(month.flatMap((v) => v.moods)), writesTo: to ? WRITES_TO[to] ?? to : null,
    timeline: line.slice(-TIMELINE_MAX), earlier: Math.max(0, line.length - TIMELINE_MAX),
  };
}
