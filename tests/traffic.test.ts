import assert from 'node:assert/strict';
import test from 'node:test';
import type { Config } from '../server/config';
import { getDataset } from '../server/dataset';

const A = 'aaaaaaaa-0000-4000-8000-00000000000a';

/** 25 Dec: all-time reads stop working for good once a table passes 50,000 rows. */
test('asks the backend only for what it counts, and says when even that was cut', async () => {
  const real = globalThis.fetch;
  const asked: string[] = [];
  globalThis.fetch = (async (input: unknown) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/v2/events')) {
      return Response.json({ data: { until: new Date().toISOString(), more: false, columns: { overlay: [], funnel: [], links: [] }, overlay: [], funnel: [], links: [] } });
    }
    if (url.pathname.endsWith('/analytics/v2')) {
      asked.push(url.search);
      const call = { user: A, at: '2026-12-23T10:00:00Z', request: 'r1', ok: true, latency: 900, cost: 0.001 };
      return Response.json({ data: { members: [{ id: A, name: 'A', firstOpen: '2026-12-23T00:00:00Z' }], facts: [], overlay: [call], truncated: ['ai_call_telemetry'] } });
    }
    return Response.json({ results: [] });
  }) as typeof fetch;
  try {
    const data = await getDataset({
      backendUrl: 'http://backend.test', backendAdminKey: 'k', posthogHost: 'http://posthog.test', posthogProjectId: '1', posthogApiKey: 'k',
      posthogProjectApiKey: '', posthogIngestHost: 'http://posthog.test', dataStart: '2026-09-11', countFrom: '2026-12-22T21:43:00+05:30', iphoneFrom: null, excludedIds: new Set(), teamIds: new Set(),
    } as unknown as Config);
    assert.deepEqual(asked, ['?from=2026-12-15T16%3A13%3A00.000Z']);
    assert.equal(data.overlayCalls.length, 1);
    assert.match(data.sources.backendError ?? '', /only the newest rows loaded: ai_call_telemetry/);
  } finally {
    globalThis.fetch = real;
  }
});
