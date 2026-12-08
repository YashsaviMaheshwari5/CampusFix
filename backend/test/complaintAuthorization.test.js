import test from 'node:test';
import assert from 'node:assert/strict';
import Complaint from '../src/models/Complaint.js';
import User from '../src/models/User.js';
import Department from '../src/models/Department.js';
import { create, getOne, update, updateStatus } from '../src/controllers/complaintController.js';
import { allowRoles } from '../src/middleware/auth.js';
import api from '../src/routes/api.js';
import {
  canCreateComplaint,
  canDeleteComplaint,
  canEditComplaint,
  canTransitionComplaintStatus,
  canUpdateComplaintStatus,
  canViewComplaint,
} from '../src/utils/complaintRules.js';

const validFields = {
  title: 'Broken classroom AC',
  description: 'The air conditioner is not cooling room 204.',
  category: 'Maintenance',
  location: 'Block B, Room 204',
  priority: 'Medium',
};

function makeResponse() {
  return {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    end() { this.ended = true; return this; },
  };
}

function makeComplaint(overrides = {}) {
  const complaint = {
    _id: 'complaint-1',
    ...validFields,
    submittedBy: 'student-1',
    status: 'Submitted',
    statusHistory: [],
    attachments: [],
    saveCalled: false,
    async save() { this.saveCalled = true; },
    toObject() {
      const { save, toObject, ...plain } = this;
      void save;
      void toObject;
      return { ...plain };
    },
    ...overrides,
  };
  return complaint;
}

function makeRequest(role, userId, { body = {}, complaintId = 'complaint-1' } = {}) {
  return { user: { _id: userId, role }, params: { id: complaintId }, body, files: [], query: {} };
}

function runMiddleware(middleware, req) {
  let receivedError;
  middleware(req, {}, (error) => { receivedError = error; });
  return receivedError;
}

test('only students can create complaints; staff and admins are explicitly denied', async (t) => {
  assert.equal(canCreateComplaint('student'), true);
  assert.equal(canCreateComplaint('staff'), false);
  assert.equal(canCreateComplaint('admin'), false);

  let savedFields;
  t.mock.method(Complaint, 'create', async (fields) => {
    savedFields = fields;
    return makeComplaint({ ...fields, toObject() { return { _id: this._id, ...fields }; } });
  });
  t.mock.method(User, 'findById', () => ({ select: async () => ({ preferences: { notifications: false } }) }));

  const response = makeResponse();
  await create(makeRequest('student', 'student-1', { body: validFields }), response);
  assert.equal(response.statusCode, 201);
  assert.equal(String(savedFields.submittedBy), 'student-1');
  assert.equal(savedFields.status, undefined, 'the caller cannot choose the initial status');

  await assert.rejects(create(makeRequest('staff', 'staff-1', { body: validFields }), makeResponse()), (error) => error.statusCode === 403);
  await assert.rejects(create(makeRequest('admin', 'admin-1', { body: validFields }), makeResponse()), (error) => error.statusCode === 403);
});

test('students can read only their own complaints', async (t) => {
  const otherStudentComplaint = makeComplaint({ submittedBy: { _id: 'student-2' }, populate() { return this; } });
  t.mock.method(Complaint, 'findById', () => otherStudentComplaint);

  assert.equal(canViewComplaint('student', 'student-1', 'student-1'), true);
  assert.equal(canViewComplaint('student', 'student-1', 'student-2'), false);
  assert.equal(canViewComplaint('unknown', 'user-1', 'student-2'), false);
  await assert.rejects(getOne(makeRequest('student', 'student-1'), makeResponse()), (error) => error.statusCode === 403);
});

test('students can edit their own complaint only in existing editable statuses', async (t) => {
  const complaint = makeComplaint();
  t.mock.method(Complaint, 'findById', () => complaint);

  assert.equal(canEditComplaint('student', 'student-1', 'student-1', 'Submitted'), true);
  assert.equal(canEditComplaint('student', 'student-1', 'student-1', 'Acknowledged'), true);
  assert.equal(canEditComplaint('student', 'student-1', 'student-1', 'In Progress'), false);
  assert.equal(canEditComplaint('student', 'student-1', 'student-2', 'Submitted'), false);

  const response = makeResponse();
  await update(makeRequest('student', 'student-1', { body: { title: 'AC failure in room 204' } }), response);
  assert.equal(complaint.title, 'AC failure in room 204');
  assert.equal(complaint.saveCalled, true);

  complaint.status = 'In Progress';
  complaint.saveCalled = false;
  await assert.rejects(update(makeRequest('student', 'student-1', { body: { title: 'New title after work started' } }), makeResponse()), (error) => error.statusCode === 403);
  assert.equal(complaint.saveCalled, false);
});

test('generic complaint updates reject protected fields and staff content edits', async (t) => {
  const complaint = makeComplaint();
  t.mock.method(Complaint, 'findById', () => complaint);

  for (const body of [
    { title: 'Staff changed title' },
    { description: 'Staff changed student-authored details.' },
    { submittedBy: 'staff-1' },
    { status: 'Resolved' },
    { assignedTo: 'staff-1' },
  ]) {
    await assert.rejects(update(makeRequest('staff', 'staff-1', { body }), makeResponse()), (error) => error.statusCode === 403);
  }
  await assert.rejects(update(makeRequest('admin', 'admin-1', { body: { description: 'Admin changed student-authored details.' } }), makeResponse()), (error) => error.statusCode === 403);
  assert.equal(complaint.saveCalled, false);

  await assert.rejects(update(makeRequest('student', 'student-1', { body: { submittedBy: 'student-2' } }), makeResponse()), (error) => error.statusCode === 400);
  assert.equal(complaint.submittedBy, 'student-1');
});

test('staff can update status only through the dedicated status controller', async (t) => {
  const complaint = makeComplaint();
  const activeStaffId = '507f191e810c19729de860e9';
  t.mock.method(Complaint, 'findById', () => complaint);
  t.mock.method(User, 'findById', () => ({ select: async () => ({ preferences: { notifications: false } }) }));
  const departmentId = '507f191e810c19729de860ea';
  t.mock.method(User, 'findOne', () => ({ select: async () => ({ active: true, departmentMemberships: [{ department: departmentId, active: true }] }) }));
  t.mock.method(Department, 'find', () => ({ select() { return { lean: async () => [{ categoryCodes: ['Maintenance'] }] }; } }));

  assert.equal(canUpdateComplaintStatus('staff'), true);
  assert.equal(canUpdateComplaintStatus('admin'), true);
  assert.equal(canUpdateComplaintStatus('student'), false);

  const response = makeResponse();
  await updateStatus(makeRequest('staff', activeStaffId, { body: { status: 'Acknowledged', note: 'Reviewed by facilities.' } }), response);
  assert.equal(response.body.data.complaint.status, 'Acknowledged');
  assert.equal(complaint.statusHistory.length, 1);
  assert.equal(String(complaint.statusHistory[0].changedBy), activeStaffId);

  await assert.rejects(updateStatus(makeRequest('staff', activeStaffId, { body: { status: 'Submitted' } }), makeResponse()), (error) => error.statusCode === 400 && error.code === 'INVALID_STATUS_TRANSITION');
  await assert.rejects(updateStatus(makeRequest('staff', 'staff-1', { body: { status: 'Resolved', title: 'Injected content edit' } }), makeResponse()), (error) => error.statusCode === 400);
  assert.equal(canTransitionComplaintStatus('Submitted', 'Acknowledged'), true);
  assert.equal(canTransitionComplaintStatus('Resolved', 'Submitted'), false);
});

test('staff/admin endpoint middleware denies students and unknown roles', () => {
  const requireStaffOrAdmin = allowRoles('staff', 'admin');
  assert.equal(runMiddleware(requireStaffOrAdmin, { user: { role: 'student' } }).statusCode, 403);
  assert.equal(runMiddleware(requireStaffOrAdmin, { user: { role: 'unknown' } }).statusCode, 403);
  assert.equal(runMiddleware(requireStaffOrAdmin, { user: { role: 'staff' } }), undefined);
  assert.equal(runMiddleware(requireStaffOrAdmin, { user: { role: 'admin' } }), undefined);

  assert.equal(canDeleteComplaint('student', 'student-1', 'student-2', 'Submitted'), false);
  assert.equal(canDeleteComplaint('staff', 'staff-1', 'student-1', 'Submitted'), false);
  assert.equal(canDeleteComplaint('admin', 'admin-1', 'student-1', 'Resolved'), true, 'retains the existing explicit admin delete policy');
});

function routeFor(path, method) {
  const layer = api.stack.find((entry) => entry.route?.path === path && entry.route.methods[method]);
  assert.ok(layer, `expected ${method.toUpperCase()} ${path} route`);
  return layer.route.stack.map((entry) => entry.handle);
}

function invokeRoleMiddleware(middleware, role) {
  let nextError;
  middleware({ user: { role } }, {}, (error) => { nextError = error; });
  return nextError;
}

test('complaint routes authenticate before role checks and reject unauthorized roles before handlers', () => {
  const createRoute = routeFor('/complaints', 'post');
  assert.equal(createRoute[0].name, 'requireAuth');
  assert.match(createRoute[1].toString(), /roles\.includes\(req\.user\.role\)/);
  assert.equal(createRoute[2].name, 'complaintImages');
  assert.equal(createRoute.length, 4);
  assert.equal(invokeRoleMiddleware(createRoute[1], 'student'), undefined);
  assert.equal(invokeRoleMiddleware(createRoute[1], 'staff').statusCode, 403);
  assert.equal(invokeRoleMiddleware(createRoute[1], 'admin').statusCode, 403);

  const statusRoute = routeFor('/staff/complaints/:id/status', 'patch');
  assert.equal(statusRoute[0].name, 'requireAuth');
  assert.match(statusRoute[1].toString(), /roles\.includes\(req\.user\.role\)/);
  assert.equal(statusRoute[2].name, 'statusUpdateBody');
  assert.equal(statusRoute.length, 4);
  assert.equal(invokeRoleMiddleware(statusRoute[1], 'student').statusCode, 403);
  assert.equal(invokeRoleMiddleware(statusRoute[1], 'staff'), undefined);
  assert.equal(invokeRoleMiddleware(statusRoute[1], 'admin'), undefined);
});

test('generic PATCH denies nested, array, and protected payload fields', async (t) => {
  const complaint = makeComplaint();
  t.mock.method(Complaint, 'findById', () => complaint);

  for (const body of [
    [{ title: 'Array body is not an update object' }],
    { title: { value: 'Nested title' } },
    { details: { submittedBy: 'student-2' } },
    { submittedBy: { _id: 'student-2' } },
    { statusHistory: [{ status: 'Resolved', changedBy: 'student-1' }] },
  ]) {
    await assert.rejects(
      update(makeRequest('student', 'student-1', { body }), makeResponse()),
      (error) => error.statusCode === 400 && error.code === 'VALIDATION_ERROR',
    );
  }

  assert.equal(complaint.saveCalled, false);
  assert.equal(complaint.submittedBy, 'student-1');
  assert.equal(complaint.status, 'Submitted');
});

test('admin delete permission reaches and executes the complaint controller deletion', async (t) => {
  let deleteCalled = false;
  const complaint = makeComplaint({ async deleteOne() { deleteCalled = true; } });
  t.mock.method(Complaint, 'findById', () => complaint);

  const response = makeResponse();
  await (await import('../src/controllers/complaintController.js')).remove(
    makeRequest('admin', 'admin-1'),
    response,
  );

  assert.equal(deleteCalled, true);
  assert.equal(response.statusCode, 204);
  assert.equal(response.ended, true);
});

test('cross-owner students are denied update, delete, and attachment access by controllers', async (t) => {
  const complaint = makeComplaint({ submittedBy: 'student-2' });
  t.mock.method(Complaint, 'findById', (id) => {
    if (id === 'complaint-attachment') return { select: async () => complaint };
    return complaint;
  });
  const { remove, getAttachment } = await import('../src/controllers/complaintController.js');

  await assert.rejects(
    update(makeRequest('student', 'student-1', { body: { title: 'Attempted takeover' } }), makeResponse()),
    (error) => error.statusCode === 403,
  );
  await assert.rejects(
    remove(makeRequest('student', 'student-1'), makeResponse()),
    (error) => error.statusCode === 403,
  );

  const attachmentRequest = makeRequest('student', 'student-1', { complaintId: 'complaint-attachment' });
  attachmentRequest.params.filename = 'private.png';
  await assert.rejects(
    getAttachment(attachmentRequest, makeResponse(), () => {}),
    (error) => error.statusCode === 403,
  );
});
