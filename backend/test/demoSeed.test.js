import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import process from 'node:process';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'campusfix-demo-login-test-secret-at-least-32';
process.env.JWT_EXPIRES_IN = '1h';
process.env.COOKIE_SECURE = 'false';

const [seedModule, passwordModule, userModule, departmentModule, authControllerModule, sessionModule, authModule, apiModule] = await Promise.all([
  import('../src/services/demoSeed.js'),
  import('../src/utils/password.js'),
  import('../src/models/User.js'),
  import('../src/models/Department.js'),
  import('../src/controllers/authController.js'),
  import('../src/models/Session.js'),
  import('../src/middleware/auth.js'),
  import('../src/routes/api.js'),
]);
const { DEMO_ACCOUNTS, DEMO_PASSWORD, seedDemoAccounts, validateDemoSeedTarget } = seedModule;
const { hashPassword, verifyPassword } = passwordModule;
const User = userModule.default;
const Department = departmentModule.default;
const { login } = authControllerModule;
const Session = sessionModule.default;
const { allowRoles } = authModule;
const api = apiModule.default;

function query(value) {
  return { select() { return this; }, then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); } };
}

function demoModels() {
  const users = new Map();
  const departments = new Map();
  const userDocsCreated = [];
  const departmentDocsCreated = [];
  const saveUser = (fields) => {
    const user = { _id: fields._id || `demo-user-${fields.role}`, departmentMemberships: [], ...fields };
    user.save = async () => { users.set(user.email, user); return user; };
    users.set(user.email, user);
    return user;
  };
  const saveDepartment = (fields) => {
    const department = { _id: fields._id || 'demo-department-id', ...fields };
    department.save = async () => { departments.set(department.code, department); return department; };
    departments.set(department.code, department);
    return department;
  };
  const UserModel = {
    findOne: ({ email }) => query(users.get(email) || null),
    async create(fields) { const user = saveUser(fields); userDocsCreated.push(user); return user; },
  };
  const DepartmentModel = {
    findOne: ({ code }) => query(departments.get(code) || null),
    find: () => query([...departments.values()].filter((department) => department.active)),
    async create(fields) { const department = saveDepartment(fields); departmentDocsCreated.push(department); return department; },
  };
  return { users, departments, userDocsCreated, departmentDocsCreated, UserModel, DepartmentModel };
}

test('demo seed creates active role accounts, hashes passwords and grants staff an active department membership idempotently', async () => {
  const models = demoModels();
  const first = await seedDemoAccounts({ UserModel: models.UserModel, DepartmentModel: models.DepartmentModel });
  const second = await seedDemoAccounts({ UserModel: models.UserModel, DepartmentModel: models.DepartmentModel });

  assert.equal(first.createdOrUpdated, 3);
  assert.equal(second.createdOrUpdated, 3);
  assert.equal(models.users.size, 3);
  assert.equal(models.userDocsCreated.length, 3, 'rerun updates marker-owned demo users rather than duplicating them');
  assert.equal(models.departments.size, 1);
  assert.equal(models.departmentDocsCreated.length, 1, 'rerun reuses the demo department');
  assert.equal(first.department.active, true);

  for (const account of DEMO_ACCOUNTS) {
    const user = models.users.get(account.email);
    assert.equal(user.role, account.role);
    assert.equal(user.active, true);
    assert.equal(user.demoAccount, true);
    assert.equal(await verifyPassword(DEMO_PASSWORD, user.passwordHash), true);
    assert.notEqual(user.passwordHash, DEMO_PASSWORD);
  }
  const staff = models.users.get('staff.demo@campusfix.local');
  assert.equal(staff.departmentMemberships.length, 1);
  assert.equal(staff.departmentMemberships[0].active, true);
  assert.equal(String(staff.departmentMemberships[0].addedBy), models.users.get('admin.demo@campusfix.local')._id);
  assert.equal(String(staff.departmentMemberships[0].department), 'demo-department-id');
});

test('demo credentials authenticate through existing login and role middleware', async (t) => {
  const models = demoModels();
  await seedDemoAccounts({ UserModel: models.UserModel, DepartmentModel: models.DepartmentModel });
  t.mock.method(User, 'findOne', ({ email }) => ({
    select: async () => models.users.get(email) || null,
  }));
  t.mock.method(Session, 'create', async (session) => session);

  const loginRoute = api.stack.find((layer) => layer.route?.path === '/auth/login' && layer.route.methods.post);
  assert.ok(loginRoute, 'existing POST /auth/login route remains the authentication path');
  for (const account of DEMO_ACCOUNTS) {
    const res = {
      cookie(_name, value) { this.token = value; },
      json(body) { this.body = body; return this; },
    };
    await login({ body: { email: account.email, password: DEMO_PASSWORD } }, res);
    assert.equal(res.body.data.user.role, account.role);
    assert.ok(res.token, 'existing session cookie is issued');
    assert.equal(JSON.stringify(res.body).includes('passwordHash'), false);
    assert.equal(JSON.stringify(res.body).includes(DEMO_PASSWORD), false);
    const gate = allowRoles(account.role);
    let passed = false;
    gate({ user: { role: account.role } }, {}, (error) => { assert.equal(error, undefined); passed = true; });
    assert.equal(passed, true);
    for (const otherRole of ['student', 'staff', 'admin'].filter((role) => role !== account.role)) {
      gate({ user: { role: otherRole } }, {}, (error) => assert.equal(error.statusCode, 403));
    }
  }
});

test('local development database is the default target; non-local targets require deliberate confirmation and production is always refused', () => {
  assert.equal(validateDemoSeedTarget({ nodeEnv: 'development', mongoUri: 'mongodb://127.0.0.1:27017/campusfix' }).isLocal, true);
  assert.throws(() => validateDemoSeedTarget({ nodeEnv: 'development', mongoUri: 'mongodb+srv://db.example.test/campusfix' }), /Non-local demo databases require/);
  assert.throws(() => validateDemoSeedTarget({ nodeEnv: 'development', mongoUri: 'mongodb+srv://db.example.test/campusfix', args: ['--allow-nonlocal-demo-db', '--confirm-target', 'other.example.test/campusfix'] }), /Non-local demo databases require/);
  assert.equal(validateDemoSeedTarget({ nodeEnv: 'development', mongoUri: 'mongodb+srv://db.example.test/campusfix', args: ['--allow-nonlocal-demo-db', '--confirm-target', 'db.example.test/campusfix'] }).hostname, 'db.example.test');
  assert.throws(() => validateDemoSeedTarget({ nodeEnv: 'production', mongoUri: 'mongodb://127.0.0.1:27017/campusfix', args: ['--allow-nonlocal-demo-db', '--confirm-target', '127.0.0.1/campusfix'] }), /prohibited in production/);
  assert.throws(() => validateDemoSeedTarget({ nodeEnv: 'development', mongoUri: 'mongodb://127.0.0.1:27017/other' }), /restricted to the campusfix database/);
  assert.throws(() => validateDemoSeedTarget({ nodeEnv: 'test', mongoUri: 'mongodb://127.0.0.1:27017/campusfix' }), /only in development mode/);
});

test('a real account occupying a reserved demo email is not overwritten', async () => {
  const models = demoModels();
  const existingAdmin = { _id: 'real-admin-id', email: 'admin.demo@campusfix.local', role: 'admin', active: true, passwordHash: 'unchanged-hash', demoAccount: false };
  models.users.set(existingAdmin.email, existingAdmin);
  await assert.rejects(seedDemoAccounts({ UserModel: models.UserModel, DepartmentModel: models.DepartmentModel }), (error) => error.code === 'DEMO_EMAIL_IN_USE');
  assert.equal(existingAdmin.passwordHash, 'unchanged-hash');
  assert.equal(models.userDocsCreated.length, 0);
  assert.equal(models.departmentDocsCreated.length, 0);
});

test('a real department using the reserved demo code stops before changing demo accounts', async () => {
  const models = demoModels();
  models.departments.set('DEMOOPS', { _id: 'real-department', code: 'DEMOOPS', active: true, demoDepartment: false });
  await assert.rejects(seedDemoAccounts({ UserModel: models.UserModel, DepartmentModel: models.DepartmentModel }), (error) => error.code === 'DEMO_DEPARTMENT_CODE_IN_USE');
  assert.equal(models.userDocsCreated.length, 0);
  assert.equal(models.departments.get('DEMOOPS')._id, 'real-department');
});

test('demo ownership markers remain internal and have safe defaults', () => {
  assert.equal(User.schema.path('demoAccount').options.select, false);
  assert.equal(User.schema.path('demoAccount').defaultValue, false);
  assert.equal(Department.schema.path('demoDepartment').options.select, false);
  assert.equal(Department.schema.path('demoDepartment').defaultValue, false);
  assert.ok(mongoose.models.User);
});
