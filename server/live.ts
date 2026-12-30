/**
 * /api/live?since=&audience=: what happened in the last few seconds (6 Nov, Rahul: "live, like
 * collaboration"). The page polls this every few seconds; when anything new arrives it shows it
 * in the live feed and re-reads the full dashboard so every number moves together.
 *
 * Source: the backend's /api/admin/analytics/v2/live (Postgres rows, never any message text).
 * Same people rules as the dashboard (`classOf`): excluded ids never appear, our team and test phones only
 * under Our team, nothing before the start.
 */
import type { Config } from './config';
import { appLabel } from './metrics';
import { screenName } from './screens';
import type { Audience, Platform, PlatformPick } from './types';

export type LiveKind =
  | 'signup'
  | 'chat_message'
  | 'chat_reply'
  | 'chat_failed'
  | 'overlay_call'
  | 'overlay_failed'
  | 'overlay_draft'
  | 'overlay_refine'
  | 'overlay_copied'
  | 'overlay_inserted'
  | 'overlay_closed'
  | 'overlay_sent'
  | 'overlay_session'
  | 'app_event';

export interface LiveRow {
  id: string;
  kind: LiveKind;
  user: string;
  at: string;
  name?: string | null;
  latency?: number | null;
  app?: string | null;
  status?: string | null;
  outcome?: string | null;
  option?: number | null;
  mood?: string | null;
  refinement?: string | null;
  drafts?: number | null;
  firstTry?: boolean | null;
  used?: boolean | null;
  durationMs?: number | null;
  event?: string | null;
  screen?: string | null;
  granted?: boolean | null;
}

export interface LiveFeed {
  now: string;
  rows: LiveRow[];
  truncated: boolean;
}

/** Overlap so a row committed a moment late is not missed; the page drops ids it already has. */
export const LIVE_OVERLAP_MS = 15_000;

/** An account id. Anything else is a phone that has not signed in. */
const ACCOUNT = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
type ClassOf = (id: string) => 'real' | 'team' | 'excluded' | 'deleted' | null;

export function filterLive(rows: LiveRow[], cfg: Pick<Config, 'teamIds' | 'excludedIds' | 'countFrom'>, audience: Audience, classOf: ClassOf, onPick: (id: string) => boolean = () => true): LiveRow[] {
  const cut = cfg.countFrom ? Date.parse(cfg.countFrom) : Number.NEGATIVE_INFINITY;
  return rows.filter((r) => {
    const id = r.user.toLowerCase();
    if (cfg.excludedIds.has(id) || !onPick(id)) return false;
    if (Number.isFinite(cut) && Date.parse(r.at) < cut) return false;
    // A phone we know nothing about yet is not shown: it could be one of our own.
    const cls = cfg.teamIds.has(id) ? 'team' : classOf(id) ?? (ACCOUNT.test(id) ? 'real' : null);
    return audience === 'internal' ? cls === 'team' : cls === 'real';
  });
}

export async function getLive(cfg: Config, since: string | null, audience: Audience, platform: PlatformPick, people: { platformOf: (id: string) => Platform; names: () => Map<string, string | null>; classOf: ClassOf; refresh: () => Promise<unknown> }): Promise<LiveFeed> {
  if (!cfg.backendUrl || !cfg.backendAdminKey) throw new Error('backend not configured');
  const parsed = since ? Date.parse(since) : Number.NaN;
  // On first open, the last hour, so a quiet moment still shows who was here.
  const first = 60 * 60_000;
  const from = new Date((Number.isFinite(parsed) ? parsed : Date.now() - first) - LIVE_OVERLAP_MS).toISOString();
  const response = await fetch(`${cfg.backendUrl}/api/admin/analytics/v2/live?since=${encodeURIComponent(from)}`, {
    headers: { 'x-admin-api-key': cfg.backendAdminKey },
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error(`live ${response.status}`);
  const body = (await response.json()) as { data?: { now?: string; rows?: LiveRow[]; truncated?: boolean } };
  const all = Array.isArray(body.data?.rows) ? body.data.rows : [];
  // Someone we have not seen: read the numbers once, so they are sorted by the same rules.
  if (all.some((r) => people.classOf(r.user) === null)) await people.refresh().catch(() => undefined);
  const names = people.names();
  const rows = filterLive(all, cfg, audience, people.classOf, (id) => platform === 'all' || people.platformOf(id) === platform).map((r) => ({
    ...r,
    name: r.name ?? names.get(r.user.toLowerCase()) ?? null,
  }));
  return { now: body.data?.now ?? new Date().toISOString(), rows, truncated: Boolean(body.data?.truncated) };
}

const secs = (ms: number | null | undefined) => (typeof ms === 'number' && ms > 0 ? ` after ${(ms / 1000).toFixed(1)}s` : '');
const inApp = (app: string | null | undefined) => (app ? ` in ${appLabel(app)}` : '');

const APP_EVENT_TEXT: Record<string, string> = {
  onboarding_started: 'started setup',
  home_first_viewed: 'finished setup',
  login_completed: 'signed in',
  auth_failed: 'tried to log in, it didn’t work',
  accessibility_permission_granted: 'turned on accessibility',
  accessibility_permission_not_granted: 'came back without turning on accessibility',
  notification_permission_granted: 'turned on notifications',
};

/**
 * One line per row for the feed. `null` = not shown: another row already says the same thing
 * (model calls, failed or not, are told by the reply's own row; closing, sending and mood changes are detail).
 */
export function describeLive(r: LiveRow): { text: string; tone: 'good' | 'bad' | 'plain' } | null {
  switch (r.kind) {
    case 'signup':
      return { text: 'made an account', tone: 'good' };
    case 'chat_message':
      return { text: 'asked Keefie something in the app', tone: 'plain' };
    case 'chat_failed':
      return { text: 'asked in the app, the answer failed', tone: 'bad' };
    case 'overlay_draft':
      if (!r.status || r.status === 'ok') return { text: `got a reply${inApp(r.app)}${secs(r.latency)}`, tone: 'plain' };
      if (r.status === 'needs_target') return { text: `tapped the bubble${inApp(r.app)}, Keefie asked which message`, tone: 'plain' };
      if (r.status === 'no_reply') return { text: `tapped the bubble${inApp(r.app)}, nothing to answer`, tone: 'plain' };
      return { text: `tapped the bubble${inApp(r.app)}, no reply (${r.status === 'limit_reached' ? 'limit reached' : r.status.replace(/_/g, ' ')})`, tone: 'bad' };
    case 'overlay_copied':
      return { text: `copied a reply${inApp(r.app)}`, tone: 'good' };
    case 'overlay_inserted':
      return { text: `put a reply${inApp(r.app) || ' in the chat'}`, tone: 'good' };
    case 'app_event': {
      if (r.event === 'onboarding_step') return r.screen && r.screen !== 'Home' ? { text: `is on “${screenName(r.screen)}”`, tone: 'plain' } : null;
      const text = r.event ? APP_EVENT_TEXT[r.event] : undefined;
      if (!text) return null;
      return { text, tone: /not_granted|failed/.test(r.event ?? '') ? 'bad' : r.event === 'home_first_viewed' || r.event === 'accessibility_permission_granted' ? 'good' : 'plain' };
    }
    default:
      return null;
  }
}
