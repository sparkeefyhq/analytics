import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { Board, Bar, Compared, RangeKey } from '../../server/board';
import { int } from '../format';

export interface PageProps {
  data: Board;
  range: RangeKey;
  setRange: (r: RangeKey) => void;
  go: (page: string) => void;
  openUser: (id: string) => void;
}

export const Skel = ({ h = 20, w = '100%' }: { h?: number; w?: number | string }) => <div className="skeleton" style={{ height: h, width: w }} />;
export const Empty = ({ children }: { children: ReactNode }) => <div className="empty">{children}</div>;
export const Tag = ({ tone, children }: { tone: 'fix' | 'watch' | 'good' | 'pur'; children: ReactNode }) => <span className={`tag ${tone}`}>{children}</span>;

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([v, text]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{text}</button>)}
    </div>
  );
}

export function Head({ title, children, page }: { title: string; children: ReactNode; page?: PageProps }) {
  return (
    <div className="head">
      <div><h1>{title}</h1><p>{children}</p></div>
      {page && <Seg<RangeKey> label="Time" value={page.range} onChange={page.setRange} options={[['all', page.data.countFrom ? 'Since the start' : 'All time'], ['day', 'Today']]} />}
    </div>
  );
}

export interface Fig { n: ReactNode; label: ReactNode; extra?: ReactNode }
export const Figures = ({ items }: { items: Fig[] }) => (
  <div className="figs">{items.map((f, i) => <div key={i}><b className="n">{f.n}</b><span className="k">{f.label}</span>{f.extra}</div>)}</div>
);

/** A goal shows only when there is something to measure. */
export const Goal = ({ ok, children }: { ok: boolean | null; children: ReactNode }) => (ok === null ? null : <Tag tone={ok ? 'good' : 'fix'}>Goal: {children}</Tag>);

/** Now against before, in plain words. `bad`: more of this is worse. */
export function Versus({ c, than, bad }: { c: Compared; than: string; bad?: boolean }) {
  if (c.before === null) return null;
  const d = c.now - c.before;
  if (d === 0) return <span className="vs">Same as {than}</span>;
  return <span className={`vs ${d > 0 !== Boolean(bad) ? 'up' : 'down'}`}>{d > 0 ? '▲' : '▼'} {int(Math.abs(d))} {d > 0 ? 'more' : 'fewer'} than {than}</span>;
}

/** One big number that opens the page behind it. */
export function Tile({ icon: Icon, n, label, note, onClick, warn, main }: { icon: LucideIcon; n: ReactNode; label: string; note?: ReactNode; onClick: () => void; warn?: boolean; main?: boolean }) {
  return (
    <button type="button" className={`tile ${warn ? 'warn' : ''} ${main ? 'main-one' : ''}`} onClick={onClick}>
      <span className="tile-top"><span className="ico"><Icon aria-hidden="true" /></span>{label}</span>
      <b>{n}</b>
      {note}
    </button>
  );
}

export function Bars({ items, bad, text }: { items: (Bar & { of?: number })[]; bad?: boolean; text?: (b: Bar & { of?: number }) => string }) {
  // With `of`, the bar is the share of that row; otherwise it is relative to the longest row.
  const max = Math.max(1, ...items.map((i) => i.n));
  return (
    <div className="rows">
      {items.map((b) => (
        <div className="r short" key={b.label}>
          <span>{b.label}</span>
          <div className={`bar ${bad ? 'bad' : ''}`}><i style={{ width: `${(b.of ? b.n / b.of : b.n / max) * 100}%` }} /></div>
          <b>{text ? text(b) : int(b.n)}</b>
        </div>
      ))}
    </div>
  );
}

export interface Col { label: string; n: number; bad?: number; tip: string; show?: string; allBad?: boolean }
/** One column per day or hour. Up to seven all carry their number; with more, the tallest and the newest do and the rest show it on hover or focus. */
export function Columns({ items, label }: { items: Col[]; label: string }) {
  const max = Math.max(1e-9, ...items.map((i) => i.n));
  const top = items.findIndex((i) => i.n === max);
  // Narrow columns: a label on every few, so they stay readable on a phone.
  const every = items.length > 14 ? Math.ceil(items.length / 8) : 1;
  return (
    <div className="cols" role="group" aria-label={label}>
      {items.map((c, i) => (
        <div key={`${c.label}${i}`} tabIndex={0} data-t={c.tip} aria-label={c.tip}>
          <span aria-hidden="true">{c.n > 0 && (items.length <= 7 || i === items.length - 1 || i === top) ? c.show ?? int(c.n) : ''}</span>
          <i className={c.allBad ? 'bad' : ''} style={{ height: `${((c.n - (c.bad ?? 0)) / max) * 76}%` }} />
          {c.bad ? <i className="bad" style={{ height: `${(c.bad / max) * 76}%` }} /> : null}
          <span aria-hidden="true">{i % every === 0 ? c.label.split(/[ :]/)[0] : '\u00a0'}</span>
        </div>
      ))}
    </div>
  );
}
