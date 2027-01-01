/**
 * Phones that are not one more person (24 Dec 2026). Every upload to Google Play is opened by Google's own test
 * phones, some of them signed in, and each one looked like a new install that gave up.
 */

/** Google Play's test phones name themselves this. The phone people buy is sold under IN20xx model numbers. */
const PLAY_TEST_MODELS = new Set(['oneplus8pro']);

import type { Dataset, Platform } from './types';

type Details = Record<string, unknown>;

export const isPlayTestPhone = (d: Details | null | undefined): boolean =>
  typeof d?.device_model === 'string' && PLAY_TEST_MODELS.has(d.device_model.toLowerCase());

/** What the phone says it is. Nothing else is taken as proof. */
export const platformIn = (d: Details | null | undefined): Platform => (d?.platform === 'ios' || d?.platform === 'android' ? d.platform : 'unknown');

/** iPhones that first showed up before the App Store release: the only way to get the app then was from us. */
export function iphoneTesters(rows: { install: string; ts: string; platform: Platform }[], storeFrom: string | null | undefined): Set<string> {
  const from = storeFrom ? Date.parse(storeFrom) : Infinity;
  const first = new Map<string, number>();
  for (const r of rows) if (r.platform === 'ios') first.set(r.install, Math.min(first.get(r.install) ?? Infinity, Date.parse(r.ts)));
  return new Set([...first].filter(([, at]) => at < from).map(([install]) => install));
}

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

const FRESH_MS = 5 * 60_000;
/**
 * Installs that are not one more person, found by hand on 27 Dec 2026. Named by the second they first opened:
 * a build from Play's internal track before that version was public; a first try, reinstalled 4 minutes later
 * by someone who then got in (their app sent no phone model); and someone from before the start who came back.
 */
const NOT_NEW = new Set(['2026-12-22T23:07:59+05:30', '2026-12-23T22:55:59+05:30', '2026-12-24T19:55:19+05:30'].map((at) => Date.parse(at) / 1000));

/**
 * Someone who removes Keefie and installs it again is one person. Without an account the phone is all there is to go
 * on: the same model on the same Android opens Keefie for the first time within 5 minutes of the old install's last
 * sign of life. The old one is not counted. Also returns the installs listed above.
 */
export function notNew(rows: Seen[]): Set<string> {
  const installs = new Map<string, { phone: string | null; id: string | null; open: number | null; last: number }>();
  for (const r of rows) {
    const at = Date.parse(r.ts);
    const p = installs.get(r.install) ?? installs.set(r.install, { phone: null, id: null, open: null, last: at }).get(r.install)!;
    if (typeof r.d.device_model === 'string') p.phone ??= `${r.d.device_model.toLowerCase()}|${String(r.d.os_version ?? '')}`;
    p.id ??= r.id;
    p.last = Math.max(p.last, at);
    if (r.event === 'first_open') p.open = Math.min(p.open ?? at, at);
  }
  const opened = new Map<string, number[]>();
  for (const p of installs.values()) if (p.phone && p.open !== null) (opened.get(p.phone) ?? opened.set(p.phone, []).get(p.phone)!).push(p.open);
  return new Set([...installs].filter(([, p]) => !p.id && p.open !== null
    && (NOT_NEW.has(Math.floor(p.open / 1000)) || (p.phone !== null && opened.get(p.phone)!.some((at) => at > p.last && at - p.last <= FRESH_MS)))).map(([install]) => install));
}

type Seen = { install: string; id: string | null; ts: string; event: string; screen: string | null; d: Details };
const START_OVER_MS = 30 * 60_000;

/**
 * "Start fresh" on the Found-your-account screen deletes the old account and makes a new one. The old account's rows
 * go with it, so its install is left with only the screens before sign-in: one person would count twice, once as
 * someone who never signed in. Returns those older installs: same phone model and Android, opened before the new one.
 */
export function startedFresh(rows: Seen[]): Set<string> {
  const phones = new Map<string, { phone: string | null; id: string | null; from: number; found: number | null; login: boolean; made: number | null }>();
  for (const r of rows) {
    const at = Date.parse(r.ts);
    const p = phones.get(r.install) ?? phones.set(r.install, { phone: null, id: null, from: at, found: null, login: false, made: null }).get(r.install)!;
    if (typeof r.d.device_model === 'string') p.phone ??= `${r.d.device_model.toLowerCase()}|${String(r.d.os_version ?? '')}`;
    p.id ??= r.id;
    p.from = Math.min(p.from, at);
    if (r.screen === 'FoundAccount') p.found = Math.min(p.found ?? at, at);
    if (r.screen === 'StartJourney') p.login = true;
    if (r.event === 'signup_completed') p.made = Math.max(p.made ?? at, at);
  }
  const old = new Set<string>();
  for (const n of phones.values()) {
    if (!n.id || !n.phone || n.found === null || n.made === null || n.made < n.found || n.made - n.found > START_OVER_MS) continue;
    // The newest older install that got as far as signing in: one new account replaces one old one.
    const before = [...phones].filter(([, o]) => !o.id && o.login && o.phone === n.phone && o.from < n.from).sort((a, b) => b[1].from - a[1].from)[0];
    if (before) old.add(before[0]);
  }
  return old;
}

/**
 * Apps before 1.3.6 can change their id in the middle of setup: the first screens arrive under one install, and about
 * half a minute later the same phone goes on under another and signs in. That was two people, one of whom "left at Welcome".
 *
 * Joined only when it is clear: the first half opened Keefie and never signed in, the second signed in and starts within
 * 5 minutes on the same app version and Android. Sometimes the second half says "first open" again, sometimes not. These apps send no phone model, so
 * with two halves that could fit, nothing is joined. Returns first half -> [install, account] of the second.
 */
export function changedId(rows: (Seen & { version: string | null; platform: Platform })[]): Map<string, [string, string]> {
  const installs = new Map<string, { like: string | null; model: boolean; id: string | null; open: boolean; from: number; to: number }>();
  for (const r of rows) {
    const at = Date.parse(r.ts);
    const p = installs.get(r.install) ?? installs.set(r.install, { like: null, model: false, id: null, open: false, from: at, to: at }).get(r.install)!;
    if (r.version && typeof r.d.os_version === 'string') p.like ??= `${r.platform}|${r.version}|${r.d.os_version}`;
    if (typeof r.d.device_model === 'string') p.model = true;
    p.id ??= r.id;
    p.open ||= r.event === 'first_open';
    p.from = Math.min(p.from, at);
    p.to = Math.max(p.to, at);
  }
  const old = [...installs].filter(([, p]) => p.like && !p.model);
  const first = old.filter(([, p]) => p.open && !p.id);
  const second = old.filter(([, p]) => p.id);
  const fits = (a: (typeof old)[number][1], b: (typeof old)[number][1]) => a.like === b.like && b.from >= a.to && b.from - a.to <= FRESH_MS;
  const out = new Map<string, [string, string]>();
  for (const [key, a] of first) {
    // One person's second half can itself be two: with an install id until sign-in, under the account after it.
    const next = second.filter(([, b]) => fits(a, b)).sort((x, y) => x[1].from - y[1].from);
    if (new Set(next.map(([, b]) => b.id)).size !== 1 || first.filter(([, x]) => fits(x, next[0][1])).length !== 1) continue;
    out.set(key, [next[0][0], next[0][1].id!]);
  }
  return out;
}

/** The same data with both halves of such a person under one install and their account. */
export function withOneId(data: Dataset): Dataset {
  const joined = changedId(data.phone ?? []);
  if (!joined.size) return data;
  const account = new Map([...joined.values()].map(([install, id]) => [id, install]));
  return {
    ...data,
    phone: data.phone!.map((e) => {
      const to = joined.get(e.install);
      if (to) return { ...e, install: to[0], id: to[1] };
      // After sign-in these apps send no install id at all, only the account.
      return e.id && e.install.toLowerCase() === e.id.toLowerCase() && account.has(e.id) ? { ...e, install: account.get(e.id)! } : e;
    }),
  };
}
