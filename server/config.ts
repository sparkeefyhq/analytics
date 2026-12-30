/**
 * Runtime settings. Everything comes from Vercel environment variables; nothing
 * secret is ever sent to the browser.
 */

const list = (value: string | undefined) =>
  new Set(
    (value ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );

/**
 * 6 Nov (Sarthak): team test accounts shown under Internal, never in the real-user numbers.
 * Nothing is deleted. Add others to TEAM_USER_IDS (Vercel).
 */
const TEAM_TEST_ACCOUNTS = [
  '0f83d040-def3-4f44-a07d-2ece7ed488a3', // john
  '7c5f8155-031f-49d5-b45a-4888850ddb00', // Roshan (test account)
  '8e97eb48-c732-4f04-87f3-44b79f48ddf4', // Skywalker
  // 24 Dec: second accounts of two of us, made on our own test phones on launch night.
  '56b918bb-d602-4b64-ae43-06c46b990512',
  'a1421914-6d49-44fe-93f0-6bd376e0301b',
  // 24 Dec: two more of us (one ran builds that were never on Play).
  '65af9075-7efe-43f5-9116-dcf4ad6cbfd1',
  'c3f52658-d409-4fbe-a742-12e508721e1c',
  // 27 Dec: one of us deleted their account on 26 Dec and started fresh on the same phone.
  'c2bf46c7-ef1f-4fcf-9529-a2e8bdbe0085',
];

/**
 * The new dashboard starts from zero here (Sarthak, 22 Dec 2026). Nothing is deleted: older data stays in the
 * backend and in BigQuery. To start again later, for example on launch day, set COUNT_FROM to a later time.
 */
export const STARTS_AT = '2026-12-22T21:43:00+05:30';

/**
 * The moment the iPhone app is public on the App Store. Until then every iPhone is a tester and shows under
 * "Our team", and phones that opened Keefie before it stay there. Set it (or IPHONE_FROM in Vercel) on the day.
 */
export const IPHONE_FROM: string | null = null;

/** A date we cannot read must stop the page, not quietly hide real iPhone users under our team. */
export function iphoneFrom(setting: string | undefined): string | null {
  const value = setting?.trim();
  if (!value) return IPHONE_FROM;
  if (!Number.isFinite(Date.parse(value))) throw new Error('IPHONE_FROM is not a date');
  return value;
}

/** The later of the two, so an old COUNT_FROM left in Vercel cannot bring the old numbers back. */
export function startFrom(setting: string | undefined): string {
  const at = Date.parse(setting?.trim() ?? '');
  return at > Date.parse(STARTS_AT) ? setting!.trim() : STARTS_AT;
}

export function config() {
  const env = process.env;
  return {
    posthogHost: (env.POSTHOG_HOST ?? 'https://us.posthog.com').replace(/\/$/, ''),
    posthogProjectId: env.POSTHOG_PROJECT_ID ?? '599431',
    posthogApiKey: env.POSTHOG_PERSONAL_API_KEY ?? '',
    /** Project (capture) key, used only to stamp keefie_account on persons. Empty = no sync. */
    posthogProjectApiKey: env.POSTHOG_PROJECT_API_KEY ?? '',
    posthogIngestHost: (env.POSTHOG_INGEST_HOST ?? 'https://us.i.posthog.com').replace(/\/$/, ''),
    backendUrl: (env.V2_SPARKEEFY_BACKEND_URL ?? '').replace(/\/$/, ''),
    backendAdminKey: env.V2_SPARKEEFY_BACKEND_ADMIN_KEY ?? '',
    /** Team accounts: shown only under "Internal", never mixed into real numbers. */
    teamIds: new Set([...list(env.TEAM_USER_IDS), ...list(env.CONTROL_V2_INTERNAL_USER_IDS), ...TEAM_TEST_ACCOUNTS]),
    /** Smoke leftovers, Play reviewer and test-lab accounts: never counted anywhere. */
    excludedIds: list(env.EXCLUDED_USER_IDS),
    /** Earliest date the dashboard reads ("All Time"). */
    dataStart: env.DATA_START ?? '2026-09-11',
    /** Everything is counted from this moment. */
    countFrom: startFrom(env.COUNT_FROM) as string | null,
    iphoneFrom: iphoneFrom(env.IPHONE_FROM),
  };
}

export type Config = ReturnType<typeof config>;
