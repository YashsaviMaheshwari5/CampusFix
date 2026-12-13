import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import Complaint from '../src/models/Complaint.js';
import Department from '../src/models/Department.js';
import User from '../src/models/User.js';
import api from '../src/routes/api.js';
import { createAdminIntervention, submitComplaintResolution, respondToComplaintResolution } from '../src/services/complaintResolution.js';
import { validateResolutionResponseBody, validateResolutionSubmissionBody } from '../src/utils/resolutionRequestRules.js';
import { validateInterventionBody } from '../src/utils/interventionRequestRules.js';
import { authorizeResolutionSubmitter } from '../src/controllers/complaintResolutionController.js';

const complaintId = '507f191e810c19729de860a1';
const studentId = '507f191e810c19729de860a2';
const staffId = '507f191e810c19729de860a3';
const resolutionId = '507f191e810c19729de860a4';
const departmentId = '507f191e810c19729de860a5';
const adminId = '507f191e810c19729de860a6';

function query(value) {
  return {
    select() { return this; },
    session() { return this; },
    lean() { return Promise.resolve(value); },
    populate() { return this; },
    then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); },
  };
}

function mockTransaction(t) {
  t.mock.method(mongoose, 'startSession', async () => ({
    async withTransaction(callback) { return callback({ transaction: true }); },
    async endSession() {},
  }));
}

function mockEligibility(t, { department = true, staff = true } = {}) {
  t.mock.method(Department, 'findOne', () => query(department ? { _id: departmentId } : null));
  t.mock.method(Department, 'findOneAndUpdate', () => query(department ? { _id: departmentId } : null));
  t.mock.method(User, 'findOneAndUpdate', () => query(staff ? { _id: staffId } : null));
}

function baseComplaint(overrides = {}) {
  return {
    _id: complaintId,
    submittedBy: studentId,
    assignedTo: staffId,
    category: 'Maintenance',
    status: 'In Progress',
    __v: 5,
    resolutionHistory: [],
    statusHistory: [],
    ...overrides,
  };
}

function route(path, method) {
  const layer = api.stack.find((entry) => entry.route?.path === path && entry.route.methods[method]);
  assert.ok(layer, `expected ${method.toUpperCase()} ${path}`);
  return layer.route.stack.map((entry) => entry.handle);
}

test('resolution request validators trim, limit, and allowlist fields', () => {
  assert.deepEqual(validateResolutionSubmissionBody({ summary: '  Replaced the faulty valve.  ' }), { summary: 'Replaced the faulty valve.' });
  for (const body of [null, [], {}, { summary: '  ' }, { summary: 'x'.repeat(3001) }, { summary: 'Fixed it', assignedTo: staffId }]) {
    assert.throws(() => validateResolutionSubmissionBody(body), (error) => error.statusCode === 400 && error.code === 'VALIDATION_ERROR');
  }
  assert.deepEqual(validateResolutionResponseBody({ resolutionId, decision: 'confirm' }), { resolutionId, decision: 'confirm' });
  assert.deepEqual(validateResolutionResponseBody({ resolutionId, decision: 'request_rework', reworkNote: '  The leak is still present.  ' }), {
    resolutionId, decision: 'request_rework', reworkNote: 'The leak is still present.',
  });
  for (const body of [
    { resolutionId, decision: 'request_rework' },
    { resolutionId, decision: 'request_rework', reworkNote: '  ' },
    { resolutionId, decision: 'confirm', reworkNote: 'unexpected' },
    { resolutionId: 123, decision: 'confirm' },
    { resolutionId: 'bad-id', decision: 'confirm' },
    { resolutionId, decision: 'approve' },
    { resolutionId, decision: 'confirm', ownerId: studentId },
  ]) {
    assert.throws(() => validateResolutionResponseBody(body), (error) => error.statusCode === 400);
  }
});

test('assigned eligible staff submission appends one resolution cycle and status-history entry atomically', async (t) => {
  mockTransaction(t);
  mockEligibility(t);
  const priorCycle = { _id: new mongoose.Types.ObjectId(), summary: 'Earlier work cycle.', decision: 'rework_requested' };
  const current = baseComplaint({ resolutionHistory: [priorCycle] });
  t.mock.method(Complaint, 'findById', () => query(current));
  let filter;
  let update;
  let options;
  const updated = baseComplaint({ status: 'Resolved', __v: 6 });
  t.mock.method(Complaint, 'findOneAndUpdate', (f, u, o) => { filter = f; update = u; options = o; return query(updated); });

  const now = new Date('2026-02-03T04:05:06.000Z');
  const evidence = [{ filename: 'opaque-storage-key.png', originalName: 'repair.png', mimeType: 'image/png', size: 12, uploadedAt: now }];
  const result = await submitComplaintResolution({ complaintId, staffId, summary: 'Replaced the damaged valve.', evidence, now });
  assert.equal(result, updated);
  assert.deepEqual(filter, { _id: complaintId, status: 'In Progress', category: 'Maintenance', assignedTo: staffId, __v: 5 });
  assert.equal(update.$set.status, 'Resolved');
  assert.equal(update.$push.resolutionHistory.summary, 'Replaced the damaged valve.');
  assert.ok(update.$push.resolutionHistory._id instanceof mongoose.Types.ObjectId);
  assert.equal(update.$push.resolutionHistory.decision, 'pending');
  assert.equal(update.$push.resolutionHistory.summary, 'Replaced the damaged valve.');
  assert.equal(Object.hasOwn(update.$set, 'resolutionHistory'), false, 'new cycle is appended without replacing earlier cycles');
  assert.equal(String(update.$push.resolutionHistory.submittedBy), staffId);
  assert.equal(update.$push.resolutionHistory.submittedAt, now);
  assert.equal(update.$push.resolutionHistory.evidence[0].filename, 'opaque-storage-key.png');
  assert.ok(update.$push.resolutionHistory.evidence[0]._id instanceof mongoose.Types.ObjectId);
  assert.equal(update.$push.resolutionHistory.evidence[0].uploadedAt, now);
  assert.equal(update.$push.statusHistory.status, 'Resolved');
  assert.equal(update.$inc.__v, 1);
  assert.equal(options.runValidators, true);
  assert.ok(options.session);
});

test('only current assigned active eligible staff may submit while In Progress', async (t) => {
  mockTransaction(t);
  const current = baseComplaint();
  t.mock.method(Complaint, 'findById', () => query(current));
  mockEligibility(t, { staff: false });
  let wrote = false;
  t.mock.method(Complaint, 'findOneAndUpdate', () => { wrote = true; return query(current); });
  await assert.rejects(submitComplaintResolution({ complaintId, staffId, summary: 'Fixed it.' }), (error) => error.statusCode === 404);
  assert.equal(wrote, false);

  mockTransaction(t);
  // Replace the lookup and eligibility mocks with a new test context per condition.
  await t.test('same-department but unassigned staff is denied', async (subtest) => {
    mockTransaction(subtest);
    mockEligibility(subtest);
    subtest.mock.method(Complaint, 'findById', () => query(baseComplaint({ assignedTo: studentId })));
    let changed = false;
    subtest.mock.method(Complaint, 'findOneAndUpdate', () => { changed = true; return query(null); });
    await assert.rejects(submitComplaintResolution({ complaintId, staffId, summary: 'Fixed it.' }), (error) => error.statusCode === 403);
    assert.equal(changed, false);
  });
});

test('staff account, active membership, active department, and category mapping are rechecked before submission', async (t) => {
  for (const scenario of [
    { name: 'inactive or non-staff account', noDepartment: false, noStaff: true },
    { name: 'inactive membership', noDepartment: false, noStaff: true },
    { name: 'inactive department or unmapped category', noDepartment: true, noStaff: false },
  ]) {
    await t.test(scenario.name, async (subtest) => {
      mockTransaction(subtest);
      subtest.mock.method(Complaint, 'findById', () => query(baseComplaint()));
      let departmentFilter;
      let staffFilter;
      subtest.mock.method(Department, 'findOne', (filter) => { departmentFilter = filter; return query(scenario.noDepartment ? null : { _id: departmentId }); });
      subtest.mock.method(Department, 'findOneAndUpdate', () => query({ _id: departmentId }));
      subtest.mock.method(User, 'findOneAndUpdate', (filter) => { staffFilter = filter; return query(scenario.noStaff ? null : { _id: staffId }); });
      let complaintWrite = false;
      subtest.mock.method(Complaint, 'findOneAndUpdate', () => { complaintWrite = true; return query(null); });

      await assert.rejects(submitComplaintResolution({ complaintId, staffId, summary: 'Repair completed.' }), (error) => error.statusCode === 404);
      assert.equal(complaintWrite, false);
      if (!scenario.noDepartment) assert.deepEqual(departmentFilter, { active: true, categoryCodes: 'Maintenance' });
      if (!scenario.noDepartment) {
        assert.equal(staffFilter.role, 'staff');
        assert.equal(staffFilter.active, true);
        assert.deepEqual(staffFilter.departmentMemberships, { $elemMatch: { department: departmentId, active: true } });
      }
    });
  }
});

test('resolution submission rejects other statuses and stale concurrent writes', async (t) => {
  mockTransaction(t);
  mockEligibility(t);
  t.mock.method(Complaint, 'findById', () => query(baseComplaint({ status: 'Reopened' })));
  await assert.rejects(submitComplaintResolution({ complaintId, staffId, summary: 'Fixed it.' }), (error) => error.statusCode === 409 && error.code === 'INVALID_RESOLUTION_STATE');

  mockTransaction(t);
  mockEligibility(t);
  t.mock.method(Complaint, 'findById', () => query(baseComplaint()));
  let filter;
  t.mock.method(Complaint, 'findOneAndUpdate', (f) => { filter = f; return query(null); });
  await assert.rejects(submitComplaintResolution({ complaintId, staffId, summary: 'Fixed it.' }), (error) => error.statusCode === 409 && error.code === 'STALE_RESOLUTION');
  assert.equal(filter.status, 'In Progress');
  assert.equal(filter.__v, 5);
});

test('complaint owner confirmation atomically decides a pending cycle and closes complaint', async (t) => {
  const pending = { _id: new mongoose.Types.ObjectId(resolutionId), decision: 'pending' };
  const current = baseComplaint({ status: 'Resolved', resolutionHistory: [pending] });
  t.mock.method(Complaint, 'findById', () => query(current));
  let filter;
  let update;
  let options;
  const updated = { ...current, status: 'Closed' };
  t.mock.method(Complaint, 'findOneAndUpdate', (f, u, o) => { filter = f; update = u; options = o; return query(updated); });
  const now = new Date();
  await respondToComplaintResolution({ complaintId, studentId, resolutionId, decision: 'confirm', now });
  assert.deepEqual(filter.resolutionHistory, { $elemMatch: { _id: new mongoose.Types.ObjectId(resolutionId), decision: 'pending' } });
  assert.equal(filter.submittedBy, studentId);
  assert.equal(filter.status, 'Resolved');
  assert.equal(filter.__v, 5);
  assert.equal(update.$set.status, 'Closed');
  assert.equal(update.$set['resolutionHistory.$.decision'], 'confirmed');
  assert.equal(String(update.$set['resolutionHistory.$.respondedBy']), studentId);
  assert.equal(update.$set['resolutionHistory.$.respondedAt'], now);
  assert.equal(update.$push.statusHistory.note, 'Student confirmed the resolution.');
  assert.equal(update.$inc.__v, 1);
  assert.equal(options.runValidators, true);
});

test('complaint owner rework request records attribution and reopens without exposing note in status history', async (t) => {
  const current = baseComplaint({ status: 'Resolved', resolutionHistory: [{ _id: new mongoose.Types.ObjectId(resolutionId), decision: 'pending' }] });
  t.mock.method(Complaint, 'findById', () => query(current));
  let update;
  const updated = { ...current, status: 'Reopened' };
  t.mock.method(Complaint, 'findOneAndUpdate', (_filter, value) => { update = value; return query(updated); });
  await respondToComplaintResolution({ complaintId, studentId, resolutionId, decision: 'request_rework', reworkNote: 'The room still has a leak.' });
  assert.equal(update.$set.status, 'Reopened');
  assert.equal(update.$set['resolutionHistory.$.decision'], 'rework_requested');
  assert.equal(update.$set['resolutionHistory.$.reworkNote'], 'The room still has a leak.');
  assert.equal(update.$push.statusHistory.note, 'Student requested additional work.');
  assert.equal(update.$inc.__v, 1);
});

test('non-owner, wrong state, missing cycle, and duplicate student responses are denied', async (t) => {
  const pending = { _id: new mongoose.Types.ObjectId(resolutionId), decision: 'pending' };
  t.mock.method(Complaint, 'findById', () => query(baseComplaint({ status: 'Resolved', resolutionHistory: [pending] })));
  await assert.rejects(respondToComplaintResolution({ complaintId, studentId: staffId, resolutionId, decision: 'confirm' }), (error) => error.statusCode === 403);

  t.mock.method(Complaint, 'findById', () => query(baseComplaint({ status: 'In Progress', resolutionHistory: [pending] })));
  await assert.rejects(respondToComplaintResolution({ complaintId, studentId, resolutionId, decision: 'confirm' }), (error) => error.statusCode === 409 && error.code === 'INVALID_RESOLUTION_STATE');

  t.mock.method(Complaint, 'findById', () => query(baseComplaint({ status: 'Resolved', resolutionHistory: [] })));
  await assert.rejects(respondToComplaintResolution({ complaintId, studentId, resolutionId, decision: 'confirm' }), (error) => error.statusCode === 404);

  t.mock.method(Complaint, 'findById', () => query(baseComplaint({ status: 'Resolved', resolutionHistory: [{ ...pending, decision: 'confirmed' }] })));
  await assert.rejects(respondToComplaintResolution({ complaintId, studentId, resolutionId, decision: 'confirm' }), (error) => error.statusCode === 409 && error.code === 'RESOLUTION_ALREADY_DECIDED');
});

test('concurrent student decisions allow only the first compare-and-set to succeed', async (t) => {
  const current = baseComplaint({ status: 'Resolved', resolutionHistory: [{ _id: new mongoose.Types.ObjectId(resolutionId), decision: 'pending' }] });
  t.mock.method(Complaint, 'findById', () => query(current));
  let calls = 0;
  t.mock.method(Complaint, 'findOneAndUpdate', () => {
    calls += 1;
    return query(calls === 1 ? { ...current, status: 'Closed' } : null);
  });
  const results = await Promise.allSettled([
    respondToComplaintResolution({ complaintId, studentId, resolutionId, decision: 'confirm' }),
    respondToComplaintResolution({ complaintId, studentId, resolutionId, decision: 'request_rework', reworkNote: 'Please finish the repair.' }),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter((result) => result.status === 'rejected' && result.reason.statusCode === 409).length, 1);
});

test('admin intervention validation requires an allowlisted action and meaningful reason', () => {
  assert.deepEqual(validateInterventionBody({ action: 'reopen', reason: '  Safety review requires reopening.  ' }), {
    action: 'reopen', reason: 'Safety review requires reopening.',
  });
  for (const body of [
    null,
    [],
    { action: 'delete', reason: 'Allowed reason' },
    { action: 'reopen', reason: '  ' },
    { action: 'reopen', reason: 'x'.repeat(1001) },
    { action: 'reopen', reason: 'Valid reason', actor: studentId },
    { action: 'close', reason: 123 },
  ]) {
    assert.throws(() => validateInterventionBody(body), (error) => error.statusCode === 400 && error.code === 'VALIDATION_ERROR');
  }
});

test('admin can reopen Closed and Rejected complaints with attributed history and a status entry', async (t) => {
  for (const previousStatus of ['Closed', 'Rejected']) {
    await t.test(previousStatus, async (subtest) => {
      const current = baseComplaint({ status: previousStatus, resolutionHistory: [{ _id: new mongoose.Types.ObjectId(), decision: 'confirmed' }] });
      subtest.mock.method(Complaint, 'findById', () => query(current));
      let filter;
      let update;
      let options;
      const updated = { ...current, status: 'Reopened' };
      subtest.mock.method(Complaint, 'findOneAndUpdate', (f, u, o) => { filter = f; update = u; options = o; return query(updated); });
      const now = new Date();
      await createAdminIntervention({ complaintId, adminId, action: 'reopen', reason: 'An inspection confirms work is incomplete.', now });
      assert.deepEqual(filter, { _id: complaintId, status: previousStatus, __v: 5 });
      assert.equal(update.$set.status, 'Reopened');
      assert.ok(update.$push.interventionHistory._id instanceof mongoose.Types.ObjectId);
      assert.equal(update.$push.interventionHistory.action, 'reopen');
      assert.equal(update.$push.interventionHistory.reason, 'An inspection confirms work is incomplete.');
      assert.equal(String(update.$push.interventionHistory.actor), adminId);
      assert.equal(update.$push.interventionHistory.at, now);
      assert.equal(update.$push.interventionHistory.previousStatus, previousStatus);
      assert.equal(update.$push.interventionHistory.resultingStatus, 'Reopened');
      assert.equal(update.$push.statusHistory.note, 'An administrator reopened this complaint.');
      assert.equal(Object.hasOwn(update.$set, 'resolutionHistory'), false);
      assert.equal(update.$inc.__v, 1);
      assert.equal(options.runValidators, true);
    });
  }
});

test('admin intervention rejects unsupported close, wrong statuses, and stale concurrent writes', async (t) => {
  const current = baseComplaint({ status: 'Resolved' });
  t.mock.method(Complaint, 'findById', () => query(current));
  let writeCount = 0;
  t.mock.method(Complaint, 'findOneAndUpdate', () => { writeCount += 1; return query(null); });
  await assert.rejects(createAdminIntervention({ complaintId, adminId, action: 'close', reason: 'Administrative override requested.' }), (error) => error.statusCode === 409 && error.code === 'ADMIN_CLOSE_NOT_SUPPORTED');
  assert.equal(writeCount, 0);

  t.mock.method(Complaint, 'findById', () => query(baseComplaint({ status: 'Resolved' })));
  await assert.rejects(createAdminIntervention({ complaintId, adminId, action: 'reopen', reason: 'Needs review.' }), (error) => error.statusCode === 409 && error.code === 'INVALID_INTERVENTION_STATE');

  t.mock.method(Complaint, 'findById', () => query(baseComplaint({ status: 'Closed' })));
  await assert.rejects(createAdminIntervention({ complaintId, adminId, action: 'reopen', reason: 'Needs review.' }), (error) => error.statusCode === 409 && error.code === 'STALE_INTERVENTION');
  assert.equal(writeCount, 1, 'stale intervention used one compare-and-set attempt');
});

test('resolution routes authenticate and restrict roles before running controllers', () => {
  const staffRoute = route('/staff/complaints/:id/resolutions', 'post');
  assert.equal(staffRoute[0].name, 'requireAuth');
  assert.match(staffRoute[1].toString(), /roles\.includes\(req\.user\.role\)/);
  assert.equal(staffRoute.length, 5);
  const studentRoute = route('/complaints/:id/resolution-response', 'post');
  assert.equal(studentRoute[0].name, 'requireAuth');
  assert.match(studentRoute[1].toString(), /roles\.includes\(req\.user\.role\)/);
  assert.equal(studentRoute.length, 3);

  const runRoleGuard = (middleware, role) => {
    let error;
    middleware({ user: { role } }, {}, (nextError) => { error = nextError; });
    return error;
  };
  assert.equal(runRoleGuard(staffRoute[1], 'staff'), undefined);
  assert.equal(runRoleGuard(staffRoute[1], 'student').statusCode, 403);
  assert.equal(runRoleGuard(staffRoute[1], 'admin').statusCode, 403);
  assert.equal(runRoleGuard(studentRoute[1], 'student'), undefined);
  assert.equal(runRoleGuard(studentRoute[1], 'staff').statusCode, 403);
  assert.equal(runRoleGuard(studentRoute[1], 'admin').statusCode, 403);

  const adminIntervention = route('/admin/complaints/:id/interventions', 'post');
  assert.equal(adminIntervention[0].name, 'requireAuth');
  assert.match(adminIntervention[1].toString(), /roles\.includes\(req\.user\.role\)/);
  assert.equal(adminIntervention.length, 3);
  assert.equal(runRoleGuard(adminIntervention[1], 'admin'), undefined);
  assert.equal(runRoleGuard(adminIntervention[1], 'student').statusCode, 403);
  assert.equal(runRoleGuard(adminIntervention[1], 'staff').statusCode, 403);

  const staffResolution = route('/staff/complaints/:id/resolutions', 'post');
  assert.equal(staffResolution[0].name, 'requireAuth');
  assert.equal(staffResolution[2].name, 'authorizeResolutionSubmitter');
  assert.equal(staffResolution[3].name, 'resolutionEvidenceImages', 'staff eligibility is checked before Multer stores evidence');
  assert.equal(staffResolution.length, 5);
});

test('unassigned and non-assigned staff are denied by preflight before the evidence upload middleware', async (t) => {
  const eligibleUser = { active: true, departmentMemberships: [{ department: departmentId, active: true }] };
  t.mock.method(User, 'findOne', () => query(eligibleUser));
  t.mock.method(Department, 'find', () => query([{ categoryCodes: ['Maintenance'] }]));

  for (const assignedTo of [null, studentId]) {
    const current = baseComplaint({ status: 'In Progress', assignedTo });
    t.mock.method(Complaint, 'findById', () => query(current));
    let nextError;
    await authorizeResolutionSubmitter({ user: { _id: staffId, role: 'staff' }, params: { id: complaintId } }, {}, (error) => { nextError = error; });
    assert.equal(nextError.statusCode, 403);
  }
});
