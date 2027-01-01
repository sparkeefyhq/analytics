import type { Board } from '../../server/board';
import { int, istTime, plural } from '../format';

/** From phones to people, one line per step. Only for the whole number: a version or a source has no steps of its own. */
export function CountingCard({ data }: { data: Board }) {
  const c = data.counting;
  if (data.audience !== 'external' || data.version !== 'all' || data.source !== 'all' || c.opened + c.people === 0) return null;
  const steps: [string, number, string][] = [
    ['Phones that opened Keefie for the first time', c.opened, ''],
    ['Google’s own test phones', c.robots, '−'],
    ['Our team and testers', c.ours, '−'],
    ['People from the ads of 28 to 31 Dec, left out everywhere', c.ads, '−'],
    ['The same person installing again', c.again, '−'],
    ['Account deleted since', c.gone, '−'],
    ['Has an account, but we never saw the first open', c.noOpen, '+'],
    ['New people', c.new, '='],
    ['Joined earlier and came back', c.before, '+'],
    ['People in all', c.people, '='],
  ];
  return (
    <section className="card" id="how-we-count">
      <div>
        <h2>How we get to {plural(c.people, 'person', 'people')}</h2>
        <p className="sub">Someone who installs again counts once: always when they sign in, and without an account when it is the same phone model within minutes.{data.countFrom && ` Counted since ${istTime(data.countFrom)}.`}</p>
      </div>
      <table className="sum">
        <tbody>
          {steps.filter(([, n, sign]) => n > 0 || sign === '' || sign === '=').map(([label, n, sign]) => (
            <tr key={label} className={sign === '=' ? 'total' : ''}><th scope="row">{label}</th><td>{sign === '−' || sign === '+' ? `${sign} ` : ''}{int(n)}</td></tr>
          ))}
        </tbody>
      </table>
      {c.quick > 0 && <p className="sub">{int(c.quick)} of the {plural(c.new, 'new person', 'new people')} left within a minute and never signed in.</p>}
      {data.platform !== 'ios' && <p className="note">Google Play shows a higher number. It counts every install, also when Keefie was never opened and when someone installs again, over the last 28 days, on California time. We can only see a phone once Keefie is opened on it with internet.</p>}
    </section>
  );
}
