import type { OnboardingBoard } from '../server/board';
import { OLD_APP } from '../server/screens';

type Screen = OnboardingBoard['screens'][number];
export interface Step extends Screen {
  /** Home is the end: nobody drops there. */
  end: boolean;
  /** People still in setup after this screen, out of everyone who started. Only ever goes down. */
  left: number;
  /** Everyone lost up to and including this screen. At the end: the total drop-off. */
  lost: number;
  /** One of the three screens that lose the most people. */
  big: boolean;
}

const BIG = 3;

/**
 * Setup as a path. "Reached" can go up from one screen to the next, because some people skip screens, so on its own it
 * hides where people are lost. `left` takes away everyone who stopped so far. Screens of older apps come just before
 * Home: people stop there too, and the last step then ends at the people who finished (plus anyone still busy).
 */
export function stepsOf(d: Pick<OnboardingBoard, 'screens' | 'started'>): Step[] {
  const home = d.screens.filter((s) => s.screen === 'Home');
  const order = [...d.screens.filter((s) => s.screen !== 'Home'), ...home];
  const big = new Set(biggest(d.screens).map((s) => s.screen));
  let lost = 0;
  return order.map((s) => {
    const end = s.screen === 'Home';
    if (!end) lost += s.stopped;
    return { ...s, end, lost, left: end ? s.reached : d.started - lost, big: big.has(s.screen) };
  });
}

/** The screens that lose the most people, most first; the higher share first when it is the same number. */
export const biggest = (screens: Screen[]): Screen[] =>
  screens.filter((s) => s.screen !== 'Home' && s.screen !== OLD_APP && s.stopped > 0).sort((a, b) => b.stopped - a.stopped || b.stopped / b.reached - a.stopped / a.reached).slice(0, BIG);

/** Dropped and went on, in whole percents that always add up to 100. */
export function dropOf(stopped: number, reached: number): { dropped: string; wentOn: string } {
  if (!reached) return { dropped: '–', wentOn: '–' };
  const p = (stopped / reached) * 100;
  if (p > 0 && p < 1) return { dropped: '<1%', wentOn: '>99%' };
  if (p > 99 && p < 100) return { dropped: '>99%', wentOn: '<1%' };
  return { dropped: `${Math.round(p)}%`, wentOn: `${100 - Math.round(p)}%` };
}
