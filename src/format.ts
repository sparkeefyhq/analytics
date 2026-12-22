export const int = (n: number) => Math.round(n).toLocaleString('en-IN');
/** A share as words people read: "–" when there is nothing to divide by; one decimal only for small, uneven shares. */
export function share(n: number, d: number) {
  if (!d) return '–';
  const p = (n / d) * 100;
  return p > 0 && p < 10 && Math.abs(p - Math.round(p)) >= 0.05 ? `${p.toFixed(1)}%` : `${Math.round(p)}%`;
}
export const one = (n: number | null) => (n === null ? '–' : n.toFixed(1));
export const secs = (ms: number | null) => (ms === null ? '–' : `${(ms / 1000).toFixed(1)}s`);
export function howLong(ms: number | null) {
  if (ms === null) return '–';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`;
  const h = Math.floor(s / 3600);
  return h < 48 ? `${h}h ${Math.round((s % 3600) / 60)}m` : `${Math.round(h / 24)} days`;
}
export function usd(n: number | null) {
  if (n === null) return '–';
  if (n === 0) return '$0';
  return n < 0.1 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`;
}
export const plural = (n: number, one_: string, many: string) => `${int(n)} ${n === 1 ? one_ : many}`;
/** "23 Dec, 8:02 pm" on India time. */
export const istTime = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });

export function ago(iso: string, now = Date.now()) {
  const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min${m === 1 ? '' : 's'} ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}

/**
 * 7 Nov (audit): a text cell starting with = + - @ (or tab / CR) runs as a formula in Excel or
 * Sheets; names and labels come from users, so such cells get a leading apostrophe. Numbers stay numbers.
 */
export function csvCell(v: string | number | null): string {
  if (v === null) return '';
  let text = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function downloadCsv(name: string, rows: (string | number | null)[][]) {
  const text = rows.map((r) => r.map(csvCell).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
