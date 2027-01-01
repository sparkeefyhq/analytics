import { Fragment, useState } from 'react';
import { CHECKPOINTS, OLD_APP } from '../../server/screens';
import { DroppedDialog } from '../components/dropped';
import { Bars, Empty, Head, type PageProps } from '../components/parts';
import { howLong, int, plural, share } from '../format';
import { biggest, dropOf, stepsOf } from '../steps';

export function OnboardingPage(props: PageProps) {
  const d = props.data.onboarding[props.range];
  const steps = stepsOf(d);
  const drops = biggest(d.screens);
  const lost = d.screens.reduce((n, s) => n + s.stopped, 0);
  /** The open list: everyone who dropped off ('' ), or the people of one screen. */
  const [list, setList] = useState<string | null>(null);
  const part = (n: number) => `${d.started ? (n / d.started) * 100 : 0}%`;
  const phones = d.phones.length > 6 ? [...d.phones.slice(0, 5), d.phones.slice(5).reduce((a, p) => ({ maker: 'Others', reached: a.reached + p.reached, on: a.on + p.on }), { maker: 'Others', reached: 0, on: 0 })] : d.phones;
  const known = d.sources.filter((s) => s.name !== 'Not known');
  return (
    <>
      <Head title="Onboarding" page={props}>Every screen in order: how many people went on, how many dropped, and how long they took.{props.data.counting.ads > 0 && ` ${plural(props.data.counting.ads, 'person', 'people')} from the ads of 28 to 31 Dec ${props.data.counting.ads === 1 ? 'is' : 'are'} left out.`}</Head>
      <section className="key" aria-label="Total drop-off">
        <div className="key-grid four">
          <button type="button" className="first loss" disabled={lost === 0} onClick={() => setList('')}>
            <b>{dropOf(lost, d.started).dropped}</b>
            <span>total drop-off</span>
            <small>{d.started === 0 ? 'Nobody has started setup yet' : `${int(lost)} of ${plural(d.started, 'person', 'people')} who started setup gave up`}</small>
            {lost > 0 && <em>See who and why</em>}
          </button>
          <div><b>{int(d.started)}</b><span>started setup</span></div>
          <div><b>{int(d.finished)}</b><span>finished setup ({share(d.finished, d.started)})</span></div>
          <div><b>{howLong(d.usualMs)}</b><span>usual time to finish</span></div>
        </div>
      </section>
      <section className="card">
        <div>
          <h2>Where people stop</h2>
          {(d.stillGoing > 0 || d.older > 0) && (
            <p className="sub">
              {d.stillGoing > 0 && `${plural(d.stillGoing, 'person is', 'people are')} still going through setup, so they aren’t counted as stopped. `}
              {d.older > 0 && `${int(d.older)} of ${int(d.started)} used ${props.data.platform === 'ios' ? 'an iPhone app that doesn’t send times for each screen yet' : 'an older app (Android before 1.3.6), which doesn’t send times for each screen'}.`}
            </p>
          )}
        </div>
        {steps.length === 0 ? <Empty>Waiting for the first person to start setup.</Empty> : (
          <>
            {drops.length > 0 && (
              <div className="drops">
                {drops.map((s, i) => (
                  <button type="button" key={s.screen} onClick={() => setList(s.screen)}>
                    <span>{['Most people lost', 'Second most', 'Third most'][i]}</span>
                    <b>{dropOf(s.stopped, s.reached).dropped}</b>
                    <strong>{s.name}</strong>
                    <small>{int(s.stopped)} of {plural(s.reached, 'person', 'people')} stopped here</small>
                    <em>See who and why</em>
                  </button>
                ))}
              </div>
            )}
            <div className="steps">
              <div className="step hd">
                <span>Screen</span>
                <span className="keys"><i className="in" />Still in setup<i className="out" />Dropped here</span>
                <span>Reached</span><span>Went on</span><span>Dropped</span><span>Time</span><span className="total">Total drop-off</span>
              </div>
              {steps.map((s, i) => {
                const { dropped, wentOn } = dropOf(s.stopped, s.reached);
                return (
                  <Fragment key={s.screen}>
                    {(i === 0 || s.checkpoint !== steps[i - 1].checkpoint) && <div className="cp">{s.checkpoint ? `${s.checkpoint}. ${CHECKPOINTS[s.checkpoint]}` : 'Older app'}</div>}
                    <div className={`step ${s.big ? 'big' : ''}`}>
                      <span className="name">{s.name}{s.some && <small>Not everyone sees this</small>}{s.screen === OLD_APP && <small>Apps before 1.3.6 asked other things</small>}</span>
                      <span className="track" aria-hidden="true"><i className="in" style={{ width: part(s.left) }} />{!s.end && s.stopped > 0 && <i className="out" style={{ width: part(s.stopped) }} />}</span>
                      <span data-l="Reached">{int(s.reached)}</span>
                      <span data-l="Went on">{s.end ? 'Finished' : wentOn}</span>
                      <span data-l="Dropped" className={`drop ${!s.end && s.stopped > 0 ? 'some' : ''}`}>{s.end ? '–' : s.stopped === 0 ? <b>{dropped}</b> : <button type="button" aria-label={`${dropped} dropped at ${s.name}. See who and why`} onClick={() => setList(s.screen)}><b>{dropped}</b><small>{plural(s.stopped, 'person', 'people')}</small></button>}</span>
                      <span data-l="Time">{howLong(s.ms)}</span>
                      <span data-l="Total drop-off" className="total"><b>{dropOf(s.lost, d.started).dropped}</b><small>{int(s.left)} of {int(d.started)} {s.end ? 'finished' : 'left'}</small></span>
                    </div>
                  </Fragment>
                );
              })}
            </div>
            <p className="note">“Dropped” counts people at the screen that stopped them, even if they pressed back before leaving. “Total drop-off” adds up everyone lost so far. Some people skip screens, for example when they already have an account, so “Reached” can go up again.</p>
          </>
        )}
      </section>
      {list !== null && <DroppedDialog d={d} screen={list} setScreen={setList} openUser={props.openUser} onClose={() => setList(null)} />}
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
