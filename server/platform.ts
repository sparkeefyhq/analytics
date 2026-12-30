/**
 * Android and iPhone, never mixed (30 Dec 2026). Every page is computed from a dataset cut down to one of them
 * first, so no page needs its own rule.
 *
 * The phone names its platform on everything it sends itself. Replies, chats and costs are written by our server and
 * name only the account, so they belong to the phone that account was using at that moment. When no phone ever named
 * itself, the platform is 'unknown': not in Android, not in iPhone, only in both together, and the page says so.
 */
import type { Dataset, Platform, PlatformPick } from './types';

const t = (iso: string) => Date.parse(iso);
const HOUR = 3_600_000;

export function onPlatform(data: Dataset, pick: PlatformPick): Dataset {
  if (pick === 'all') return data;
  const used = data.phoneKinds;
  const versionOn = new Map<string, string>();
  for (const e of [...(data.phone ?? [])].sort((x, y) => t(x.ts) - t(y.ts))) if (e.id && e.platform === pick && e.version) versionOn.set(e.id, e.version);
  const start = data.countFrom ? t(data.countFrom) : -Infinity;
  const first = (id: string): Platform => used.get(id)?.[0].platform ?? 'unknown';
  const at = (id: string, when: number): Platform => {
    const l = used.get(id);
    if (!l) return 'unknown';
    let now = l[0].platform;
    for (const c of l) if (c.at <= when) now = c.platform;
    return now;
  };
  const people = data.people
    .filter((p) => at(p.id, start) === pick || used.get(p.id)?.some((c) => c.platform === pick && c.at >= start))
    // Someone who joined on the other kind of phone is active here, but is not one more new person.
    .map((p) => (first(p.id) === pick || p.returning ? p : { ...p, returning: true }));
  const ids = new Set(people.map((p) => p.id));
  const here = (id: string, when: number) => ids.has(id) && at(id, when) === pick;
  return {
    ...data,
    people,
    phone: (data.phone ?? []).filter((e) => (e.platform === 'unknown' && e.id !== null ? here(e.id, t(e.ts)) : e.platform === pick)),
    notCounted: data.notCounted?.filter((r) => r.platform === pick),
    activity: data.activity.filter((r) => here(r.id, t(r.hour) + HOUR - 1)),
    overlay: data.overlay.filter((r) => here(r.id, t(r.ts))),
    sessions: data.sessions.filter((r) => here(r.id, t(r.ts))),
    aiCost: data.aiCost.filter((r) => here(r.id, t(r.at))),
    chatReplies: data.chatReplies.filter((r) => here(r.id, t(r.at))),
    chatTurns: data.chatTurns?.filter((r) => here(r.id, t(r.at))),
    overlayCalls: data.overlayCalls.filter((r) => here(r.id, t(r.at))),
    onboarding: data.onboarding.filter((r) => ids.has(r.id)),
    steps: data.steps?.filter((s) => s.account && here(s.id, t(s.ts))),
    versions: data.versions.filter((v) => ids.has(v.id)).map((v) => ((used.get(v.id)?.length ?? 0) > 1 ? { ...v, version: versionOn.get(v.id) ?? v.version } : v)),
  };
}

/** Real people whose kind of phone is not known. Should be 0; the page warns when it is not. */
export function unknownPeople(data: Dataset): number {
  const nameless = new Set((data.phone ?? []).filter((e) => e.id === null && e.platform === 'unknown' && e.event === 'first_open' && !e.team).map((e) => e.install));
  return data.people.filter((p) => !p.team && !data.phoneKinds.has(p.id)).length + nameless.size;
}
