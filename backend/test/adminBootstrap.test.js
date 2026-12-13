import test from 'node:test';
import assert from 'node:assert/strict';
import process from 'node:process';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import User from '../src/models/User.js';
import { createFirstAdmin, validateAdminBootstrapConfig } from '../src/services/adminBootstrap.js';
import { hashPassword, verifyPassword } from '../src/utils/password.js';

const validInput = {
  nodeEnv: 'development',
  mongoUri: 'mongodb://127.0.0.1:27017/campusfix',
  name: 'CampusFix Administrator',
  email: ' ADMIN@EXAMPLE.TEST ',
  password: 'first-admin-password-123',
};

function applyMongooseSelection(user, selection) {
  const selectedPaths = selection.split(/\s+/).filter(Boolean);
  const includedPaths = new Set(selectedPaths.filter((path) => !path.startsWith('+')));
  const result = { ...user };
  for (const path of Object.keys(result)) {
    if (path !== '_id' && !includedPaths.has(path)) delete result[path];
  }
  for (const path of selectedPaths.filter((value) => value.startsWith('+'))) {
    const field = path.slice(1);
    if (user[field] !== undefined) result[field] = user[field];
  }
  return result;
}

test('bootstrap config accepts only local development campusfix MongoDB URIs', () => {
  assert.deepEqual(validateAdminBootstrapConfig(validInput), {
    name: 'CampusFix Administrator',
    email: 'admin@example.test',
    password: 'first-admin-password-123',
  });
  for (const mongoUri of [
    'mongodb+srv://host.example/campusfix',
    'mongodb://example.com/campusfix',
    'mongodb://127.0.0.1:27017/production',
  ]) {
    assert.throws(() => validateAdminBootstrapConfig({ ...validInput, mongoUri }));
  }
  assert.throws(() => validateAdminBootstrapConfig({ ...validInput, nodeEnv: 'production' }));
});

test('first-admin seed assigns admin role and uses the authentication password hash helper', async (t) => {
  let created;
  t.mock.method(User, 'exists', async () => null);
  t.mock.method(User, 'create', async (fields) => {
    created = fields;
    return { _id: 'first-admin-id', role: fields.role };
  });

  const result = await createFirstAdmin({
    name: 'CampusFix Administrator',
    email: 'ADMIN@EXAMPLE.TEST',
    password: 'first-admin-password-123',
    UserModel: User,
  });

  assert.equal(created.role, 'admin');
  assert.equal(created.email, 'admin@example.test');
  assert.notEqual(created.passwordHash, 'first-admin-password-123');
  assert.equal(/^\$2[aby]\$12\$[./A-Za-z0-9]{53}$/.test(created.passwordHash), true);
  assert.equal(bcrypt.getRounds(created.passwordHash), 12);
  assert.equal(await verifyPassword('first-admin-password-123', created.passwordHash), true);
  assert.deepEqual(result, { id: 'first-admin-id', role: 'admin' });
  assert.equal(JSON.stringify(result).includes('passwordHash'), false);
});

test('an existing email is rejected without modifying or promoting its account', async (t) => {
  let createCalled = false;
  t.mock.method(User, 'exists', async (filter) => filter.email ? { _id: 'existing-student' } : null);
  t.mock.method(User, 'create', async () => { createCalled = true; });

  await assert.rejects(
    createFirstAdmin({ name: validInput.name, email: validInput.email, password: validInput.password, UserModel: User }),
    (error) => error.code === 'ADMIN_EMAIL_IN_USE',
  );
  assert.equal(createCalled, false);
});

test('bootstrap refuses to create another admin when one already exists', async (t) => {
  let createCalled = false;
  t.mock.method(User, 'exists', async (filter) => filter.role === 'admin' ? { _id: 'existing-admin' } : null);
  t.mock.method(User, 'create', async () => { createCalled = true; });

  await assert.rejects(
    createFirstAdmin({ name: validInput.name, email: validInput.email, password: validInput.password, UserModel: User }),
    (error) => error.code === 'ADMIN_ALREADY_EXISTS',
  );
  assert.equal(createCalled, false);
});

test('an admin created by bootstrap can log in through the existing authentication controller', async (t) => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'campusfix-admin-bootstrap-login-test-secret';
  process.env.JWT_EXPIRES_IN = '1h';
  process.env.COOKIE_SECURE = 'false';
  const [{ login, me }, { default: Session }, { requireAuth }] = await Promise.all([
    import('../src/controllers/authController.js'),
    import('../src/models/Session.js'),
    import('../src/middleware/auth.js'),
  ]);

  let createdAdmin;
  let queriedEmail;
  t.mock.method(User, 'exists', async () => null);
  t.mock.method(User, 'create', async (fields) => {
    createdAdmin = new User(fields);
    return createdAdmin;
  });
  t.mock.method(User, 'findOne', (query) => {
    queriedEmail = query.email;
    return { select: async (selection) => applyMongooseSelection(createdAdmin.toObject(), selection) };
  });
  t.mock.method(Session, 'create', async (record) => record);
  t.mock.method(User, 'findById', () => ({ select: async () => createdAdmin }));
  t.mock.method(Session, 'findOne', async () => ({ _id: 'admin-session-id' }));

  const bootstrapResult = await createFirstAdmin({
    name: 'CampusFix Administrator',
    email: 'ADMIN@EXAMPLE.TEST',
    password: 'first-admin-password-123',
    UserModel: User,
  });
  const res = {
    cookie(name, value, options) { this.cookieData = { name, value, options }; },
    json(body) { this.body = body; return this; },
  };

  await login({ body: { email: ' ADMIN@EXAMPLE.TEST ', password: 'first-admin-password-123' } }, res);

  assert.equal(queriedEmail, 'admin@example.test');
  assert.equal(String(createdAdmin._id), bootstrapResult.id);
  assert.equal(res.body.data.user.name, 'CampusFix Administrator');
  assert.equal(res.body.data.user.role, 'admin');
  assert.equal(res.body.data.user.email, 'admin@example.test');
  assert.ok(res.cookieData?.value, 'login issues the existing session cookie');
  assert.equal(jwt.decode(res.cookieData.value)?.role, 'admin');
  assert.equal(JSON.stringify(res.body).includes('passwordHash'), false);

  const authReq = { cookies: { campusfix_token: res.cookieData.value } };
  let authError;
  await requireAuth(authReq, {}, (error) => { authError = error; });
  assert.equal(authError, undefined);
  const meRes = { json(body) { this.body = body; return this; } };
  me(authReq, meRes);
  assert.equal(meRes.body.data.user.role, 'admin');
});

test('login uses the same 401 for an unknown email and a password mismatch', async (t) => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'campusfix-admin-bootstrap-login-test-secret';
  const [{ login }, { default: Session }] = await Promise.all([
    import('../src/controllers/authController.js'),
    import('../src/models/Session.js'),
  ]);
  let account = null;
  t.mock.method(User, 'findOne', () => ({ select: async () => account }));
  const sessionCreate = t.mock.method(Session, 'create', async (record) => record);
  const response = {
    cookie() { throw new Error('invalid credentials must not issue a cookie'); },
    json() { throw new Error('invalid credentials must not return a successful response'); },
  };

  await assert.rejects(login({ body: { email: 'admin@example.test', password: 'provided-password' } }, response), {
    statusCode: 401, code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect.',
  });

  account = {
    _id: 'existing-admin-id', name: 'Administrator', email: 'admin@example.test', role: 'admin', active: true,
    preferences: {}, passwordHash: await hashPassword('different-password'),
  };
  await assert.rejects(login({ body: { email: 'admin@example.test', password: 'provided-password' } }, response), {
    statusCode: 401, code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect.',
  });
  assert.equal(sessionCreate.mock.calls.length, 0);
});

test('staff and student login responses retain their selected roles without exposing hashes', async (t) => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'campusfix-admin-bootstrap-login-test-secret';
  process.env.JWT_EXPIRES_IN = '1h';
  process.env.COOKIE_SECURE = 'false';
  const [{ login }, { default: Session }] = await Promise.all([
    import('../src/controllers/authController.js'),
    import('../src/models/Session.js'),
  ]);
  const password = 'role-login-test-password';
  const passwordHash = await (await import('../src/utils/password.js')).hashPassword(password);
  const users = ['staff', 'student'].map((role, index) => ({
    _id: `role-test-user-${index}`,
    name: `${role} user`,
    email: `${role}@example.test`,
    role,
    active: true,
    passwordHash,
    preferences: { notifications: true },
  }));
  let nextUser = 0;
  t.mock.method(User, 'findOne', () => {
    const user = users[nextUser++];
    return { select: async (selection) => applyMongooseSelection(user, selection) };
  });
  t.mock.method(Session, 'create', async (record) => record);

  for (const user of users) {
    const res = {
      cookie(name, value, options) { this.cookieData = { name, value, options }; },
      json(body) { this.body = body; return this; },
    };
    await login({ body: { email: user.email, password } }, res);
    assert.equal(res.body.data.user.role, user.role);
    assert.equal(res.body.data.user.name, user.name);
    assert.equal(JSON.stringify(res.body).includes('passwordHash'), false);
    assert.equal(JSON.stringify(res.body).includes(passwordHash), false);
    assert.ok(res.cookieData?.value, `${user.role} login issues a session`);
  }
});
