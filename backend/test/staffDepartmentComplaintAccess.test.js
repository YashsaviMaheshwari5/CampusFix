import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import Complaint from '../src/models/Complaint.js';
import Department from '../src/models/Department.js';
import User from '../src/models/User.js';
import { list, getOne, getAttachment, updateStatus } from '../src/controllers/complaintController.js';
import { stats } from '../src/controllers/otherController.js';
import { buildStaffComplaintScope, canStaffAccessComplaintCategory, getStaffAccessibleCategories } from '../src/services/staffComplaintAccess.js';

const staffId = '507f191e810c19729de860e1';
const departmentA = '507f191e810c19729de860e2';
const departmentB = '507f191e810c19729de860e3';
const departmentC = '507f191e810c19729de860e4';

function response() {
  return {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    type(value) { this.contentType = value; return this; },
    sendFile() { this.fileSent = true; },
  };
}

function query(value) {
  return { select() { return this; }, session() { return this; }, lean() { return Promise.resolve(value); }, then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); } };
}
function mockTransaction(t) {
  t.mock.method(mongoose, 'startSession', async () => ({ async withTransaction(callback) { return callback({ transaction: true }); }, async endSession() {} }));
}

function request(role = 'staff', overrides = {}) {
  return {
    user: { _id: staffId, role },
    params: { id: 'complaint-1', filename: 'evidence.png' },
    query: {},
    body: {},
    ...overrides,
  };
}

function complaint(overrides = {}) {
  return {
    _id: 'complaint-1',
    category: 'Maintenance',
    submittedBy: { _id: '507f191e810c19729de860e5' },
    status: 'Submitted',
    statusHistory: [],
    attachments: [{ filename: 'evidence.png', mimeType: 'image/png' }],
    saveCalled: false,
    async save() { this.saveCalled = true; },
    toObject() { return { ...this }; },
    ...overrides,
  };
}

function mockPersistedAccess(t, { staff = { active: true, departmentMemberships: [{ department: departmentA, active: true }] }, departments = [{ _id: departmentA, active: true, categoryCodes: ['Maintenance'] }] } = {}) {
  let userFilter;
  let departmentFilter;
  t.mock.method(User, 'findOne', (filter) => {
    userFilter = filter;
    return { select: async () => staff };
  });
  t.mock.method(Department, 'find', (filter) => {
    departmentFilter = filter;
    return {
      select() {
        return {
          lean: async () => departments.filter((item) => (
            item.active !== false && (!filter._id?.$in || filter._id.$in.map(String).includes(String(item._id)))
          )),
        };
      },
    };
  });
  t.mock.method(Department, 'findOne', (filter) => query(departments.find((item) => item.active !== false && item.categoryCodes.includes(filter.categoryCodes)) || null));
  t.mock.method(Department, 'findOneAndUpdate', (filter) => query(departments.find((item) => item.active !== false && item.categoryCodes.includes(filter.categoryCodes)) || null));
  t.mock.method(User, 'findOneAndUpdate', (filter) => query(
    staff.active !== false && staff.departmentMemberships.some((membership) => (
      String(membership.department) === String(filter.departmentMemberships.$elemMatch.department) && membership.active === true
    )) ? { _id: filter._id } : null,
  ));
  return () => ({ userFilter, departmentFilter });
}

test('staff scope uses persisted active membership and active department categories only', async (t) => {
  const departments = [
    { _id: departmentA, active: true, categoryCodes: ['Maintenance', 'Electricity'] },
    { _id: departmentB, active: true, categoryCodes: ['Cleanliness'] },
    { _id: departmentC, active: false, categoryCodes: ['Water'] },
  ];
  const staff = {
    active: true,
    departmentMemberships: [
      { department: departmentA, active: true },
      { department: departmentB, active: true },
      { department: departmentC, active: true },
      { department: '507f191e810c19729de860ef', active: false },
    ],
  };
  const captured = mockPersistedAccess(t, { staff, departments });

  assert.deepEqual(await getStaffAccessibleCategories(staffId), ['Maintenance', 'Electricity', 'Cleanliness']);
  assert.deepEqual(await buildStaffComplaintScope(staffId), { category: { $in: ['Maintenance', 'Electricity', 'Cleanliness'] } });
  assert.equal(await canStaffAccessComplaintCategory(staffId, 'Cleanliness'), true);
  assert.equal(await canStaffAccessComplaintCategory(staffId, 'Water'), false);
  assert.equal(await canStaffAccessComplaintCategory(staffId, 'Legacy Category'), false);
  assert.deepEqual(captured().userFilter, { _id: staffId, role: 'staff' });
  assert.deepEqual(captured().departmentFilter, {
    _id: { $in: [departmentA, departmentB, departmentC] }, active: true,
  });

  staff.departmentMemberships[1].active = false;
  departments.splice(departments.findIndex((item) => item._id === departmentB), 1);
  assert.deepEqual(await getStaffAccessibleCategories(staffId), ['Maintenance', 'Electricity']);
});

test('inactive staff, non-staff users, and staff without active memberships have an empty scope', async (t) => {
  let persistedUser = { active: false, departmentMemberships: [{ department: departmentA, active: true }] };
  t.mock.method(User, 'findOne', () => ({ select: async () => persistedUser }));
  t.mock.method(Department, 'find', () => { throw new Error('inactive users must not resolve departments'); });

  assert.deepEqual(await getStaffAccessibleCategories(staffId), []);
  persistedUser = null;
  assert.deepEqual(await getStaffAccessibleCategories(staffId), []);
  assert.deepEqual(await getStaffAccessibleCategories('not-an-object-id'), []);
});

test('staff listing applies the same category scope to results and pagination count', async (t) => {
  mockPersistedAccess(t, {
    staff: { active: true, departmentMemberships: [{ department: departmentA, active: true }] },
    departments: [{ _id: departmentA, active: true, categoryCodes: ['Maintenance'] }],
  });
  const item = complaint();
  let findFilter;
  let countFilter;
  t.mock.method(Complaint, 'find', (filter) => {
    findFilter = structuredClone(filter);
    return {
      sort() { return this; },
      skip() { return this; },
      limit() { return this; },
      populate() { return this; },
      then(resolve, reject) { return Promise.resolve([item]).then(resolve, reject); },
    };
  });
  t.mock.method(Complaint, 'countDocuments', async (filter) => { countFilter = structuredClone(filter); return 1; });

  const res = response();
  await list(request('staff', { query: { status: 'Submitted', search: 'broken', departmentId: departmentB } }), res);
  assert.deepEqual(findFilter, countFilter);
  assert.deepEqual(findFilter, {
    category: { $in: ['Maintenance'] },
    status: 'Submitted',
    $text: { $search: 'broken' },
  });
  assert.equal(res.body.data.pagination.total, 1);
});

test('staff new-assignment drill-down remains tied to current ownership and matching history', async (t) => {
  mockPersistedAccess(t, {
    staff: { active: true, departmentMemberships: [{ department: departmentA, active: true }] },
    departments: [{ _id: departmentA, active: true, categoryCodes: ['Maintenance'] }],
  });
  let captured;
  t.mock.method(Complaint, 'find', (filter) => { captured = structuredClone(filter); return { sort() { return this; }, skip() { return this; }, limit() { return this; }, populate() { return this; }, then(resolve, reject) { return Promise.resolve([]).then(resolve, reject); } }; });
  t.mock.method(Complaint, 'countDocuments', async () => 0);
  await list(request('staff', { query: { assignment: 'mine', assignedSince: '2026-06-03T12:00:00.000Z' } }), response());
  assert.equal(captured.assignedTo, staffId);
  assert.equal(captured.assignmentHistory.$elemMatch.newAssignee, staffId);
  assert.equal(captured.assignmentHistory.$elemMatch.assignedAt.$gte.toISOString(), '2026-06-03T12:00:00.000Z');
  await assert.rejects(list(request('student', { query: { assignedSince: '2026-06-03T12:00:00.000Z' } }), response()), { statusCode: 400 });
});

test('complaint list applies role-safe date and assignment filters to both rows and count', async (t) => {
  const filters = [];
  t.mock.method(Complaint, 'find', (filter) => {
    filters.push(structuredClone(filter));
    return { sort() { return this; }, skip() { return this; }, limit() { return this; }, populate() { return this; }, then(resolve, reject) { return Promise.resolve([]).then(resolve, reject); } };
  });
  t.mock.method(Complaint, 'countDocuments', async (filter) => { filters.push(structuredClone(filter)); return 0; });
  const id = '507f191e810c19729de860f1';
  await list(request('admin', { query: { search: id, category: 'Maintenance', priority: 'High', status: 'Reopened', from: '2026-02-01', to: '2026-02-28', assignment: 'assigned' } }), response());
  assert.deepEqual(filters[0], filters[1]);
  assert.equal(String(filters[0]._id), id);
  assert.equal(filters[0].status, 'Reopened');
  assert.equal(filters[0].category, 'Maintenance');
  assert.equal(filters[0].priority, 'High');
  assert.deepEqual(filters[0].assignedTo, { $ne: null });
  assert.equal(filters[0].createdAt.$gte.toISOString(), '2026-02-01T00:00:00.000Z');
  assert.equal(filters[0].createdAt.$lte.toISOString(), '2026-02-28T23:59:59.999Z', 'date upper bound includes the requested day');
});

test('complaint list rejects assignment filters for students and malformed date ranges', async () => {
  await assert.rejects(list(request('student', { query: { assignment: 'unassigned' } }), response()), (error) => error.statusCode === 400 && error.code === 'VALIDATION_ERROR');
  await assert.rejects(list(request('student', { query: { department: departmentA } }), response()), (error) => error.statusCode === 400 && error.code === 'VALIDATION_ERROR');
  await assert.rejects(list(request('admin', { query: { from: 'not-a-date' } }), response()), (error) => error.statusCode === 400 && error.code === 'VALIDATION_ERROR');
  await assert.rejects(list(request('admin', { query: { from: '2026-03-01', to: '2026-02-01' } }), response()), (error) => error.statusCode === 400 && error.code === 'VALIDATION_ERROR');
});

test('admin category, department, resolution, and unmapped filters compose without widening list scope', async (t) => {
  const captured = [];
  t.mock.method(Department, 'findOne', () => query({ categoryCodes: ['Maintenance', 'Water'] }));
  t.mock.method(Department, 'find', () => query([{ categoryCodes: ['Maintenance'] }]));
  t.mock.method(Complaint, 'find', (filter) => {
    captured.push(structuredClone(filter));
    return { sort() { return this; }, skip() { return this; }, limit() { return this; }, populate() { return this; }, then(resolve, reject) { return Promise.resolve([]).then(resolve, reject); } };
  });
  t.mock.method(Complaint, 'countDocuments', async (filter) => { captured.push(structuredClone(filter)); return 0; });
  await list(request('admin', { query: { department: departmentA, category: 'Water', resolutionDecision: 'pending' } }), response());
  assert.deepEqual(captured[0], captured[1]);
  assert.deepEqual(captured[0].category, { $in: ['Water'] });
  assert.equal(captured[0]['resolutionHistory.decision'], 'pending');
  captured.length = 0;
  await list(request('admin', { query: { unmappedDepartment: 'true' } }), response());
  assert.deepEqual(captured[0].category, { $nin: ['Maintenance'] });
  assert.deepEqual(captured[0], captured[1]);
});

test('staff category query cannot widen scope and outside categories return no rows', async (t) => {
  mockPersistedAccess(t, {
    staff: { active: true, departmentMemberships: [{ department: departmentA, active: true }] },
    departments: [{ _id: departmentA, active: true, categoryCodes: ['Maintenance'] }],
  });
  let findFilter;
  t.mock.method(Complaint, 'find', (filter) => {
    findFilter = structuredClone(filter);
    return { sort() { return this; }, skip() { return this; }, limit() { return this; }, populate() { return this; }, then(resolve, reject) { return Promise.resolve([]).then(resolve, reject); } };
  });
  t.mock.method(Complaint, 'countDocuments', async () => 0);

  await list(request('staff', { query: { category: 'Water' } }), response());
  assert.deepEqual(findFilter.category, { $in: [] });
});

test('staff detail and attachment access require the complaint category to be in scope', async (t) => {
  mockPersistedAccess(t, {
    staff: { active: true, departmentMemberships: [{ department: departmentA, active: true }] },
    departments: [{ _id: departmentA, active: true, categoryCodes: ['Maintenance'] }],
  });
  const item = complaint();
  t.mock.method(Complaint, 'findById', () => ({
    select: async () => item,
    populate() { return this; },
    then(resolve, reject) { return Promise.resolve(item).then(resolve, reject); },
  }));

  const detail = response();
  await getOne(request(), detail);
  assert.equal(detail.body.data.complaint.category, 'Maintenance');

  item.category = 'Cleanliness';
  await assert.rejects(getOne(request(), response()), (error) => error.statusCode === 404 && error.code === 'NOT_FOUND');
  const fileResponse = response();
  await assert.rejects(getAttachment(request(), fileResponse, () => {}), (error) => error.statusCode === 404 && error.code === 'NOT_FOUND');
  assert.equal(fileResponse.fileSent, undefined);
});

test('status updates are scoped, preserve transition checks, and reject caller-supplied assignment fields', async (t) => {
  mockTransaction(t);
  mockPersistedAccess(t, {
    staff: { active: true, departmentMemberships: [{ department: departmentA, active: true }] },
    departments: [{ _id: departmentA, active: true, categoryCodes: ['Maintenance'] }],
  });
  let item = complaint({ assignedTo: staffId, __v: 1 });
  t.mock.method(Complaint, 'findById', () => query(item));
  const updated = complaint({ assignedTo: staffId, status: 'Acknowledged', statusHistory: [{ status: 'Acknowledged', changedBy: staffId, note: 'Reviewed.' }], __v: 2 });
  t.mock.method(Complaint, 'findOneAndUpdate', () => query(updated));
  t.mock.method(User, 'findById', () => ({ select: async () => ({ preferences: { notifications: false } }) }));

  const res = response();
  await updateStatus(request('staff', { body: { status: 'Acknowledged', note: 'Reviewed.' } }), res);
  assert.equal(res.body.data.complaint.status, 'Acknowledged');
  assert.equal(updated.statusHistory.length, 1);

  item = updated;
  item.category = 'Water';
  await assert.rejects(
    updateStatus(request('staff', { body: { status: 'In Progress' } }), response()),
    (error) => error.statusCode === 404 && error.code === 'NOT_FOUND',
  );
  assert.equal(item.status, 'Acknowledged');
  await assert.rejects(
    updateStatus(request('staff', { body: { status: 'In Progress', assignedTo: departmentA, departmentIds: [departmentA] } }), response()),
    (error) => error.statusCode === 400 && error.code === 'VALIDATION_ERROR',
  );
  assert.equal(await canStaffAccessComplaintCategory(staffId, 'Water', departmentA), false);
});

test('admins keep global access and stats while students keep owner-scoped access and stats', async (t) => {
  const item = complaint({ category: 'Legacy Category' });
  t.mock.method(Complaint, 'findById', () => ({ populate() { return this; }, then(resolve, reject) { return Promise.resolve(item).then(resolve, reject); } }));
  const adminResponse = response();
  await getOne(request('admin'), adminResponse);
  assert.equal(adminResponse.body.data.complaint.category, 'Legacy Category');

  const listFilters = [];
  t.mock.method(Complaint, 'find', (filter) => {
    listFilters.push(structuredClone(filter));
    return { sort() { return this; }, skip() { return this; }, limit() { return this; }, populate() { return this; }, then(resolve, reject) { return Promise.resolve([]).then(resolve, reject); } };
  });
  t.mock.method(Complaint, 'countDocuments', async (filter) => { listFilters.push(structuredClone(filter)); return 0; });
  await list(request('admin'), response());
  await list(request('student', { user: { _id: 'student-1', role: 'student' } }), response());
  assert.deepEqual(listFilters, [{}, {}, { submittedBy: 'student-1' }, { submittedBy: 'student-1' }]);

  const matches = [];
  t.mock.method(Complaint, 'aggregate', async (pipeline) => { matches.push(pipeline[0].$match); return [{ status: [], category: [], priority: [], assignment: [], assignmentByUser: [], monthly: [], resolutionOutcomes: [] }]; });
  t.mock.method(Department, 'find', () => query([]));
  await stats(request('admin'), response());
  await stats(request('student', { user: { _id: 'student-1', role: 'student' } }), response());
  assert.deepEqual(matches, [{}, { submittedBy: 'student-1' }]);
});

test('staff statistics use the same persisted category scope as complaint lists', async (t) => {
  mockPersistedAccess(t, {
    staff: { active: true, departmentMemberships: [{ department: departmentA, active: true }] },
    departments: [{ _id: departmentA, active: true, categoryCodes: ['Electricity'] }],
  });
  let pipeline;
  t.mock.method(Complaint, 'aggregate', async (query) => { pipeline = query; return [{ status: [{ _id: 'Submitted', count: 2 }], category: [], priority: [], assignment: [], assignmentByUser: [], monthly: [], resolutionOutcomes: [] }]; });
  const res = response();
  await stats(request('staff'), res);
  assert.deepEqual(pipeline[0].$match, { category: { $in: ['Electricity'] } });
  assert.equal(res.body.data.total, 2);
});

test('dashboard stats return exact status, assignment and analytics aggregates', async (t) => {
  const aggregates = [{
    total: [{ count: 6 }],
    status: [{ _id: 'Submitted', count: 2 }, { _id: 'Closed', count: 3 }, { _id: 'Reopened', count: 1 }],
    category: [{ _id: 'Maintenance', count: 4 }, { _id: 'Legacy', count: 2 }],
    priority: [{ _id: 'High', count: 2 }, { _id: 'Low', count: 4 }],
    assignment: [{ _id: 'assigned', count: 2 }, { _id: 'unassigned', count: 4 }],
    assignmentByUser: [{ _id: 'admin-1', count: 1 }],
    monthly: [{ _id: '2026-06', count: 6 }],
    resolutionOutcomes: [{ _id: 'confirmed', count: 2 }, { _id: 'rework_requested', count: 1 }],
  }];
  t.mock.method(Complaint, 'aggregate', async () => aggregates);
  t.mock.method(Department, 'find', () => query([{ _id: departmentA, code: 'FAC', name: 'Facilities', categoryCodes: ['Maintenance'] }]));
  const res = response();
  await stats(request('admin', { user: { _id: 'admin-1', role: 'admin' } }), res);
  assert.equal(res.body.data.total, 6);
  assert.equal(res.body.data.closed, 3);
  assert.equal(res.body.data.reopened, 1);
  assert.equal(res.body.data.assigned, 2);
  assert.equal(res.body.data.unassigned, 4);
  assert.equal(res.body.data.assignedToMe, 1);
  assert.deepEqual(res.body.data.byStatus, { Submitted: 2, Closed: 3, Reopened: 1 });
  assert.deepEqual(res.body.data.breakdowns.department.map(({ name, count }) => ({ name, count })), [
    { name: 'Facilities', count: 4 },
    { name: 'Unmapped / inactive department', count: 2 },
  ]);
  assert.deepEqual(res.body.data.breakdowns.monthly, [{ month: '2026-06', count: 6 }]);
  assert.deepEqual(res.body.data.breakdowns.resolutionOutcomes, [{ name: 'confirmed', count: 2 }, { name: 'rework_requested', count: 1 }]);
});
