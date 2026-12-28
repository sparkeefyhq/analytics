/**
 * Sign-in: a Google account whose email is on the list below. There is no password.
 * Google says who the person is, we check Google's signature, and the answer is kept in a
 * signed, HttpOnly cookie for 7 days. The cookie name is new, so old password sign-ins do not count.
 */

export const SESSION_COOKIE = 'keefie_control_google';
export const NONCE_COOKIE = 'keefie_control_nonce';
const SESSION_SECONDS = 60 * 60 * 24 * 7;

const DEFAULT_ALLOWED = [
  'sarthakverma0802@gmail.com',
  'rahulpandey.creates@gmail.com',
  'ashmitsinghbhadoria1975@gmail.com',
  'nabeelahmad.dbg@gmail.com',
  'yogiroshan2005@gmail.com',
  'fahadchampion1@gmail.com',
  'aniketraj08309@gmail.com',
  'abhinavkumarsingh567@gmail.com',
];

type SessionPayload = { email: string; expiresAt: number };

function allowed(): Set<string> {
  const extra = (process.env.CONTROL_ALLOWED_EMAILS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return new Set([...DEFAULT_ALLOWED, ...extra]);
}

function secret(): string {
  const value = process.env.SPARKEEFY_SESSION_SECRET;
  if (!value) throw new Error('Missing runtime setting SPARKEEFY_SESSION_SECRET');
  return value;
}

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const encode = (text: string) => b64url(new TextEncoder().encode(text));
const decode = (value: string) => {
  const base64 = value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (value.length % 4)) % 4);
  return new TextDecoder().decode(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
};

async function hmac(value: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret()),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return b64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value))));
}

export function sameString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export const normaliseEmail = (email: string) => email.trim().toLowerCase();

export const emailAllowed = (email: string) => allowed().has(normaliseEmail(email));

const cookie = (request: Request, name: string) =>
  request.headers.get('cookie')?.split(';').map((p) => p.trim()).find((p) => p.startsWith(`${name}=`))?.slice(name.length + 1) ?? null;

/** A one-off code tied to this browser. Google puts it inside its answer, so an answer made for anyone or anything else is refused.
 * A browser keeps its code until it signs in, so the sign-in page can be open in two tabs. */
export async function newNonce(request: Request): Promise<{ nonce: string; setCookie: string }> {
  const nonce = (await readNonce(request)) ?? b64url(crypto.getRandomValues(new Uint8Array(24)));
  return { nonce, setCookie: `${NONCE_COOKIE}=${nonce}.${await hmac(`nonce:${nonce}`)}; Path=/; Max-Age=3600; HttpOnly; Secure; SameSite=Lax` };
}

export async function readNonce(request: Request): Promise<string | null> {
  const [nonce, sig] = (cookie(request, NONCE_COOKIE) ?? '').split('.');
  return nonce && sig && sameString(sig, await hmac(`nonce:${nonce}`)) ? nonce : null;
}

export async function sessionCookie(email: string): Promise<string> {
  const payload = encode(JSON.stringify({ email: normaliseEmail(email), expiresAt: Date.now() + SESSION_SECONDS * 1000 }));
  return `${SESSION_COOKIE}=${payload}.${await hmac(payload)}; Path=/; Max-Age=${SESSION_SECONDS}; HttpOnly; Secure; SameSite=Lax`;
}

/** The code is used up by a sign-in. */
export const clearNonce = () => `${NONCE_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;

export const clearCookie = () => `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;

export async function getSession(request: Request): Promise<SessionPayload | null> {
  if (!process.env.SPARKEEFY_SESSION_SECRET) return null;
  const raw = cookie(request, SESSION_COOKIE);
  if (!raw) return null;
  const dot = raw.lastIndexOf('.');
  if (dot < 1) return null;
  const payload = raw.slice(0, dot);
  if (!sameString(raw.slice(dot + 1), await hmac(payload))) return null;
  try {
    const parsed = JSON.parse(decode(payload)) as SessionPayload;
    if (!emailAllowed(parsed.email) || parsed.expiresAt <= Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}
