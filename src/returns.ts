import type { Joined } from '../server/board';

/** What counts as coming back. */
export type Kind = 'app' | 'bubble';
export type Since = 'all' | '30' | '7';
export interface Rate { n: number; d: number }

/** People who joined in the last `since` days (today included). */
export const pickJoined = (joined: Joined[], today: number, since: Since) => (since === 'all' ? joined : joined.filter((j) => j.day > today - Number(since)));

/** Day k over everyone whose day k is over. Today is never in it: it can still go up. */
export function rate(joined: Joined[], today: number, kind: Kind, k: number): Rate {
  let n = 0;
  let d = 0;
  for (const j of joined) {
    if (j.day + k >= today) continue;
    n += j[kind][k - 1] ?? 0;
    d += j.people;
  }
  return { n, d };
}

/** Day k over everyone whose day k fell between `from` and `to` (India days, both included). */
export function rateBetween(joined: Joined[], from: number, to: number, kind: Kind, k: number): Rate {
  const list = joined.filter((j) => j.day + k >= from && j.day + k <= to);
  return { n: list.reduce((a, j) => a + (j[kind][k - 1] ?? 0), 0), d: list.reduce((a, j) => a + j.people, 0) };
}

/** The India day (number) on which day k first has a finished answer: the day after the first joiners' day k. null = nobody joined. */
export const readyOn = (joined: Joined[], k: number) => (joined.length ? joined[0].day + k + 1 : null);

export interface Row { label: string; people: number; cells: { k: number; rate: Rate | null; soFar: boolean }[] }

/** One row per joining day, or per week (Monday to Sunday). A cell is null until someone in the row has reached that day. */
export function rowsOf(joined: Joined[], today: number, kind: Kind, by: 'day' | 'week', days: number[], label: (day: number) => string): Row[] {
  const groups = new Map<number, Joined[]>();
  // India day 0 is Thursday 1 January 1970, so Monday is day 4.
  for (const j of joined) {
    const start = by === 'day' ? j.day : j.day - ((((j.day - 4) % 7) + 7) % 7);
    (groups.get(start) ?? groups.set(start, []).get(start)!).push(j);
  }
  return [...groups].sort((a, b) => b[0] - a[0]).map(([start, list]) => ({
    label: by === 'day' ? label(start) : `${label(start)} – ${label(Math.min(start + 6, today))}`,
    people: list.reduce((a, j) => a + j.people, 0),
    cells: days.map((k) => {
      const reached = list.filter((j) => j[kind][k - 1] !== null && j[kind][k - 1] !== undefined);
      return {
        k, soFar: reached.some((j) => j.day + k === today),
        rate: reached.length ? { n: reached.reduce((a, j) => a + j[kind][k - 1]!, 0), d: reached.reduce((a, j) => a + j.people, 0) } : null,
      };
    }),
  }));
}
export const dayName = (day: number) => new Date(day * 86_400_000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
