import assert from 'node:assert/strict';
import test from 'node:test';
import type { Config } from '../server/config';
import { getDataset } from '../server/dataset';

const A = 'aaaaaaaa-0000-4000-8000-00000000000a';

test('a PostHog that never answers does not hold up the page', async () => {
  const real = globalThis.fetch;
  let asked = 0;
  globalThis.fetch = (async (input: unknown) => {
    const url = String(input);
    if (url.includes('/v2/events')) {
      return Response.json({ data: { until: new Date().toISOString(), more: false, columns: { overlay: [], funnel: [], links: [] }, overlay: [], funnel: [], links: [] } });
    }
    if (url.endsWith('/analytics/v2')) return Response.json({ data: { members: [{ id: A, name: 'A', firstOpen: '2026-12-20T00:00:00Z' }], facts: [], overlay: [] } });
    asked += 1;
    return new Promise(() => {});
  }) as typeof fetch;
  try {
    const cfg = {
      backendUrl: 'http://backend.test', backendAdminKey: 'k', posthogHost: 'http://posthog.test', posthogProjectId: '1', posthogApiKey: 'k',
      posthogProjectApiKey: '', posthogIngestHost: 'http://posthog.test', dataStart: '2026-09-11', countFrom: null, iphoneFrom: null, excludedIds: new Set(), teamIds: new Set(),
    } as unknown as Config;
    const began = Date.now();
    const data = await getDataset(cfg);
    assert.equal(data.people.length, 1);
    assert.equal(data.sources.posthogAt, null);
    assert.ok(Date.now() - began < 9_000);
    const before = asked;
    await getDataset(cfg); // the same slow read is waited for, never started twice
    assert.equal(asked, before);
  } finally {
    globalThis.fetch = real;
  }
});
