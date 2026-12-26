import type { Joined } from '../../server/board';
import { int, plural, share } from '../format';
import { dayName, rate, rateBetween, readyOn, type Kind } from '../returns';

export const MAIN_DAYS = [1, 7, 30];
/** Below this many people one person moves the number a lot. */
const FEW = 20;

/** Day 1, day 7 and day 30, side by side. With `between`, only the days in it count: [first, last] India day. */
export function ReturnCards({ joined, today, kind, between }: { joined: Joined[]; today: number; kind: Kind; between?: [number, number] }) {
  return (
    <div className="returns">
      {MAIN_DAYS.map((k) => {
        const r = between ? rateBetween(joined, between[0], between[1], kind, k) : rate(joined, today, kind, k);
        const ready = readyOn(joined, k);
        return (
          <div key={k} className={r.d ? '' : 'wait'}>
            <span className="k">Day {k}</span>
            <b>{r.d ? share(r.n, r.d) : '–'}</b>
            <span className="track"><i style={{ width: `${r.d ? (r.n / r.d) * 100 : 0}%` }} /></span>
            <span className="note">
              {r.d ? `${int(r.n)} of ${plural(r.d, 'person', 'people')} came back${between?.[1] === today ? ' so far' : ''}${r.d < FEW ? '. Few people, so it can jump around' : ''}`
                : between && joined.length > 0 && joined[0].day + k <= between[1] ? `Nobody joined ${plural(k, 'day', 'days')} before`
                : ready === null ? 'Nobody has joined in this time' : `First number on ${dayName(ready)}`}
            </span>
          </div>
        );
      })}
    </div>
  );
}
