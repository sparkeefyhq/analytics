/**
 * Phones that are not a person on Android (24 Dec 2026). Every upload to Google Play is opened by Google's own test
 * phones, some of them signed in, and each one looked like a new install that gave up.
 */

/** Google Play's test phones name themselves this. The phone people buy is sold under IN20xx model numbers. */
const PLAY_TEST_MODELS = new Set(['oneplus8pro']);

type Details = Record<string, unknown>;

export const isPlayTestPhone = (d: Details | null | undefined): boolean =>
  typeof d?.device_model === 'string' && PLAY_TEST_MODELS.has(d.device_model.toLowerCase());

/** This dashboard is Android only: an iPhone build being tried out is not an Android install. */
export const isIphone = (d: Details | null | undefined): boolean => d?.platform === 'ios';

type Row = { install: string; id: string | null; ts: string; d: Details };
const NEAR_MS = 6 * 60 * 60_000;

/**
 * Testing a new build means wiping our own phones and often stopping before sign-in, so no account names that install.
 * It is ours when one of our accounts used the same phone model, on the same Android, within six hours of it.
 * Anyone else with that model still counts at any other time, and always once they sign in.
 */
export function ourWipedInstalls(rows: Row[], isTeam: (row: Row) => boolean): Set<string> {
  const phoneOf = (r: Row) => (typeof r.d.device_model === 'string' ? `${r.d.device_model.toLowerCase()}|${String(r.d.os_version ?? '')}` : null);
  const ours = new Map<string, number[]>();
  const unnamed = new Map<string, { phone: string; from: number; to: number }>();
  const named = new Set(rows.filter((r) => r.id).map((r) => r.install));
  for (const r of rows) {
    const phone = phoneOf(r);
    if (!phone) continue;
    const at = Date.parse(r.ts);
    if (isTeam(r)) (ours.get(phone) ?? ours.set(phone, []).get(phone)!).push(at);
    else if (!named.has(r.install)) {
      const u = unnamed.get(r.install);
      if (u) { u.from = Math.min(u.from, at); u.to = Math.max(u.to, at); } else unnamed.set(r.install, { phone, from: at, to: at });
    }
  }
  return new Set([...unnamed].filter(([, u]) => ours.get(u.phone)?.some((at) => at >= u.from - NEAR_MS && at <= u.to + NEAR_MS)).map(([install]) => install));
}
