/**
 * One event from the phone (our own ledger), for the setup path, bubble opens and phone-side failures.
 * Codes, counts and ids only: never text, titles or phone numbers.
 */
/** 'unknown' is never guessed away: it has its own count and a warning, and is only part of 'all'. */
export type Platform = 'android' | 'ios' | 'unknown';
export type PlatformPick = 'android' | 'ios' | 'all';

export interface PhoneEvent {
  /** The account, or null for a phone that has not signed in. */
  id: string | null;
  /** The install (app 1.3.6: its install id; older apps: the anonymous id). */
  install: string;
  ts: string;
  event: string;
  platform: Platform;
  /** Sent by a team or store-review phone. */
  team: boolean;
  version: string | null;
  screen: string | null;
  permission: string | null;
  granted: boolean | null;
  d: Record<string, unknown>;
}

/** Raw, already-filtered inputs (see dataset.ts for who counts as real). */
export interface Dataset {
  /** When the data was last read from its sources (the older of PostHog and backend). */
  generatedAt: string;
  /** Set when the latest PostHog read failed and older rows are being shown. */
  sourceError: string | null;
  dataStart: string;
  /** Analytics reset: every number counts from here (COUNT_FROM). Absent = full history. */
  countFrom?: string;
  /** returning = an account created before COUNT_FROM that was active after it (active, never a signup). */
  people: { id: string; name: string | null; signupAt: string; team: boolean; returning?: boolean }[];
  /** Accounts made by Google's test phones: counted nowhere. */
  notPeople?: string[];
  /** Phones that opened Keefie for the first time and are counted nowhere: test phones, accounts since deleted, and the first ads (ads.ts). */
  notCounted?: { install: string; ts: string; platform: Platform; why: 'robot' | 'gone' | 'ad' }[];
  /** When the iPhone app went on the App Store. null = not yet, so every iPhone is one of our testers. */
  iphoneFrom: string | null;
  /**
   * What each account's own phones said they are, every change, oldest first. Also from before counting started: it says
   * which phone someone is on, it counts nothing.
   */
  phoneKinds: Map<string, { at: number; platform: 'android' | 'ios' }[]>;
  /** Hourly activity counts per user and surface. */
  activity: { id: string; hour: string; surface: 'overlay' | 'app'; n: number }[];
  /** One row per overlay_used event (draft, inserted, copied, sent, closed, ...). */
  overlay: {
    id: string;
    ts: string;
    action: string;
    status: string;
    app: string;
    latency: number | null;
    /** null on drafts sent before cost tracking started (1 Nov 2026). */
    cost: number | null;
    panel: string;
    /** sent only: as_is | edited | own (what the user actually sent after a suggestion). */
    sentOutcome?: string;
    /** drafts: the mood that shaped the reply, and who the chat is with (romantic / friend / family / work / unknown). */
    mood?: string;
    relationship?: string;
    /** drafts: why there was no reply. inserted: why it could NOT be put in the chat box. */
    reason?: string;
  }[];
  /** 22 Dec: everything the phone sent, including phones that never signed in. */
  phone?: PhoneEvent[];
  /** 22 Dec: when the newest row of any kind reached us, team phones included (is data still arriving?). */
  newestAt?: string | null;
  /**
   * Onboarding screens reached, one row per person and screen (earliest time). `perm:<name>` rows are
   * permissions turned on. id = account uuid, or `anon:<posthog person>` for installs that never signed in.
   */
  steps?: { id: string; screen: string; ts: string; account: boolean }[];
  /** overlay_session summaries (new app builds only). */
  sessions: {
    id: string;
    ts: string;
    panel: string;
    taps: number | null;
    firstTry: boolean | null;
    used: boolean | null;
    /** Replies the person actually saw, counted by the phone. null = not reported. */
    shown?: number | null;
    app: string;
  }[];
  /** In-app model calls with cost, from the backend's ai_call_telemetry. */
  aiCost: { id: string; at: string; cost: number }[];
  versions: { id: string; version: string }[];
  onboarding: { id: string; screen: string }[];
  /** Completed in-app chat replies, from the backend. */
  chatReplies: { id: string; at: string }[];
  /** 6 Nov: every in-app message sent, with what happened (answered / safety / failed), from our ledger. */
  chatTurns?: { id: string; at: string; outcome: string }[];
  /** Overlay reply model calls from the backend's ai_call_telemetry (empty until backend PR #357 is live). */
  overlayCalls: { id: string; at: string; request: string; ok: boolean; latency: number | null; cost: number | null }[];
  sources: {
    /** When PostHog rows were last read; null = never (PostHog unavailable). */
    posthogAt: string | null;
    backendAt: string;
    /** First backend overlay call; from here on overlay requests/latency/cost come from the backend. */
    overlayCallsFrom: string | null;
    /** 6 Nov: first row of our own ledger (overlay use, sessions, onboarding); from here on, not PostHog. */
    ledgerFrom?: string | null;
    /** 7 Nov (audit): the latest backend summary / ledger refresh failed and older numbers are shown. */
    backendError?: string | null;
    ledgerError?: string | null;
  };
}

export type Audience = 'external' | 'internal';

/** Where the numbers came from and how fresh they are. */
export interface Sources {
  posthog: 'live' | 'stale' | 'down';
  posthogAt: string | null;
  /** 'stale' = the latest backend or ledger refresh failed; older backend numbers are shown. */
  backend: 'live' | 'stale';
  backendAt: string;
  ledgerFrom: string | null;
  /** When the newest row from any phone reached us. */
  newestAt: string | null;
  /** This dashboard against the production database, person by person (truth.ts). */
  database?: { status: 'ok' | 'settling' | 'mismatch' | 'down'; checkedAt: string | null; differences: number } | null;
}

/** One account's raw counts, for the check against the production database. */
export interface RosterUser {
  id: string;
  returning: boolean;
  overlay: { drafts: number; copied: number; inserted: number; sent: { asIs: number; edited: number; own: number } };
  app: { messages: number | null };
}
