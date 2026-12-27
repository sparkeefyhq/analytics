/**
 * "What needs you" on the Today page: the dashboard reads its own numbers and says, in plain words,
 * what is going wrong and what to do. Limits agreed with Sarthak on 22 Dec; change them here only.
 */
export const MIN_PEOPLE = 20;
/** Losing people in setup is said out loud sooner: at 10 people. */
export const MIN_SETUP = 10;
export const LIMITS = {
  setup: { watch: 30, fix: 50 },
  stop: { watch: 15, fix: 25 },
  fail: { watch: 3, fix: 8 },
  slowMs: { watch: 3_000, fix: 6_000 },
  login: { watch: 10, fix: 15 },
  brand: { watch: 15, fix: 30 },
  silentMin: { watch: 15, fix: 30 },
} as const;

export interface Problem {
  key: string;
  level: 'fix' | 'watch' | 'good';
  title: string;
  see: string;
  todo: string | null;
  page: 'onboarding' | 'overlay' | 'inapp' | 'retention' | 'users' | null;
}

export interface Signals {
  /** Newest data from any phone, and whether anyone would normally be using Keefie now. */
  silentMin: number | null;
  daytime: boolean;
  activeWeek: number;
  feedError: boolean;
  /** Setup over the last 7 days. */
  screens: { screen: string; name: string; reached: number; stopped: number; ms: number | null }[];
  phones: { maker: string; reached: number; on: number }[];
  setup: { started: number; left: number; because: { accessibility: number; login: number; back: number } };
  login: { people: number; tries: number; failed: number };
  /** Bubble taps for the freshest window with enough people in it. */
  taps: { when: 'today' | 'in the last 7 days'; people: number; taps: number; failed: number; topReason: string | null; before: number | null };
  speed: { when: 'in the last 24 hours' | 'in the last 7 days'; people: number; p95: number | null; p50: number | null };
  use: { people: number; used: number; first: number };
}

const pct = (n: number, d: number) => (d ? (n / d) * 100 : 0);
const level = (value: number, limit: { watch: number; fix: number }) => (value > limit.fix ? 'fix' : value > limit.watch ? 'watch' : null);
const whole = (n: number) => `${Math.round(n)}%`;
/** 3.4% must not read as "3%" next to a 3% limit. */
const fine = (n: number) => (n < 10 && Math.abs(n - Math.round(n)) >= 0.05 ? `${n.toFixed(1)}%` : whole(n));
const secs = (ms: number) => `${(ms / 1000).toFixed(1)} seconds`;

export function findProblems(s: Signals): Problem[] {
  const out: Problem[] = [];
  if (s.feedError) {
    out.push({ key: 'feed', level: 'fix', title: 'The dashboard can’t read new data right now', see: 'The last read from Keefie’s backend failed, so the numbers below are older.', todo: 'If this stays for 10 minutes, check that the backend is up.', page: null });
  } else if (s.silentMin !== null && s.daytime && s.activeWeek >= MIN_PEOPLE) {
    const l = level(s.silentMin, LIMITS.silentMin);
    if (l) out.push({ key: 'silent', level: l, title: `No data has arrived for ${Math.round(s.silentMin)} minutes`, see: 'It’s daytime and people normally use Keefie now, so something may be blocking events.', todo: 'Open the app and tap the bubble. If it doesn’t show up on this page in 5 minutes, check the backend.', page: null });
  }

  if (s.setup.started >= MIN_SETUP) {
    const p = pct(s.setup.left, s.setup.started);
    const l = level(p, LIMITS.setup);
    const b = s.setup.because;
    const why = [[b.accessibility, 'never turned on accessibility'], [b.back, 'went back out'], [b.login, 'got stuck at login']] as const;
    const said = why.filter(([n]) => n > 0).sort((x, y) => y[0] - x[0]).map(([n, words]) => `${n} ${words}`);
    if (l) out.push({
      key: 'setup', level: l, title: `${whole(p)} of new people leave before they finish setup`,
      see: `${s.setup.left} of ${s.setup.started} people in the last 7 days.${said.length ? ` ${said.join(', ')}.` : ''}`,
      todo: 'Open Onboarding and click the total drop-off to see who left and why.', page: 'onboarding',
    });
  }

  if (s.taps.people >= MIN_PEOPLE) {
    const now = pct(s.taps.failed, s.taps.taps);
    const l = level(now, LIMITS.fail);
    if (l)
      out.push({
        key: 'fail', level: l,
        title: `${fine(now)} of bubble taps failed ${s.taps.when}${s.taps.before === null ? '' : `, ${s.taps.before < now ? 'up' : 'down'} from ${fine(s.taps.before)} yesterday`}`,
        see: `${s.taps.failed} of ${s.taps.taps} taps got no reply.${s.taps.topReason ? ` The most common reason: “${s.taps.topReason}”.` : ''}`,
        todo: 'Look at “Why replies failed” and start with the longest bar.', page: 'overlay',
      });
  }

  const worst = s.screens
    .filter((x) => x.screen !== 'Home' && x.reached >= MIN_PEOPLE)
    .map((x) => ({ ...x, pct: pct(x.stopped, x.reached) }))
    .filter((x) => level(x.pct, LIMITS.stop))
    .sort((a, b) => b.stopped - a.stopped)
    .slice(0, 3);
  for (const x of worst)
    out.push({
      key: `stop:${x.screen}`, level: level(x.pct, LIMITS.stop)!,
      title: `${whole(x.pct)} of people stop at “${x.name}”`,
      see: `${x.stopped} of ${x.reached} people who reached it in the last 7 days went no further.${x.ms ? ` They usually spend ${Math.round(x.ms / 1000)} seconds on it.` : ''}`,
      todo: x.screen === 'Permissions' ? 'Try the steps on the phone brands that struggle most, and show a short picture guide there.' : 'Go through setup yourself and see what could make someone give up on this screen.', page: 'onboarding',
    });

  // Each brand against everyone else, so one big brand can't hide itself in the average.
  const all = s.phones.reduce((a, p) => ({ reached: a.reached + p.reached, on: a.on + p.on }), { reached: 0, on: 0 });
  for (const p of s.phones) {
    const rest = { reached: all.reached - p.reached, on: all.on - p.on };
    if (p.reached < MIN_PEOPLE || rest.reached < MIN_PEOPLE) continue;
    const l = level(pct(rest.on, rest.reached) - pct(p.on, p.reached), LIMITS.brand);
    if (l) out.push({ key: `brand:${p.maker}`, level: l, title: `${p.maker} phones turn on accessibility less often: ${whole(pct(p.on, p.reached))}, against ${whole(pct(rest.on, rest.reached))} on other phones`, see: `${p.on} of ${p.reached} people with a ${p.maker} phone got through.`, todo: `Test the steps on a real ${p.maker} phone.`, page: 'onboarding' });
  }

  if (s.login.people >= MIN_PEOPLE) {
    const p = pct(s.login.failed, s.login.tries);
    const l = level(p, LIMITS.login);
    if (l) out.push({ key: 'login', level: l, title: `${whole(p)} of logins fail`, see: `${s.login.failed} of ${s.login.tries} tries in the last 7 days didn’t work.`, todo: 'Try both ways to log in, Google and phone number, on a real phone.', page: 'onboarding' });
  }

  if (s.speed.people >= MIN_PEOPLE && s.speed.p95 !== null) {
    const l = level(s.speed.p95, LIMITS.slowMs);
    if (l) out.push({ key: 'slow', level: l, title: `1 in 20 replies takes ${secs(s.speed.p95)} or longer`, see: `That is ${s.speed.when}. The goal is 3 seconds.${s.speed.p50 ? ` The usual wait is ${secs(s.speed.p50)}.` : ''}`, todo: 'Look at “Reply speed” to see which hours are slow, then ask the backend side what changed then.', page: 'overlay' });
  }

  if (s.use.people >= MIN_PEOPLE && s.use.used > 0 && pct(s.use.first, s.use.used) >= 50)
    out.push({ key: 'first', level: 'good', title: `${whole(pct(s.use.first, s.use.used))} of replies put in a chat are the first one Keefie wrote`, see: `${s.use.first} of ${s.use.used} of them in the last 7 days needed no second try.`, todo: null, page: 'overlay' });

  const rank = { fix: 0, watch: 1, good: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}
