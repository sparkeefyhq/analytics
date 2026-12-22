import { Bars, Empty, Figures, Head, type PageProps } from '../components/parts';
import { int, one, plural, share } from '../format';

export function InAppPage(props: PageProps) {
  const d = props.data.inapp[props.range];
  return (
    <>
      <Head title="In-app" page={props}>Chats with Keefie inside the app, and which parts of the app people open.</Head>
      <Figures items={[
        { n: int(d.people), label: 'people chatted' },
        { n: int(d.messages), label: 'messages sent' },
        { n: share(d.answered, d.messages), label: 'got a normal answer' },
        { n: int(d.copied), label: 'answers copied' },
        { n: one(d.people ? d.messages / d.people : null), label: props.range === 'day' ? 'messages per person today' : 'messages per person' },
        { n: int(d.limit), label: 'people hit their limit' },
      ]} />
      <div className="two">
        <section className="card">
          <h2>What happened to each message</h2>
          {d.messages === 0 ? <Empty>Waiting for the first message.</Empty>
            : <Bars items={[{ label: 'Answered', n: d.answered }, { label: 'Safety reply', n: d.safety }, { label: 'Failed', n: d.failed }]} text={(b) => `${int(b.n)} (${share(b.n, d.messages)})`} />}
          <p className="note">Counted when Keefie’s server answers. If the internet drops, the app doesn’t tell us, so that message is missing here or shows as answered.</p>
        </section>
        <section className="card">
          <h2>Screens people open</h2>
          {d.screens.length === 0 ? <Empty>Screen visits arrive with app 1.3.6. Waiting for the first one.</Empty> : <Bars items={d.screens} text={(b) => plural(b.n, 'person', 'people')} />}
          <p className="note">The chat and streak tabs count as Home. A chat counts once it is opened.</p>
        </section>
      </div>
    </>
  );
}
