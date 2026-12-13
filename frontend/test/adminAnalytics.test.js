import test from 'node:test';
import assert from 'node:assert/strict';
import { adminAnalyticsService, saveReportBlob } from '../src/services/adminAnalyticsService.js';
import { analyticsBucketDateRange } from '../src/utils/dashboardData.js';

test('analytics service uses the same filter query for overview and report downloads', async (t) => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    return String(url).includes('.pdf') ? new Response(new Blob(['pdf'])) : new Response(new Blob(['csv']));
  };
  t.after(() => { globalThis.fetch = originalFetch; });
  const filters = { from: '2026-01-01', to: '2026-01-31', bucket: 'week', departmentId: '507f191e810c19729de860a1', compare: 'true' };
  await adminAnalyticsService.overview(filters);
  await adminAnalyticsService.downloadCsv(filters);
  await adminAnalyticsService.downloadPdf(filters);
  assert.equal(calls.length, 3);
  for (const call of calls) {
    assert.match(call, /from=2026-01-01/);
    assert.match(call, /bucket=week/);
    assert.match(call, /departmentId=507f191e810c19729de860a1/);
    assert.match(call, /compare=true/);
  }
});

test('analytics period drill-down respects UTC daily, weekly and monthly boundaries', () => {
  assert.deepEqual(analyticsBucketDateRange('2026-02-14', '2026-02-01', '2026-02-28', 'day'), { from: '2026-02-14', to: '2026-02-14' });
  assert.deepEqual(analyticsBucketDateRange('2026-W05', '2026-01-01', '2026-02-28', 'week'), { from: '2026-01-26', to: '2026-02-01' });
  assert.deepEqual(analyticsBucketDateRange('2026-02', '2026-02-12', '2026-02-28', 'month'), { from: '2026-02-12', to: '2026-02-28' });
});

test('report download saves and later revokes the object URL', () => {
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;
  const originalTimeout = globalThis.setTimeout;
  const old = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
  let clicked = false; let revoked = '';
  const link = { click: () => { clicked = true; }, remove() {} };
  globalThis.document = { createElement: () => link, body: { appendChild: () => link } };
  globalThis.window = { setTimeout: (callback) => { callback(); return 1; } };
  URL.createObjectURL = () => 'blob:report';
  URL.revokeObjectURL = (value) => { revoked = value; };
  globalThis.setTimeout = (callback) => { callback(); return 1; };
  try {
    saveReportBlob(new Blob(['ok']), 'report.csv');
    assert.equal(clicked, true);
    assert.equal(link.download, 'report.csv');
    assert.equal(revoked, 'blob:report');
  } finally {
    URL.createObjectURL = old.create; URL.revokeObjectURL = old.revoke;
    globalThis.document = originalDocument;
    globalThis.window = originalWindow;
    globalThis.setTimeout = originalTimeout;
  }
});
