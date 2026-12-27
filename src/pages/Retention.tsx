import { useState } from 'react';
import { Columns, Empty, Figures, Head, Seg, Tag, type PageProps } from '../components/parts';
import { MAIN_DAYS, ReturnCards } from '../components/returns';
import { int, plural, share } from '../format';
import { dayName, pickJoined, rate, rowsOf, type Kind, type Since } from '../returns';

const TABLE_DAYS = [1, 2, 3, 4, 5, 6, 7, 14, 30];
const ROWS = 14;

export function RetentionPage({ data }: PageProps) {
  const [kind, setKind] = useState<Kind>('app');
  const [since, setSince] = useState<Since>('all');
  const [by, setBy] = useState<'day' | 'week'>('day');
  const [all, setAll] = useState(false);
  const r = data.retention;
  const joined = pickJoined(r.joined, r.today, since);
  const curve = Array.from({ length: 30 }, (_, i) => ({ k: i + 1, ...rate(joined, r.today, kind, i + 1) })).filter((c) => c.d > 0);
  const rows = rowsOf(joined, r.today, kind, by, TABLE_DAYS, dayName);
  const shown = all ? rows : rows.slice(0, ROWS);
  const did = kind === 'app' ? 'opened Keefie or used the bubble' : 'used the bubble';
  return (
    <>
      <Head title="Retention">Do people come back after the day they joined? Joined means they made an account.</Head>

      <section className="filters" aria-label="Filters">
        <div><span>Came back means</span><Seg<Kind> label="Came back means" value={kind} onChange={setKind} options={[['app', 'Any use'], ['bubble', 'Used the bubble']]} /></div>
        <div><span>People who joined</span><Seg<Since> label="People who joined" value={since} onChange={setSince} options={[['all', 'Any day'], ['30', 'Last 30 days'], ['7', 'Last 7 days']]} /></div>
        <p>To pick an app version, real people or your team, use “Who is counted”.</p>
      </section>

      <section className="card">
        <div><h2>Day 1, day 7 and day 30</h2><p className="sub">The share of people who {did} exactly that many days after joining. A day counts only once it is over, so today never pulls a number down.</p></div>
        <ReturnCards joined={joined} today={r.today} kind={kind} />
      </section>

      <section className="card">
        <div><h2>Day by day after joining</h2><p className="sub">The share who came back on each day after joining. When the bars stop falling, the people who are left are staying.</p></div>
        {curve.length === 0 ? <Empty>The first number appears two days after someone joins.</Empty>
          : <Columns label="Share who came back, by day after joining" items={curve.map((c) => ({ label: `${c.k}`, n: (c.n / c.d) * 100, show: share(c.n, c.d), tip: `Day ${c.k}: ${share(c.n, c.d)} (${int(c.n)} of ${int(c.d)})` }))} />}
      </section>

      <section className="card">
        <div className="head">
          <div><h2>By joining {by}</h2><p className="sub">Newest first. A dashed box includes today, so it can still go up.</p></div>
          <Seg<'day' | 'week'> label="Rows" value={by} onChange={setBy} options={[['day', 'By day'], ['week', 'By week']]} />
        </div>
        {rows.length === 0 ? <Empty>Nobody joined in this time.</Empty> : (
          <div className="scroll">
            <table className="heat">
              <thead><tr><th>Joined</th><th>People</th>{TABLE_DAYS.map((k) => <th key={k} className={MAIN_DAYS.includes(k) ? 'main' : ''}>Day {k}</th>)}</tr></thead>
              <tbody>
                {shown.map((row) => (
                  <tr key={row.label}>
                    <td>{row.label}</td>
                    <td><b>{int(row.people)}</b></td>
                    {row.cells.map((c) => (
                      <td key={c.k}>{c.rate ? (
                        <span className={c.soFar ? 'partial' : ''} title={`${int(c.rate.n)} of ${plural(c.rate.d, 'person', 'people')}${c.soFar ? ' so far' : ''}`} style={{ background: `color-mix(in oklab, var(--purple) ${Math.round((c.rate.n / c.rate.d) * 60)}%, var(--card))` }}>{share(c.rate.n, c.rate.d)}</span>
                      ) : <span className="none" aria-label="Not yet">·</span>}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > ROWS && <button type="button" className="btn more" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${rows.length}`}</button>}
      </section>

      <section>
        <h2 className="section-title">Everyone, not filtered above</h2>
        <Figures items={[
          { n: int(r.active.today), label: 'active today' },
          { n: int(r.active.week), label: 'active in 7 days' },
          { n: int(r.active.month), label: 'active in 30 days', extra: r.active.month > 0 && <Tag tone="pur">{share(r.active.today, r.active.month)} active today</Tag> },
          { n: share(r.again.n, r.again.d), label: 'who put a reply in a chat did it again on another day' },
        ]} />
      </section>
      <section className="card">
        <h2>People active each day</h2>
        {r.days.every((d) => d.n === 0) ? <Empty>Waiting for the first day.</Empty>
          : <Columns label="People active each day" items={r.days.map((d) => ({ label: d.label, n: d.n, tip: `${d.label}: ${plural(d.n, 'person', 'people')}` }))} />}
      </section>
    </>
  );
}
