import test from 'node:test';
import assert from 'node:assert/strict';
import { complaintService } from '../src/services/complaintService.js';
import { complaintListParams, dashboardStatusCount, monthDateRange } from '../src/utils/dashboardData.js';
import { complaintStatusDisplayLabel } from '../src/utils/complaintStatus.js';

test('dashboard metrics use exact server counts rather than paginated list sizes', () => {
  const stats = { total: 52, byStatus: { Submitted: 4, Acknowledged: 5, 'In Progress': 12, Resolved: 7, Reopened: 3, Closed: 19, Rejected: 2 } };
  assert.equal(dashboardStatusCount(stats, 'Closed'), 19);
  assert.equal(dashboardStatusCount(stats, 'Reopened'), 3);
  assert.equal(dashboardStatusCount(stats, 'Resolved'), 7);
  assert.equal(Object.values(stats.byStatus).reduce((sum, count) => sum + count, 0), stats.total);
  assert.equal(dashboardStatusCount(null, 'Closed'), null);
});

test('complaint list status label identifies Resolved as awaiting student confirmation', () => {
  assert.equal(complaintStatusDisplayLabel('Resolved'), 'Resolved (Awaiting Student Confirmation)');
  assert.equal(complaintStatusDisplayLabel('Reopened'), 'Reopened');
});

test('dashboard status and analytics filters translate to supported server list parameters', () => {
  assert.deepEqual(complaintListParams({ search: '  507f191e810c19729de860f1 ', status: 'Resolved', category: 'Water', priority: 'High', from: '2026-06-01', to: '2026-06-30', assignment: 'mine', department: '507f191e810c19729de860e2', resolutionDecision: 'pending' }, 2), {
    search: '507f191e810c19729de860f1', status: 'Resolved', category: 'Water', priority: 'High', from: '2026-06-01', to: '2026-06-30', assignment: 'mine', department: '507f191e810c19729de860e2', unmappedDepartment: '', resolutionDecision: 'pending', page: 2, limit: 10, sort: 'priority',
  });
  assert.equal(complaintListParams({ search: '', status: 'All', category: '', priority: '', from: '', to: '', assignment: '' }).status, '');
  assert.deepEqual(monthDateRange('2024-02'), { from: '2024-02-01', to: '2024-02-29' });
  assert.deepEqual(monthDateRange('2026-11'), { from: '2026-11-01', to: '2026-11-30' });
});

test('complaint list query transmits combined filters without changing the shared list contract', async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  let requestUrl;
  globalThis.fetch = async (url) => {
    requestUrl = new URL(url);
    return new Response(JSON.stringify({ success: true, data: { complaints: [], pagination: { page: 1, pages: 1, total: 0 } } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  await complaintService.list({ search: 'test', status: 'Reopened', category: 'Water', priority: 'High', from: '2026-06-01', to: '2026-06-30', assignment: 'unassigned', unmappedDepartment: 'true', resolutionDecision: 'rework_requested', page: 1, limit: 10 });
  assert.equal(requestUrl.pathname.endsWith('/complaints'), true);
  for (const [key, expected] of Object.entries({ search: 'test', status: 'Reopened', category: 'Water', priority: 'High', from: '2026-06-01', to: '2026-06-30', assignment: 'unassigned', unmappedDepartment: 'true', resolutionDecision: 'rework_requested', page: '1', limit: '10' })) {
    assert.equal(requestUrl.searchParams.get(key), expected, `${key} is transmitted`);
  }
});

test('dashboard statistics API is the existing authenticated endpoint', async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  let requestUrl;
  const expected = { total: 1, byStatus: { Submitted: 1 }, assigned: 0, unassigned: 1, breakdowns: { monthly: [] } };
  globalThis.fetch = async (url) => {
    requestUrl = new URL(url);
    return new Response(JSON.stringify({ success: true, data: expected }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  assert.deepEqual(await complaintService.stats(), expected);
  assert.equal(requestUrl.pathname.endsWith('/dashboard/stats'), true);
});
