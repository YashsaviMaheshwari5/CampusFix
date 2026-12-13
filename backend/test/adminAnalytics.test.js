import test from 'node:test';
import assert from 'node:assert/strict';
import Complaint from '../src/models/Complaint.js';
import Department from '../src/models/Department.js';
import User from '../src/models/User.js';
import { analyticsPipeline, getAdminAnalytics } from '../src/services/adminAnalytics.js';
import { buildAnalyticsMatch, validateAnalyticsQuery } from '../src/utils/analyticsRequestRules.js';

const staffId = '507f191e810c19729de860a1';
const departmentId = '507f191e810c19729de860a2';
const aggregateResult = {
  total: [{ count: 3 }],
  statuses: [{ _id: 'Closed', count: 1 }, { _id: 'Resolved', count: 1 }, { _id: 'Reopened', count: 1 }],
  category: [{ _id: 'Water', count: 3 }],
  priority: [{ _id: 'High', count: 3 }],
  categoryStatus: [{ _id: { category: 'Water', status: 'Closed' }, count: 1 }, { _id: { category: 'Water', status: 'Resolved' }, count: 1 }, { _id: { category: 'Water', status: 'Reopened' }, count: 1 }],
  trend: [{ _id: '2026-01-02', count: 3 }],
  categoryTrend: [{ _id: { bucket: '2026-01-02', category: 'Water' }, count: 3 }],
  currentWorkload: [{ _id: { assignee: staffId, status: 'Reopened' }, count: 1 }],
  resolutionOutcomes: [{ _id: 'confirmed', cycles: 1 }, { _id: 'rework_requested', cycles: 2 }],
  staffContributions: [{ _id: staffId, uniqueComplaintsWithSubmissions: 1, resolutionCycles: 3, confirmedResolutionCycles: 1, reworkRequestedCycles: 2, uniqueComplaintsWithConfirmedCycles: 1 }],
  acknowledgementTime: [{ sampleCount: 2, averageMilliseconds: 86400000 }],
  resolutionTime: [{ sampleCount: 1, averageMilliseconds: 172800000 }],
};

function queryChain(value) {
  const chain = { select: () => chain, sort: () => chain, lean: async () => value };
  return chain;
}

test('analytics combines exact status and sample metrics without counting resolution cycles as complaints', async (t) => {
  const originals = { aggregate: Complaint.aggregate, departmentFind: Department.find, userFind: User.find };
  t.after(() => { Complaint.aggregate = originals.aggregate; Department.find = originals.departmentFind; User.find = originals.userFind; });
  const pipelines = [];
  Complaint.aggregate = async (pipeline) => { pipelines.push(pipeline); return [aggregateResult]; };
  Department.find = () => queryChain([{ _id: departmentId, code: 'PLUMB', name: 'Plumbing', categoryCodes: ['Water'] }]);
  User.find = () => queryChain([{ _id: staffId, name: 'Staff One', active: true, role: 'staff' }]);
  const analytics = await getAdminAnalytics(validateAnalyticsQuery({ from: '2026-01-01', to: '2026-01-31', bucket: 'day', compare: 'false' }));
  assert.equal(analytics.summary.total, 3);
  assert.equal(analytics.summary.closed, 1);
  assert.equal(analytics.summary.awaitingConfirmation, 1);
  assert.equal(analytics.summary.backlog, 1);
  assert.equal(analytics.summary.resolutionRatePercent, 33.3);
  assert.equal(analytics.summary.acknowledgementSampleCount, 2);
  assert.equal(analytics.staff[0].currentAssigned, 1);
  assert.equal(analytics.staff[0].resolutionCycles, 3);
  assert.equal(analytics.staff[0].uniqueComplaintsWithConfirmedCycles, 1);
  assert.equal(analytics.departmentComparison.find((row) => row.id === departmentId).resolutionRatePercent, 33.3);
  assert.equal(analytics.resolutionOutcomes.find((row) => row.decision === 'rework_requested').cycles, 2);
  assert.equal(pipelines.length, 1);
  assert.deepEqual(pipelines[0][0].$match, { createdAt: { $gte: new Date('2026-01-01T00:00:00.000Z'), $lte: new Date('2026-01-31T23:59:59.999Z') } });
});

test('analytics pipeline groups unique complaint metrics before unwinding resolution cycles', () => {
  const pipeline = analyticsPipeline({ status: 'Closed' }, 'week');
  const facet = pipeline.find((stage) => stage.$facet).$facet;
  assert.ok(facet.total.some((stage) => stage.$count));
  assert.ok(facet.staffContributions.some((stage) => stage.$group?._id?.complaint === '$_id'));
  assert.ok(facet.resolutionOutcomes.some((stage) => stage.$unwind === '$resolutionHistory'));
  assert.match(JSON.stringify(facet.trend), /%G-W%V/);
});

test('department filtering uses only the active department category scope', () => {
  const filters = validateAnalyticsQuery({ from: '2026-01-01', to: '2026-01-31', departmentId });
  const pipeline = analyticsPipeline(buildAnalyticsMatch(filters, ['Water', 'Electricity']), filters.bucket);
  assert.deepEqual(pipeline[0].$match.category, { $in: ['Water', 'Electricity'] });
});
