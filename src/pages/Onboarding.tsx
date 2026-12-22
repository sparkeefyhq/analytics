import { Fragment } from 'react';
import { CHECKPOINTS } from '../../server/screens';
import { Bars, Empty, Figures, Head, type PageProps } from '../components/parts';
import { howLong, int, plural, share } from '../format';

export function OnboardingPage(props: PageProps) {
  const d = props.data.onboarding[props.range];
  const most = Math.max(1, ...d.screens.map((s) => s.reached));
  const worst = Math.max(0, ...d.screens.map((s) => s.stopped));
  const phones = d.phones.length > 6 ? [...d.phones.slice(0, 5), d.phones.slice(5).reduce((a, p) => ({ maker: 'Others', reached: a.reached + p.reached, on: a.on + p.on }), { maker: 'Others', reached: 0, on: 0 })] : d.phones;
  const known = d.sources.filter((s) => s.name !== 'Not known');
  return (
    <>
      <Head title="Onboarding" page={props}>Every screen in order: how many people reached it, how many stopped there, and how long they took.</Head>
      <Figures items={[
        { n: int(d.started), label: 'started setup' },
        { n: int(d.finished), label: 'finished setup' },
        { n: share(d.finished, d.started), label: 'of starters finish' },
        { n: howLong(d.usualMs), label: 'usual time to finish' },
      ]} />
      <section className="card">
        <div>
          <h2>Where people stop</h2>
          {(d.stillGoing > 0 || d.older > 0) && (
            <p className="sub">
              {d.stillGoing > 0 && `${plural(d.stillGoing, 'person is', 'people are')} still going through setup, so they aren’t counted as stopped. `}
              {d.older > 0 && `${int(d.older)} of ${int(d.started)} used an app before 1.3.6, which doesn’t send times for each screen.`}
            </p>
          )}
        </div>
        {d.screens.length === 0 ? <Empty>Waiting for the first person to start setup.</Empty> : (
          <div className="rows">
            <div className="r hd"><span>Screen</span><span /><b>Reached</b><em>Stopped here</em><em>Time</em></div>
            {d.screens.map((s, i) => (
              <Fragment key={s.screen}>
                {s.checkpoint !== d.screens[i - 1]?.checkpoint && <div className="cp">{s.checkpoint ? `${s.checkpoint}. ${CHECKPOINTS[s.checkpoint]}` : 'Screens from older apps'}</div>}
                <div className={`r ${worst > 0 && s.stopped === worst ? 'worst' : ''}`}>
                  <span>{s.name}{s.some && <small>Not everyone sees this</small>}</span>
                  <div className="bar"><i style={{ width: `${(s.reached / most) * 100}%` }} /></div>
                  <b>{int(s.reached)}</b>
                  <em>{s.screen === 'Home' ? 'done' : `${int(s.stopped)} (${share(s.stopped, s.reached)})`}</em>
                  <em>{howLong(s.ms)}</em>
                </div>
              </Fragment>
            ))}
          </div>
        )}
      </section>
      <div className="two">
        <section className="card">
          <h2>Accessibility turned on, by phone</h2>
          {phones.length === 0 ? <Empty>Phone brands arrive with app 1.3.6. Waiting for the first one.</Empty>
            : <Bars items={phones.map((p) => ({ label: p.maker, n: p.on, of: p.reached }))} text={(b) => `${int(b.n)} of ${int(b.of ?? 0)}`} />}
        </section>
        <section className="card">
          <h2>Where installs come from</h2>
          {known.length === 0 ? <Empty>Install sources arrive with app 1.3.6. Waiting for the first one.</Empty> : (
            <table>
              <thead><tr><th>Source</th><th className="num">Installs</th><th className="num">Finished setup</th></tr></thead>
              <tbody>{d.sources.slice(0, 12).map((s) => <tr key={s.name}><td>{s.name}</td><td className="num">{int(s.installs)}</td><td className="num">{int(s.finished)} ({share(s.finished, s.installs)})</td></tr>)}</tbody>
            </table>
          )}
        </section>
      </div>
    </>
  );
}
