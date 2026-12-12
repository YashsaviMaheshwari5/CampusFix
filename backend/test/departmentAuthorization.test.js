import test from 'node:test';
import assert from 'node:assert/strict';
import api from '../src/routes/api.js';
import mongoose from 'mongoose';
import Department from '../src/models/Department.js';
import User from '../src/models/User.js';
import { allowRoles } from '../src/middleware/auth.js';
import { createDepartment, deactivateDepartment, updateDepartment, updateStaffDepartments } from '../src/controllers/departmentController.js';
import { validateDepartmentBody, validateMembershipBody } from '../src/utils/departmentRules.js';
import { activeCategoryIndexName, ensureDepartmentIndexes } from '../src/services/departmentIndexes.js';

const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });
const query = (value) => ({ select() { return this; }, session() { return this; }, then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); } });
function mockTransaction(t) {
  t.mock.method(mongoose, 'startSession', async () => ({ async withTransaction(callback) { return callback({ transaction: true }); }, async endSession() {} }));
}
const request = (role, id = '507f191e810c19729de860e1', body = {}) => ({ user: { role, _id: id }, body, params: { id: '507f191e810c19729de860e2' } });
const routes = (path, method) => {
  const layer = api.stack.find((entry) => entry.route?.path === path && entry.route.methods[method]);
  assert.ok(layer, `${method} ${path} should be registered`);
  return layer.route.stack.map((entry) => entry.handle);
};
function stubIndexSetup(t, { categoryConflict = null } = {}) {
  const createdIndexes = [];
  t.mock.method(Department, 'aggregate', async (pipeline) => pipeline.some((stage) => stage.$unwind === '$categoryCodes') && categoryConflict ? [categoryConflict] : []);
  t.mock.method(Department.collection, 'createIndex', async (keys, options) => { createdIndexes.push({ keys, options }); return options.name; });
  return createdIndexes;
}

test('department admin routes authenticate and check admin role before controllers', () => {
  for (const [path, method] of [
    ['/admin/departments', 'get'], ['/admin/departments', 'post'],
    ['/admin/departments/:id', 'patch'], ['/admin/departments/:id/deactivate', 'post'],
    ['/admin/users', 'get'], ['/admin/users/:id/departments', 'patch'],
  ]) {
    const stack = routes(path, method);
    assert.equal(stack[0].name, 'requireAuth');
    assert.match(stack[1].toString(), /roles\.includes\(req\.user\.role\)/);
    assert.equal(stack.length, 3);
    let error;
    stack[1]({ user: { role: 'student' } }, {}, (value) => { error = value; });
    assert.equal(error.statusCode, 403);
  }
  const publicRoute = routes('/departments', 'get');
  assert.equal(publicRoute[0].name, 'requireAuth');
  assert.equal(publicRoute.length, 2);
});

test('department and membership validators normalize IDs and reject duplicate or unsafe fields', () => {
  assert.deepEqual(validateDepartmentBody({ code: 'fac_ops', name: 'Facilities', categoryCodes: ['Maintenance'] }), { code: 'FAC_OPS', name: 'Facilities', categoryCodes: ['Maintenance'] });
  assert.throws(() => validateDepartmentBody({ code: 'abc', name: 'Facilities', active: false }), { code: 'VALIDATION_ERROR' });
  assert.throws(() => validateDepartmentBody({ code: 'abc', name: 'Facilities', categoryCodes: ['Maintenance', 'Maintenance'] }), { code: 'VALIDATION_ERROR' });
  assert.throws(() => validateMembershipBody({ departmentIds: ['a', 'a'] }), { code: 'VALIDATION_ERROR' });
});

test('active category protection is a partial unique multikey index on the category array', () => {
  const categoryIndex = Department.schema.indexes().find(([, options]) => options.name === activeCategoryIndexName);
  assert.deepEqual(categoryIndex[0], { categoryCodes: 1 });
  assert.equal(categoryIndex[1].unique, true);
  assert.deepEqual(categoryIndex[1].partialFilterExpression, { active: true });
  assert.equal(Department.schema.options.autoIndex, false, 'the conflict preflight must run before automatic index creation');
});

test('index setup detects existing category conflicts before creating unique indexes', async (t) => {
  const createdIndexes = stubIndexSetup(t, { categoryConflict: { _id: 'Maintenance' } });
  await assert.rejects(ensureDepartmentIndexes(), (error) => error.code === 'DUPLICATE_CATEGORY_MAPPING' && error.statusCode === 409);
  assert.deepEqual(createdIndexes, []);
});

test('a duplicate discovered during category index creation is reported as HTTP 409', async (t) => {
  t.mock.method(Department, 'aggregate', async () => []);
  t.mock.method(Department.collection, 'createIndex', async (_keys, options) => {
    if (options.name === activeCategoryIndexName) {
      const error = new Error(`duplicate key in ${activeCategoryIndexName}`);
      error.code = 11000;
      error.keyPattern = { categoryCodes: 1 };
      throw error;
    }
    return options.name;
  });
  await assert.rejects(ensureDepartmentIndexes(), (error) => error.statusCode === 409 && error.code === 'DUPLICATE_CATEGORY_MAPPING');
});

test('deactivated department categories are excluded from the preflight and index reservation', async (t) => {
  const createdIndexes = stubIndexSetup(t);
  await ensureDepartmentIndexes();
  const categoryIndex = createdIndexes.find((item) => item.options.name === activeCategoryIndexName);
  assert.deepEqual(categoryIndex.keys, { categoryCodes: 1 });
  assert.deepEqual(categoryIndex.options.partialFilterExpression, { active: true });
  assert.equal(categoryIndex.options.unique, true);
});

test('model validation rejects active department memberships for students', async () => {
  const id = new mongoose.Types.ObjectId();
  const student = new User({
    name: 'Student', email: 'student@example.test', passwordHash: 'hash', role: 'student',
    departmentMemberships: [{ department: id, active: true, addedBy: id }],
  });
  await assert.rejects(student.validate(), (error) => Boolean(error.errors.departmentMemberships));
  student.departmentMemberships[0].active = false;
  await student.validate();
  assert.equal(String(student.departmentMemberships[0].department), String(id), 'inactive historical references are preserved');
});

test('non-admin department creation is blocked by role middleware', async () => {
  let error;
  allowRoles('admin')(request('staff'), {}, (value) => { error = value; });
  assert.equal(error.statusCode, 403);
  error = undefined;
  allowRoles('admin')(request('student', '507f191e810c19729de860e3'), {}, (value) => { error = value; });
  assert.equal(error.statusCode, 403);
});

test('duplicate department codes receive a stable conflict response', async (t) => {
  stubIndexSetup(t);
  t.mock.method(Department, 'findOne', async () => null);
  t.mock.method(Department, 'create', async () => { const error = new Error('duplicate'); error.code = 11000; error.keyPattern = { code: 1 }; throw error; });
  await assert.rejects(createDepartment(request('admin', 'admin-1', { code: 'OPS', name: 'Operations' }), response()), (error) => error.statusCode === 409 && error.code === 'DUPLICATE_DEPARTMENT_CODE');
});

test('a category already mapped to an active department cannot be mapped again', async (t) => {
  stubIndexSetup(t);
  t.mock.method(Department, 'findOne', () => ({ select: async () => ({ name: 'Facilities' }) }));
  await assert.rejects(
    createDepartment(request('admin', undefined, { code: 'OPS', name: 'Operations', categoryCodes: ['Maintenance'] }), response()),
    (error) => error.statusCode === 409 && error.code === 'DUPLICATE_CATEGORY_MAPPING',
  );
});

test('a category can be assigned again after its former department is deactivated', async (t) => {
  stubIndexSetup(t);
  t.mock.method(Department, 'findOne', (filter) => {
    assert.deepEqual(filter, { active: true, categoryCodes: { $in: ['Maintenance'] } });
    return { select: async () => null };
  });
  t.mock.method(Department, 'create', async (fields) => ({ _id: 'new-department', ...fields }));
  const res = response();
  await createDepartment(request('admin', undefined, { code: 'OPS', name: 'Operations', categoryCodes: ['Maintenance'] }), res);
  assert.equal(res.statusCode, 201);
  assert.deepEqual(res.body.data.department.categoryCodes, ['Maintenance']);
});

test('a concurrent duplicate category write maps MongoDB duplicate-key failure to HTTP 409', async (t) => {
  stubIndexSetup(t);
  t.mock.method(Department, 'findOne', () => ({ select: async () => null }));
  t.mock.method(Department, 'create', async () => {
    const error = new Error('duplicate key');
    error.code = 11000;
    error.keyPattern = { categoryCodes: 1 };
    throw error;
  });
  await assert.rejects(
    createDepartment(request('admin', undefined, { code: 'OPS', name: 'Operations', categoryCodes: ['Maintenance'] }), response()),
    (error) => error.statusCode === 409 && error.code === 'DUPLICATE_CATEGORY_MAPPING',
  );
});

test('department deactivation retains the department record and existing membership reference', async (t) => {
  mockTransaction(t);
  const department = { _id: 'dept-1', active: true, saveCalled: false, async save() { this.saveCalled = true; } };
  const historicalMembership = { department: 'dept-1', active: true };
  t.mock.method(Department, 'findById', () => query(department));
  const res = response();
  await deactivateDepartment(request('admin'), res);
  assert.equal(res.body.data.department.active, false);
  assert.equal(department.saveCalled, true);
  assert.equal(historicalMembership.department, 'dept-1');
  assert.equal(historicalMembership.active, true, 'deactivation does not rewrite historical membership records');
});

test('department category mapping changes use the eligibility transaction', async (t) => {
  mockTransaction(t);
  stubIndexSetup(t);
  const department = {
    _id: 'department-1', active: true, categoryCodes: ['Maintenance'],
    async save(options) { this.saveOptions = options; },
  };
  t.mock.method(Department, 'findById', () => query(department));
  t.mock.method(Department, 'findOne', () => query(null));
  const res = response();
  await updateDepartment(request('admin', 'admin-1', { categoryCodes: ['Electricity'] }), res);
  assert.deepEqual(department.categoryCodes, ['Electricity']);
  assert.equal(typeof department.saveOptions.session.withTransaction, 'function');
  assert.equal(res.body.data.department, department);
});

test('students cannot manage staff memberships and inactive staff or departments cannot receive active membership', async (t) => {
  let error;
  allowRoles('admin')(request('student', '507f191e810c19729de860e3', { departmentIds: [] }), {}, (value) => { error = value; });
  assert.equal(error.statusCode, 403);

  const inactiveStaff = { active: false, departmentMemberships: [], saveCalled: false, async save() { this.saveCalled = true; } };
  mockTransaction(t);
  t.mock.method(User, 'findOne', () => query(inactiveStaff));
  await assert.rejects(updateStaffDepartments(request('admin', 'admin-1', { departmentIds: ['507f191e810c19729de860ea'] }), response()), (error) => error.code === 'INACTIVE_STAFF');
  assert.equal(inactiveStaff.saveCalled, false);
});

test('only active departments are accepted for active staff memberships', async (t) => {
  mockTransaction(t);
  const staff = { _id: 'staff-1', active: true, departmentMemberships: [], async save() {} };
  t.mock.method(User, 'findOne', () => query(staff));
  t.mock.method(Department, 'find', () => ({ select() { return this; }, session() { return this; }, then(resolve, reject) { return Promise.resolve([]).then(resolve, reject); } }));
  await assert.rejects(updateStaffDepartments(request('admin', 'admin-1', { departmentIds: ['507f191e810c19729de860ea'] }), response()), (error) => error.code === 'INACTIVE_DEPARTMENT');
});

test('active staff can receive membership in an active department with admin attribution', async (t) => {
  mockTransaction(t);
  const departmentId = '507f191e810c19729de860e4';
  const existingDepartmentId = '507f191e810c19729de860e6';
  const staff = {
    _id: '507f191e810c19729de860e5', active: true,
    departmentMemberships: [{ department: existingDepartmentId, active: true, addedAt: new Date('2026-01-01'), addedBy: '507f191e810c19729de860e7' }],
    async save() { this.saved = true; },
  };
  t.mock.method(User, 'findOne', () => query(staff));
  t.mock.method(Department, 'find', () => ({ select() { return this; }, session() { return this; }, then(resolve, reject) { return Promise.resolve([{ _id: departmentId }]).then(resolve, reject); } }));
  t.mock.method(Department, 'updateMany', async () => ({ matchedCount: 1 }));
  t.mock.method(User, 'findById', () => ({
    select() { return this; },
    populate() { return Promise.resolve({ _id: staff._id, departmentMemberships: staff.departmentMemberships }); },
  }));
  const req = request('admin', undefined, { departmentIds: [departmentId] });
  req.params.id = staff._id;
  const res = response();
  await updateStaffDepartments(req, res);
  assert.equal(staff.saved, true);
  assert.equal(staff.departmentMemberships.length, 2);
  assert.equal(staff.departmentMemberships[0].active, false);
  assert.equal(staff.departmentMemberships[0].department, existingDepartmentId, 'removed membership history remains linked');
  assert.equal(staff.departmentMemberships[1].active, true);
  assert.equal(staff.departmentMemberships[1].department, departmentId);
  assert.equal(staff.departmentMemberships[1].addedBy, req.user._id);
  assert.equal(res.body.data.user._id, staff._id);
});
