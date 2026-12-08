import test from 'node:test';
import assert from 'node:assert/strict';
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
            filter._id.$in.map(String).includes(String(item._id)) && item.active !== false
          )),
        };
      },
    };
  });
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
      populate: async () => [item],
    };
  });
  t.mock.method(Complaint, 'countDocuments', async (filter) => { countFilter = structuredClone(filter); return 1; });

  const res = response();
  await list(request('staff', { query: { status: 'Submitted', search: 'broken', departmentId: departmentB, assignedTo: departmentB } }), res);
  assert.deepEqual(findFilter, countFilter);
  assert.deepEqual(findFilter, {
    category: { $in: ['Maintenance'] },
    status: 'Submitted',
    $text: { $search: 'broken' },
  });
  assert.equal(res.body.data.pagination.total, 1);
});

test('staff category query cannot widen scope and outside categories return no rows', async (t) => {
  mockPersistedAccess(t, {
    staff: { active: true, departmentMemberships: [{ department: departmentA, active: true }] },
    departments: [{ _id: departmentA, active: true, categoryCodes: ['Maintenance'] }],
  });
  let findFilter;
  t.mock.method(Complaint, 'find', (filter) => {
    findFilter = structuredClone(filter);
    return { sort() { return this; }, skip() { return this; }, limit() { return this; }, populate: async () => [] };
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
  mockPersistedAccess(t, {
    staff: { active: true, departmentMemberships: [{ department: departmentA, active: true }] },
    departments: [{ _id: departmentA, active: true, categoryCodes: ['Maintenance'] }],
  });
  const item = complaint();
  t.mock.method(Complaint, 'findById', async () => item);
  t.mock.method(User, 'findById', () => ({ select: async () => ({ preferences: { notifications: false } }) }));

  const res = response();
  await updateStatus(request('staff', { body: { status: 'Acknowledged', note: 'Reviewed.' } }), res);
  assert.equal(item.status, 'Acknowledged');
  assert.equal(item.statusHistory.length, 1);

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
    return { sort() { return this; }, skip() { return this; }, limit() { return this; }, populate: async () => [] };
  });
  t.mock.method(Complaint, 'countDocuments', async (filter) => { listFilters.push(structuredClone(filter)); return 0; });
  await list(request('admin'), response());
  await list(request('student', { user: { _id: 'student-1', role: 'student' } }), response());
  assert.deepEqual(listFilters, [{}, {}, { submittedBy: 'student-1' }, { submittedBy: 'student-1' }]);

  const matches = [];
  t.mock.method(Complaint, 'aggregate', async (pipeline) => { matches.push(pipeline[0].$match); return []; });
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
  t.mock.method(Complaint, 'aggregate', async (query) => { pipeline = query; return [{ _id: 'Submitted', count: 2 }]; });
  const res = response();
  await stats(request('staff'), res);
  assert.deepEqual(pipeline[0].$match, { category: { $in: ['Electricity'] } });
  assert.equal(res.body.data.total, 2);
});
