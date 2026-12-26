import type { Joined } from '../../server/board';
import { int, plural, share } from '../format';
import { dayName, rate, readyOn, type Kind } from '../returns';

export const MAIN_DAYS = [1, 7, 30];
/** Below this many people one person moves the number a lot. */
const FEW = 20;

/** Day 1, day 7 and day 30, side by side. */
export function ReturnCards({ joined, today, kind }: { joined: Joined[]; today: number; kind: Kind }) {
  return (
    <div className="returns">
      {MAIN_DAYS.map((k) => {
        const r = rate(joined, today, kind, k);
        const ready = readyOn(joined, k);
        return (
          <div key={k} className={r.d ? '' : 'wait'}>
            <span className="k">Day {k}</span>
            <b>{r.d ? share(r.n, r.d) : '–'}</b>
            <span className="track"><i style={{ width: `${r.d ? (r.n / r.d) * 100 : 0}%` }} /></span>
            <span className="note">
              {r.d ? `${int(r.n)} of ${plural(r.d, 'person', 'people')} came back${r.d < FEW ? '. Few people so far, so it can jump around' : ''}`
                : ready === null ? 'Nobody has joined in this time' : `First number on ${dayName(ready)}`}
            </span>
          </div>
        );
      })}
    </div>
  );
}
