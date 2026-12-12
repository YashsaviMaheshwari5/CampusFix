import test from 'node:test';
import assert from 'node:assert/strict';
import { csvCell } from '../src/controllers/adminAnalyticsController.js';
import { buildAnalyticsPdf } from '../src/services/analyticsPdf.js';
import router from '../src/routes/api.js';

test('CSV cells quote delimiters and neutralize spreadsheet formula prefixes', () => {
  assert.equal(csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(csvCell('  @SUM(A1:A2)'), '"\'  @SUM(A1:A2)"');
  assert.equal(csvCell('A, "B"'), '"A, ""B"""');
});

test('PDF export produces a valid PDF envelope with summaries, previous-period comparison and report tables', () => {
  const summary = { total: 2, backlog: 1, awaitingConfirmation: 0, closed: 1, rejected: 0, reopened: 0, resolutionRatePercent: 50, closed: 1, averageAcknowledgementMilliseconds: 86400000, acknowledgementSampleCount: 1, averageTimeToFirstResolutionMilliseconds: 172800000, resolutionTimeSampleCount: 1 };
  const pdf = buildAnalyticsPdf({
    filters: { from: '2026-01-01', to: '2026-01-31', bucket: 'day' }, summary,
    previousPeriodComparison: { from: '2025-12-01', to: '2025-12-31', total: { difference: 1 }, closed: { difference: 0 }, resolutionRatePercent: { difference: 10 }, averageAcknowledgementMilliseconds: { difference: 86400000 }, averageTimeToFirstResolutionMilliseconds: { difference: -86400000 } },
    statusDistribution: [{ status: 'Closed', count: 1 }], trends: { newComplaints: [{ bucket: '2026-01-02', count: 2 }] },
    categoryDistribution: [{ category: 'Water', count: 2 }], priorityDistribution: [{ priority: 'High', count: 2 }],
    departmentComparison: [], staff: [], resolutionOutcomes: [],
  });
  assert.equal(pdf.subarray(0, 8).toString('ascii'), '%PDF-1.4');
  assert.match(pdf.toString('ascii'), /startxref/);
  assert.match(pdf.toString('ascii'), /Previous period/);
  assert.match(pdf.toString('ascii'), /Staff workload and resolution contributions/);
});

test('analytics and export endpoints are mounted behind authentication and admin role checks', () => {
  const routePatterns = router.stack.map((layer) => ({ path: layer.route?.path, method: Object.keys(layer.route?.methods || {})[0], stack: layer.route?.stack || [] }));
  for (const [method, path] of [
    ['get', '/admin/analytics/overview'], ['get', '/admin/reports/complaints.csv'], ['get', '/admin/reports/analytics.pdf'],
  ]) {
    const route = routePatterns.find((item) => item.path === path && item.method === method);
    assert.ok(route, `${method.toUpperCase()} ${path} is registered`);
    assert.ok(route.stack.length >= 3);
    assert.match(route.stack[0].name, /requireAuth/);
    assert.match(route.stack[1].handle.toString(), /roles\.includes\(req\.user\.role\)/);
  }
});
