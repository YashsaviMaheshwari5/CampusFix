import test from 'node:test';
import assert from 'node:assert/strict';
import process from 'node:process';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'campusfix-staff-admin-test-secret-32-characters';
process.env.JWT_EXPIRES_IN = '1h';
process.env.COOKIE_SECURE = 'false';

const [userModule, departmentModule, sessionModule, controllerModule, authModule, passwordModule, apiModule, middlewareModule, rulesModule] = await Promise.all([
  import('../src/models/User.js'),
  import('../src/models/Department.js'),
  import('../src/models/Session.js'),
  import('../src/controllers/adminUserController.js'),
  import('../src/controllers/authController.js'),
  import('../src/utils/password.js'),
  import('../src/routes/api.js'),
  import('../src/middleware/auth.js'),
  import('../src/utils/staffRequestRules.js'),
]);
const User = userModule.default;
const Department = departmentModule.default;
const Session = sessionModule.default;
const { createStaff, deactivateStaff } = controllerModule;
const { login, register, updatePreferences } = authModule;
const { verifyPassword } = passwordModule;
const { allowRoles } = middlewareModule;
const { validateStaffCreateBody } = rulesModule;
const api = apiModule.default;

const adminId = '507f191e810c19729de860e1';
const staffId = '507f191e810c19729de860e2';
const departmentId = '507f191e810c19729de860e3';
const req = (role, body = {}, id = staffId) => ({ user: { _id: adminId, role }, params: { id }, body });
function response() {
  return {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    cookie(name, value, options) { this.cookieData = { name, value, options }; },
  };
}

function query(value) {
  return { select() { return this; }, session() { return this; }, then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); } };
}
function mockTransaction(t) {
  t.mock.method(mongoose, 'startSession', async () => ({ async withTransaction(callback) { return callback({ transaction: true }); }, async endSession() {} }));
}

function routeFor(path, method) {
  const layer = api.stack.find((entry) => entry.route?.path === path && entry.route.methods[method]);
  assert.ok(layer, `expected ${method.toUpperCase()} ${path}`);
  return layer.route.stack.map((entry) => entry.handle);
}

test('staff account routes require authentication and the admin role', () => {
  for (const [path, method] of [
    ['/admin/users', 'get'], ['/admin/users', 'post'], ['/admin/users/:id', 'patch'],
    ['/admin/users/:id/deactivate', 'post'], ['/admin/users/:id/departments', 'patch'],
  ]) {
    const stack = routeFor(path, method);
    assert.equal(stack[0].name, 'requireAuth');
    let error;
    stack[1]({ user: { role: 'student' } }, {}, (value) => { error = value; });
    assert.equal(error.statusCode, 403);
    error = undefined;
    stack[1]({ user: { role: 'staff' } }, {}, (value) => { error = value; });
    assert.equal(error.statusCode, 403);
    stack[1]({ user: { role: 'admin' } }, {}, (value) => { error = value; });
    assert.equal(error, undefined);
  }
});

test('admin staff creation hashes the temporary password, fixes role to staff, and returns no secret', async (t) => {
  mockTransaction(t);
  const savedUsers = [];
  t.mock.method(User, 'exists', async () => false);
  t.mock.method(User.prototype, 'save', async function saveMock() { savedUsers.push(this); return this; });
  t.mock.method(Department, 'find', () => ({ select() { return this; }, session() { return this; }, then(resolve, reject) { return Promise.resolve([{ _id: departmentId }]).then(resolve, reject); } }));
  t.mock.method(Department, 'updateMany', async () => ({ matchedCount: 1 }));

  const res = response();
  await createStaff(req('admin', {
    name: 'New Staff Member', email: '  Staff.New@Example.Test ', password: 'temporary-password-123', departmentIds: [departmentId],
  }), res);

  assert.equal(res.statusCode, 201);
  assert.equal(savedUsers.length, 1);
  const created = savedUsers[0];
  assert.equal(created.role, 'staff');
  assert.equal(created.active, true);
  assert.equal(created.email, 'staff.new@example.test');
  assert.notEqual(created.passwordHash, 'temporary-password-123');
  assert.equal(await verifyPassword('temporary-password-123', created.passwordHash), true);
  assert.equal(created.departmentMemberships[0].active, true);
  assert.equal(String(created.departmentMemberships[0].department), departmentId);
  assert.equal(String(created.departmentMemberships[0].addedBy), adminId);
  assert.equal(JSON.stringify(res.body).includes('passwordHash'), false);
  assert.equal(JSON.stringify(res.body).includes('temporary-password-123'), false);
});

test('admin staff creation rejects duplicate email and role escalation fields', async (t) => {
  t.mock.method(User, 'exists', async () => true);
  await assert.rejects(
    createStaff(req('admin', { name: 'Staff Member', email: 'staff@example.test', password: 'temporary-password-123' }), response()),
    (error) => error.statusCode === 409 && error.code === 'DUPLICATE_EMAIL',
  );
  assert.throws(
    () => validateStaffCreateBody({ name: 'Student', email: 'student@example.test', password: 'temporary-password-123', role: 'admin' }),
    (error) => error.code === 'VALIDATION_ERROR',
  );
});

test('newly created staff can immediately log in through the existing authentication flow', async (t) => {
  const passwordHash = await (await import('../src/utils/password.js')).hashPassword('temporary-password-123');
  const staff = new User({ _id: staffId, name: 'New Staff Member', email: 'staff@example.test', passwordHash, role: 'staff', active: true });
  t.mock.method(User, 'findOne', () => ({ select: async () => staff }));
  t.mock.method(Session, 'create', async (record) => record);
  const res = response();
  await login({ body: { email: 'STAFF@example.test', password: 'temporary-password-123' } }, res);
  assert.equal(res.body.data.user.role, 'staff');
  assert.equal(res.body.data.user.email, 'staff@example.test');
  assert.ok(res.cookieData?.value, 'login issues the existing session cookie');
  assert.equal(JSON.stringify(res.body).includes('passwordHash'), false);
});

test('public student registration ignores forged roles and staff memberships', async (t) => {
  let createdFields;
  t.mock.method(User, 'exists', async () => false);
  t.mock.method(User, 'create', async (fields) => { createdFields = fields; return new User(fields); });
  t.mock.method(Session, 'create', async (record) => record);
  const res = response();
  await register({ body: {
    name: 'Public Student', email: 'public.student@example.test', password: 'student-password-123',
    role: 'admin', active: false, departmentMemberships: [{ department: departmentId, active: true }],
  } }, res);
  assert.equal(createdFields.role, undefined, 'registration does not accept a role field');
  assert.equal(res.body.data.user.role, 'student', 'the User model supplies the student default');
  assert.deepEqual(res.body.data.user.departmentMemberships, undefined);
});

test('student profile updates cannot promote role or add department memberships', async () => {
  const user = {
    _id: staffId, name: 'Student Account', email: 'student@example.test', role: 'student',
    departmentMemberships: [], preferences: {},
    async save() {},
  };
  const res = response();
  await updatePreferences({ user, body: {
    name: 'Updated Student', role: 'admin', departmentMemberships: [{ department: departmentId, active: true }],
  } }, res);
  assert.equal(user.role, 'student');
  assert.deepEqual(user.departmentMemberships, []);
  assert.equal(res.body.data.user.role, 'student');
});

test('deactivation revokes active sessions and preserves membership references as inactive history', async (t) => {
  mockTransaction(t);
  const staff = new User({
    _id: staffId, name: 'Staff Member', email: 'staff@example.test', passwordHash: 'hash', role: 'staff', active: true,
    departmentMemberships: [{ department: departmentId, active: true, addedBy: adminId }],
  });
  t.mock.method(User, 'findOne', () => query(staff));
  t.mock.method(User.prototype, 'save', async function saveMock() { return this; });
  let revokedFilter;
  t.mock.method(Session, 'updateMany', async (filter) => { revokedFilter = filter; return { modifiedCount: 1 }; });
  const res = response();
  await deactivateStaff(req('admin'), res);
  assert.equal(staff.active, false);
  assert.equal(staff.departmentMemberships[0].active, false);
  assert.equal(String(staff.departmentMemberships[0].department), departmentId);
  assert.equal(String(revokedFilter.user), staffId);
  assert.equal(revokedFilter.revokedAt, null);
  assert.equal(res.body.data.user.active, false);
});
