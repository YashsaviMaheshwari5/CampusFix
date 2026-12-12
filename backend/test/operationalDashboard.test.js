import test from 'node:test';
import assert from 'node:assert/strict';
import Complaint from '../src/models/Complaint.js';
import Department from '../src/models/Department.js';
import User from '../src/models/User.js';
import router from '../src/routes/api.js';
import { getAdminWorkload, getStaffOperationalDashboard, operationalDashboardInternals } from '../src/services/operationalDashboard.js';
import { validateAdminWorkloadQuery } from '../src/utils/workloadRequestRules.js';

const staffId = '507f191e810c19729de860a1';
const departmentId = '507f191e810c19729de860a2';
const now = new Date('2026-06-10T12:00:00.000Z');

function query(value) {
  const chain = { select: () => chain, sort: () => chain, lean: async () => value };
  return chain;
}

function restoreMocks(t) {
  const originals = { aggregate: Complaint.aggregate, findOne: User.findOne, userFind: User.find, departmentFind: Department.find };
  t.after(() => { Complaint.aggregate = originals.aggregate; User.findOne = originals.findOne; User.find = originals.userFind; Department.find = originals.departmentFind; });
}

test('staff operational data uses persisted scope and current assignment for status, age, lists and cycles', async (t) => {
  restoreMocks(t);
  User.findOne = () => ({ select: async () => ({ active: true, departmentMemberships: [{ department: departmentId, active: true }] }) });
  Department.find = (filter) => query(filter._id ? [{ _id: departmentId, active: true, categoryCodes: ['Water'] }] : []);
  let pipeline;
  Complaint.aggregate = async (value) => {
    pipeline = value;
    return [{
      summary: [{ _id: 'Submitted', count: 2 }, { _id: 'Resolved', count: 1 }, { _id: 'Reopened', count: 1 }],
      totalAssigned: [{ count: 4 }], priority: [{ _id: 'High', count: 4 }],
      newAssignmentCount: [{ count: 1 }],
      assigned: [{ _id: 'c1', title: 'Assigned item', status: 'Submitted' }],
      recentlyUpdated: [{ _id: 'c1', title: 'Assigned item', status: 'Submitted' }],
      pendingAcknowledgement: [{ _id: 'c1', status: 'Submitted' }], inProgress: [], awaitingConfirmation: [{ _id: 'c2', status: 'Resolved' }], reopened: [{ _id: 'c3', status: 'Reopened' }],
      newAssignments: [{ _id: 'c4', assignedAt: new Date('2026-06-08T00:00:00.000Z'), assignedBy: '507f191e810c19729de860a4' }],
      ageing: [{ _id: '8–30 days', count: 2 }], lastUpdateAgeing: [{ _id: '<1 day', count: 3 }],
      productivity: [{ uniqueComplaints: 1, resolutionCycles: 3, reworkRequestedCycles: 2, sampleCount: 1, averageComplaintAgeAtFirstSubmissionMilliseconds: 172800000 }],
    }];
  };
  User.find = () => query([{ _id: '507f191e810c19729de860a4', name: 'Admin' }]);
  const data = await getStaffOperationalDashboard(staffId, now);
  assert.equal(pipeline[0].$match.category.$in[0], 'Water');
  const facets = pipeline.find((stage) => stage.$facet).$facet;
  assert.equal(facets.summary[0].$match.assignedTo, staffId);
  assert.deepEqual(facets.priority[0].$match, { assignedTo: staffId });
  assert.equal(data.summary.total, 4);
  assert.equal(data.summary.pendingResolutionConfirmation, 1);
  assert.equal(data.summary.reopened, 1);
  assert.equal(data.summary.newAssignments, 1);
  assert.equal(data.productivity.uniqueComplaintsWithSubmissions, 1);
  assert.equal(data.productivity.resolutionSubmissions, 3);
  assert.equal(data.productivity.reworkRequestedCycles, 2);
  assert.equal(data.productivity.sampleCount, 1);
  assert.equal(data.worklists.reopened.length, 1);
  assert.equal(data.ageing[0].bucket, '8–30 days');
});

test('missing and legacy histories produce empty activity lists and zero duration samples', async (t) => {
  restoreMocks(t);
  User.findOne = () => ({ select: async () => ({ active: true, departmentMemberships: [{ department: departmentId, active: true }] }) });
  Department.find = () => query([{ _id: departmentId, active: true, categoryCodes: ['Water'] }]);
  Complaint.aggregate = async () => [{}];
  const data = await getStaffOperationalDashboard(staffId, now);
  assert.equal(data.summary.total, 0);
  assert.equal(data.summary.newAssignments, 0);
  assert.deepEqual(data.worklists.newAssignments, []);
  assert.equal(data.productivity.sampleCount, 0);
  assert.equal(data.productivity.averageComplaintAgeAtFirstSubmissionMilliseconds, 0);
});

test('admin workload combines assigned, unassigned, department, eligibility and historical cycle metrics', async (t) => {
  restoreMocks(t);
  Department.find = () => query([{ _id: departmentId, name: 'Facilities', code: 'FAC', categoryCodes: ['Water'] }]);
  let pipeline;
  Complaint.aggregate = async (value) => {
    pipeline = value;
    return [{
      status: [{ _id: 'Submitted', count: 2 }, { _id: 'Resolved', count: 1 }],
      workload: [{ _id: { staff: staffId, status: 'Submitted' }, count: 2 }, { _id: { staff: null, status: 'Resolved' }, count: 1 }],
      department: [{ _id: { category: 'Water', status: 'Submitted', assigned: 'assigned' }, count: 2 }, { _id: { category: 'Water', status: 'Resolved', assigned: 'unassigned' }, count: 1 }],
      ageing: [{ _id: '1–3 days', count: 3 }],
      contributions: [{ _id: staffId, uniqueComplaints: 1, resolutionCycles: 3, reworkRequestedCycles: 1, sampleCount: 1, averageComplaintAgeAtFirstSubmissionMilliseconds: 3_600_000 }],
      assignmentActivity: [{ complaintId: 'c1', title: 'Broken tap', category: 'Water', assignedAt: now, newAssignee: staffId, assignedBy: '507f191e810c19729de860a3' }],
    }];
  };
  User.find = () => query([
    { _id: staffId, name: 'Staff Member', role: 'staff', active: true, departmentMemberships: [{ department: departmentId, active: true }] },
    { _id: '507f191e810c19729de860a3', name: 'Administrator', role: 'admin', active: true, departmentMemberships: [] },
  ]);
  const filters = validateAdminWorkloadQuery({ departmentId, category: 'Water' });
  const data = await getAdminWorkload(filters, now);
  assert.deepEqual(pipeline[0].$match.category, 'Water');
  assert.equal(data.summary.total, 3);
  assert.equal(data.summary.assigned, 2);
  assert.equal(data.summary.unassigned, 1);
  assert.equal(data.summary.pendingResolutionConfirmation, 1);
  assert.equal(data.staff[0].currentAssigned, 2);
  assert.equal(data.staff[0].membershipActive, true);
  assert.equal(data.staff[0].resolutionCycles, 3);
  assert.equal(data.staff[0].reworkRequestedCycles, 1);
  assert.equal(data.departments[0].total, 3);
  assert.equal(data.assignmentActivity[0].assignedBy.name, 'Administrator');
  await getAdminWorkload(validateAdminWorkloadQuery({}), now);
  assert.deepEqual(pipeline[0].$match, {}, 'unfiltered admin view remains global');
});

test('admin and staff workload routes enforce authentication then role authorization', () => {
  for (const [path, role] of [['/admin/workload', 'admin'], ['/staff/dashboard/operations', 'staff']]) {
    const route = router.stack.find((layer) => layer.route?.path === path && layer.route.methods.get);
    assert.ok(route, `${path} registered`);
    assert.match(route.route.stack[0].handle.name, /requireAuth/);
    const roleGuard = route.route.stack[1].handle;
    const denied = roleGuard({ user: { role: role === 'admin' ? 'staff' : 'student' } }, {}, (error) => error);
    assert.equal(denied.statusCode, 403);
    const allowed = roleGuard({ user: { role } }, {}, (error) => error || true);
    assert.equal(allowed, true);
  }
});

test('admin aggregation separates current assignee workload from resolution cycle attribution', () => {
  const facet = operationalDashboardInternals.adminWorkloadPipeline({}, now).find((stage) => stage.$facet).$facet;
  assert.ok(facet.workload.some((stage) => stage.$group?._id?.staff?.$ifNull));
  assert.ok(facet.contributions.some((stage) => stage.$unwind === '$resolutionHistory'));
  assert.ok(facet.assignmentActivity.some((stage) => stage.$unwind === '$assignmentHistory'));
});
