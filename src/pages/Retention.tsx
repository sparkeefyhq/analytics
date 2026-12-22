import { Columns, Empty, Figures, Head, Tag, type PageProps } from '../components/parts';
import { int, plural, share } from '../format';

export function RetentionPage({ data }: PageProps) {
  const r = data.retention;
  const cols = r.cohorts[0]?.back.length ?? 0;
  return (
    <>
      <Head title="Retention">Do people come back? Each row is everyone who joined on that day.</Head>
      <Figures items={[
        { n: share(r.nextDay.n, r.nextDay.d), label: 'came back the next day' },
        { n: share(r.again.n, r.again.d), label: 'of reply users used one on another day' },
        { n: int(r.active.today), label: 'active today' },
        { n: int(r.active.week), label: 'active in 7 days' },
        { n: int(r.active.month), label: 'active in 30 days', extra: r.active.month > 0 && <Tag tone="pur">{share(r.active.today, r.active.month)} active today</Tag> },
      ]} />
      <section className="card">
        <div><h2>Came back, by joining day</h2><p className="sub">The last 14 joining days. A dashed box is today, so that number can still go up.</p></div>
        {r.cohorts.length === 0 ? <Empty>Nobody has joined in the last 14 days. The first “next day” number appears the day after someone joins.</Empty> : (
          <div className="scroll">
            <table className="heat">
              <thead><tr><th>Joined</th><th>People</th>{Array.from({ length: cols }, (_, i) => <th key={i}>Day {i + 1}</th>)}</tr></thead>
              <tbody>
                {r.cohorts.map((c) => (
                  <tr key={c.label}>
                    <td>{c.label}</td>
                    <td><b>{int(c.people)}</b></td>
                    {c.back.map((n, i) => (
                      <td key={i}>{n !== null && <span className={c.soFar === i ? 'partial' : ''} title={`${n} of ${plural(c.people, 'person', 'people')}${c.soFar === i ? ' so far' : ''}`} style={{ background: `color-mix(in oklab, var(--purple) ${Math.round((n / c.people) * 60)}%, var(--card))` }}>{share(n, c.people)}</span>}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="card">
        <h2>People active each day</h2>
        {r.days.every((d) => d.n === 0) ? <Empty>Waiting for the first day.</Empty>
          : <Columns label="People active each day" items={r.days.map((d) => ({ label: d.label, n: d.n, tip: `${d.label}: ${plural(d.n, 'person', 'people')}` }))} />}
      </section>
    </>
  );
}
