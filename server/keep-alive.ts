/**
 * Lets work go on after the page has its answer. Vercel otherwise pauses the instance as soon as the
 * response is sent. Returns false where that is not possible (local runs), so the caller can wait instead.
 */
export function keepAlive(work: Promise<unknown>): boolean {
  const holder = (globalThis as Record<symbol, unknown>)[Symbol.for('@vercel/request-context')] as
    | { get?: () => { waitUntil?: (p: Promise<unknown>) => void } | undefined }
    | undefined;
  const waitUntil = holder?.get?.()?.waitUntil;
  if (!waitUntil) return false;
  waitUntil(work.catch(() => undefined));
  return true;
}
