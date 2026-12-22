import type { Audience } from '../../server/types';
import { HappeningNow } from '../components/live';
import { Columns, Empty, Figures, Tag, Versus, type PageProps } from '../components/parts';
import { int, plural } from '../format';

const LEVEL = { fix: 'Fix now', watch: 'Watch', good: 'Going well' } as const;
const LINK: Record<string, string> = { onboarding: 'See onboarding', overlay: 'See overlay', inapp: 'See in-app', retention: 'See retention', users: 'See users' };
/** What losing someone between two steps means, in words. */
const LOST: Record<string, string> = {
  signed: 'installed Keefie and never signed in', setup: 'signed in and didn’t finish setup', tapped: 'finished setup and never tapped the bubble',
  reply: 'tapped the bubble and never got a reply', used: 'got a reply and never used one', again: 'used a reply on one day only, so far',
};

export function TodayPage({ data, go, openUser, audience }: PageProps & { audience: Audience }) {
  const d = data.today;
  const start = d.path[0].n;
  const lost = d.path.map((s, i) => (i ? d.path[i - 1].n - s.n : 0));
  const worst = Math.max(...lost);
  const worstAt = worst > 0 ? lost.indexOf(worst) : -1;
  const c = d.changes;
  const nothing = start === 0 && data.users.length === 0;
  return (
    <>
      <section className="card hero">
        <div>
          <h1>{nothing ? 'Counting starts now' : `${plural(d.usedWeek, 'person', 'people')} used a Keefie reply in the last 7 days`}</h1>
          <p className="sub">
            {nothing ? 'Everything is at zero. The first install shows up here within about 5 minutes.'
              : worstAt > 0 ? `${int(d.usedWeekNew)} of them installed this week. Of this week’s ${plural(start, 'new install', 'new installs')}, the biggest loss is ${int(worst)} who ${LOST[d.path[worstAt].key]}.`
                : `${int(d.usedWeekNew)} of them installed this week.`}
          </p>
        </div>
        <div>
          <h3 style={{ marginBottom: 12 }}>How far this week’s new installs got</h3>
          <div className="path">
            {d.path.map((s, i) => (
              <div key={s.key} className={i === worstAt ? 'big' : ''}>
                <span>{s.label}</span>
                <span className="track"><i style={{ width: `${start ? (s.n / start) * 100 : 0}%` }} /></span>
                <span className="count"><b>{int(s.n)}</b>{i > 0 && lost[i] > 0 ? ` · ${int(lost[i])} left` : ''}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="card">
        <h2>What needs you</h2>
        <div>
          {d.problems.length === 0 && <Empty>No problems found. A problem shows here once at least {d.minPeople} people reach the same step, so a few people can’t raise a false alarm.</Empty>}
          {d.problems.map((p) => (
            <div className="prob" key={p.key}>
              <Tag tone={p.level}>{LEVEL[p.level]}</Tag>
              <div>
                <h3>{p.title}</h3>
                <p><b>What we see:</b> {p.see}{p.todo && <><br /><b>What to do:</b> {p.todo}</>}</p>
              </div>
              {p.page && <button type="button" className="go" style={{ border: 0, background: 'none', padding: 0 }} onClick={() => go(p.page!)}>{LINK[p.page]}</button>}
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2 className="section-title">Today so far</h2>
        <Figures items={[
          { n: int(c.installs.now), label: 'new installs', extra: <Versus c={c.installs} /> },
          { n: int(c.accounts.now), label: 'new accounts', extra: <Versus c={c.accounts} /> },
          { n: int(c.active.now), label: 'people active', extra: <Versus c={c.active} /> },
          { n: int(c.taps.now), label: 'bubble taps', extra: <Versus c={c.taps} /> },
          { n: int(c.used.now), label: 'replies used', extra: <Versus c={c.used} /> },
        ]} />
      </section>

      <div className="two">
        <HappeningNow audience={audience} openUser={openUser} />
        <section className="card">
          <h2>New installs each day</h2>
          {d.installs.every((x) => x.n === 0) ? <Empty>Waiting for the first install.</Empty>
            : <Columns label="New installs each day" items={d.installs.map((x) => ({ label: x.label, n: x.n, tip: `${x.label}: ${plural(x.n, 'install', 'installs')}` }))} />}
        </section>
      </div>
    </>
  );
}
