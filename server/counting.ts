/** From phones that opened Keefie to people, step by step, so anyone can see why this is not the Google Play number. */
import { buildInstalls } from './installs';
import { onPlatform, unknownPeople } from './platform';
import type { Dataset, Platform } from './types';

/** opened = robots + ours + gone + ads + again + new - noOpen, and people = new + before. */
export interface Counting {
  /** Different installs that were opened for the first time. */
  opened: number;
  robots: number;
  ours: number;
  /** Their account has been deleted, or is left out by hand. */
  gone: number;
  /** Came from the first ads, which are left out everywhere (ads.ts). */
  ads: number;
  /** The same person installing again, or someone who already had an account. */
  again: number;
  /** New people. */
  new: number;
  /** Of the new people, those whose first open we never saw (blocked, or an old app). They have an account. */
  noOpen: number;
  /** Joined before counting started and came back. */
  before: number;
  people: number;
  /** Of the new people: opened it, never signed in, and were gone within a minute. */
  quick: number;
}

const QUICK_MS = 60_000;

export function countingOf(data: Dataset): Counting {
  const opened = new Map<string, boolean>();
  const account = new Map(data.people.map((p) => [p.id, p.team]));
  for (const e of data.phone ?? []) if (e.event === 'first_open') opened.set(e.install, opened.get(e.install) ?? false);
  for (const e of data.phone ?? []) if (opened.has(e.install) && ((e.id ? account.get(e.id) : undefined) ?? (e.team || e.d.test_device === true))) opened.set(e.install, true);
  const left = (data.notCounted ?? []).filter((r) => !opened.has(r.install));
  const people = buildInstalls(data).filter((i) => !i.team);
  const seen = people.filter((i) => opened.has(i.key)).length;
  const ours = [...opened].filter(([key, team]) => team && !people.some((i) => i.key === key)).length;
  const before = data.people.filter((p) => !p.team && p.returning).length;
  return {
    opened: opened.size + left.length,
    robots: left.filter((r) => r.why === 'robot').length, gone: left.filter((r) => r.why === 'gone').length, ads: left.filter((r) => r.why === 'ad').length,
    ours, again: opened.size - ours - seen,
    new: people.length, noOpen: people.length - seen, before, people: people.length + before,
    quick: people.filter((i) => i.user === null && i.lastAt - i.at < QUICK_MS).length,
  };
}

/** Real people on each kind of phone. Someone who uses both is in both. */
export const peopleOn = (data: Dataset): Record<Platform, number> => ({ unknown: unknownPeople(data), android: countingOf(onPlatform(data, 'android')).people, ios: countingOf(onPlatform(data, 'ios')).people });
