import { CircleAlert, CircleCheck, Download, MessageCircle, MessageSquarePlus, Send, Sparkles, Users } from 'lucide-react';
import { useState } from 'react';
import type { Period } from '../../server/board';
import type { Audience, PlatformPick } from '../../server/types';
import { HappeningNow } from '../components/live';
import { Columns, Empty, Seg, Tag, Tile, Versus, type PageProps } from '../components/parts';
import { ReturnCards } from '../components/returns';
import { dayName } from '../returns';
import { int, istTime, one, plural, secs, share } from '../format';

const LEVEL = { fix: 'Fix now', watch: 'Watch', good: 'Going well' } as const;
const LINK: Record<string, string> = { onboarding: 'See onboarding', overlay: 'See overlay', inapp: 'See in-app', retention: 'See retention', users: 'See users' };
/** What losing someone between two steps means, in words. */
const LOST: Record<string, string> = {
  signed: 'installed Keefie and never signed in', setup: 'signed in and didn’t finish setup', tapped: 'finished setup and never tapped the bubble',
  reply: 'tapped the bubble and never got a reply', used: 'got a reply and never put one in a chat', again: 'put a reply in a chat on one day only, so far',
};
/** `back`: the first and last India day of the period, counted back from today. */
const WORDS: Record<Period, { title: string; than: string; when: string; joined: string; back: [number, number]; days: number }> = {
  day: { title: 'Today so far', than: 'this time yesterday', when: 'today', joined: 'Who joined today', back: [0, 0], days: 1 },
  yesterday: { title: 'Yesterday', than: 'the day before', when: 'yesterday', joined: 'Who joined yesterday', back: [1, 1], days: 1 },
  // Over more days, a day counts for coming back only once it is over: today would pull it down.
  week: { title: 'The last 7 days', than: 'the 7 days before', when: 'in the last 7 days', joined: 'Who joined in the last 7 days', back: [6, 1], days: 7 },
  month: { title: 'The last 30 days', than: 'the 30 days before', when: 'in the last 30 days', joined: 'Who joined in the last 30 days', back: [29, 1], days: 30 },
};
/** The button picked last, kept while moving between pages. */
let picked: Period = 'day';
const SHOWN = 6;
/** From this share of all taps on, one person pulls the average up and the page says so. */
const ONE_PERSON = 0.4;

export function TodayPage({ data, go, openUser, audience, platform }: PageProps & { audience: Audience; platform: PlatformPick }) {
  const [period, setPeriod] = useState<Period>(picked);
  const [all, setAll] = useState(false);
  const d = data.today;
  const o = d.overview[period];
  const w = WORDS[period];
  const today = data.retention.today;
  const e = o.each;
  // Fewer days than the button says when counting started inside the period.
  const days = w.days === 1 ? 1 : o.chart.length;
  const since = days < w.days && data.countFrom ? dayName(Math.floor((Date.parse(data.countFrom) + 5.5 * 3_600_000) / 86_400_000)) : null;
  const each = w.days === 1 ? 'by hour' : 'each day';
  const start = o.path[0].n;
  const lost = o.path.map((s, i) => (i ? o.path[i - 1].n - s.n : 0));
  const worst = Math.max(...lost);
  const worstAt = worst > 0 ? lost.indexOf(worst) : -1;
  const nothing = d.path[0].n === 0 && data.users.length === 0;
  const unknown = o.used.now - o.sent.now - o.ownWords;
  const alarm = d.problems.find((p) => p.key === 'setup');
  const problems = d.problems.filter((p) => p !== alarm);
  const people = all ? o.newPeople : o.newPeople.slice(0, SHOWN);
  const vs = (c: Parameters<typeof Versus>[0]['c'], bad?: boolean) => <Versus c={c} than={w.than} bad={bad} />;
  return (
    <>
      <div className="head">
        <div>
          <h1>{nothing ? 'Counting starts now' : w.title}</h1>
          <p className="lead">
            {nothing ? 'Everything is at zero. The first install shows up here within about 5 minutes.' : (
              <><b>{plural(o.installs.now, 'person', 'people')}</b> installed Keefie {w.when}, <b>{plural(o.active.now, 'person', 'people')}</b> used it, and <b>{plural(o.used.now, 'reply', 'replies')}</b> went into a chat.{since && ` Counting started on ${since}, so this covers ${plural(days, 'day', 'days')}.`}</>
            )}
          </p>
        </div>
        <Seg<Period> label="Time" value={period} onChange={(p) => { picked = p; setPeriod(p); setAll(false); }} options={[['day', 'Today'], ['yesterday', 'Yesterday'], ['week', '7 days'], ['month', '30 days']]} />
      </div>

      {alarm && (
        <section className={`alarm ${alarm.level}`} role="alert">
          <div><h2>{alarm.title}</h2><p>{alarm.see}</p></div>
          <button type="button" onClick={() => go('onboarding')}>See who and why</button>
        </section>
      )}

      <section className="key" aria-label="How much each person uses it">
        <div className="key-top">
          <div>
            <h2>How much each person uses it</h2>
            <p>
              {e.people === 0 ? `Nobody tapped the bubble ${w.when}${period === 'day' ? ' yet' : ''}.` : `${plural(e.people, 'person', 'people')} tapped the bubble ${w.when}.`}
              {e.people > 2 && e.top / o.taps.now >= ONE_PERSON && ` One of them made ${share(e.top, o.taps.now)} of the taps, so the middle person tells you more.`}
            </p>
          </div>
          <button type="button" onClick={() => go('overlay')}>See overlay</button>
        </div>
        <div className={`key-grid ${w.days > 1 ? 'long' : ''}`}>
          <div className="first">
            <b>{one(e.perDay.now)}</b>
            <span>times a day, per person</span>
            {e.perDay.now !== null && e.perDay.before !== null && <small>{one(e.perDay.before)} {w.than}</small>}
          </div>
          <div><b>{one(e.middle)}</b><span>times a day, for the middle person</span></div>
          <div><b>{one(e.usedPerDay)}</b><span>replies put in a chat a day, per person</span></div>
          {w.days > 1 && <div><b>{one(e.times)}</b><span>times per person in {plural(days, 'day', 'days')}</span></div>}
          {w.days > 1 && <div><b>{one(e.days)}</b><span>days used, out of {days}</span></div>}
        </div>
      </section>

      <section className="tiles" aria-label={w.title}>
        <Tile main icon={Download} n={int(o.installs.now)} label="New installs" note={<>{vs(o.installs)}<span className="vs">{o.accounts.now === 0 ? 'No accounts made' : `${plural(o.accounts.now, 'account', 'accounts')} made`}</span></>} onClick={() => go('onboarding')} />
        <Tile main icon={CircleCheck} n={int(o.setup.now)} label="Finished setup" note={vs(o.setup)} onClick={() => go('onboarding')} />
        <Tile main icon={Users} n={int(o.active.now)} label="People active" note={vs(o.active)} onClick={() => go('users')} />
        <Tile icon={Sparkles} n={int(o.taps.now)} label="Bubble taps" note={vs(o.taps)} onClick={() => go('overlay')} />
        <Tile main icon={MessageSquarePlus} n={int(o.used.now)} label="Put in chat" note={o.taps.now > 0 ? <span className="vs">{share(o.used.now, o.taps.now)} of taps, by {plural(e.usedBy, 'person', 'people')}</span> : vs(o.used)} onClick={() => go('overlay')} />
        <Tile main icon={Send} n={int(o.sent.now)} label="Sent for sure" note={<span className="vs">{o.used.now === 0 ? 'Nothing put in a chat yet' : `${share(o.sent.now, o.used.now)} of those put in a chat${unknown > 0 ? ` · ${int(unknown)} not known` : ''}`}</span>} onClick={() => go('overlay')} />
        <Tile icon={MessageCircle} n={int(o.chats.now)} label="Chats in the app" note={vs(o.chats)} onClick={() => go('inapp')} />
        <Tile icon={CircleAlert} n={int(o.failed.now)} label="Failed taps" warn={o.failed.now > 0} note={<span className="vs">{o.limited > 0 ? `${int(o.limited)} hit the usage limit` : o.taps.now > 0 ? `${share(o.failed.now, o.taps.now)} of taps` : 'No taps yet'}{o.p50 !== null && ` · usual wait ${secs(o.p50)}`}</span>} onClick={() => go('overlay')} />
      </section>

      <div className="two">
        <section className="card">
          <div>
            <h2>How far new installs got</h2>
            <p className="sub">{start === 0 ? `Nobody installed Keefie ${w.when}.` : worstAt > 0 ? `Biggest loss: ${int(worst)} of ${int(start)} ${LOST[o.path[worstAt].key]}.` : 'Nobody has dropped off.'}</p>
          </div>
          {start > 0 && (
            <div className="path">
              {o.path.map((s, i) => (
                <div key={s.key} className={i === worstAt ? 'big' : ''}>
                  <span>{s.label}</span>
                  <span className="track"><i style={{ width: `${(s.n / start) * 100}%` }} /></span>
                  <span className="count"><b>{int(s.n)}</b> {share(s.n, start)}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="card">
          <div>
            <h2>{w.joined}</h2>
            <p className="sub">{o.installs.now > o.newPeople.length ? `The newest ${o.newPeople.length} of ${int(o.installs.now)} installs, and where each one is now.` : 'Every new install, and where each one is now.'}</p>
          </div>
          {o.newPeople.length === 0 ? <Empty>{period === 'day' ? 'Nobody yet today. New installs show up here within about 5 minutes.' : 'Nobody new.'}</Empty> : (
            <ul className="joiners">
              {people.map((p) => (
                <li key={p.key}>
                  <span className={`mark ${p.tone}`} aria-hidden="true" />
                  <span>
                    {p.id ? <button type="button" className="who" onClick={() => openUser(p.id!)}>{p.name || 'No name yet'}</button> : <b>Not signed in</b>}
                    <small>{p.where}</small>
                  </span>
                  <span className="when">{istTime(p.at)}<small>{p.phone ?? 'Phone not known'}</small></span>
                </li>
              ))}
            </ul>
          )}
          {o.newPeople.length > SHOWN && <button type="button" className="btn more" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${o.newPeople.length}`}</button>}
        </section>
      </div>

      <div className="two">
        <section className="card">
          <h2>New installs {each}</h2>
          {o.chart.every((x) => x.installs === 0) ? <Empty>No installs {w.when}{period === 'day' ? ' yet' : ''}.</Empty>
            : <Columns label={`New installs ${each}`} items={o.chart.map((x) => ({ label: x.label, n: x.installs, tip: `${x.label}: ${plural(x.installs, 'install', 'installs')}` }))} />}
        </section>
        <section className="card">
          <div><h2>Bubble taps {each}</h2>{o.failed.now > 0 && <p className="sub">Red means no reply came.</p>}</div>
          {o.chart.every((x) => x.taps === 0) ? <Empty>No taps {w.when}{period === 'day' ? ' yet' : ''}.</Empty>
            : <Columns label={`Bubble taps ${each}`} items={o.chart.map((x) => ({ label: x.label, n: x.taps, bad: x.failed, tip: `${x.label}: ${plural(x.taps, 'tap', 'taps')}${x.failed ? `, ${int(x.failed)} failed` : ''}` }))} />}
        </section>
      </div>

      <section className="card">
        <div className="head">
          <div><h2>Do people come back?</h2><p className="sub">{w.days === 1 ? `People who joined exactly 1, 7 or 30 days before: how many used Keefie ${w.when}?` : `People whose 1st, 7th or 30th day after joining was ${w.when}: how many used Keefie that day?`}</p></div>
          <button type="button" className="go" onClick={() => go('retention')}>See retention</button>
        </div>
        <ReturnCards joined={data.retention.joined} today={today} kind="app" between={[today - w.back[0], today - w.back[1]]} />
      </section>

      <section className="card">
        <div><h2>What needs you</h2><p className="sub">Always about today and the last 7 days, whichever button is on.</p></div>
        <div>
          {problems.length === 0 && <Empty>{alarm ? 'Nothing else found, only the one at the top.' : 'No problems found.'} A problem shows here once at least {d.minPeople} people reach the same step, so a few people can’t raise a false alarm.</Empty>}
          {problems.map((p) => (
            <div className="prob" key={p.key}>
              <Tag tone={p.level}>{LEVEL[p.level]}</Tag>
              <div>
                <h3>{p.title}</h3>
                <p><b>What we see:</b> {p.see}{p.todo && <><br /><b>What to do:</b> {p.todo}</>}</p>
              </div>
              {p.page && <button type="button" className="go" onClick={() => go(p.page!)}>{LINK[p.page]}</button>}
            </div>
          ))}
        </div>
      </section>

      <HappeningNow audience={audience} platform={platform} openUser={openUser} />
    </>
  );
}
