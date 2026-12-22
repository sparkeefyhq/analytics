/** Raw counts per account, exactly as the database stores them, for truth.ts to compare. No page shows these. */
import type { Dataset, RosterUser } from './types';

/** Draft taps that never reach the model (no chat found, no reply needed, app not supported). */
const NOT_A_DRAFT = new Set(['needs_target', 'no_reply', 'unsupported']);

export function buildRoster(data: Dataset): RosterUser[] {
  const rows = new Map<string, RosterUser>(
    data.people.map((p) => [p.id, {
      id: p.id, returning: Boolean(p.returning),
      overlay: { drafts: 0, copied: 0, inserted: 0, sent: { asIs: 0, edited: 0, own: 0 } },
      app: { messages: data.chatTurns?.length ? 0 : null },
    }]),
  );
  for (const e of data.overlay) {
    const o = rows.get(e.id)?.overlay;
    if (!o) continue;
    if (e.action === 'draft' && !NOT_A_DRAFT.has(e.status)) o.drafts += 1;
    else if (e.action === 'copied') o.copied += 1;
    else if (e.action === 'inserted') o.inserted += 1;
    else if (e.action === 'sent') {
      if (e.sentOutcome === 'as_is') o.sent.asIs += 1;
      else if (e.sentOutcome === 'edited') o.sent.edited += 1;
      else if (e.sentOutcome === 'own') o.sent.own += 1;
    }
  }
  for (const r of data.chatTurns ?? []) {
    const app = rows.get(r.id)?.app;
    if (app && app.messages !== null) app.messages += 1;
  }
  return [...rows.values()];
}
