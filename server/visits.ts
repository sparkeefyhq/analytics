/**
 * One bubble tap, start to end. Every overlay number on the dashboard counts these, so the taps,
 * failures and used replies on one page always add up.
 *
 * A tap is one opening of the bubble. App 1.3.6 says so itself (`overlay_opened`); for older apps it
 * is the first request in that bubble. All its rows share one panel id; rows without one are joined
 * when they are less than five minutes apart.
 *
 * How a tap ends:
 *   reply     Keefie showed a reply.
 *   failed    Something went wrong and no reply was shown (the phone or the backend says why).
 *   no_answer Not a fault: Keefie asked which message to answer, or there was nothing to answer.
 *   closed    The bubble was closed before a reply was on screen. Keefie prepares a reply while it still asks for
 *             context, so the backend may have answered; the phone's own count of replies shown decides.
 */
import type { Dataset, PhoneEvent } from './types';

const GAP_MS = 5 * 60_000;
const t = (iso: string) => Date.parse(iso);

export interface Visit {
  id: string;
  start: number;
  end: number;
  app: string;
  result: 'reply' | 'failed' | 'no_answer' | 'closed';
  /** failed only. */
  reason: string | null;
  used: boolean;
  /** Used without asking for another reply first. */
  first: boolean;
  inserted: boolean;
  copied: boolean;
  /**
   * What the person then sent, for a reply that was put in the chat: Keefie's (as it was or changed a little), or their
   * own words. null = not known: this is mostly seen when they open the bubble in that chat again.
   */
  sent: 'keefie' | 'own' | null;
  /** Why the phone could not put the reply in the chat box. Keefie then copies it for them instead. */
  notPut: string | null;
  /** Touches inside the bubble, where the app reported them. */
  touches: number | null;
  /** The wait for the first reply shown. */
  waitMs: number | null;
  moods: string[];
  relationship: string | null;
}

type Row = { id: string; at: number; panel: string; app: string } & (
  | { kind: 'use'; e: Dataset['overlay'][number] }
  | { kind: 'session'; s: Dataset['sessions'][number] }
  | { kind: 'open' }
  | { kind: 'fail'; reason: string; wait: number }
  | { kind: 'not_put'; reason: string }
);

const text = (v: unknown) => (typeof v === 'string' ? v : '');

function phoneRow(e: PhoneEvent): Row | null {
  if (e.id === null) return null;
  const base = { id: e.id, at: t(e.ts), panel: text(e.d.panel), app: text(e.d.app) };
  if (e.event === 'overlay_opened') return { ...base, kind: 'open' };
  if (e.event === 'overlay_reply_failed') return { ...base, kind: 'fail', reason: text(e.d.reason) || 'server', wait: typeof e.d.wait_ms === 'number' ? e.d.wait_ms : 0 };
  if (e.event === 'overlay_insert_failed') return { ...base, kind: 'not_put', reason: text(e.d.reason) || 'unknown' };
  if (e.event === 'limit_reached' && e.d.surface === 'overlay') return { ...base, kind: 'fail', reason: 'limit', wait: 0 };
  return null;
}

export function buildVisits(data: Pick<Dataset, 'overlay' | 'sessions' | 'phone'>): Visit[] {
  const rows: Row[] = [
    ...data.overlay.map((e): Row => ({ id: e.id, at: t(e.ts), panel: e.panel, app: e.app, kind: 'use', e })),
    ...data.sessions.map((s): Row => ({ id: s.id, at: t(s.ts), panel: s.panel, app: s.app, kind: 'session', s })),
    ...(data.phone ?? []).map(phoneRow).filter((r): r is Row => r !== null),
  ].sort((a, b) => a.at - b.at);

  const groups: Row[][] = [];
  const byPanel = new Map<string, Row[]>();
  const loose = new Map<string, Row[]>();
  const panels = new Map<string, Row[][]>();
  const limits: Row[] = [];
  for (const r of rows) {
    if (r.panel) {
      const key = `${r.id}|${r.panel}`;
      const g = byPanel.get(key) ?? [];
      if (g.length === 0) {
        byPanel.set(key, g);
        groups.push(g);
        (panels.get(r.id) ?? panels.set(r.id, []).get(r.id)!).push(g);
      }
      g.push(r);
      continue;
    }
    if (r.kind === 'fail' && r.reason === 'limit') {
      limits.push(r);
      continue;
    }
    const g = loose.get(r.id);
    if (g && r.at - g[g.length - 1].at <= GAP_MS) g.push(r);
    else {
      const fresh = [r];
      loose.set(r.id, fresh);
      groups.push(fresh);
    }
  }
  // The app reports a reached limit without its panel id. It belongs to the bubble open at that moment: not another tap.
  const spans = new Map(groups.map((g) => [g, [g[0].at, g[g.length - 1].at] as const]));
  for (const r of limits) {
    const away = (g: Row[]) => Math.max(spans.get(g)![0] - r.at, r.at - spans.get(g)![1], 0);
    // Two phones on one account can have a bubble open at once: the one the backend refused is meant.
    const refused = (g: Row[]) => (g.some((x) => x.kind === 'use' && x.e.status === 'limit_reached') ? 0 : 1);
    const near = (panels.get(r.id) ?? []).reduce<Row[] | null>((best, g) => (best && (away(best) - away(g) || refused(best) - refused(g)) <= 0 ? best : g), null);
    if (!near || away(near) > GAP_MS) {
      groups.push([r]);
      continue;
    }
    near.push(r);
    near.sort((a, b) => a.at - b.at);
  }
  return groups.map(toVisit).filter((v): v is Visit => v !== null).sort((a, b) => a.start - b.start);
}

function toVisit(rows: Row[]): Visit | null {
  // A late "sent" or "closed" row on its own is the tail of something already counted, not a tap.
  if (!rows.some((r) => (r.kind === 'use' ? r.e.action === 'draft' || r.e.action === 'refine' : r.kind !== 'not_put'))) return null;

  const fails = rows.filter((r): r is Extract<Row, { kind: 'fail' }> => r.kind === 'fail');
  // The backend can finish a reply after the phone gave up on it: the person never saw that one.
  const gaveUp = (e: Dataset['overlay'][number]) => {
    const began = t(e.ts) - (e.latency ?? 0);
    return fails.some((f) => f.wait > 0 && began >= f.at - f.wait - 2_000 && began <= f.at);
  };
  const v: Visit = {
    id: rows[0].id, start: rows[0].at, end: rows[rows.length - 1].at, app: rows.find((r) => r.app)?.app ?? '',
    result: 'closed', reason: null, used: false, first: false, inserted: false, copied: false, sent: null, notPut: null, touches: null, waitMs: null, moods: [], relationship: null,
  };
  let shown = 0;
  let asked = 0;
  let noAnswer = false;
  let backendReason: string | null = null;
  let summary: Dataset['sessions'][number] | null = null;
  for (const r of rows) {
    if (r.kind === 'session') summary = r.s;
    if (r.kind === 'not_put') v.notPut = r.reason;
    if (r.kind !== 'use') continue;
    const e = r.e;
    if (e.sentOutcome === 'as_is' || e.sentOutcome === 'edited') v.sent = 'keefie';
    else if (e.sentOutcome === 'own') v.sent ??= 'own';
    if (e.action === 'draft' || e.action === 'refine') {
      if (!v.used) asked += 1;
      if (e.mood) v.moods.push(e.mood);
      if (e.relationship && e.relationship !== 'unknown') v.relationship = e.relationship;
      if (e.status === 'ok' || (e.action === 'refine' && !e.status)) {
        if (gaveUp(e)) continue;
        shown += 1;
        if (v.waitMs === null && e.latency !== null && e.latency > 0) v.waitMs = e.latency;
      } else if (e.status === 'needs_target' || e.status === 'no_reply') noAnswer = true;
      else backendReason = e.status === 'limit_reached' ? 'limit' : e.status === 'unsupported' ? 'unsupported' : 'server';
    } else if ((e.action === 'inserted' && !e.reason) || e.action === 'copied') {
      if (!v.used) v.first = asked <= 1;
      v.used = true;
      if (e.action === 'inserted') v.inserted = true;
      else v.copied = true;
    }
  }
  // The phone counted no reply on screen: whatever the backend prepared was never seen.
  if (summary?.shown === 0 && !v.used && summary.used !== true) {
    shown = 0;
    v.waitMs = null;
  }
  if (summary) {
    v.touches = summary.taps;
    if (summary.used === true && !v.used) {
      v.used = true;
      v.first = asked <= 1;
    }
    if (v.used && summary.firstTry !== null) v.first = summary.firstTry;
  }
  if (!v.used) v.sent = null;
  const phoneReason = fails.map((f) => f.reason).find((r) => r !== 'no_reply') ?? null;
  // The app calls every server error "sleeping". When the backend wrote the failure down it was awake: the reply was turned down.
  const reason = phoneReason === 'sleeping' && backendReason ? backendReason : phoneReason ?? backendReason;
  if (shown > 0 || v.used) v.result = 'reply';
  else if (reason) {
    v.result = 'failed';
    v.reason = reason;
  } else if (noAnswer || fails.length) v.result = 'no_answer';
  return v;
}
