/**
 * The first ads (28 to 31 Dec 2026) brought people who opened Keefie and left: none finished setup, and they hid how
 * everyone else was doing. They are counted nowhere, and "How we get to" on Users says how many were left out.
 *
 * Their links carried no name, and no other link ever did, so that plus the days the ads ran is how they are known.
 * Ads from later on need a name in the link and count as usual. Nothing is deleted: take this out and they are back.
 */
import { NO_LINK_NAME, sourceName } from './screens';
import type { Dataset, PhoneEvent } from './types';

export const ADS_FROM = Date.parse('2026-12-28T15:00:00+05:30');
/** The ads were paused on 1 Jan; someone may still open the app later that day. */
export const ADS_UNTIL = Date.parse('2027-01-02T00:00:00+05:30');

type Row = Pick<PhoneEvent, 'install' | 'ts' | 'event' | 'platform' | 'd'>;

/** Installs that came from those ads, with the moment each first opened Keefie. */
export function adInstalls(rows: Row[]): Map<string, number> {
  const opened = new Map<string, number>();
  const nameless = new Set<string>();
  for (const r of rows) {
    if (r.platform !== 'android') continue;
    if (r.event === 'first_open') opened.set(r.install, Math.min(opened.get(r.install) ?? Infinity, Date.parse(r.ts)));
    else if (r.event === 'install_source_received' && sourceName(r.d) === NO_LINK_NAME) nameless.add(r.install);
  }
  return new Map([...opened].filter(([install, at]) => nameless.has(install) && at >= ADS_FROM && at < ADS_UNTIL));
}

/** The same data without the people from those ads. Someone who already had an account before the ad stays. */
export function withoutAds(data: Dataset): Dataset {
  const phone = data.phone ?? [];
  const ads = adInstalls(phone.filter((e) => !e.team));
  if (!ads.size) return data;
  const people = new Map(data.people.map((p) => [p.id, p]));
  const gone = new Set<string>();
  for (const e of phone) {
    if (!e.id || !ads.has(e.install)) continue;
    const p = people.get(e.id);
    if (p && (p.team || p.returning || Date.parse(p.signupAt) < ads.get(e.install)!)) ads.delete(e.install);
    else gone.add(e.id);
  }
  const stays = (r: { id: string }) => !gone.has(r.id);
  return {
    ...data,
    people: data.people.filter(stays),
    phone: phone.filter((e) => !ads.has(e.install) && !(e.id && gone.has(e.id))),
    notCounted: [...(data.notCounted ?? []), ...[...ads].map(([install, at]) => ({ install, ts: new Date(at).toISOString(), platform: 'android' as const, why: 'ad' as const }))],
    activity: data.activity.filter(stays), overlay: data.overlay.filter(stays), sessions: data.sessions.filter(stays), aiCost: data.aiCost.filter(stays),
    chatReplies: data.chatReplies.filter(stays), chatTurns: data.chatTurns?.filter(stays), overlayCalls: data.overlayCalls.filter(stays),
    onboarding: data.onboarding.filter(stays), steps: data.steps?.filter(stays), versions: data.versions.filter(stays),
  };
}
