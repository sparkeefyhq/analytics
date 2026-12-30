// Local check: loads real data with env settings and prints the computed numbers.
import { config } from '../server/config';
import { getDataset } from '../server/dataset';
import { computeBoard } from '../server/board';
import { pendingSync } from '../server/posthog-sync';

const cfg = config();
const t0 = Date.now();
const data = await getDataset(cfg);
await pendingSync();
console.error(`loaded in ${Date.now() - t0} ms: people=${data.people.length} team=${data.people.filter((p) => p.team).length} overlay=${data.overlay.length} phone=${data.phone?.length ?? 0}`);
const audience = process.env.AUDIENCE === 'internal' ? 'internal' : 'external';
// Totals only: no names or ids are printed.
const { users, ...board } = computeBoard(data, { audience, version: 'all', platform: 'all' });
console.log(JSON.stringify({ ...board, users: users.length }, null, 1));
