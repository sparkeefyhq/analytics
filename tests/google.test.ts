import assert from 'node:assert/strict';
import { test } from 'node:test';
import { googleClientId, googleEmail } from '../server/google';
import { handle } from '../server/handler';
import { SESSION_COOKIE, NONCE_COOKIE } from '../server/auth';

const RSA = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) };
const pair = (await crypto.subtle.generateKey(RSA, true, ['sign', 'verify'])) as CryptoKeyPair;
const other = (await crypto.subtle.generateKey(RSA, true, ['sign', 'verify'])) as CryptoKeyPair;
const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k1' };
const NOW = Date.now();
const TEAM = 'boss@gmail.com';
const b64 = (x: unknown) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');
async function token(over: Record<string, unknown> = {}, head: Record<string, unknown> = {}, key = pair.privateKey) {
  const body = `${b64({ alg: 'RS256', kid: 'k1', ...head })}.${b64({ iss: 'https://accounts.google.com', aud: googleClientId(), exp: NOW / 1000 + 600, nonce: 'n1', email: TEAM, email_verified: true, ...over })}`;
  return `${body}.${Buffer.from(await crypto.subtle.sign(RSA.name, key, new TextEncoder().encode(body))).toString('base64url')}`;
}
const check = (t: string) => googleEmail(t, { clientId: googleClientId(), nonce: 'n1' }, async () => [jwk], NOW);

test('Google sign-in: a real answer gives the email', async () => {
  assert.equal(await check(await token()), TEAM);
  assert.equal(await check(await token({ email: 'Boss@Gmail.com' })), TEAM);
});

test('Google sign-in: anything off is refused', async () => {
  const good = await token();
  const [h, , s] = good.split('.');
  const bad: Record<string, string> = {
    'signed by someone else': await token({}, {}, other.privateKey),
    'changed after signing': `${h}.${b64({ iss: 'https://accounts.google.com', aud: googleClientId(), exp: NOW / 1000 + 600, nonce: 'n1', email: 'x@gmail.com', email_verified: true })}.${s}`,
    'no signature': `${b64({ alg: 'none', kid: 'k1' })}.${good.split('.')[1]}.`,
    'unknown key': await token({}, { kid: 'k2' }),
    'made for another app': await token({ aud: 'another-app' }),
    'made for another visit': await token({ nonce: 'n2' }),
    'no visit code': await token({ nonce: undefined }),
    'too old': await token({ exp: NOW / 1000 - 1 }),
    'not from Google': await token({ iss: 'https://evil.test' }),
    'email not verified': await token({ email_verified: false }),
    'an address Google does not own': await token({ email: 'boss@example.com' }),
    garbage: 'a.b.c',
    empty: '',
  };
  for (const [why, t] of Object.entries(bad)) assert.equal(await check(t), null, why);
});

test('the whole sign-in: only listed people get in, and the old password no longer works', async (t) => {
  const saved = { ...process.env };
  const realFetch = globalThis.fetch;
  t.after(() => { process.env = saved; globalThis.fetch = realFetch; });
  Object.assign(process.env, { SPARKEEFY_SESSION_SECRET: 'test-secret', SPARKEEFY_LOGIN_PASSWORD: 'old', CONTROL_ALLOWED_EMAILS: TEAM });
  globalThis.fetch = (async () => Response.json({ keys: [jwk] })) as typeof fetch;
  const url = 'https://control.test/api/';
  const out = await handle(new Request(`${url}session`));
  const { nonce, authenticated } = await out.json();
  const nonceCookie = out.headers.get('set-cookie')!.split(';')[0];
  assert.equal(authenticated, false);
  assert.ok(nonceCookie.startsWith(`${NONCE_COOKIE}=`));
  const login = (body: unknown, cookie = nonceCookie) => handle(new Request(`${url}login`, { method: 'POST', headers: { cookie }, body: JSON.stringify(body) }));

  const ok = await login({ credential: await token({ nonce }) });
  assert.equal(ok.status, 200);
  const session = ok.headers.get('set-cookie')!.split(';')[0];
  assert.ok(session.startsWith(`${SESSION_COOKIE}=`));
  const who = async (cookie: string) => (await (await handle(new Request(`${url}session`, { headers: { cookie } }))).json()).email;
  assert.equal(await who(session), TEAM);
  assert.equal(await who(`${session}x`), null);
  assert.equal(await who(session.replace(SESSION_COOKIE, 'keefie_control_session')), null); // a password sign-in from before

  assert.equal((await login({ credential: await token({ nonce, email: 'stranger@gmail.com' }) })).status, 403);
  assert.equal((await login({ email: TEAM, password: 'old' })).status, 401);
  assert.equal((await login({ credential: await token({ nonce }) }, '')).status, 401);
  assert.equal((await login({ credential: await token({ nonce: 'made-up' }) }, `${NONCE_COOKIE}=made-up.forged`)).status, 401);
  assert.equal((await login(null)).status, 401);

  // The sign-in page open in a second tab keeps the first tab's code working; a used or forged code is replaced.
  const again = async (cookie: string) => (await (await handle(new Request(`${url}session`, { headers: { cookie } }))).json()).nonce;
  assert.equal(await again(nonceCookie), nonce);
  assert.notEqual(await again(`${NONCE_COOKIE}=${nonce}.forged`), nonce);
  assert.ok(ok.headers.getSetCookie().some((c) => c.startsWith(`${NONCE_COOKIE}=;`) && c.includes('Max-Age=0')));
});
