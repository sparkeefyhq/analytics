import { useEffect, useRef, useState } from 'react';
import { describeLive, type LiveFeed, type LiveRow } from '../../server/live';
import type { Audience, PlatformPick } from '../../server/types';
import { ago } from '../format';
import { Empty } from './parts';

/** How often the page asks "anything new?" while visible. One small database read per ask; 3 s was too many (15 Nov). */
const POLL_MS = 15_000;
const KEEP = 30;
const ACCOUNT = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** What people are doing right now. Names open that person; phones that never signed in are "Someone new". */
export function HappeningNow({ audience, platform, openUser }: { audience: Audience; platform: PlatformPick; openUser: (id: string) => void }) {
  const [rows, setRows] = useState<LiveRow[]>([]);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [state, setState] = useState<'loading' | 'ok' | 'off'>('loading');

  const seen = useRef(new Set<string>());
  useEffect(() => {
    seen.current = new Set();
    setRows([]);
    setFresh(new Set());
    setState('loading');
    let since: string | null = null;
    let stopped = false;
    const poll = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const q = new URLSearchParams({ audience, platform });
        if (since) q.set('since', since);
        const r = await fetch(`/api/live?${q}`, { credentials: 'same-origin' });
        if (!r.ok) throw new Error(String(r.status));
        const body = (await r.json()) as LiveFeed;
        if (stopped) return;
        const first = since === null;
        since = body.now;
        setState('ok');
        const added = body.rows.filter((x) => !seen.current.has(x.id) && describeLive(x) !== null);
        body.rows.forEach((x) => seen.current.add(x.id));
        if (!added.length) return;
        setRows((cur) => [...added, ...cur].sort((a, b) => b.at.localeCompare(a.at)).slice(0, KEEP));
        if (!first) setFresh(new Set(added.map((x) => x.id)));
      } catch {
        if (!stopped) setState('off');
      }
    };
    poll();
    const timer = setInterval(poll, POLL_MS);
    document.addEventListener('visibilitychange', poll);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', poll);
    };
  }, [audience, platform]);

  return (
    <section className="card">
      <h2 className="live-title">Happening now <i className={state === 'off' ? 'off' : ''} aria-hidden="true" /></h2>
      {state === 'off' && <p className="note">Reconnecting to the live feed…</p>}
      {rows.length === 0 ? (
        state !== 'off' && <Empty>{state === 'loading' ? 'Looking…' : 'Nobody in the last hour. New activity shows up here within seconds.'}</Empty>
      ) : (
        <ul className="feed">
          {rows.map((r) => {
            const d = describeLive(r)!;
            return (
              <li key={r.id} className={fresh.has(r.id) ? 'new' : ''}>
                <span>
                  {!ACCOUNT.test(r.user) ? <b>Someone new</b> : <button type="button" className="who" onClick={() => openUser(r.user)}>{r.name || 'No name yet'}</button>}{' '}
                  <span className={d.tone}>{d.text}</span>
                </span>
                <span className="when">{ago(r.at)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
