import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import Complaint from '../src/models/Complaint.js';
import Department from '../src/models/Department.js';
import User from '../src/models/User.js';
import api from '../src/routes/api.js';
import { allowRoles } from '../src/middleware/auth.js';
import { eligibleStaff, assign } from '../src/controllers/complaintAssignmentController.js';
import { getEligibleStaffForComplaint, assignComplaint } from '../src/services/complaintAssignment.js';
import { getOne, updateStatus } from '../src/controllers/complaintController.js';
import { validateAssignmentBody } from '../src/utils/assignmentRequestRules.js';

const complaintId = '507f191e810c19729de860a1';
const adminId = '507f191e810c19729de860a2';
const departmentId = '507f191e810c19729de860a3';
const assignedStaffId = '507f191e810c19729de860a4';
const nextStaffId = '507f191e810c19729de860a5';
const studentId = '507f191e810c19729de860a6';

function query(value) {
  return {
    select() { return this; },
    sort() { return this; },
    populate() { return this; },
    session() { return this; },
    lean() { return Promise.resolve(value); },
    then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); },
  };
}

function mockTransaction(t) {
  t.mock.method(mongoose, 'startSession', async () => ({
    async withTransaction(callback) { return callback({ transaction: true }); },
    async endSession() {},
  }));
}

function mockEligibilityGuards(t, { department = true, staff = true } = {}) {
  t.mock.method(Department, 'findOneAndUpdate', () => query(department ? { _id: departmentId } : null));
  t.mock.method(User, 'findOneAndUpdate', () => query(staff ? { _id: assignedStaffId } : null));
}

function complaint(overrides = {}) {
  return {
    _id: complaintId,
    category: 'Maintenance',
    assignedTo: null,
    __v: 4,
    status: 'Submitted',
    submittedBy: studentId,
    statusHistory: [],
    assignmentHistory: [],
    async save() { this.saved = true; },
    toObject() { return { ...this }; },
    ...overrides,
  };
}

function response() {
  return { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}

function req(role, overrides = {}) {
  return { user: { _id: assignedStaffId, role }, params: { id: complaintId }, body: { status: 'Acknowledged' }, ...overrides };
}

function mockDepartment(t, result = { _id: departmentId }) {
  let queryFilter;
  t.mock.method(Department, 'findOne', (filter) => { queryFilter = filter; return query(result); });
  return () => queryFilter;
}

function mockComplaintLookup(t, value) {
  t.mock.method(Complaint, 'findById', () => query(value));
}

function routeFor(path, method) {
  const route = api.stack.find((entry) => entry.route?.path === path && entry.route.methods[method]);
  assert.ok(route, `expected ${method.toUpperCase()} ${path}`);
  return route.route.stack.map((entry) => entry.handle);
}

test('admin can assign an unassigned complaint with persisted department eligibility and attribution', async (t) => {
  mockTransaction(t);
  const current = complaint();
  mockComplaintLookup(t, current);
  const departmentFilter = mockDepartment(t);
  let userFilter;
  let departmentGuardOptions;
  let staffGuardOptions;
  t.mock.method(Department, 'findOneAndUpdate', (filter, _update, options) => { departmentGuardOptions = options; return query({ _id: filter._id }); });
  t.mock.method(User, 'findOneAndUpdate', (filter, _update, options) => { userFilter = filter; staffGuardOptions = options; return query({ _id: nextStaffId, name: 'Eligible Staff', email: 'staff@example.test' }); });
  let updateFilter;
  let updateDocument;
  const updated = complaint({
    assignedTo: { _id: nextStaffId, name: 'Eligible Staff', email: 'staff@example.test' },
    assignmentHistory: [{ previousAssignee: null, newAssignee: { _id: nextStaffId, name: 'Eligible Staff', email: 'staff@example.test' }, assignedBy: { _id: adminId, name: 'Admin', email: 'admin@example.test', role: 'admin' }, assignedAt: new Date('2026-01-01T00:00:00Z') }],
  });
  t.mock.method(Complaint, 'findOneAndUpdate', (filter, update) => {
    updateFilter = filter; updateDocument = update; return query(updated);
  });

  const result = await assignComplaint({ complaintId, staffId: nextStaffId, adminId, now: new Date('2026-01-01T00:00:00Z') });
  assert.equal(result, updated);
  assert.deepEqual(departmentFilter(), { active: true, categoryCodes: 'Maintenance' });
  assert.deepEqual(userFilter, {
    _id: nextStaffId,
    role: 'staff',
    active: true,
    departmentMemberships: { $elemMatch: { department: departmentId, active: true } },
  });
  assert.equal(typeof departmentGuardOptions.session.withTransaction, 'function');
  assert.equal(typeof staffGuardOptions.session.withTransaction, 'function');
  assert.equal(departmentGuardOptions.timestamps, false);
  assert.equal(staffGuardOptions.timestamps, false);
  assert.deepEqual(updateFilter, { _id: complaintId, category: 'Maintenance', assignedTo: null, __v: 4 });
  assert.equal(String(updateDocument.$set.assignedTo), nextStaffId);
  assert.deepEqual(updateDocument.$push.assignmentHistory, {
    previousAssignee: null,
    newAssignee: nextStaffId,
    assignedBy: adminId,
    assignedAt: new Date('2026-01-01T00:00:00Z'),
  });
  assert.deepEqual(updateDocument.$inc, { __v: 1 });
});

test('admin reassignment records the previous assignee and new admin attribution', async (t) => {
  mockTransaction(t);
  mockComplaintLookup(t, complaint({ assignedTo: assignedStaffId, __v: 8 }));
  mockDepartment(t);
  t.mock.method(Department, 'findOneAndUpdate', () => query({ _id: departmentId }));
  t.mock.method(User, 'findOneAndUpdate', () => query({ _id: nextStaffId, name: 'New Staff', email: 'new@example.test' }));
  let updateDocument;
  const updated = complaint({ assignedTo: nextStaffId, assignmentHistory: [] });
  t.mock.method(Complaint, 'findOneAndUpdate', (_filter, update) => { updateDocument = update; return query(updated); });

  await assignComplaint({ complaintId, staffId: nextStaffId, adminId });
  assert.equal(String(updateDocument.$push.assignmentHistory.previousAssignee), assignedStaffId);
  assert.equal(String(updateDocument.$push.assignmentHistory.newAssignee), nextStaffId);
  assert.equal(String(updateDocument.$push.assignmentHistory.assignedBy), adminId);
  assert.ok(updateDocument.$push.assignmentHistory.assignedAt instanceof Date);
});

test('assignment controller returns safe populated assignee and history projections', async (t) => {
  mockTransaction(t);
  mockComplaintLookup(t, complaint());
  mockDepartment(t);
  t.mock.method(Department, 'findOneAndUpdate', () => query({ _id: departmentId }));
  t.mock.method(User, 'findOneAndUpdate', () => query({ _id: nextStaffId, name: 'New Staff', email: 'new@example.test', passwordHash: 'secret' }));
  const updated = complaint({
    assignedTo: { _id: nextStaffId, name: 'New Staff', email: 'new@example.test', passwordHash: 'secret' },
    assignmentHistory: [{ previousAssignee: null, newAssignee: { _id: nextStaffId, name: 'New Staff', email: 'new@example.test', passwordHash: 'secret' }, assignedBy: { _id: adminId, name: 'Admin', email: 'admin@example.test', role: 'admin', passwordHash: 'secret' }, assignedAt: new Date('2026-02-02T00:00:00Z') }],
    resolutionHistory: [{ evidence: [{ _id: 'evidence-id', filename: 'internal-storage-key.png', originalName: 'repair.png', mimeType: 'image/png', size: 10 }] }],
    toObject() { return { assignedTo: this.assignedTo, assignmentHistory: this.assignmentHistory, resolutionHistory: this.resolutionHistory }; },
  });
  t.mock.method(Complaint, 'findOneAndUpdate', () => query(updated));

  const res = response();
  await assign(req('admin', { user: { _id: adminId, role: 'admin' }, body: { staffId: nextStaffId } }), res);
  assert.deepEqual(res.body.data.complaint.assignedTo, { id: nextStaffId, name: 'New Staff', email: 'new@example.test' });
  assert.deepEqual(res.body.data.complaint.assignmentHistory[0].assignedBy, { id: adminId, name: 'Admin', email: 'admin@example.test', role: 'admin' });
  assert.equal(JSON.stringify(res.body).includes('passwordHash'), false);
  assert.equal(JSON.stringify(res.body).includes('secret'), false);
  assert.equal(JSON.stringify(res.body).includes('internal-storage-key'), false);
  assert.equal(res.body.data.complaint.resolutionHistory[0].evidence[0].originalName, 'repair.png');
});

test('cross-department, inactive staff, and inactive membership assignments are rejected', async (t) => {
  const invalidAccounts = [
    { title: 'cross-department staff', user: { role: 'staff', active: true, departmentMemberships: [{ department: '507f191e810c19729de860af', active: true }] } },
    { title: 'inactive staff', user: { role: 'staff', active: false, departmentMemberships: [{ department: departmentId, active: true }] } },
    { title: 'inactive membership', user: { role: 'staff', active: true, departmentMemberships: [{ department: departmentId, active: false }] } },
  ];
  for (const { title, user } of invalidAccounts) {
    await t.test(title, async (subtest) => {
      mockTransaction(subtest);
      mockComplaintLookup(subtest, complaint());
      mockDepartment(subtest);
      let queried;
      subtest.mock.method(Department, 'findOneAndUpdate', () => query({ _id: departmentId }));
      subtest.mock.method(User, 'findOneAndUpdate', (filter) => {
        queried = filter;
        const hasEligibleMembership = user.departmentMemberships.some((membership) => (
          String(membership.department) === String(departmentId) && membership.active === true
        ));
        const eligible = user.role === 'staff' && user.active === true && hasEligibleMembership;
        return query(eligible ? { _id: nextStaffId, name: 'Staff', email: 'staff@example.test' } : null);
      });
      await assert.rejects(assignComplaint({ complaintId, staffId: nextStaffId, adminId }), (error) => error.statusCode === 409 && error.code === 'INELIGIBLE_ASSIGNEE');
      assert.equal(queried.role, 'staff');
      assert.equal(queried.active, true);
      assert.deepEqual(queried.departmentMemberships, { $elemMatch: { department: departmentId, active: true } });
    });
  }
});

test('complaints without an active category department cannot be assigned', async (t) => {
  mockTransaction(t);
  mockComplaintLookup(t, complaint({ category: 'Other' }));
  mockDepartment(t, null);
  t.mock.method(Department, 'findOneAndUpdate', () => query(null));
  t.mock.method(User, 'findOneAndUpdate', () => { throw new Error('staff must not be queried when no department maps this category'); });
  await assert.rejects(assignComplaint({ complaintId, staffId: nextStaffId, adminId }), (error) => error.statusCode === 409 && error.code === 'NO_ACTIVE_DEPARTMENT');
});

test('eligibility revocation before the guarded assignment write prevents assignment', async (t) => {
  mockTransaction(t);
  mockComplaintLookup(t, complaint());
  mockDepartment(t);
  // The mapping read saw the department, then deactivation won before its guard write.
  t.mock.method(Department, 'findOneAndUpdate', () => query(null));
  t.mock.method(User, 'findOneAndUpdate', () => { throw new Error('staff must not be checked after department eligibility was revoked'); });
  let complaintWrite = false;
  t.mock.method(Complaint, 'findOneAndUpdate', () => { complaintWrite = true; return query(null); });

  await assert.rejects(
    assignComplaint({ complaintId, staffId: nextStaffId, adminId }),
    (error) => error.statusCode === 409 && error.code === 'INELIGIBLE_ASSIGNEE',
  );
  assert.equal(complaintWrite, false);
});

test('stale concurrent assignment updates return HTTP 409 without overwriting', async (t) => {
  mockTransaction(t);
  mockComplaintLookup(t, complaint({ __v: 9 }));
  mockDepartment(t);
  t.mock.method(Department, 'findOneAndUpdate', () => query({ _id: departmentId }));
  t.mock.method(User, 'findOneAndUpdate', () => query({ _id: nextStaffId, name: 'Staff', email: 'staff@example.test' }));
  let filter;
  t.mock.method(Complaint, 'findOneAndUpdate', (updateFilter) => { filter = updateFilter; return query(null); });
  await assert.rejects(assignComplaint({ complaintId, staffId: nextStaffId, adminId }), (error) => error.statusCode === 409 && error.code === 'STALE_ASSIGNMENT');
  assert.deepEqual(filter, { _id: complaintId, category: 'Maintenance', assignedTo: null, __v: 9 });
});

test('eligible staff lookup returns only active role, membership-filtered safe projections', async (t) => {
  mockComplaintLookup(t, complaint());
  mockDepartment(t);
  let filter;
  t.mock.method(User, 'find', (value) => { filter = value; return query([{ _id: assignedStaffId, name: 'Assigned Staff', email: 'staff@example.test', passwordHash: 'should-not-be-selected' }]); });
  const result = await getEligibleStaffForComplaint(complaintId);
  assert.deepEqual(filter, {
    role: 'staff', active: true,
    departmentMemberships: { $elemMatch: { department: departmentId, active: true } },
  });
  assert.deepEqual(result, [{ id: assignedStaffId, name: 'Assigned Staff', email: 'staff@example.test' }]);
  assert.equal(JSON.stringify(result).includes('passwordHash'), false);
});

test('admin assignment routes deny student and staff roles before their handlers', () => {
  for (const [path, method] of [
    ['/admin/complaints/:id/eligible-staff', 'get'],
    ['/admin/complaints/:id/assignment', 'patch'],
  ]) {
    const stack = routeFor(path, method);
    assert.equal(typeof stack[0], 'function', 'authentication middleware is first');
    for (const role of ['student', 'staff']) {
      let error;
      stack[1]({ user: { role } }, {}, (value) => { error = value; });
      assert.equal(error?.statusCode, 403);
    }
    let passed = false;
    stack[1]({ user: { role: 'admin' } }, {}, (error) => { assert.equal(error, undefined); passed = true; });
    assert.equal(passed, true);
  }
  assert.throws(() => validateAssignmentBody({ staffId: nextStaffId, departmentId }));
});

test('assigned staff can update status; another staff member in scope cannot', async (t) => {
  mockTransaction(t);
  const item = complaint({ assignedTo: assignedStaffId });
  t.mock.method(Complaint, 'findById', () => query(item));
  t.mock.method(Department, 'findOne', () => query({ _id: departmentId }));
  t.mock.method(Department, 'findOneAndUpdate', () => query({ _id: departmentId }));
  t.mock.method(User, 'findOneAndUpdate', (filter) => query({ _id: filter._id }));
  let statusFilter;
  const updated = complaint({ assignedTo: assignedStaffId, status: 'Acknowledged', statusHistory: [{ status: 'Acknowledged', changedBy: assignedStaffId, note: '' }] });
  t.mock.method(Complaint, 'findOneAndUpdate', (filter) => { statusFilter = filter; return query(updated); });
  t.mock.method(User, 'findById', () => query({ preferences: { notifications: false } }));

  const res = response();
  await updateStatus(req('staff'), res);
  assert.equal(res.body.data.complaint.status, 'Acknowledged');
  assert.deepEqual(statusFilter, { _id: complaintId, status: 'Submitted', category: 'Maintenance', assignedTo: assignedStaffId, __v: 4 });

  await assert.rejects(updateStatus(req('staff', { user: { _id: nextStaffId, role: 'staff' } }), response()), (error) => error.statusCode === 403 && error.code === 'FORBIDDEN');
  assert.equal(statusFilter.assignedTo, assignedStaffId, 'the former assignee remains the atomic expected assignee');
});

test('only the assigned eligible staff member can resume a reopened complaint', async (t) => {
  mockTransaction(t);
  const item = complaint({ status: 'Reopened', assignedTo: assignedStaffId, __v: 11 });
  t.mock.method(Complaint, 'findById', () => query(item));
  t.mock.method(Department, 'findOne', () => query({ _id: departmentId }));
  t.mock.method(Department, 'findOneAndUpdate', () => query({ _id: departmentId }));
  t.mock.method(User, 'findOneAndUpdate', (filter) => query({ _id: filter._id }));
  let updateFilter;
  const updated = complaint({ status: 'In Progress', assignedTo: assignedStaffId, __v: 12 });
  t.mock.method(Complaint, 'findOneAndUpdate', (filter) => { updateFilter = filter; return query(updated); });
  t.mock.method(User, 'findById', () => query({ preferences: { notifications: false } }));

  const res = response();
  await updateStatus(req('staff', { body: { status: 'In Progress', note: 'Resuming requested work.' } }), res);
  assert.equal(res.body.data.complaint.status, 'In Progress');
  assert.deepEqual(updateFilter, {
    _id: complaintId, status: 'Reopened', category: 'Maintenance', assignedTo: assignedStaffId, __v: 11,
  });

  await assert.rejects(
    updateStatus(req('admin', { user: { _id: adminId, role: 'admin' }, body: { status: 'In Progress' } }), response()),
    (error) => error.statusCode === 403 && error.code === 'FORBIDDEN',
  );
});

test('reopened complaints cannot resume from unassigned or ineligible staff', async (t) => {
  await t.test('an in-scope but unassigned staff member is denied', async (subtest) => {
    mockTransaction(subtest);
    const item = complaint({ status: 'Reopened', assignedTo: null });
    mockComplaintLookup(subtest, item);
    mockDepartment(subtest);
    subtest.mock.method(Department, 'findOneAndUpdate', () => query({ _id: departmentId }));
    subtest.mock.method(User, 'findOneAndUpdate', () => query({ _id: assignedStaffId }));
    let wroteComplaint = false;
    subtest.mock.method(Complaint, 'findOneAndUpdate', () => { wroteComplaint = true; return query(item); });

    await assert.rejects(
      updateStatus(req('staff', { body: { status: 'In Progress' } }), response()),
      (error) => error.statusCode === 403 && error.code === 'FORBIDDEN',
    );
    assert.equal(wroteComplaint, false);
  });

  await t.test('a staff member whose active eligibility was revoked is denied', async (subtest) => {
    mockTransaction(subtest);
    const item = complaint({ status: 'Reopened', assignedTo: assignedStaffId });
    mockComplaintLookup(subtest, item);
    mockDepartment(subtest);
    subtest.mock.method(Department, 'findOneAndUpdate', () => query({ _id: departmentId }));
    subtest.mock.method(User, 'findOneAndUpdate', () => query(null));
    let wroteComplaint = false;
    subtest.mock.method(Complaint, 'findOneAndUpdate', () => { wroteComplaint = true; return query(item); });

    await assert.rejects(
      updateStatus(req('staff', { body: { status: 'In Progress' } }), response()),
      (error) => error.statusCode === 404 && error.code === 'NOT_FOUND',
    );
    assert.equal(wroteComplaint, false);
  });
});

test('reassignment winning before the atomic status write prevents the former assignee mutation', async (t) => {
  mockTransaction(t);
  const item = complaint({ assignedTo: assignedStaffId });
  t.mock.method(Complaint, 'findById', () => query(item));
  t.mock.method(Department, 'findOne', () => query({ _id: departmentId }));
  t.mock.method(Department, 'findOneAndUpdate', () => query({ _id: departmentId }));
  t.mock.method(User, 'findOneAndUpdate', () => query({ _id: assignedStaffId }));
  let filter;
  t.mock.method(Complaint, 'findOneAndUpdate', (queryFilter) => {
    filter = queryFilter;
    return query(null); // reassignment committed before this CAS write
  });

  await assert.rejects(updateStatus(req('staff'), response()), (error) => error.statusCode === 409 && error.code === 'STALE_STATUS');
  assert.equal(filter.assignedTo, assignedStaffId);
});

test('admins keep global complaint access and students retain owner access without assignment history', async (t) => {
  const item = complaint({
    assignedTo: { _id: assignedStaffId, name: 'Safe Name', email: 'safe@example.test' },
    assignmentHistory: [{ previousAssignee: null, newAssignee: assignedStaffId, assignedBy: adminId, assignedAt: new Date() }],
    resolutionHistory: [{ _id: 'resolution-cycle-1', summary: 'The repair was completed.', decision: 'pending' }],
    populate() { return this; },
  });
  t.mock.method(Complaint, 'findById', () => query(item));
  const adminResponse = response();
  await getOne(req('admin', { user: { _id: adminId, role: 'admin' } }), adminResponse);
  assert.equal(adminResponse.body.data.complaint.category, 'Maintenance');
  assert.equal(adminResponse.body.data.complaint.assignmentHistory.length, 1);

  const studentResponse = response();
  await getOne(req('student', { user: { _id: studentId, role: 'student' } }), studentResponse);
  assert.deepEqual(studentResponse.body.data.complaint.assignedTo, { _id: assignedStaffId, name: 'Safe Name', email: 'safe@example.test' });
  assert.equal(Object.hasOwn(studentResponse.body.data.complaint, 'assignmentHistory'), false);
  assert.equal(studentResponse.body.data.complaint.resolutionHistory[0].summary, 'The repair was completed.');
});

test('assignment body accepts only a staff ID', () => {
  assert.deepEqual(validateAssignmentBody({ staffId: nextStaffId }), { staffId: nextStaffId });
  for (const staffId of [123, [], {}, null, 'short', 'g'.repeat(24)]) {
    assert.throws(() => validateAssignmentBody({ staffId }), (error) => error.statusCode === 400 && error.code === 'VALIDATION_ERROR');
  }
  assert.throws(() => validateAssignmentBody({ staffId: nextStaffId, departmentId }), (error) => error.statusCode === 400);
});
