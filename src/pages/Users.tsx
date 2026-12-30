import { useEffect, useRef, useState } from 'react';
import type { PersonBoard, Stage } from '../../server/board';
import { CountingCard } from '../components/counting';
import { Empty, Head, Skel, Tag, type PageProps } from '../components/parts';
import { ago, downloadCsv, int, istTime, one, plural } from '../format';

const STAGES: [Stage, string, 'fix' | 'watch' | 'pur' | 'good'][] = [
  ['setup', 'Stuck in setup', 'fix'], ['nobubble', 'Never tapped the bubble', 'watch'], ['noreply', 'Tried it, never put a reply in a chat', 'watch'],
  ['once', 'Put a reply in a chat on one day', 'pur'], ['regular', 'Using it again and again', 'good'],
];
const stageOf = (s: Stage) => STAGES.find(([k]) => k === s)!;
const PAGE = 50;

export function UsersPage({ data, openUser, go }: PageProps) {
  const [stage, setStage] = useState<Stage | 'all'>('all');
  const [find, setFind] = useState('');
  const [show, setShow] = useState(PAGE);
  const term = find.trim().toLowerCase();
  const rows = data.users.filter((u) => (stage === 'all' || u.stage === stage) && (!term || (u.name ?? '').toLowerCase().includes(term) || u.id === term));
  const download = () => downloadCsv(`keefie-users-${new Date().toISOString().slice(0, 10)}.csv`, [
    ['Name', 'Id', 'Joined', 'Where they are', 'Last thing they did', 'Last seen', 'Bubble taps (30 days)', 'Days used (30 days)', 'Put in chat (30 days)', 'Sent for sure (30 days)', 'Main app'],
    ...rows.map((u) => [u.name, u.id, u.joinedAt, stageOf(u.stage)[1], u.last, u.lastAt, u.times, u.usedDays, u.used, u.sent, u.app]),
  ]);
  return (
    <>
      <Head title="Users"><b>{plural(data.usersTotal + data.neverSignedIn, 'person', 'people')}</b> in all{data.countFrom && ` since ${new Date(data.countFrom).toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' })}`}: {int(data.usersTotal)} with an account and {int(data.neverSignedIn)} who installed Keefie and never signed in. The list shows the ones with an account. Pick a group, or click a name. {data.audience === 'external' && data.version === 'all' && data.source === 'all' && <a className="go" href="#how-we-count">See how we count</a>}</Head>
      <div className="stages" role="group" aria-label="Groups">
        {([['all', 'With an account'], ...STAGES] as [Stage | 'all', string][]).map(([k, label]) => (
          <button key={k} type="button" aria-pressed={stage === k} onClick={() => { setStage(k); setShow(PAGE); }}>
            <b>{int(k === 'all' ? data.usersTotal : data.stages[k])}</b><span>{label}</span>
          </button>
        ))}
        <button type="button" onClick={() => go('onboarding')}><b>{int(data.neverSignedIn)}</b><span>Never signed in. See onboarding</span></button>
      </div>
      <section className="card">
        {data.users.length === 0 ? <Empty>The first person who signs in appears here.</Empty> : (
          <>
            <div className="tools">
              <input type="search" value={find} onChange={(e) => { setFind(e.target.value); setShow(PAGE); }} placeholder="Search a name" aria-label="Search a name" />
              <button type="button" className="btn" onClick={download}>Download this list</button>
            </div>
            {rows.length === 0 ? <Empty>Nobody here.</Empty> : (
              <table className="stack">
                <thead><tr><th>Name</th><th>Where they are</th><th>Last thing they did</th><th>Last 7 days</th><th>Last seen</th></tr></thead>
                <tbody>
                  {rows.slice(0, show).map((u) => (
                    <tr key={u.id}>
                      <td data-l="Name"><button type="button" className="who" onClick={() => openUser(u.id)}>{u.name ?? 'No name yet'}</button></td>
                      <td data-l="Where"><Tag tone={stageOf(u.stage)[2]}>{stageOf(u.stage)[1]}</Tag></td>
                      <td data-l="Last did">{u.last}</td>
                      <td data-l="Last 7 days"><span className="dots" role="img" aria-label={`Active ${u.days.filter(Boolean).length} of the last 7 days`}>{u.days.map((d, i) => <i key={i} className={`d${d}`} />)}</span></td>
                      <td data-l="Last seen">{u.lastAt ? ago(u.lastAt) : '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {rows.length > show && <button type="button" className="btn more" onClick={() => setShow(show + PAGE)}>Show more ({int(rows.length - show)} left)</button>}
            {data.usersTotal > data.users.length && <p className="note">The list and the download hold the {int(data.users.length)} people seen most recently.</p>}
            <p className="note">Dark squares are bubble days, light purple ones are app-only days.</p>
          </>
        )}
      </section>
      {data.neverSignedIn > 0 && <p className="sub">{plural(data.neverSignedIn, 'install', 'installs')} never signed in. They have no name, so they aren’t in this list.</p>}
      <CountingCard data={data} />
    </>
  );
}

/** One person: what they did, in order. Never what they wrote. */
export function PersonDialog({ id, onClose, onSignedOut }: { id: string; onClose: () => void; onSignedOut: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [p, setP] = useState<PersonBoard | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (!ref.current?.open) ref.current?.showModal(); }, []);
  useEffect(() => {
    let live = true;
    setP(null);
    setError(null);
    fetch(`/api/user?id=${encodeURIComponent(id)}`, { credentials: 'same-origin' })
      .then(async (r) => {
        if (r.status === 401) return onSignedOut();
        const body = await r.json();
        if (!live) return;
        if (r.ok) setP(body as PersonBoard);
        else setError(body.error ?? 'Could not load this person.');
      })
      .catch(() => live && setError('Could not load this person.'));
    return () => { live = false; };
  }, [id, onSignedOut]);
  const facts = p && [p.app && `Mostly in ${p.app}`, p.mood && `favourite mood: ${p.mood.replace(/_/g, ' ')}`, p.writesTo && `usually writes to: ${p.writesTo}`].filter(Boolean).join(' · ');
  return (
    <dialog ref={ref} aria-label="What this person did" onClose={onClose} onClick={(e) => e.target === ref.current && ref.current?.close()}>
      <button type="button" className="btn close" onClick={() => ref.current?.close()}>Close</button>
      {error && <><h2>Not found</h2><p className="sub">{error}</p></>}
      {!p && !error && <><Skel h={24} w={160} /><div style={{ marginTop: 24 }}><Skel h={220} /></div></>}
      {p && (
        <>
          <h2>{p.name ?? 'No name yet'}</h2>
          <p className="sub">{[p.phone && `${p.phone} phone`, p.version && `app ${p.version}`, p.returning ? 'joined before we started counting' : `joined ${istTime(p.joinedAt)}`, p.team && 'team account'].filter(Boolean).join(' · ')}</p>
          {p.times > 0 && (
            <>
              <div className="use sm">
                <div><b>{int(p.times)}</b><span>times in 30 days</span></div>
                <div><b>{one(p.perDayUsed)}</b><span>per day used</span></div>
                <div><b>{int(p.used)}</b><span>put in chat</span></div>
                <div><b>{int(p.sent)}</b><span>sent for sure</span></div>
              </div>
              {facts && <p className="sub" style={{ marginTop: 12 }}>{facts}</p>}
            </>
          )}
          {p.timeline.length === 0 ? <Empty>Nothing recorded yet.</Empty> : (
            <ol className="tl">
              {p.earlier > 0 && <li><time /><span className="note">{plural(p.earlier, 'earlier step is', 'earlier steps are')} not shown.</span></li>}
              {p.timeline.map((i, n) => <li key={n}><time dateTime={i.at}>{istTime(i.at)}</time><span className={i.tone}>{i.text}{i.times ? ` (${i.times} times)` : ''}</span></li>)}
            </ol>
          )}
          <p className="note">Shows what they did, never what they wrote.</p>
        </>
      )}
    </dialog>
  );
}
