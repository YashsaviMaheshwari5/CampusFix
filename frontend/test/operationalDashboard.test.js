import test from 'node:test';
import assert from 'node:assert/strict';
import { operationalDashboardService } from '../src/services/operationalDashboardService.js';
import { complaintListParams } from '../src/utils/dashboardData.js';

test('staff and admin operational dashboard clients call role-specific endpoints with filters', async (t) => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    return new Response(JSON.stringify({ success: true, data: { ok: true } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  t.after(() => { globalThis.fetch = originalFetch; });
  await operationalDashboardService.staff();
  await operationalDashboardService.admin({ departmentId: '507f191e810c19729de860a1', category: 'Water', status: 'Reopened', from: '2026-06-01', to: '2026-06-30' });
  assert.ok(calls[0].endsWith('/staff/dashboard/operations'));
  assert.match(calls[1], /\/admin\/workload\?/);
  assert.match(calls[1], /departmentId=507f191e810c19729de860a1/);
  assert.match(calls[1], /category=Water/);
  assert.match(calls[1], /status=Reopened/);
});

test('staff new-assignment drill-down carries the ISO assignment cutoff', () => {
  const params = complaintListParams({ search: '', status: 'All', category: '', priority: '', from: '', to: '', assignment: 'mine', assignedSince: '2026-06-03T12:00:00.000Z' });
  assert.equal(params.assignment, 'mine');
  assert.equal(params.assignedSince, '2026-06-03T12:00:00.000Z');
});
