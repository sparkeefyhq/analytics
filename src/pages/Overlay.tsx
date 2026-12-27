import { useState } from 'react';
import { Bars, Columns, Empty, Figures, Goal, Head, Tag, type PageProps } from '../components/parts';
import { ago, int, one, plural, secs, share, usd } from '../format';

const SLOW_MS = 3_000;

export function OverlayPage(props: PageProps) {
  const { data } = props;
  const d = data.overlay[props.range];
  const h = data.habit;
  const none = d.taps === 0;
  const total = { app: 'All apps', people: d.people, taps: d.taps, failed: d.failed, replies: d.replies, used: d.used };
  const quiet = [
    d.noAnswer > 0 && `${plural(d.noAnswer, 'tap', 'taps')} where Keefie asked which message to answer or found nothing to answer`,
    d.closed > 0 && `${plural(d.closed, 'tap', 'taps')} closed before a reply came`,
  ].filter(Boolean).join(', and ');
  return (
    <>
      <Head title="Overlay" page={props}>The Keefie bubble inside other apps: does it answer, how fast, and do people use the reply?</Head>
      <Figures items={[
        { n: int(d.taps), label: 'bubble taps' },
        { n: share(d.failed, d.taps), label: 'of taps failed', extra: <Goal ok={none ? null : d.failed / d.taps < 0.03}>under 3%</Goal> },
        { n: share(d.used, d.replies), label: 'of replies were put in a chat' },
        { n: share(d.first, d.used), label: 'put in on the first try', extra: <Goal ok={d.used ? d.first / d.used >= 0.5 : null}>50% or more</Goal> },
        { n: secs(d.p95), label: `slowest 1 in 20${d.p50 === null ? '' : ` (usual wait ${secs(d.p50)})`}`, extra: <Goal ok={d.p95 === null ? null : d.p95 <= SLOW_MS}>3s or less</Goal> },
      ]} />

      <section className="card">
        <div><h2>How often each person uses it</h2><p className="sub">Averages for people who tapped the bubble at least once, over the last 30 days.</p></div>
        <div className="use">
          <div><b>{one(h.todayPerPerson)}</b><span>times per person today</span></div>
          <div><b>{one(h.perDayUsed)}</b><span>times on a day they use it</span></div>
          <div><b>{one(h.perPerson)}</b><span>times per person in 30 days</span></div>
          <div><b>{one(h.daysUsed)}</b><span>days used in 30 days</span></div>
        </div>
        {h.people === 0 ? <Empty>These averages start with the first tap.</Empty> : (
          <div className="two">
            <div><h3>How many times people used it in 30 days</h3><Bars items={h.often} text={(b) => plural(b.n, 'person', 'people')} /></div>
            <div><h3>People using the bubble each day</h3><Columns label="People using the bubble each day" items={data.overlayDays.map((x) => ({ label: x.label, n: x.people, tip: `${x.label}: ${plural(x.people, 'person', 'people')}` }))} /></div>
          </div>
        )}
      </section>

      <div className="two">
        <section className="card">
          <h2>Taps each day</h2>
          <p><Tag tone="pur">No failure</Tag> <Tag tone="fix">Failed</Tag></p>
          {data.overlayDays.every((x) => x.taps === 0) ? <Empty>Waiting for the first tap.</Empty>
            : <Columns label="Taps each day" items={data.overlayDays.map((x) => ({ label: x.label, n: x.taps, bad: x.failed, tip: `${x.label}: ${plural(x.taps, 'tap', 'taps')}, ${int(x.failed)} failed` }))} />}
        </section>
        <section className="card">
          <h2>Why replies failed</h2>
          {d.why.length === 0 ? <Empty>No failures yet.</Empty> : <Bars items={d.why} bad />}
          {quiet && <p className="note">Not counted as failures: {quiet}.</p>}
        </section>
      </div>

      <section className="card">
        <h2>By app</h2>
        {none ? <Empty>Apps appear here as people use the bubble in them.</Empty> : (
          <table className="stack">
            <thead><tr><th>App</th><th className="num">People</th><th className="num">Taps</th><th className="num">Failed</th><th className="num">Put in chat</th><th className="num">Of replies</th></tr></thead>
            <tbody>
              {[...d.apps, total].map((a, i) => {
                const B = i === d.apps.length ? 'b' : 'span';
                return (
                  <tr key={a.app}>
                    <td data-l="App"><b>{a.app}</b></td>
                    <td className="num" data-l="People"><B>{int(a.people)}</B></td>
                    <td className="num" data-l="Taps"><B>{int(a.taps)}</B></td>
                    <td className="num" data-l="Failed"><B>{int(a.failed)} ({share(a.failed, a.taps)})</B></td>
                    <td className="num" data-l="Put in chat"><B>{int(a.used)}</B></td>
                    <td className="num" data-l="Of replies"><B>{share(a.used, a.replies)}</B></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <section>
        <h2 className="section-title">What happened to the replies</h2>
        {d.used > 0 && (
          <div className="card fate">
            <p className="sub">Of {plural(d.used, 'reply', 'replies')} put in a chat. We mostly see what was sent when someone opens the bubble in that chat again, so the real number sent is probably higher.</p>
            <Bars items={[
              { label: 'Sent for sure', n: d.sent, of: d.used },
              { label: 'Sent their own words', n: d.ownWords, of: d.used },
              { label: 'Not known', n: d.used - d.sent - d.ownWords, of: d.used },
            ]} text={(b) => `${int(b.n)} (${share(b.n, d.used)})`} />
          </div>
        )}
        <Figures items={[
          { n: int(d.inserted), label: 'put straight into the chat' },
          { n: int(d.copied), label: 'copied instead' },
          { n: int(d.used - d.first), label: 'put in after asking again' },
          { n: one(d.touches), label: 'touches per visit to the bubble' },
          { n: usd(d.costPerReply), label: `cost per reply${d.costTotal ? ` · ${usd(d.costTotal)} in total` : ''}` },
        ]} />
        {d.notPut > 0 && <p className="sub">{plural(d.notPut, 'reply', 'replies')} couldn’t be put in the chat box, so Keefie copied it instead: {d.whyNotPut.map((w) => `${w.label} (${w.n})`).join(', ')}.</p>}
      </section>

      <section className="card">
        <div><h2>Reply speed, last 24 hours</h2><p className="sub">Slowest 1 in 20 replies, in seconds, for every two hours. Red is over the 3-second goal.</p></div>
        {data.speed.every((s) => s.p95 === null) ? <Empty>No replies in the last 24 hours.</Empty>
          : <Columns label="Reply speed by hour" items={data.speed.map((s) => ({ label: s.label, n: (s.p95 ?? 0) / 1000, allBad: (s.p95 ?? 0) > SLOW_MS, show: secs(s.p95), tip: s.p95 === null ? `From ${s.label}: no replies` : `From ${s.label}: ${secs(s.p95)}, ${plural(s.n, 'reply', 'replies')}` }))} />}
      </section>

      <WhoUses {...props} />
    </>
  );
}

const PAGE = 50;

function WhoUses({ data, openUser }: PageProps) {
  const [find, setFind] = useState('');
  const [app, setApp] = useState('');
  const [show, setShow] = useState(PAGE);
  const everyone = data.users.filter((u) => u.times > 0).sort((a, b) => b.times - a.times);
  const apps = [...new Set(everyone.map((u) => u.app).filter((a): a is string => a !== null))].sort();
  const rows = everyone.filter((u) => (!app || u.app === app) && (!find || (u.name ?? '').toLowerCase().includes(find.trim().toLowerCase())));
  return (
    <section className="card">
      <div className="head">
        <div><h2>Who uses the bubble</h2><p className="sub">The last 30 days. Click a name to see what they did.</p></div>
        {everyone.length > 0 && (
          <div className="tools">
            <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search a name" aria-label="Search a name" />
            <select value={app} onChange={(e) => setApp(e.target.value)} aria-label="Filter by app"><option value="">All apps</option>{apps.map((a) => <option key={a}>{a}</option>)}</select>
          </div>
        )}
      </div>
      {everyone.length === 0 ? <Empty>The first person to tap the bubble appears here.</Empty> : rows.length === 0 ? <Empty>Nobody matches that.</Empty> : (
        <table className="stack">
          <thead><tr><th>Name</th><th className="num">Times</th><th className="num">Per day used</th><th className="num">Put in chat</th><th className="num">Sent for sure</th><th>Main app</th><th>Last used</th></tr></thead>
          <tbody>
            {rows.slice(0, show).map((u) => (
              <tr key={u.id}>
                <td data-l="Name"><button type="button" className="who" onClick={() => openUser(u.id)}>{u.name ?? 'No name yet'}</button></td>
                <td className="num" data-l="Times"><b>{int(u.times)}</b></td>
                <td className="num" data-l="Per day used">{one(u.usedDays ? u.times / u.usedDays : null)}</td>
                <td className="num" data-l="Put in chat">{int(u.used)}</td>
                <td className="num" data-l="Sent for sure">{int(u.sent)}</td>
                <td data-l="Main app">{u.app ?? '–'}</td>
                <td data-l="Last used">{u.lastTapAt ? ago(u.lastTapAt) : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {rows.length > show && <button type="button" className="btn more" onClick={() => setShow(show + PAGE)}>Show more ({int(rows.length - show)} left)</button>}
    </section>
  );
}
