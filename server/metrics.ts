/** Shared helpers, and one row per reply request with its real cost. Pure functions only. */
import type { Dataset } from './types';

const DAY = 24 * 3_600_000;
const IST = 5.5 * 3_600_000;
const t = (iso: string) => Date.parse(iso);

/** India day number (IST, UTC+5:30): the team and nearly every user are in India. */
export const istDay = (ms: number) => Math.floor((ms + IST) / DAY);

export function quantile(values: number[], q: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

const APPS: Record<string, string> = {
  'com.whatsapp': 'WhatsApp',
  'com.whatsapp.w4b': 'WhatsApp Business',
  'com.instagram.android': 'Instagram',
  'co.hinge.app': 'Hinge',
  'com.snapchat.android': 'Snapchat',
  'com.tinder': 'Tinder',
  'com.bumble.app': 'Bumble',
  'com.google.android.apps.messaging': 'Messages',
  'org.telegram.messenger': 'Telegram',
  'com.facebook.orca': 'Messenger',
  'com.linkedin.android': 'LinkedIn',
  'com.google.android.gm': 'Gmail',
};
export const appLabel = (pkg: string) => APPS[pkg] ?? (pkg ? pkg : 'Unknown');

export interface OverlayRequest {
  id: string;
  at: number;
  ok: boolean;
  failed: boolean;
  latency: number | null;
  /** null = no cost recorded (PostHog drafts before 1 Nov); valued at the recorded average. */
  cost: number | null;
}

/**
 * One row per overlay reply request, from the best source for each period:
 * the backend's ai_call_telemetry (every model call, real cost; retries of one request are merged)
 * from its first row onwards, and PostHog draft events only for the time before that.
 */
export function buildRequests(data: Dataset, ids: Set<string>): OverlayRequest[] {
  const calls = data.overlayCalls.filter((c) => ids.has(c.id));
  const byRequest = new Map<string, Dataset['overlayCalls']>();
  for (const c of calls) {
    const list = byRequest.get(c.request);
    if (list) list.push(c);
    else byRequest.set(c.request, [c]);
  }
  const out: OverlayRequest[] = [];
  for (const list of byRequest.values()) {
    const okCall = list.find((c) => c.ok);
    const costs = list.map((c) => c.cost).filter((c): c is number => c !== null);
    out.push({
      id: list[0].id,
      at: Math.min(...list.map((c) => t(c.at))),
      ok: Boolean(okCall),
      failed: !okCall,
      latency: okCall?.latency ?? null,
      cost: costs.length ? costs.reduce((a, b) => a + b, 0) : null,
    });
  }
  const backendFrom = data.sources.overlayCallsFrom ? t(data.sources.overlayCallsFrom) : Infinity;
  for (const e of data.overlay) {
    if (e.action !== 'draft' || !ids.has(e.id) || t(e.ts) >= backendFrom) continue;
    if (e.status !== 'ok' && e.status !== 'failed') continue; // needs_target / no_reply / unsupported never reach the model
    out.push({ id: e.id, at: t(e.ts), ok: e.status === 'ok', failed: e.status === 'failed', latency: e.latency, cost: e.cost });
  }
  return out.sort((a, b) => a.at - b.at);
}
