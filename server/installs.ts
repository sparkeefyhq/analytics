/**
 * New installs and how far each one got, including phones that never signed in.
 *
 * A new install is a phone's first open (`first_open`). Signing out gives a phone a new id without a
 * first open, and someone who already had an account is reinstalling: neither is a new install.
 * An account whose phone we could not see (blocked or older app) still counts, from the day it was made.
 */
import { whyLeft, type Left } from './dropoff';
import { notNew, startedFresh } from './phones';
import { isSetupScreen, makerName, sourceName } from './screens';
import type { Dataset, PhoneEvent } from './types';

const t = (iso: string) => Date.parse(iso);
/** Oldest first. Our own rows all have the same shape of time (2026-12-27T04:00:00.000Z), which sorts as text, much faster. */
const byTime = (a: PhoneEvent, b: PhoneEvent) =>
  a.ts.length === 24 && b.ts.length === 24 && a.ts.endsWith('Z') && b.ts.endsWith('Z') ? (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0) : t(a.ts) - t(b.ts);
/** An account made this long before the phone's first open belongs to someone reinstalling. */
const REINSTALL_MS = 60 * 60_000;

export interface Install {
  key: string;
  user: string | null;
  team: boolean;
  version: string | null;
  at: number;
  signedInAt: number | null;
  homeAt: number | null;
  /** Setup screens up to the first Home, in the order they were seen. */
  screens: { screen: string; at: number; ms: number }[];
  /** The app reports each screen with its time (1.3.6 and later). */
  timed: boolean;
  lastAt: number;
  maker: string | null;
  model: string | null;
  source: string | null;
  accessibility: boolean;
  /** How far they got and why they left, for someone who never reached Home. */
  left: Left | null;
}

const isGrant = (e: PhoneEvent) =>
  e.event === 'accessibility_permission_granted' || (e.event === 'onboarding_permission' && e.granted === true && (e.permission ?? '').startsWith('accessibility'));
const isHome = (e: PhoneEvent) => e.event === 'home_first_viewed' || e.event === 'onboarding_completed' || ((e.event === 'screen_viewed' || e.event === 'onboarding_step') && e.screen === 'Home');

export function buildInstalls(data: Dataset): Install[] {
  const people = new Map(data.people.map((p) => [p.id, p]));
  const groups = new Map<string, PhoneEvent[]>();
  for (const e of data.phone ?? []) (groups.get(e.install) ?? groups.set(e.install, []).get(e.install)!).push(e);

  const again = new Set([...startedFresh(data.phone ?? []), ...notNew(data.phone ?? [])]);
  const out: Install[] = [];
  const seen = new Set<string>();
  for (const [key, events] of groups) {
    events.sort(byTime);
    const open = events.find((e) => e.event === 'first_open');
    if (!open) continue;
    const user = events.find((e) => e.id)?.id ?? null;
    if (!user && again.has(key)) continue;
    const person = user ? people.get(user) : undefined;
    if (user && (!person || person.returning || t(person.signupAt) < t(open.ts) - REINSTALL_MS || seen.has(user))) continue;
    if (user) seen.add(user);
    out.push(describe(key, user, person, t(open.ts), events));
  }
  const byUser = new Map<string, PhoneEvent[]>();
  for (const e of data.phone ?? []) if (e.id) (byUser.get(e.id) ?? byUser.set(e.id, []).get(e.id)!).push(e);
  for (const p of data.people) {
    if (p.returning || seen.has(p.id)) continue;
    const events = (byUser.get(p.id) ?? []).sort(byTime);
    out.push(describe(p.id, p.id, p, Math.min(t(p.signupAt), ...events.map((e) => t(e.ts))), events));
  }
  // Older apps send some setup screens to PostHog only; the account's own steps fill in "finished setup".
  const home = new Map((data.steps ?? []).filter((s) => s.account && s.screen === 'Home').map((s) => [s.id, t(s.ts)]));
  for (const i of out) if (i.homeAt === null && i.user && home.has(i.user)) i.homeAt = home.get(i.user)!;
  return out.sort((a, b) => a.at - b.at);
}

function describe(key: string, user: string | null, person: Dataset['people'][number] | undefined, at: number, events: PhoneEvent[]): Install {
  const homeAt = events.find(isHome)?.ts ?? null;
  const timed = events.some((e) => e.event === 'screen_viewed');
  const until = homeAt === null ? Infinity : t(homeAt);
  const screens = new Map<string, { screen: string; at: number; ms: number }>();
  let last: string | null = null;
  for (const e of events) {
    if (!e.screen || !isSetupScreen(e.screen) || t(e.ts) > until) continue;
    if (e.event === (timed ? 'screen_viewed' : 'onboarding_step')) {
      if (!screens.has(e.screen)) screens.set(e.screen, { screen: e.screen, at: t(e.ts), ms: 0 });
      last = e.screen;
    } else if (e.event === 'screen_left' && typeof e.d.duration_ms === 'number' && screens.has(e.screen)) screens.get(e.screen)!.ms += e.d.duration_ms;
  }
  // The screen they were on last goes last, even if they had been back to an earlier one.
  const ordered = [...screens.values()].filter((s) => s.screen !== last);
  if (last) ordered.push(screens.get(last)!);
  const label = (k: string) => events.find((e) => typeof e.d[k] === 'string')?.d[k] as string | undefined;
  const source = events.find((e) => e.event === 'install_source_received');
  const maker = label('device_maker');
  return {
    key, user, at, timed, screens: ordered,
    team: person ? person.team : events.some((e) => e.team || e.d.test_device === true),
    version: events.find((e) => e.version)?.version ?? null,
    signedInAt: person ? t(person.signupAt) : null,
    homeAt: homeAt === null ? null : t(homeAt),
    lastAt: events.length ? t(events[events.length - 1].ts) : at,
    maker: maker ? makerName(maker) : null,
    model: label('device_model')?.replaceAll('_', ' ') ?? null,
    source: source ? sourceName(source.d) : null,
    accessibility: events.some(isGrant),
    left: homeAt === null && last ? whyLeft(events, [...screens.keys()], last) : null,
  };
}
