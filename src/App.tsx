import { LayoutGrid, Layers, MessageCircle, RefreshCw, TrendingUp, Users } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Board, RangeKey } from '../server/board';
import type { Audience, PlatformPick } from '../server/types';
import { Seg, Skel, type PageProps } from './components/parts';
import { ago, int, plural } from './format';
import { InAppPage } from './pages/InApp';
import { Login } from './pages/Login';
import { OnboardingPage } from './pages/Onboarding';
import { OverlayPage } from './pages/Overlay';
import { RetentionPage } from './pages/Retention';
import { TodayPage } from './pages/Today';
import { PersonDialog, UsersPage } from './pages/Users';

const PAGES = [
  ['today', '/', 'Today', LayoutGrid], ['onboarding', '/onboarding', 'Onboarding', TrendingUp], ['overlay', '/overlay', 'Overlay', Layers],
  ['inapp', '/in-app', 'In-app', MessageCircle], ['retention', '/retention', 'Retention', RefreshCw], ['users', '/users', 'Users', Users],
] as const;
type Page = (typeof PAGES)[number][0];
// 15 Nov: every load re-reads thousands of rows on the backend, so two minutes, not seconds.
const REFRESH_MS = 120_000;
// Goes up when a page reads numbers the older saved copies do not have.
const SAVED = 'kcp:v12:';

interface View { page: Page; range: RangeKey; audience: Audience; platform: PlatformPick; version: string; source: string; user: string | null }

function readView(): View {
  const q = new URLSearchParams(location.search);
  const version = q.get('version') ?? 'all';
  return {
    page: PAGES.find(([, path]) => path !== '/' && location.pathname.startsWith(path))?.[0] ?? 'today',
    range: q.get('range') === 'day' ? 'day' : 'all',
    audience: q.get('audience') === 'internal' ? 'internal' : 'external',
    platform: q.get('platform') === 'ios' ? 'ios' : q.get('platform') === 'all' ? 'all' : 'android',
    version: /^\d+(\.\d+){0,3}$/.test(version) ? version : 'all',
    source: q.get('source') || 'all',
    user: q.get('user'),
  };
}
function urlOf(v: View) {
  const q = new URLSearchParams();
  if (v.range !== 'all') q.set('range', v.range);
  if (v.audience !== 'external') q.set('audience', v.audience);
  if (v.platform !== 'android') q.set('platform', v.platform);
  if (v.version !== 'all') q.set('version', v.version);
  if (v.source !== 'all') q.set('source', v.source);
  if (v.user) q.set('user', v.user);
  const s = q.toString();
  return PAGES.find(([p]) => p === v.page)![1] + (s ? `?${s}` : '');
}

/** Saved numbers hold people's names: a signed-out browser must not keep them (nor what the old dashboard saved). */
function clearSaved(keep = '') {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith('kcp:') && !(keep && key.startsWith(keep))) localStorage.removeItem(key);
  } catch {
    /* no storage: nothing saved */
  }
}

export function App() {
  const [auth, setAuth] = useState<'checking' | 'in' | 'out'>('checking');
  const load = useCallback(() => {
    fetch('/api/session', { credentials: 'same-origin' })
      .then((r) => r.json())
      .then((b: { authenticated: boolean }) => setAuth(b.authenticated ? 'in' : 'out'))
      .catch(() => setAuth('out'));
  }, []);
  useEffect(() => {
    clearSaved(SAVED);
    load();
  }, [load]);
  const signedOut = useCallback(() => {
    clearSaved();
    setAuth('out');
  }, []);
  if (auth === 'checking') return <div className="login"><div className="skeleton" style={{ width: 380, maxWidth: '100%', height: 300 }} /></div>;
  if (auth === 'out') return <Login onDone={load} />;
  return <Shell onSignedOut={signedOut} />;
}

function Shell({ onSignedOut }: { onSignedOut: () => void }) {
  const [view, setView] = useState<View>(readView);
  const [data, setData] = useState<Board | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  const [, tick] = useState(0);
  const request = useRef(0);
  const { audience, platform, version, source } = view;

  useEffect(() => {
    const back = () => setView(readView());
    addEventListener('popstate', back);
    return () => removeEventListener('popstate', back);
  }, []);
  const change = useCallback((patch: Partial<View>, push = false) => {
    setView((cur) => {
      const next = { ...cur, ...patch };
      if (urlOf(next) !== location.pathname + location.search) history[push ? 'pushState' : 'replaceState'](null, '', urlOf(next));
      return next;
    });
  }, []);

  const load = useCallback(async () => {
    const id = ++request.current;
    const q = new URLSearchParams({ audience, platform, version, source });
    const mine = (b: Board | null) => (b && b.audience === audience && b.platform === platform && b.version === version && b.source === source ? b : null);
    // First paint: the last numbers this browser saw, then the new ones. Never numbers for another choice.
    setData((cur) => {
      if (mine(cur)) return cur;
      try {
        return mine(JSON.parse(localStorage.getItem(SAVED + q) ?? 'null') as Board | null);
      } catch {
        return null;
      }
    });
    try {
      const r = await fetch(`/api/dashboard?${q}`, { credentials: 'same-origin' });
      if (r.status === 401) return onSignedOut();
      const body = await r.json();
      if (id !== request.current) return;
      if (!r.ok) throw new Error(body.error ?? `Error ${r.status}`);
      setData(body as Board);
      setError(null);
      setCheckedAt(Date.now());
      try {
        localStorage.setItem(SAVED + q, JSON.stringify(body));
      } catch {
        /* storage full or blocked: fine */
      }
    } catch (e) {
      if (id === request.current) setError(e instanceof Error ? e.message : 'Could not load the numbers.');
    }
  }, [audience, platform, version, source, onSignedOut]);

  useEffect(() => {
    load();
    const timer = setInterval(() => document.visibilityState === 'visible' && load(), REFRESH_MS);
    const clock = setInterval(() => tick((n) => n + 1), 10_000);
    const visible = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', visible);
    return () => {
      clearInterval(timer);
      clearInterval(clock);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [load]);

  const go = useCallback((page: string) => {
    change({ page: page as Page, user: null }, true);
    scrollTo({ top: 0 });
  }, [change]);
  const closeUser = useCallback(() => change({ user: null }), [change]);
  const links = PAGES.map(([page, , label, Icon]) => ({ page, label, Icon, href: urlOf({ ...view, page, user: null }) }));
  const link = (l: (typeof links)[number]) => ({
    href: l.href, className: view.page === l.page ? 'active' : '', 'aria-current': view.page === l.page ? ('page' as const) : undefined,
    onClick: (e: React.MouseEvent) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      go(l.page);
    },
  });

  const state = error ? (data ? 'stale' : 'down') : data?.stale ? 'stale' : 'ok';
  const db = data?.sources.database;
  const picked = source.replace(/^-/, '');
  const sourceNames = [...new Set([...(source === 'all' ? [] : [picked]), ...(data?.sourceNames ?? []).map((s) => s.label)])];
  const props: PageProps | null = data && { data, range: view.range, setRange: (range) => change({ range }), go, openUser: (user) => change({ user }, true) };
  return (
    <div className="shell">
      <aside className="side">
        <div className="brand">
          <div className="brand-logo"><img src="/keefie-logo.png" alt="" /></div>
          <div className="brand-text"><img className="brand-word" src="/keefie-wordmark.png" alt="Keefie" /><span className="brand-sub">CONTROL PLANE</span></div>
        </div>
        <div className="menu-label">Main menu</div>
        <nav className="nav" aria-label="Pages">
          {links.map((l) => <a key={l.page} {...link(l)}><l.Icon aria-hidden="true" /> {l.label} {view.page === l.page && <span className="dot" />}</a>)}
        </nav>
        <div className="side-foot">
          <div className="menu-label">Who is counted</div>
          <div className="side-pick">
            <Seg<PlatformPick> label="Kind of phone" value={platform} onChange={(p) => change({ platform: p, version: 'all', source: 'all', user: null })}
              options={[['android', `Android${data ? ` ${int(data.platforms.android)}` : ''}`], ['ios', `iPhone${data ? ` ${int(data.platforms.ios)}` : ''}`], ['all', 'Both']]} />
            <Seg<Audience> label="Who is counted" value={audience} onChange={(a) => change({ audience: a, user: null })} options={[['external', 'Real people'], ['internal', 'Our team']]} />
            <select value={version} onChange={(e) => change({ version: e.target.value })} aria-label="App version">
              <option value="all">All app versions</option>
              {[...new Set([...(version === 'all' ? [] : [version]), ...(data?.versions ?? [])])].map((v) => <option key={v} value={v}>App {v}{v === data?.mainVersion ? ' (most people)' : ''}</option>)}
            </select>
            <select value={source} onChange={(e) => change({ source: e.target.value, user: null })} aria-label="Where they came from">
              <option value="all">All sources</option>
              <optgroup label="Show only">{sourceNames.map((s) => <option key={s} value={s}>Only: {s}</option>)}</optgroup>
              <optgroup label="Leave out">{sourceNames.map((s) => <option key={s} value={`-${s}`}>Without: {s}</option>)}</optgroup>
            </select>
          </div>
          <div className="sync">
            <span className={`led ${state === 'ok' ? '' : state}`} aria-hidden="true" />Data
            <b className={state === 'ok' ? '' : state}>{state === 'ok' ? 'LIVE' : state === 'stale' ? 'OLDER' : 'OFFLINE'}</b>
          </div>
          <div className="sync-time">
            {data && <>{checkedAt ? `Checked ${ago(new Date(checkedAt).toISOString())}` : 'Showing saved numbers…'}<br /></>}
            {data?.sources.newestAt && <>Newest event {ago(data.sources.newestAt)}<br /></>}
            {db?.status === 'ok' && <>Matches the database<br /></>}
            {db?.status === 'mismatch' && <>{plural(db.differences, 'difference', 'differences')} from the database<br /></>}
            {data?.countFrom && <>Counting since {new Date(data.countFrom).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}<br /></>}
            <button type="button" onClick={() => fetch('/api/logout', { method: 'POST' }).then(onSignedOut)}>Sign out</button>
          </div>
        </div>
      </aside>
      <div className="main">
        <nav className="mobile-nav" aria-label="Pages">{links.map((l) => <a key={l.page} {...link(l)}>{l.label}</a>)}</nav>
        <main className="page">
          {error && <div className="banner" role="alert">{data ? `Showing the last good numbers. ${error}` : error}</div>}
          {!error && data?.stale && <div className="banner calm">Some numbers may be a few minutes old. The next refresh tries again.</div>}
          {source !== 'all' && <div className="banner calm">{source.startsWith('-') ? `Leaving out people from “${picked}”.` : `Showing only people from “${picked}”.`} “Happening now” still shows everyone. <button type="button" className="go" onClick={() => change({ source: 'all' })}>Show all sources</button></div>}
          {platform === 'ios' && data && !data.iphoneFrom && <div className="banner calm">Keefie is not on the App Store yet, so every iPhone here is one of our testers. {audience === 'external' ? <>They are under “Our team”. <button type="button" className="go" onClick={() => change({ audience: 'internal' })}>Show our testers</button></> : 'Real people show up from the day it is released.'}</div>}
          {data && data.platforms.unknown > 0 && <div className="banner" role="alert">{plural(data.platforms.unknown, 'person’s', 'people’s')} kind of phone is not known. They are only counted under “Both”, not under Android or iPhone.</div>}
          {!props && !error && <><Skel h={44} w={300} /><Skel h={300} /><Skel h={180} /></>}
          {props && view.page === 'today' && <TodayPage {...props} audience={audience} platform={platform} />}
          {props && view.page === 'onboarding' && <OnboardingPage {...props} />}
          {props && view.page === 'overlay' && <OverlayPage {...props} />}
          {props && view.page === 'inapp' && <InAppPage {...props} />}
          {props && view.page === 'retention' && <RetentionPage {...props} />}
          {props && view.page === 'users' && <UsersPage {...props} />}
        </main>
      </div>
      {view.user && <PersonDialog id={view.user} onClose={closeUser} onSignedOut={onSignedOut} />}
    </div>
  );
}
