/**
 * Loads the raw inputs every page is computed from:
 *  - the real account list from sparkeefy-backend (one row per signed-up human),
 *  - in-app model cost and completed chat replies from the backend (Postgres),
 *  - user-level event rows from PostHog.
 *
 * Who counts as a real user is decided here and only here:
 *  1. The id must be a current account in the backend (deleted temp/smoke users vanish).
 *  2. It must not be on EXCLUDED_USER_IDS (smoke leftovers, Play reviewer, test lab).
 *  3. It must never have sent an event labelled traffic_class = "test".
 *  4. Team accounts (TEAM_USER_IDS, or any event labelled "internal") are kept apart:
 *     they appear only when the Internal audience is selected.
 * Anonymous pre-login ids (anon_*) are not users and are never counted.
 */
import { applyCountFrom } from './count-from';
import type { Config } from './config';
import { keepAlive } from './keep-alive';
import { type LedgerView, ledgerError, ledgerMovedAt, ledgerView, refreshLedger } from './ledger';
import { ADS_FROM, adInstalls } from './ads';
import { iphoneTesters, isPlayTestPhone, ourWipedInstalls, platformIn } from './phones';
import { hogql, isRateLimit } from './posthog';
import { oneReplyPerTurn } from './replies';
import { type AccountClass, syncAccountClasses } from './posthog-sync';
import type { Dataset, PhoneEvent, Platform } from './types';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface BackendMember {
  id: string;
  firstOpen: string;
  name: string | null;
}

interface BackendOverlayCall {
  user: string;
  at: string;
  request: string;
  ok: boolean;
  latency: number | null;
  cost: number | null;
}

interface BackendFact {
  user: string;
  at: string;
  kind: string;
  cost?: number;
  request?: string;
}

async function fetchBackend(cfg: Config): Promise<{ members: BackendMember[]; facts: BackendFact[]; overlay: BackendOverlayCall[] | null; partial: string | null }> {
  if (!cfg.backendUrl || !cfg.backendAdminKey) throw new Error('Backend URL/admin key not set');
  // 25 Dec: only what we count (a week of margin). Reading all time fails for good once a table passes 50,000 rows.
  // A backend that doesn't know `from` ignores it.
  const cut = cfg.countFrom === null ? Number.NaN : Date.parse(cfg.countFrom);
  const from = Number.isFinite(cut) ? `?from=${encodeURIComponent(new Date(cut - 7 * 86_400_000).toISOString())}` : '';
  const response = await fetch(`${cfg.backendUrl}/api/admin/analytics/v2${from}`, {
    headers: { 'x-admin-api-key': cfg.backendAdminKey },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Backend accounts ${response.status}`);
  const body = (await response.json()) as { data?: { members?: BackendMember[]; facts?: BackendFact[]; overlay?: BackendOverlayCall[]; truncated?: string[] } };
  const members = body.data?.members;
  if (!Array.isArray(members)) throw new Error('Unexpected backend accounts response');
  return {
    members: members.filter((m) => typeof m.id === 'string' && UUID.test(m.id) && Number.isFinite(Date.parse(m.firstOpen))),
    facts: Array.isArray(body.data?.facts) ? body.data.facts : [],
    // Older backends (before PR #357) don't send overlay calls; PostHog drafts are used instead.
    overlay: Array.isArray(body.data?.overlay) ? body.data.overlay : null,
    // Never show cut totals as if they were whole: this goes where a failed backend read is shown.
    partial: body.data?.truncated?.length ? `only the newest rows loaded: ${body.data.truncated.join(', ')}` : null,
  };
}

/** In-app activity. Overlay activity comes from the overlay rows below. */
const APP_EVENTS = [
  'app_open',
  'wingman_opened',
  'response_completed',
  'recommendation_card_clicked',
  'calendar_event_created',
  'reminder_created',
];

/** Runs tasks with at most `limit` in flight (PostHog queues concurrent queries per project). */
async function pool<T>(tasks: (() => Promise<T>)[], limit: number): Promise<T[]> {
  const out: T[] = new Array(tasks.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, tasks.length) }, async () => {
      while (next < tasks.length) {
        const i = next++;
        out[i] = await tasks[i]();
      }
    }),
  );
  return out;
}

type ActivityRow = { id: string; hour: string; tc: string; n: number; version: string };
type OverlayRow = {
  id: string; ts: string; tc: string; action: string; status: string; app: string; latency: number | null; cost: number | null; panel: string;
  outcome: string; mood: string; rel: string; reason?: string;
};
type PhoneRow = Omit<PhoneEvent, 'team'> & { tc: string };
type SessionRow = { id: string; ts: string; tc: string; panel: string; taps: number | null; firstTry: number | null; used: number | null; app: string; shown?: number | null };
/** One onboarding screen (or granted permission) per PostHog person; uid = the account, '' before sign-in. */
type StepRow = { pid: string; uid: string; did: string; screen: string; ts: string };
interface Raw {
  overlay: OverlayRow[];
  activity: ActivityRow[];
  sessions: SessionRow[];
  steps: StepRow[];
  /** 6 Nov: in-app messages from the ledger (none before it). */
  chatTurns?: { id: string; at: string; outcome: string }[];
  /** 22 Dec: every phone event in the ledger (setup, bubble opens, phone-side failures). */
  phone?: PhoneRow[];
}

/**
 * Freshness on PostHog's free plan (about 120 queries an hour):
 *  - history (4 queries) is re-read every HISTORY_MS,
 *  - the minutes since then come from ONE small combined query, at most every RECENT_MS,
 *  - the backend (accounts, chat replies, in-app cost) is re-read every RECENT_MS.
 * On a PostHog error or throttle, the last good rows are kept and PostHog is left alone for BACKOFF_MS.
 */
const HISTORY_MS = 15 * 60_000;
const RECENT_MS = 60_000;
/** Backend reads are cheap (one admin query, ~0.2 s), so they refresh faster than PostHog: within 5 s of a live event. */
const BACKEND_MS = 5_000;
const BACKOFF_MS = 5 * 60_000;
/** 6 Nov: a slow PostHog (timeouts) is retried soon; only a real rate limit waits BACKOFF_MS. */
const RETRY_SOON_MS = 30_000;
const OVERLAP_MS = 2 * 60_000;

const state: {
  history: { at: number; since: number; raw: Raw } | null;
  recent: { at: number; raw: Raw } | null;
  backend: { at: number; data: Awaited<ReturnType<typeof fetchBackend>> } | null;
  backoffUntil: number;
  lastError: string | null;
  /** 7 Nov (audit): the latest backend summary read failed (older summary kept). */
  backendError: string | null;
} = { history: null, recent: null, backend: null, backoffUntil: 0, lastError: null, backendError: null };
let inflight: { at: number; done: Promise<Dataset> } | null = null;
/** Vercel can pause this instance in the middle of a read, and that read may then never finish: start a new one. */
const STUCK_MS = 25_000;
let posthogRead: { at: number; done: Promise<void> } | null = null;
/** One PostHog read may use two 25 s tries per query, so give it longer before calling it stuck. */
const POSTHOG_STUCK_MS = 120_000;
/** Our own database has every recent row. PostHog only adds older history, so the page never waits long for it. */
const POSTHOG_WAIT_MS = 1_000;
const POSTHOG_FIRST_WAIT_MS = 6_000;

const hourOf = (ts: string) => new Date(Math.floor(Date.parse(ts) / 3_600_000) * 3_600_000).toISOString();

export function baseFilter(cfg: Config, start: string) {
  const excluded = [...cfg.excludedIds].filter((id) => UUID.test(id));
  // Test traffic is kept in the rows (tc column) so its ids can be dropped everywhere; system traffic is never read.
  return [
    // 6 Nov: always UTC. A bare toDateTime() is read in the project's timezone (IST), so the 1-minute
    // "recent" read started 5.5 h early and every event of the last 5.5 h was counted twice.
    `timestamp >= toDateTime('${start}', 'UTC')`,
    'length(distinct_id) = 36',
    `ifNull(toString(properties.traffic_class), '') != 'system'`,
    excluded.length ? `distinct_id NOT IN (${excluded.map((id) => `'${id}'`).join(',')})` : 'true',
  ].join(' AND ');
}
const str = (expr: string) => `ifNull(toString(${expr}), '')`;
const FIRST_TRY = `multiIf(toString(properties.first_try) IN ('true', '1'), 1., toString(properties.first_try) IN ('false', '0'), 0., toFloatOrNull(''))`;
const USED = `multiIf(toString(properties.used) IN ('true', '1'), 1., toString(properties.used) IN ('false', '0'), 0., toFloatOrNull(''))`;
const STEP_EVENTS = `event IN ('onboarding_step', 'onboarding_permission') AND (event = 'onboarding_step' OR toString(properties.granted) IN ('true', '1'))`;
const STEP = `multiIf(event = 'onboarding_permission', concat('perm:', ifNull(toString(properties.permission), '')), ifNull(toString(properties.screen), ''))`;
const OVERLAY_EXTRA = `${str('properties.sent_outcome')} AS outcome, ${str('properties.mood_applied')} AS mood, ${str('properties.relationship')} AS rel`;
/** Onboarding screens run before sign-in under an anonymous id, so this filter keeps every id. */
function stepFilter(cfg: Config, start: string) {
  return baseFilter(cfg, start).replace('length(distinct_id) = 36', 'true');
}

async function queryHistory(cfg: Config, start: string): Promise<Raw> {
  const base = baseFilter(cfg, `${start} 00:00:00`);
  const [overlay, activity, sessions, steps] = (await pool<unknown[]>(
    [
      () =>
        hogql<OverlayRow>(
          cfg,
          `SELECT distinct_id AS id, timestamp AS ts, ${str('properties.traffic_class')} AS tc,
                  ${str('properties.action')} AS action, ${str('properties.status')} AS status, ${str('properties.app')} AS app,
                  toFloatOrNull(toString(properties.latency_ms)) AS latency,
                  toFloatOrNull(toString(properties.cost_usd)) AS cost,
                  ${str('properties.panel_id')} AS panel, ${OVERLAY_EXTRA}
           FROM events
           WHERE event = 'overlay_used' AND ${base}
           ORDER BY ts LIMIT 1000000`,
        ),
      () =>
        hogql<ActivityRow>(
          cfg,
          `SELECT distinct_id AS id, toStartOfHour(timestamp) AS hour, ${str('properties.traffic_class')} AS tc, count() AS n,
                  argMax(${str('properties.app_version')}, timestamp) AS version
           FROM events
           WHERE event IN (${APP_EVENTS.map((e) => `'${e}'`).join(',')}) AND ${base}
           GROUP BY id, hour, tc LIMIT 500000`,
        ),
      () =>
        hogql<SessionRow>(
          cfg,
          `SELECT distinct_id AS id, timestamp AS ts, ${str('properties.traffic_class')} AS tc, ${str('properties.panel_id')} AS panel,
                  toFloatOrNull(toString(properties.taps)) AS taps, ${FIRST_TRY} AS firstTry, ${USED} AS used,
                  ${str('properties.app')} AS app
           FROM events
           WHERE event = 'overlay_session' AND ${base}
           LIMIT 500000`,
        ),
      () =>
        hogql<StepRow>(
          cfg,
          `SELECT toString(e.person_id) AS pid, ifNull(m.uid, '') AS uid, '' AS did, ${STEP.replaceAll('properties.', 'e.properties.').replaceAll('event =', 'e.event =')} AS screen,
                  min(e.timestamp) AS ts
           FROM events AS e
           LEFT JOIN (SELECT person_id, max(distinct_id) AS uid FROM person_distinct_ids WHERE length(distinct_id) = 36 GROUP BY person_id) AS m
             ON m.person_id = e.person_id
           WHERE ${STEP_EVENTS.replaceAll('properties.', 'e.properties.').replaceAll('event ', 'e.event ')}
             AND ${stepFilter(cfg, `${start} 00:00:00`).replaceAll('timestamp', 'e.timestamp').replaceAll('distinct_id', 'e.distinct_id').replaceAll('properties.', 'e.properties.')}
           GROUP BY pid, uid, screen LIMIT 200000`,
        ),
    ],
    // 6 Nov: two at a time. PostHog queues concurrent queries per project; four at once from each
    // new instance is what timed out.
    2,
  )) as [OverlayRow[], ActivityRow[], SessionRow[], StepRow[]];
  return { overlay, activity, sessions, steps };
}

/** Everything since `since`, in one query. */
async function queryRecent(cfg: Config, since: number): Promise<Raw> {
  const at = new Date(since).toISOString().slice(0, 19).replace('T', ' ');
  const base = baseFilter(cfg, at);
  type Row = {
    k: string; id: string; ts: string; tc: string; action: string; status: string; app: string;
    latency: number | null; cost: number | null; panel: string; taps: number | null; firstTry: number | null; used: number | null; extra: string;
    outcome: string; mood: string; rel: string;
  };
  const none = `'' AS outcome, '' AS mood, '' AS rel`;
  const rows = await hogql<Row>(
    cfg,
    `SELECT 'o' AS k, distinct_id AS id, timestamp AS ts, ${str('properties.traffic_class')} AS tc,
            ${str('properties.action')} AS action, ${str('properties.status')} AS status, ${str('properties.app')} AS app,
            toFloatOrNull(toString(properties.latency_ms)) AS latency, toFloatOrNull(toString(properties.cost_usd)) AS cost,
            ${str('properties.panel_id')} AS panel, toFloatOrNull('') AS taps, toFloatOrNull('') AS firstTry, toFloatOrNull('') AS used, '' AS extra,
            ${OVERLAY_EXTRA}
     FROM events WHERE event = 'overlay_used' AND ${base}
     UNION ALL
     SELECT 's', distinct_id, timestamp, ${str('properties.traffic_class')}, '', '', ${str('properties.app')},
            toFloatOrNull(''), toFloatOrNull(''), ${str('properties.panel_id')},
            toFloatOrNull(toString(properties.taps)), ${FIRST_TRY}, ${USED}, '', ${none}
     FROM events WHERE event = 'overlay_session' AND ${base}
     UNION ALL
     SELECT 'a', distinct_id, timestamp, ${str('properties.traffic_class')}, '', '', '',
            toFloatOrNull(''), toFloatOrNull(''), '', toFloatOrNull(''), toFloatOrNull(''), toFloatOrNull(''), ${str('properties.app_version')}, ${none}
     FROM events WHERE event IN (${APP_EVENTS.map((e) => `'${e}'`).join(',')}) AND ${base}
     UNION ALL
     SELECT 'b', distinct_id, timestamp, ${str('properties.traffic_class')}, '', '', '',
            toFloatOrNull(''), toFloatOrNull(''), toString(person_id), toFloatOrNull(''), toFloatOrNull(''), toFloatOrNull(''), ${STEP}, ${none}
     FROM events WHERE ${STEP_EVENTS} AND ${stepFilter(cfg, at)}
     LIMIT 200000`,
  );
  const raw: Raw = { overlay: [], activity: [], sessions: [], steps: [] };
  for (const r of rows) {
    if (r.k === 'o')
      raw.overlay.push({ id: r.id, ts: r.ts, tc: r.tc, action: r.action, status: r.status, app: r.app, latency: r.latency, cost: r.cost, panel: r.panel, outcome: r.outcome, mood: r.mood, rel: r.rel });
    else if (r.k === 's') raw.sessions.push({ id: r.id, ts: r.ts, tc: r.tc, panel: r.panel, taps: r.taps, firstTry: r.firstTry, used: r.used, app: r.app });
    else if (r.k === 'a') raw.activity.push({ id: r.id, hour: hourOf(r.ts), tc: r.tc, n: 1, version: r.extra });
    else if (r.k === 'b') raw.steps.push({ pid: r.panel, uid: UUID.test(r.id) ? r.id : '', did: r.id, screen: r.extra, ts: r.ts });
  }
  return raw;
}

function merge(history: { since: number; raw: Raw }, recent: Raw | null): Raw {
  if (!recent) return history.raw;
  const before = (ts: string) => Date.parse(ts) < history.since;
  return {
    overlay: [...history.raw.overlay.filter((r) => before(r.ts)), ...recent.overlay],
    sessions: [...history.raw.sessions.filter((r) => before(r.ts)), ...recent.sessions],
    // Hour buckets may overlap at the seam; activity is used for presence, so a repeat is harmless.
    activity: [...history.raw.activity, ...recent.activity],
    // Steps are reduced to the earliest row per person and screen in assemble(), so repeats are harmless.
    steps: [...history.raw.steps, ...recent.steps],
  };
}

/** Account names this instance already knows (for the live feed); empty before the first read. */
export function knownNames(): Map<string, string | null> {
  return new Map((state.backend?.data.members ?? []).map((m) => [m.id.toLowerCase(), m.name]));
}

/** Phone rows that are nobody: test traffic and Google's own test phones. */
const NOT_COUNTED = new Set(['test', 'robot']);
let iphoneFrom: string | null = null;

let accountClasses = new Map<string, AccountClass>();
let phoneClasses: { readAt: number; accounts: Map<string, AccountClass>; of: Map<string, AccountClass>; platform: Map<string, Platform>; adPeople: Set<string> } | null = null;

/**
 * Real person, team or excluded, for an account id or for a phone that has not signed in, by the same rules as
 * the numbers: the account behind the install decides, else whether the phone is one of our test phones.
 * null = not read yet.
 */
export function classOf(id: string): AccountClass | null {
  const key = id.toLowerCase();
  const cls = accountClasses.get(key) ?? phones().of.get(key) ?? null;
  return cls === 'real' && phones().adPeople.has(key) ? 'excluded' : cls;
}

/** The kind of phone an account, or a phone that has not signed in, was on last. */
export function platformOf(id: string): Platform {
  return phones().platform.get(id.toLowerCase()) ?? 'unknown';
}

function phones(): NonNullable<typeof phoneClasses> {
  const ledger = ledgerView();
  if (!phoneClasses || phoneClasses.readAt !== ledger.readAt || phoneClasses.accounts !== accountClasses) {
    const userOf = (f: { user: string | null; distinct: string }) => (f.user ?? ledger.links.get(f.distinct) ?? '').toLowerCase();
    const rows = phoneRows(ledger, userOf);
    const sent = ledger.funnel.filter((f) => f.event !== 'chat_turn');
    const of = new Map<string, AccountClass>();
    const platform = new Map<string, Platform>();
    const testers = iphoneTesters(rows, iphoneFrom);
    const ads = adInstalls(rows);
    // Accounts made on such a phone. Someone who was here before the ads is not one of them.
    const adPeople = new Set(rows.flatMap((r) => (r.id && ads.has(r.install) ? [r.id.toLowerCase()] : [])));
    for (const r of rows) if (r.id && !ads.has(r.install) && Date.parse(r.ts) < ADS_FROM) adPeople.delete(r.id.toLowerCase());
    const wiped = ourWipedInstalls(rows, (r) => r.id !== null && accountClasses.get(r.id.toLowerCase()) === 'team');
    rows.forEach((r, i) => {
      const distinct = sent[i].distinct.toLowerCase();
      const cls = (r.id && accountClasses.get(r.id.toLowerCase())) || (NOT_COUNTED.has(r.tc) ? 'excluded' : r.tc === 'internal' || r.d.test_device === true || wiped.has(r.install) || testers.has(r.install) ? 'team' : ads.has(r.install) ? 'excluded' : 'real');
      if (r.platform !== 'unknown') for (const k of r.id ? [distinct, r.id.toLowerCase()] : [distinct]) platform.set(k, r.platform);
      if (cls !== 'real' || !of.has(distinct)) of.set(distinct, cls);
    });
    phoneClasses = { readAt: ledger.readAt, accounts: accountClasses, of, platform, adPeople };
  }
  return phoneClasses;
}

const ms = (ts: string) => Date.parse(ts.includes('T') || ts.includes('Z') ? ts : `${ts.replace(' ', 'T')}Z`);

/**
 * 6 Nov: from the first ledger row on, overlay rows, sessions, onboarding steps and in-app activity
 * come from our own Postgres ledger; PostHog only for the time before. Exported for tests.
 */
export function withLedger(raw: Raw, ledger: LedgerView): Raw {
  const tc = (value: string) => (value === 'internal' ? 'internal' : '');
  const overlayFrom = ledger.overlayFrom === null ? Infinity : Date.parse(ledger.overlayFrom);
  const funnelFrom = ledger.funnelFrom === null ? Infinity : Date.parse(ledger.funnelFrom);
  const userOf = (f: { user: string | null; distinct: string }) => f.user ?? ledger.links.get(f.distinct) ?? '';

  const overlay: OverlayRow[] = [
    ...raw.overlay.filter((r) => ms(r.ts) < overlayFrom),
    ...ledger.overlay.filter((r) => r.action !== 'session').map((r) => ({
      id: r.user, ts: r.at, tc: tc(r.tc), action: r.action, status: r.status ?? '', app: r.app,
      latency: r.latency, cost: r.cost, panel: r.panel ?? '', outcome: r.outcome ?? '',
      mood: r.moodApplied ?? r.mood ?? '', rel: r.relationship ?? '', reason: (r.action === 'inserted' ? r.failReason : r.reason) ?? '',
    })),
  ];
  const sessions: SessionRow[] = [
    ...raw.sessions.filter((r) => ms(r.ts) < overlayFrom),
    ...ledger.overlay.filter((r) => r.action === 'session').map((r) => ({
      id: r.user, ts: r.at, tc: tc(r.tc), panel: r.panel ?? '', taps: r.taps,
      firstTry: r.firstTry === null ? null : r.firstTry ? 1 : 0, used: r.used === null ? null : r.used ? 1 : 0, app: r.app, shown: r.drafts,
    })),
  ];
  // 6 Nov (Sarthak: "47% intro video? doesn't make sense"): onboarding stays on PostHog. The app sends
  // part of its onboarding events and the sign-in merge straight to PostHog, so our ledger sees only
  // some screens and cannot join a phone's pre-sign-in id to its account. PostHog's persons can.
  // Ledger steps are used only when PostHog has no onboarding rows at all (PostHog down).
  const ledgerSteps: StepRow[] = [];
  const steps: StepRow[] = [...raw.steps];
  const activity: ActivityRow[] = [...raw.activity];
  const chatTurns: { id: string; at: string; outcome: string }[] = [];
  for (const f of ledger.funnel) {
    const uid = userOf(f);
    if (f.event === 'chat_turn' && uid) {
      chatTurns.push({ id: uid, at: f.at, outcome: f.outcome ?? 'answered' });
      activity.push({ id: uid, hour: hourOf(f.at), tc: tc(f.tc), n: 1, version: f.appVersion ?? '' });
      continue;
    }
    if (f.event === 'onboarding_step' && f.screen) ledgerSteps.push({ pid: uid || f.distinct, uid, did: f.distinct, screen: f.screen, ts: f.at });
    else if (f.event === 'onboarding_permission' && f.granted === true && f.permission) ledgerSteps.push({ pid: uid || f.distinct, uid, did: f.distinct, screen: `perm:${f.permission}`, ts: f.at });
    // In-app presence after the cutover (activity is presence per hour, so the seam hour is harmless).
    if (uid && APP_EVENTS.includes(f.event) && Date.parse(f.at) >= funnelFrom) {
      activity.push({ id: uid, hour: hourOf(f.at), tc: tc(f.tc), n: 1, version: f.appVersion ?? '' });
    }
  }
  if (steps.length === 0) steps.push(...ledgerSteps);
  return { overlay, sessions, steps, activity, chatTurns, phone: phoneRows(ledger, userOf) };
}

/**
 * Every phone event with its install and account. From app 1.3.6 an install keeps one id until
 * sign-out, so one signed-in event is enough to name the account behind the whole install.
 */
function phoneRows(ledger: LedgerView, userOf: (f: { user: string | null; distinct: string }) => string): PhoneRow[] {
  const installOf = (f: LedgerView['funnel'][number]) => (typeof f.details?.install_id === 'string' ? f.details.install_id : f.distinct);
  const owner = new Map<string, { user: string; at: string }>();
  for (const f of ledger.funnel) {
    const user = userOf(f);
    const key = installOf(f);
    const cur = owner.get(key);
    if (user && (!cur || f.at < cur.at)) owner.set(key, { user, at: f.at });
  }
  const sent = ledger.funnel.filter((f) => f.event !== 'chat_turn');
  // One event naming the phone is enough to know the whole install.
  const robots = new Set<string>();
  const kind = new Map<string, Platform>();
  for (const f of sent) {
    if (isPlayTestPhone(f.details)) robots.add(installOf(f));
    const says = platformIn(f.details);
    if (says !== 'unknown') kind.set(installOf(f), says);
  }
  return sent
    .map((f) => {
      const install = installOf(f);
      const tc = robots.has(install) ? 'robot' : f.tc === 'internal' || f.tc === 'test' ? f.tc : '';
      return {
        id: userOf(f) || owner.get(install)?.user || null,
        install, platform: kind.get(install) ?? 'unknown', ts: f.at, event: f.event, tc, version: f.appVersion,
        screen: f.screen, permission: f.permission, granted: f.granted, d: f.details ?? {},
      };
    });
}

/** Returns the freshest dataset this instance can give without exceeding PostHog's budget. */
export async function getDataset(cfg: Config): Promise<Dataset> {
  if (!inflight || Date.now() - Math.max(inflight.at, ledgerMovedAt()) > STUCK_MS) {
    const mine = { at: Date.now(), done: refresh(cfg).finally(() => { if (inflight === mine) inflight = null; }) };
    inflight = mine;
  }
  return inflight.done;
}

let lastBuilt: { at: number; data: Dataset } | null = null;

/** Goes up whenever a PostHog read ends, so the next page load includes it. */
let posthogVersion = 0;
let builtPosthog = 0;

/** Reads what is due from PostHog. Never throws: the last good history is kept. */
async function readPosthog(cfg: Config, start: string): Promise<void> {
  const now = Date.now();
  try {
    if (!state.history || now - state.history.at >= HISTORY_MS) {
      const raw = await queryHistory(cfg, start);
      state.history = { at: Date.now(), since: now - OVERLAP_MS, raw };
      state.recent = { at: Date.now(), raw: { overlay: [], activity: [], sessions: [], steps: [] } };
      posthogVersion += 1;
    } else if (!state.recent || now - state.recent.at >= RECENT_MS) {
      state.recent = { at: Date.now(), raw: await queryRecent(cfg, state.history.since) };
      posthogVersion += 1;
    }
    if (state.lastError !== null) posthogVersion += 1;
    state.lastError = null;
  } catch (error) {
    state.lastError = error instanceof Error ? error.message : String(error);
    state.backoffUntil = now + (isRateLimit(error) ? BACKOFF_MS : RETRY_SOON_MS);
    posthogVersion += 1;
    console.error('posthog refresh failed; backing off', error);
  }
}

async function refresh(cfg: Config): Promise<Dataset> {
  const now = Date.now();
  const start = /^\d{4}-\d{2}-\d{2}$/.test(cfg.dataStart) ? cfg.dataStart : '2026-09-11';
  const posthogAllowed = now >= state.backoffUntil;
  let changed = false;

  // 27 Dec: started together with our own database, not after it, so the first page waits for the slower one only.
  if (posthogAllowed && (!posthogRead || now - posthogRead.at > POSTHOG_STUCK_MS)) {
    const mine = { at: now, done: readPosthog(cfg, start).finally(() => { if (posthogRead === mine) posthogRead = null; }) };
    posthogRead = mine;
    keepAlive(mine.done);
  }
  const posthogBy = now + (state.history ? POSTHOG_WAIT_MS : POSTHOG_FIRST_WAIT_MS);

  if (!state.backend || now - state.backend.at >= BACKEND_MS) {
    // 6 Nov: the ledger (overlay, sessions, onboarding) refreshes with the backend, in parallel.
    const [backendResult, ledgerResult] = await Promise.allSettled([fetchBackend(cfg), refreshLedger(cfg)]);
    if (backendResult.status === 'fulfilled') {
      state.backend = { at: now, data: backendResult.value };
      state.backendError = backendResult.value.partial;
      changed = true;
    } else {
      if (!state.backend) throw backendResult.reason;
      const message = backendResult.reason instanceof Error ? backendResult.reason.message : String(backendResult.reason);
      if (state.backendError !== message) changed = true;
      state.backendError = message;
      console.error('backend refresh failed', backendResult.reason);
    }
    // A failed ledger read changes what the dashboard must say about freshness, so rebuild.
    if (ledgerResult.status === 'fulfilled' && !ledgerResult.value.ok && ledgerResult.value.error !== 'ledger not deployed') changed = true;
    if (ledgerResult.status === 'fulfilled' && ledgerResult.value.ok) changed = true;
    else if (ledgerResult.status === 'fulfilled' && ledgerResult.value.error !== 'ledger not deployed') console.error('ledger refresh failed', ledgerResult.value.error);
  }

  if (posthogRead) await Promise.race([posthogRead.done, new Promise((r) => setTimeout(r, Math.max(0, posthogBy - Date.now())))]);
  if (posthogVersion !== builtPosthog) changed = true;
  // PostHog unavailable and never read: still serve backend numbers; PostHog-only cards show as unavailable.
  if (!state.backend) throw new Error(state.lastError ?? 'No data yet');
  if (!changed && lastBuilt) return lastBuilt.data;

  const version = posthogVersion;
  const empty: Raw = { overlay: [], activity: [], sessions: [], steps: [] };
  const raw = withLedger(state.history ? merge(state.history, state.recent?.raw ?? null) : empty, ledgerView());
  const posthogAt = state.history ? Math.max(state.history.at, state.recent?.at ?? 0) : null;
  const built = assemble(cfg, start, state.backend.data, raw, {
    posthogAt: posthogAt === null ? null : new Date(posthogAt).toISOString(),
    backendAt: new Date(state.backend.at).toISOString(),
    error: state.lastError,
    backendError: state.backendError,
    ledgerError: ledgerError(),
    newestAt: newestRow(ledgerView()),
    ledgerFrom: (() => {
      const v = ledgerView();
      return [v.overlayFrom, v.funnelFrom].filter((x): x is string => x !== null).sort()[0] ?? null;
    })(),
  });
  const data = applyCountFrom(built, cfg.countFrom);
  lastBuilt = { at: now, data };
  builtPosthog = version;
  return data;
}

/** When the newest ledger row was written. */
function newestRow(v: LedgerView): string | null {
  let newest: string | null = null;
  for (const r of [...v.overlay, ...v.funnel]) if (newest === null || r.recorded > newest) newest = r.recorded;
  return newest;
}

/** Accounts made by Google's test phones, and accounts seen only on an iPhone we gave the app to. */
function whoIsNot(phone: PhoneRow[], testers: Set<string>): { nobody: Set<string>; testing: Set<string> } {
  const kinds = new Map<string, Set<string>>();
  for (const r of phone) {
    if (!r.id || (r.platform === 'unknown' && r.tc !== 'robot')) continue; // only a phone that names itself decides
    const id = r.id.toLowerCase();
    (kinds.get(id) ?? kinds.set(id, new Set()).get(id)!).add(r.tc === 'robot' ? 'robot' : testers.has(r.install) ? 'tester' : 'person');
  }
  const only = (f: (k: Set<string>) => boolean) => new Set([...kinds].filter(([, k]) => f(k)).map(([id]) => id));
  return { nobody: only((k) => k.has('robot')), testing: only((k) => k.has('tester') && k.size === 1) };
}

/** Each account's kind of phone over time, only from phones that say what they are. */
function phoneKinds(phone: PhoneRow[]): Dataset['phoneKinds'] {
  const out: Dataset['phoneKinds'] = new Map();
  for (const r of phone.map((p) => ({ ...p, at: ms(p.ts) })).sort((a, b) => a.at - b.at)) {
    if (!r.id || r.platform === 'unknown') continue;
    const id = r.id.toLowerCase();
    const l = out.get(id) ?? out.set(id, []).get(id)!;
    if (l[l.length - 1]?.platform !== r.platform) l.push({ at: r.at, platform: r.platform });
  }
  return out;
}

export function assemble(
  cfg: Config,
  start: string,
  backend: Omit<Awaited<ReturnType<typeof fetchBackend>>, 'partial'>,
  raw: Raw,
  fresh: { posthogAt: string | null; backendAt: string; error: string | null; ledgerFrom: string | null; backendError?: string | null; ledgerError?: string | null; newestAt?: string | null },
): Dataset {
  const { overlay, activity, sessions } = raw;
  const steps = reduceSteps(raw.steps);
  const members = backend.members;

  const flaggedTest = new Set<string>();
  const flaggedInternal = new Set<string>();
  for (const r of [...activity, ...overlay, ...sessions]) {
    if (r.tc === 'test') flaggedTest.add(r.id.toLowerCase());
    if (r.tc === 'internal') flaggedInternal.add(r.id.toLowerCase());
  }

  iphoneFrom = cfg.iphoneFrom;
  const testers = iphoneTesters(raw.phone ?? [], iphoneFrom);
  const { nobody, testing } = whoIsNot(raw.phone ?? [], testers);
  const isTeam = (id: string) => cfg.teamIds.has(id) || flaggedInternal.has(id) || testing.has(id);
  const excluded = (id: string) => cfg.excludedIds.has(id) || flaggedTest.has(id) || nobody.has(id);

  const people = members
    .map((m) => ({ id: m.id.toLowerCase(), name: m.name, signupAt: new Date(m.firstOpen).toISOString() }))
    .filter((m) => !excluded(m.id))
    .map((m) => ({ ...m, team: isTeam(m.id) }));

  const classes = new Map<string, AccountClass>();
  for (const m of members) {
    const id = m.id.toLowerCase();
    classes.set(id, excluded(id) ? 'excluded' : isTeam(id) ? 'team' : 'real');
  }
  syncAccountClasses(cfg, classes);
  accountClasses = classes;

  const known = new Set(people.map((p) => p.id));
  const team = new Set(people.filter((p) => p.team).map((p) => p.id));
  const wiped = ourWipedInstalls(raw.phone ?? [], (r) => r.id !== null && team.has(r.id.toLowerCase()));
  const keep = <T extends { id: string }>(rows: T[]) =>
    rows.map((r) => ({ ...r, id: r.id.toLowerCase() })).filter((r) => known.has(r.id));
  const iso = (value: string) => new Date(value.includes('T') || value.includes('Z') ? value : `${value.replace(' ', 'T')}Z`).toISOString();

  return {
    generatedAt: fresh.posthogAt && fresh.posthogAt < fresh.backendAt ? fresh.posthogAt : fresh.backendAt,
    sourceError: fresh.error,
    dataStart: start,
    people,
    notPeople: [...nobody],
    notCounted: [...new Map((raw.phone ?? [])
      .filter((r) => r.event === 'first_open' && (NOT_COUNTED.has(r.tc) || (r.id !== null && !known.has(r.id.toLowerCase()))))
      .map((r) => [r.install, { install: r.install, ts: iso(r.ts), platform: r.platform, why: NOT_COUNTED.has(r.tc) || nobody.has(r.id?.toLowerCase() ?? '') ? 'robot' as const : 'gone' as const }])).values()],
    iphoneFrom,
    phoneKinds: phoneKinds(raw.phone ?? []),
    activity: [
      ...keep(activity).map((r) => ({ id: r.id, hour: iso(r.hour), surface: 'app' as const, n: Number(r.n) })),
      // Backend activity keeps DAU/WAU/MAU right even without PostHog: chat messages (app) and overlay calls (overlay).
      ...appHours(keep(backend.facts.filter((f) => f.kind === 'message' || f.kind === 'wingman').map((f) => ({ id: f.user, ts: f.at })))),
      ...overlayHours(keep((backend.overlay ?? []).map((c) => ({ id: c.user, ts: c.at })))),
      ...overlayHours(keep(overlay).map((r) => ({ id: r.id, ts: iso(r.ts) }))),
      ...overlayHours(keep(sessions).map((r) => ({ id: r.id, ts: iso(r.ts) }))),
    ],
    overlay: keep(overlay).map((r) => ({
      id: r.id,
      ts: iso(r.ts),
      action: r.action,
      status: r.status,
      app: r.app,
      latency: r.latency === null ? null : Number(r.latency),
      cost: r.cost === null || r.cost === undefined ? null : Number(r.cost),
      panel: r.panel,
      ...(r.outcome ? { sentOutcome: r.outcome } : {}),
      ...(r.mood ? { mood: r.mood } : {}),
      ...(r.rel ? { relationship: r.rel } : {}),
      ...(r.reason ? { reason: r.reason } : {}),
    })),
    // Phones that never signed in stay (that is the point); accounts we don't count are dropped.
    phone: (raw.phone ?? [])
      .map((r) => ({ ...r, id: r.id?.toLowerCase() ?? null }))
      .filter((r) => !NOT_COUNTED.has(r.tc) && (r.id === null || known.has(r.id)))
      .map(({ tc, ...r }) => ({ ...r, ts: iso(r.ts), team: r.id ? team.has(r.id) : tc === 'internal' || wiped.has(r.install) || testers.has(r.install) })),
    newestAt: fresh.newestAt ?? null,
    sessions: keep(sessions).map((r) => ({
      id: r.id,
      ts: iso(r.ts),
      panel: r.panel,
      taps: r.taps === null ? null : Number(r.taps),
      firstTry: r.firstTry === null ? null : Number(r.firstTry) === 1,
      used: r.used === null ? null : Number(r.used) === 1,
      app: r.app,
      shown: r.shown ?? null,
    })),
    aiCost: keep(backend.facts.filter((f) => f.kind === 'usage' && typeof f.cost === 'number').map((f) => ({ id: f.user, at: f.at, cost: f.cost as number }))),
    versions: latestVersions(keep(activity).map((r) => ({ id: r.id, hour: iso(r.hour), version: r.version }))),
    onboarding: lastScreens(steps.filter((r) => r.account && known.has(r.id))),
    // Accounts in this dataset, plus installs that never signed in (top of the funnel only).
    steps: steps.filter((r) => (r.account ? known.has(r.id) : true)),
    chatReplies: keep(oneReplyPerTurn(backend.facts)),
    chatTurns: keep(raw.chatTurns ?? []),
    overlayCalls: keep((backend.overlay ?? []).map((c) => ({ id: c.user, at: c.at, request: c.request, ok: c.ok, latency: c.latency, cost: c.cost }))),
    sources: {
      posthogAt: fresh.posthogAt,
      backendAt: fresh.backendAt,
      overlayCallsFrom: backend.overlay?.length
        ? backend.overlay.reduce((min, c) => (c.at < min ? c.at : min), backend.overlay[0].at)
        : null,
      ledgerFrom: fresh.ledgerFrom,
      backendError: fresh.backendError ?? null,
      ledgerError: fresh.ledgerError ?? null,
    },
  };
}

const HOUR_MS = 3_600_000;

function appHours(rows: { id: string; ts: string }[]): Dataset['activity'] {
  return overlayHours(rows).map((r) => ({ ...r, surface: 'app' as const }));
}

function overlayHours(rows: { id: string; ts: string }[]): Dataset['activity'] {
  const counts = new Map<string, number>();
  for (const r of rows) {
    const key = `${r.id}|${new Date(Math.floor(Date.parse(r.ts) / HOUR_MS) * HOUR_MS).toISOString()}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()].map(([key, n]) => {
    const [id, hour] = key.split('|');
    return { id, hour, surface: 'overlay' as const, n };
  });
}

function latestVersions(rows: { id: string; hour: string; version: string }[]): Dataset['versions'] {
  const best = new Map<string, { hour: string; version: string }>();
  for (const r of rows) {
    if (!r.version) continue;
    const cur = best.get(r.id);
    if (!cur || r.hour > cur.hour) best.set(r.id, { hour: r.hour, version: r.version });
  }
  return [...best.entries()].map(([id, v]) => ({ id, version: v.version }));
}

/**
 * Earliest row per person and screen. A person is identified by their account when any of their
 * rows (or history) names one, so screens seen before sign-in count for the account that signs in.
 */
function reduceSteps(rows: StepRow[]): NonNullable<Dataset['steps']> {
  const uidOf = new Map<string, string>();
  for (const r of rows) if (r.uid && UUID.test(r.uid)) uidOf.set(r.pid, r.uid.toLowerCase());
  const best = new Map<string, { id: string; screen: string; ts: string; account: boolean }>();
  for (const r of rows) {
    if (!r.screen || r.screen === 'perm:' || !r.pid) continue;
    const uid = uidOf.get(r.pid);
    const id = uid ?? `anon:${r.pid}`;
    const ts = new Date(r.ts.includes('T') || r.ts.includes('Z') ? r.ts : `${r.ts.replace(' ', 'T')}Z`).toISOString();
    const key = `${id}|${r.screen}`;
    const cur = best.get(key);
    if (!cur || ts < cur.ts) best.set(key, { id, screen: r.screen, ts, account: Boolean(uid) });
  }
  return [...best.values()];
}

/** The newest screen (not permission) each account reached. */
function lastScreens(steps: NonNullable<Dataset['steps']>): Dataset['onboarding'] {
  const last = new Map<string, { screen: string; ts: string }>();
  for (const s of steps) {
    if (s.screen.startsWith('perm:')) continue;
    const cur = last.get(s.id);
    if (!cur || s.ts > cur.ts) last.set(s.id, { screen: s.screen, ts: s.ts });
  }
  return [...last.entries()].map(([id, v]) => ({ id, screen: v.screen }));
}
