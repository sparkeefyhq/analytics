import { useCallback, useEffect, useRef, useState } from 'react';

type Google = {
  accounts: { id: {
    initialize(o: { client_id: string; nonce: string; callback: (r: { credential: string }) => void }): void;
    renderButton(el: HTMLElement, o: Record<string, unknown>): void;
  } };
};
declare global {
  interface Window { google?: Google }
}

let script: Promise<void> | null = null;
/** Google's own button. It is loaded only on this page, never once someone is signed in. */
function loadGoogle(): Promise<void> {
  script ??= new Promise<void>((done, fail) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => done();
    s.onerror = () => {
      script = null;
      s.remove();
      fail(new Error('Google sign-in did not load. Check your internet and try again.'));
    };
    document.head.append(s);
  });
  return script;
}

export function Login({ onDone }: { onDone: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = useCallback(async () => {
    try {
      const [s] = await Promise.all([
        fetch('/api/session').then((r) => r.json()) as Promise<{ authenticated: boolean; clientId: string; nonce: string }>,
        loadGoogle(),
      ]);
      if (s.authenticated) return onDone();
      if (!s.clientId || !window.google || !box.current) throw new Error('Sign-in is not available right now. Please try again.');
      window.google.accounts.id.initialize({
        client_id: s.clientId,
        nonce: s.nonce,
        callback: async ({ credential }) => {
          setBusy(true);
          setError(null);
          try {
            const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ credential }) });
            if (r.ok) return onDone();
            setError((await r.json().catch(() => ({}))).error ?? 'Sign-in failed.');
            void start(); // a fresh one-off code for the next try
          } catch {
            setError('Sign-in failed. Check your internet and try again.');
          } finally {
            setBusy(false);
          }
        },
      });
      box.current.replaceChildren();
      window.google.accounts.id.renderButton(box.current, { theme: 'outline', size: 'large', width: 300, text: 'signin_with', logo_alignment: 'center' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    }
  }, [onDone]);
  useEffect(() => void start(), [start]);

  return (
    <div className="login">
      <div className="card">
        <div className="lhead">
          <div className="brand-logo"><img src="/keefie-logo.png" alt="" /></div>
          <div>
            <h1>Keefie Control Plane</h1>
            <div className="sub" style={{ margin: 0 }}>Team sign-in</div>
          </div>
        </div>
        <div className="gbtn" ref={box} />
        <p className="sub">{busy ? 'Signing in…' : 'Use the Google account that is on the team list.'}</p>
        {error && <div className="err" role="alert">{error}</div>}
      </div>
    </div>
  );
}
