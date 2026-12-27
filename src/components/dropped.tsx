import { useEffect, useRef } from 'react';
import type { OnboardingBoard } from '../../server/board';
import { howLong, int, istTime, plural } from '../format';

/** Everyone who dropped off: who, on which screen, and why as far as the app recorded it. `screen` '' = all screens. */
export function DroppedDialog({ d, screen, setScreen, openUser, onClose }: { d: OnboardingBoard; screen: string; setScreen: (s: string) => void; openUser: (id: string) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (!ref.current?.open) ref.current?.showModal(); }, []);
  const stops = d.screens.filter((s) => s.stopped > 0).sort((a, b) => b.stopped - a.stopped);
  const all = stops.reduce((n, s) => n + s.stopped, 0);
  const here = stops.find((s) => s.screen === screen);
  const list = here ? d.dropped.filter((p) => p.screen === screen) : d.dropped;
  const total = here ? here.stopped : all;
  return (
    <dialog ref={ref} className="wide" aria-label="Who dropped off" onClose={(e) => e.target === ref.current && onClose()} onClick={(e) => e.target === ref.current && ref.current?.close()}>
      <button type="button" className="btn close" onClick={() => ref.current?.close()}>Close</button>
      <h2>{here ? `${plural(total, 'person', 'people')} dropped at “${here.name}”` : `${plural(total, 'person', 'people')} dropped off in setup`}</h2>
      <p className="sub">{list.length < total ? `The newest ${int(list.length)} are shown. ` : ''}The app can’t ask people why they left, so “Why” is what it recorded just before.</p>
      <div className="pick" role="group" aria-label="Screen">
        <button type="button" aria-pressed={!here} onClick={() => setScreen('')}>All {int(all)}</button>
        {stops.map((s) => <button type="button" key={s.screen} aria-pressed={s.screen === screen} onClick={() => setScreen(s.screen)}>{s.name} {int(s.stopped)}</button>)}
      </div>
      <ul className="gone">
        <li className="hd" aria-hidden="true"><span>Who</span><span>Stopped at</span><span>Why</span></li>
        {list.map((p) => (
          <li key={p.key}>
            <span>
              {p.id ? <button type="button" className="who" onClick={() => openUser(p.id!)}>{p.name || 'No name yet'}</button> : <b>Not signed in</b>}
              <small>{p.phone ?? 'Phone not known'}{p.version && ` · app ${p.version}`}</small>
              <small>{istTime(p.at)}</small>
            </span>
            <span><b>{p.where}</b>{p.ms !== null && <small>Spent {howLong(p.ms)} there</small>}{p.last && <small>Then went back to “{p.last}” and left</small>}</span>
            <span className={p.sure ? 'sure' : ''}>{p.why}</span>
          </li>
        ))}
      </ul>
    </dialog>
  );
}
