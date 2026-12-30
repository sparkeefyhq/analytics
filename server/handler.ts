import { clearCookie, clearNonce, emailAllowed, getSession, newNonce, readNonce, sessionCookie } from './auth';
import { computeBoard, computePerson } from './board';
import { config } from './config';
import { classOf, getDataset, knownNames, platformOf } from './dataset';
import { googleClientId, googleEmail } from './google';
import { getLive } from './live';
import { keepAlive } from './keep-alive';
import { pendingSync } from './posthog-sync';
import { checkTruth, lastTruth } from './truth';
import type { Audience, PlatformPick } from './types';

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });

function pick<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

/** Never guessed: Android numbers shown to someone who asked for iPhone would look right and be wrong. */
export function platformAsked(url: URL): PlatformPick | null {
  const p = url.searchParams.get('platform');
  return p === 'android' || p === 'ios' || p === 'all' ? p : null;
}

export async function handle(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const path = url.searchParams.get('path') ?? url.pathname;
  const method = request.method;

  if (method !== 'GET' && request.headers.get('origin') && request.headers.get('origin') !== url.origin)
    return json({ error: 'Origin not allowed' }, 403);

  if (path === '/api/health') return json({ ok: true });

  if (path === '/api/session' && method === 'GET') {
    const session = await getSession(request);
    if (session) return json({ authenticated: true, email: session.email });
    const { nonce, setCookie } = await newNonce(request);
    return json({ authenticated: false, email: null, clientId: googleClientId(), nonce }, 200, { 'Set-Cookie': setCookie });
  }

  // 16 Nov: the founder overlay chat reader (raw chat lines straight from prod) was removed
  // for security. /api/overlay-chats* now falls through to 404.
  if (path === '/api/login' && method === 'POST') {
    let credential: unknown;
    try {
      credential = ((await request.json()) as { credential?: unknown } | null)?.credential;
    } catch {
      /* empty body */
    }
    const nonce = await readNonce(request);
    if (typeof credential !== 'string' || !nonce) return json({ error: 'That sign-in ran out. Please try again.' }, 401);
    let email: string | null;
    try {
      email = await googleEmail(credential, { clientId: googleClientId(), nonce });
    } catch {
      return json({ error: 'Google could not be reached. Please try again.' }, 503);
    }
    if (!email) return json({ error: 'Google could not confirm that sign-in. Please try again.' }, 401);
    if (!emailAllowed(email)) return json({ error: `${email} is not on the team list.` }, 403);
    const signedIn = json({ authenticated: true, email }, 200, { 'Set-Cookie': await sessionCookie(email) });
    signedIn.headers.append('Set-Cookie', clearNonce());
    return signedIn;
  }

  if (path === '/api/logout' && method === 'POST') return json({ authenticated: false }, 200, { 'Set-Cookie': clearCookie() });

  if (path === '/api/dashboard' && method === 'GET') {
    if (!(await getSession(request))) return json({ error: 'Sign in required' }, 401);
    const audience = pick<Audience>(url.searchParams.get('audience'), ['external', 'internal'], 'external');
    const platform = platformAsked(url);
    if (!platform) return json({ error: 'platform must be android, ios or all' }, 400);
    const version = /^(all|\d+(\.\d+){0,3})$/.test(url.searchParams.get('version') ?? '') ? (url.searchParams.get('version') as string) : 'all';
    const source = (url.searchParams.get('source') || 'all').slice(0, 100);
    try {
      const data = await getDataset(config());
      const body = computeBoard(data, { audience, version, source, platform });
      // 7 Nov: compare with the production database (re-read at most every 30 s; bounded wait).
      await Promise.race([checkTruth(config(), data), new Promise((r) => setTimeout(r, 3000))]);
      const truth = lastTruth();
      body.sources.database = truth ? { status: truth.status, checkedAt: truth.checkedAt, differences: truth.status === 'mismatch' ? truth.diffs.length : 0 } : null;
      // Finish a running PostHog account sync before the serverless instance is frozen (bounded wait).
      const sync = pendingSync();
      if (sync && !keepAlive(sync)) await Promise.race([sync, new Promise((r) => setTimeout(r, 8000))]);
      return json(body);
    } catch (error) {
      console.error('dashboard failed', error);
      return json({ error: 'Analytics sources are unavailable right now. Retrying shortly.' }, 503);
    }
  }

  if (path === '/api/live' && method === 'GET') {
    if (!(await getSession(request))) return json({ error: 'Sign in required' }, 401);
    const audience = pick<Audience>(url.searchParams.get('audience'), ['external', 'internal'], 'external');
    const platform = platformAsked(url);
    if (!platform) return json({ error: 'platform must be android, ios or all' }, 400);
    try {
      return json(await getLive(config(), url.searchParams.get('since'), audience, platform, { names: knownNames, classOf, platformOf, refresh: () => getDataset(config()) }));
    } catch (error) {
      console.error('live failed', error);
      return json({ error: 'Live feed unavailable' }, 503);
    }
  }

  // 7 Nov: the full result of the production-database check (for verification scripts; no page uses it).
  if (path === '/api/truth' && method === 'GET') {
    if (!(await getSession(request))) return json({ error: 'Sign in required' }, 401);
    try {
      return json(await checkTruth(config(), await getDataset(config()), url.searchParams.get('fresh') === '1'));
    } catch (error) {
      console.error('truth failed', error);
      return json({ status: 'down', checkedAt: null, from: null, error: 'Dashboard data unavailable', diffs: [] }, 503);
    }
  }

  // 22 Dec: what one person did. Their chats, email and city are no longer read anywhere in this app.
  if (path === '/api/user' && method === 'GET') {
    if (!(await getSession(request))) return json({ error: 'Sign in required' }, 401);
    const id = url.searchParams.get('id')?.toLowerCase() ?? '';
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) return json({ error: 'id must be a user id' }, 400);
    try {
      const person = computePerson(await getDataset(config()), id);
      return person ? json(person) : json({ error: 'Nobody with this id is being counted' }, 404);
    } catch (error) {
      console.error('person failed', error);
      return json({ error: 'Analytics sources are unavailable right now.' }, 503);
    }
  }

  return json({ error: 'Not found' }, 404);
}
