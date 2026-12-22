/** Checks Google's sign-in answer (an ID token): signature, who it was made for, age, and that the email is really theirs. */
import { sameString } from './auth';

/** Keefie's Google web client. Public, not a secret: every app build carries it. */
export const googleClientId = () =>
  process.env.GOOGLE_CLIENT_ID?.trim() || '417131748012-akaabj71jus68cgcsgr5ej8q6ps086nd.apps.googleusercontent.com';

type Key = JsonWebKey & { kid?: string };
let cached: { keys: Key[]; at: number } | null = null;

async function googleKeys(kid: string): Promise<Key[]> {
  const age = cached ? Date.now() - cached.at : Infinity;
  if (cached && age < 3_600_000 && (age < 60_000 || cached.keys.some((k) => k.kid === kid))) return cached.keys;
  const r = await fetch('https://www.googleapis.com/oauth2/v3/certs', { signal: AbortSignal.timeout(5_000) });
  if (!r.ok) throw new Error(`Google keys unavailable (${r.status})`);
  cached = { keys: ((await r.json()) as { keys: Key[] }).keys, at: Date.now() };
  return cached.keys;
}

const bytes = (part: string) => Uint8Array.from(Buffer.from(part, 'base64url'));
const parse = (part: string) => JSON.parse(new TextDecoder().decode(bytes(part))) as Record<string, unknown>;

/** The verified email, or null if anything at all is off. Throws only when Google's keys cannot be read. */
export async function googleEmail(
  token: string,
  want: { clientId: string; nonce: string },
  getKeys: (kid: string) => Promise<Key[]> = googleKeys,
  now = Date.now(),
): Promise<string | null> {
  const parts = token.split('.');
  if (parts.length !== 3 || token.length > 8_000) return null;
  let head: Record<string, unknown>;
  let body: Record<string, unknown>;
  try {
    head = parse(parts[0]);
    body = parse(parts[1]);
  } catch {
    return null;
  }
  if (head.alg !== 'RS256' || typeof head.kid !== 'string') return null;
  const jwk = (await getKeys(head.kid)).find((k) => k.kid === head.kid);
  if (!jwk) return null;
  const rsa = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e }, rsa, false, ['verify']);
  if (!(await crypto.subtle.verify(rsa, key, bytes(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`)))) return null;

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const ok =
    (body.iss === 'https://accounts.google.com' || body.iss === 'accounts.google.com') &&
    body.aud === want.clientId &&
    typeof body.exp === 'number' && body.exp * 1000 > now &&
    typeof body.nonce === 'string' && sameString(body.nonce, want.nonce) &&
    body.email_verified === true &&
    // Google vouches for Gmail and Workspace addresses only.
    (email.endsWith('@gmail.com') || typeof body.hd === 'string');
  return ok ? email : null;
}
