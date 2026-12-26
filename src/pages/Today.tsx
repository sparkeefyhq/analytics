import { CircleAlert, CircleCheck, Download, MessageCircle, Send, Sparkles, UserPlus, Users } from 'lucide-react';
import { useState } from 'react';
import type { Period } from '../../server/board';
import type { Audience } from '../../server/types';
import { HappeningNow } from '../components/live';
import { Columns, Empty, Seg, Tag, Tile, Versus, type PageProps } from '../components/parts';
import { ReturnCards } from '../components/returns';
import { int, istTime, one, plural, secs, share } from '../format';

const LEVEL = { fix: 'Fix now', watch: 'Watch', good: 'Going well' } as const;
const LINK: Record<string, string> = { onboarding: 'See onboarding', overlay: 'See overlay', inapp: 'See in-app', retention: 'See retention', users: 'See users' };
/** What losing someone between two steps means, in words. */
const LOST: Record<string, string> = {
  signed: 'installed Keefie and never signed in', setup: 'signed in and didn’t finish setup', tapped: 'finished setup and never tapped the bubble',
  reply: 'tapped the bubble and never got a reply', used: 'got a reply and never used one', again: 'used a reply on one day only, so far',
};
const WORDS: Record<Period, { title: string; than: string; when: string }> = {
  day: { title: 'Today so far', than: 'this time yesterday', when: 'today' },
  yesterday: { title: 'Yesterday', than: 'the day before', when: 'yesterday' },
  week: { title: 'The last 7 days', than: 'the 7 days before', when: 'in the last 7 days' },
};
const SHOWN = 6;
/** From this share of all taps on, one person pulls the average up and the page says so. */
const ONE_PERSON = 0.4;

export function TodayPage({ data, go, openUser, audience }: PageProps & { audience: Audience }) {
  const [period, setPeriod] = useState<Period>('day');
  const [all, setAll] = useState(false);
  const d = data.today;
  const o = d.overview[period];
  const w = WORDS[period];
  const h = data.habit;
  const e = o.each;
  const start = o.path[0].n;
  const lost = o.path.map((s, i) => (i ? o.path[i - 1].n - s.n : 0));
  const worst = Math.max(...lost);
  const worstAt = worst > 0 ? lost.indexOf(worst) : -1;
  const nothing = d.path[0].n === 0 && data.users.length === 0;
  const people = all ? o.newPeople : o.newPeople.slice(0, SHOWN);
  const vs = (c: Parameters<typeof Versus>[0]['c'], bad?: boolean) => <Versus c={c} than={w.than} bad={bad} />;
  return (
    <>
      <div className="head">
        <div>
          <h1>{nothing ? 'Counting starts now' : w.title}</h1>
          <p className="lead">
            {nothing ? 'Everything is at zero. The first install shows up here within about 5 minutes.' : (
              <><b>{plural(o.installs.now, 'person', 'people')}</b> installed Keefie {w.when}, <b>{plural(o.active.now, 'person', 'people')}</b> used it, and <b>{plural(o.used.now, 'reply', 'replies')}</b> went into a chat.</>
            )}
          </p>
        </div>
        <Seg<Period> label="Time" value={period} onChange={(p) => { setPeriod(p); setAll(false); }} options={[['day', 'Today'], ['yesterday', 'Yesterday'], ['week', '7 days']]} />
      </div>

      <section className="tiles" aria-label={w.title}>
        <Tile icon={Download} n={int(o.installs.now)} label="New installs" note={vs(o.installs)} onClick={() => go('onboarding')} />
        <Tile icon={UserPlus} n={int(o.accounts.now)} label="New accounts" note={vs(o.accounts)} onClick={() => go('users')} />
        <Tile icon={CircleCheck} n={int(o.setup.now)} label="Finished setup" note={vs(o.setup)} onClick={() => go('onboarding')} />
        <Tile icon={Users} n={int(o.active.now)} label="People active" note={vs(o.active)} onClick={() => go('users')} />
        <Tile icon={Sparkles} n={int(o.taps.now)} label="Bubble taps" note={vs(o.taps)} onClick={() => go('overlay')} />
        <Tile icon={Send} n={int(o.used.now)} label="Replies used" note={o.taps.now > 0 ? <span className="vs">{share(o.used.now, o.taps.now)} of taps</span> : vs(o.used)} onClick={() => go('overlay')} />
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
            <h2>{period === 'day' ? 'Who joined today' : period === 'yesterday' ? 'Who joined yesterday' : 'Who joined in the last 7 days'}</h2>
            <p className="sub">Every new install, and where each one is now.</p>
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

      <section className="card">
        <div className="head">
          <div>
            <h2>How much each person uses it</h2>
            <p className="sub">
              {e.people === 0 ? `Nobody tapped the bubble ${w.when}.` : `${plural(e.people, 'person', 'people')} tapped the bubble ${w.when}.`}
              {e.people > 2 && e.top / o.taps.now >= ONE_PERSON && ` One of them made ${share(e.top, o.taps.now)} of the taps, so the middle person tells you more than the average.`}
            </p>
          </div>
          <button type="button" className="go" onClick={() => go('overlay')}>See overlay</button>
        </div>
        <div className="use three">
          <div><b>{one(e.taps)}</b><span>times per person {w.when}, on average</span></div>
          <div><b>{one(e.middle)}</b><span>times for the middle person {w.when}</span></div>
          <div><b>{one(e.used)}</b><span>replies used per person {w.when}</span></div>
          <div><b>{one(h.perDayUsed)}</b><span>times on a day they use it (last 30 days)</span></div>
          <div><b>{one(h.perPerson)}</b><span>times per person in 30 days</span></div>
          <div><b>{one(h.daysUsed)}</b><span>days used in 30 days</span></div>
        </div>
      </section>

      <section className="card">
        <div className="head">
          <div><h2>Do people come back?</h2><p className="sub">Of everyone who made an account, how many used Keefie again 1, 7 and 30 days later.</p></div>
          <button type="button" className="go" onClick={() => go('retention')}>See retention</button>
        </div>
        <ReturnCards joined={data.retention.joined} today={data.retention.today} kind="app" />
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
              {p.page && <button type="button" className="go" onClick={() => go(p.page!)}>{LINK[p.page]}</button>}
            </div>
          ))}
        </div>
      </section>

      <div className="two">
        <section className="card">
          <h2>New installs each day</h2>
          {d.installs.every((x) => x.n === 0) ? <Empty>Waiting for the first install.</Empty>
            : <Columns label="New installs each day" items={d.installs.map((x) => ({ label: x.label, n: x.n, tip: `${x.label}: ${plural(x.n, 'install', 'installs')}` }))} />}
        </section>
        <HappeningNow audience={audience} openUser={openUser} />
      </div>
    </>
  );
}
