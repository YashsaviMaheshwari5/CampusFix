import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import User from '../src/models/User.js';
import {
  ATLAS_ADMIN_CONFIRMATION,
  inspectMongoTarget,
  loadAtlasAdminEnvironment,
  provisionAtlasFirstAdmin,
  resolveAtlasAdminEnvironment,
  validateAtlasAdminProvisioning,
} from '../src/services/atlasAdminProvisioning.js';
import { verifyPassword } from '../src/utils/password.js';

const validInput = {
  nodeEnv: 'development',
  mongoUri: 'mongodb+srv://user:secret@cluster0.glsw1no.mongodb.net/campusfix?retryWrites=true&w=majority',
  name: 'CampusFix Administrator',
  email: ' SUNIL@GMAIL.COM ',
  password: 'a-test-provisioning-password',
  confirmationFlag: true,
  confirmationTarget: ATLAS_ADMIN_CONFIRMATION,
};

test('Atlas provisioning loads target and all admin credentials from backend/.env without process overrides', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'campusfix-atlas-env-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const envPath = path.join(directory, '.env');
  await writeFile(envPath, [
    'NODE_ENV=development',
    'MONGODB_URI=mongodb+srv://atlas-user:atlas-secret@cluster0.glsw1no.mongodb.net/campusfix?retryWrites=true',
    'ADMIN_NAME=File Administrator',
    'ADMIN_EMAIL=file-admin@example.test',
    'ADMIN_PASSWORD=file-password-123',
  ].join('\n'));

  const processEnvironment = {
    MONGODB_URI: 'mongodb://127.0.0.1:27017/campusfix',
    ADMIN_NAME: 'Stale Process Name',
    ADMIN_EMAIL: 'stale@example.test',
    ADMIN_PASSWORD: 'process-password-123',
  };
  const config = loadAtlasAdminEnvironment({ envFilePath: envPath, processEnvironment });
  const parsed = inspectMongoTarget(config.mongoUri);

  assert.equal(parsed.parsedHostname, 'cluster0.glsw1no.mongodb.net');
  assert.equal(parsed.effectiveDatabaseName, 'campusfix');
  assert.equal(config.adminName, 'File Administrator');
  assert.equal(config.adminEmail, 'file-admin@example.test');
  assert.equal(config.adminName, 'File Administrator');
  assert.equal(config.adminEmail, 'file-admin@example.test');
  assert.equal(config.adminPassword, 'file-password-123');
  assert.equal(processEnvironment.MONGODB_URI, 'mongodb://127.0.0.1:27017/campusfix');
});

test('Atlas provisioning does not fall back to inherited MongoDB URI when backend/.env is missing', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'campusfix-atlas-env-missing-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const config = loadAtlasAdminEnvironment({
    envFilePath: path.join(directory, '.env'),
    processEnvironment: { MONGODB_URI: 'mongodb://127.0.0.1:27017/campusfix' },
  });
  assert.equal(config.mongoUri, '');
});

test('missing backend admin credentials remain missing even when process credentials exist', () => {
  const config = resolveAtlasAdminEnvironment({
    backendEnvironment: { MONGODB_URI: validInput.mongoUri },
    processEnvironment: {
      ADMIN_NAME: 'Stale Process Name',
      ADMIN_EMAIL: 'stale@example.test',
      ADMIN_PASSWORD: 'stale-process-password',
    },
  });
  assert.equal(config.adminName, '');
  assert.equal(config.adminEmail, '');
  assert.equal(config.adminPassword, '');
  assert.throws(() => validateAtlasAdminProvisioning({
    ...validInput,
    name: config.adminName,
    email: config.adminEmail,
    password: config.adminPassword,
  }), /ADMIN_NAME must contain 2–100 characters/);
});

test('valid backend admin credentials are trimmed and normalized by existing validation', () => {
  const config = resolveAtlasAdminEnvironment({
    backendEnvironment: {
      MONGODB_URI: validInput.mongoUri,
      ADMIN_NAME: '  CampusFix Administrator  ',
      ADMIN_EMAIL: '  SUNIL@GMAIL.COM  ',
      ADMIN_PASSWORD: 'exact-password-value',
    },
    processEnvironment: {},
  });
  const credentials = validateAtlasAdminProvisioning({
    ...validInput,
    name: config.adminName,
    email: config.adminEmail,
    password: config.adminPassword,
  });
  assert.deepEqual(credentials, {
    name: 'CampusFix Administrator',
    email: 'sunil@gmail.com',
    password: 'exact-password-value',
  });
});

test('Atlas provisioning accepts only the explicitly confirmed expected target', () => {
  const credentials = validateAtlasAdminProvisioning(validInput);
  assert.deepEqual(credentials, {
    name: 'CampusFix Administrator',
    email: 'sunil@gmail.com',
    password: validInput.password,
  });

  for (const mongoUri of [
    'mongodb://127.0.0.1:27017/campusfix',
    'mongodb+srv://other.example/campusfix',
    'mongodb+srv://cluster0.glsw1no.mongodb.net/other',
    'mongodb+srv://cluster0.glsw1no.mongodb.net/campusfix/extra',
    'mongodb+srv://cluster0.glsw1no.mongodb.net/?dbName=other',
  ]) {
    assert.throws(() => validateAtlasAdminProvisioning({ ...validInput, mongoUri }));
  }
  assert.throws(() => validateAtlasAdminProvisioning({ ...validInput, confirmationFlag: false }));
  assert.throws(() => validateAtlasAdminProvisioning({ ...validInput, confirmationTarget: 'campusfix' }));
});

test('Atlas target parsing matches the MongoDB driver effective dbName for project URI forms', () => {
  const pathnameUri = 'mongodb+srv://user:secret@cluster0.glsw1no.mongodb.net/campusfix?retryWrites=true';
  const optionUri = 'mongodb+srv://user:secret@cluster0.glsw1no.mongodb.net/?dbName=campusfix&retryWrites=true';

  assert.deepEqual(
    (({ parsedHostname, parsedDatabasePathname, effectiveDatabaseName }) => ({ parsedHostname, parsedDatabasePathname, effectiveDatabaseName }))(inspectMongoTarget(pathnameUri)),
    { parsedHostname: 'cluster0.glsw1no.mongodb.net', parsedDatabasePathname: '/campusfix', effectiveDatabaseName: 'campusfix' },
  );
  assert.deepEqual(
    (({ parsedHostname, parsedDatabasePathname, effectiveDatabaseName }) => ({ parsedHostname, parsedDatabasePathname, effectiveDatabaseName }))(inspectMongoTarget(optionUri)),
    { parsedHostname: 'cluster0.glsw1no.mongodb.net', parsedDatabasePathname: '/', effectiveDatabaseName: 'campusfix' },
  );
  assert.deepEqual(validateAtlasAdminProvisioning({ ...validInput, mongoUri: optionUri }), {
    name: 'CampusFix Administrator', email: 'sunil@gmail.com', password: validInput.password,
  });
});

test('Atlas provisioning refuses missing environment values before any database operation', () => {
  for (const field of ['mongoUri', 'name', 'email', 'password']) {
    assert.throws(() => validateAtlasAdminProvisioning({ ...validInput, [field]: '' }));
  }
  assert.throws(() => validateAtlasAdminProvisioning({ ...validInput, nodeEnv: 'production' }));
});

test('Atlas provisioning refuses an existing target email without creating or promoting it', async (t) => {
  let createCalled = false;
  t.mock.method(User, 'exists', async (query) => query.email ? { _id: 'existing-user' } : null);
  t.mock.method(User, 'create', async () => { createCalled = true; });

  await assert.rejects(
    provisionAtlasFirstAdmin({ credentials: validateAtlasAdminProvisioning(validInput), UserModel: User }),
    (error) => error.code === 'ADMIN_EMAIL_IN_USE',
  );
  assert.equal(createCalled, false);
});

test('Atlas provisioning refuses to create a second admin', async (t) => {
  let createCalled = false;
  t.mock.method(User, 'exists', async (query) => query.role === 'admin' ? { _id: 'existing-admin' } : null);
  t.mock.method(User, 'create', async () => { createCalled = true; });

  await assert.rejects(
    provisionAtlasFirstAdmin({ credentials: validateAtlasAdminProvisioning(validInput), UserModel: User }),
    (error) => error.code === 'ADMIN_ALREADY_EXISTS',
  );
  assert.equal(createCalled, false);
});

test('Atlas provisioning hashes with the authentication helper and creates an admin using the User schema', async (t) => {
  let created;
  t.mock.method(User, 'exists', async () => null);
  t.mock.method(User, 'create', async (fields) => {
    created = fields;
    return { _id: 'atlas-admin-id', role: fields.role };
  });

  const result = await provisionAtlasFirstAdmin({
    credentials: validateAtlasAdminProvisioning(validInput),
    UserModel: User,
  });

  assert.equal(created.name, 'CampusFix Administrator');
  assert.equal(created.email, 'sunil@gmail.com');
  assert.equal(created.role, 'admin');
  assert.match(created.passwordHash, /^\$2[aby]\$12\$/);
  assert.equal(await verifyPassword(validInput.password, created.passwordHash), true);
  assert.deepEqual(result, { id: 'atlas-admin-id', role: 'admin' });
});
