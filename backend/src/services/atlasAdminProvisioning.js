import { readFileSync } from 'node:fs';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import User from '../models/User.js';
import { createFirstAdmin } from './adminBootstrap.js';

export const ATLAS_ADMIN_HOST = 'cluster0.glsw1no.mongodb.net';
export const ATLAS_ADMIN_DATABASE = 'campusfix';
export const ATLAS_ADMIN_CONFIRMATION = `${ATLAS_ADMIN_HOST}/${ATLAS_ADMIN_DATABASE}`;

const emailPattern = /^\S+@\S+\.\S+$/;
const defaultBackendEnvPath = fileURLToPath(new URL('../../.env', import.meta.url));

function configError(message, code = 'ATLAS_ADMIN_CONFIG_INVALID') {
  const error = new Error(message);
  error.code = code;
  return error;
}

export function resolveAtlasAdminEnvironment({ backendEnvironment = {}, processEnvironment = {} } = {}) {
  // Provisioning credentials come from one explicit file as a set. Ignore
  // ambient ADMIN_* values so stale shells cannot mix identities/passwords.
  return {
    nodeEnv: processEnvironment.NODE_ENV ?? backendEnvironment.NODE_ENV ?? 'development',
    // Pin the target to backend/.env. An inherited shell MONGODB_URI must not
    // redirect this explicit one-time operation to localhost or another DB.
    mongoUri: backendEnvironment.MONGODB_URI || '',
    adminName: backendEnvironment.ADMIN_NAME ?? '',
    adminEmail: backendEnvironment.ADMIN_EMAIL ?? '',
    adminPassword: backendEnvironment.ADMIN_PASSWORD ?? '',
  };
}

export function loadAtlasAdminEnvironment({ envFilePath = defaultBackendEnvPath, processEnvironment = process.env } = {}) {
  let backendEnvironment = {};
  try {
    backendEnvironment = dotenv.parse(readFileSync(envFilePath, 'utf8'));
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      throw configError('Could not read the backend environment file.');
    }
  }
  return resolveAtlasAdminEnvironment({ backendEnvironment, processEnvironment });
}

// Parse with the same MongoDB driver used by mongoose.connect. This respects
// both a URI pathname and a driver dbName option without opening a connection.
export function inspectMongoTarget(mongoUri) {
  const result = {
    parsedHostname: null,
    parsedDatabasePathname: null,
    effectiveDatabaseName: null,
    expectedHost: false,
    expectedDatabase: false,
  };
  if (typeof mongoUri !== 'string' || !mongoUri) return result;

  let client;
  try {
    const parsed = new URL(mongoUri);
    client = new mongoose.mongo.MongoClient(mongoUri);
    const driverHosts = client.options.srvHost
      ? [client.options.srvHost]
      : (client.options.hosts || []).map((address) => address.host);
    result.parsedHostname = parsed.hostname;
    result.parsedDatabasePathname = parsed.pathname;
    result.effectiveDatabaseName = client.options.dbName || null;
    result.expectedHost = driverHosts.length === 1
      && driverHosts[0].toLowerCase() === ATLAS_ADMIN_HOST;
    result.expectedDatabase = result.effectiveDatabaseName === ATLAS_ADMIN_DATABASE;
  } catch {
    // Diagnostics intentionally omit parser errors because they can include URI data.
  }
  return result;
}

export function validateAtlasAdminProvisioning({
  nodeEnv,
  mongoUri,
  name,
  email,
  password,
  confirmationFlag,
  confirmationTarget,
}) {
  if (confirmationFlag !== true) {
    throw configError('Provisioning requires --confirm-atlas-admin-create.');
  }
  if (confirmationTarget !== ATLAS_ADMIN_CONFIRMATION) {
    throw configError(`Type the exact target ${ATLAS_ADMIN_CONFIRMATION} using --confirm-target.`);
  }
  if (nodeEnv !== 'development') {
    throw configError('Atlas admin provisioning is permitted only in development mode.');
  }
  if (typeof mongoUri !== 'string' || !mongoUri) {
    throw configError('MONGODB_URI is required.');
  }

  const target = inspectMongoTarget(mongoUri);
  let protocol;
  try { protocol = new URL(mongoUri).protocol; } catch {
    throw configError('MONGODB_URI must be a valid MongoDB connection string.');
  }
  if (!['mongodb+srv:', 'mongodb:'].includes(protocol)
    || !target.expectedHost
    || !target.expectedDatabase) {
    throw configError(`MONGODB_URI must target ${ATLAS_ADMIN_CONFIRMATION}.`);
  }
  if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 100) {
    throw configError('ADMIN_NAME must contain 2–100 characters.');
  }
  if (typeof email !== 'string' || !emailPattern.test(email.trim())) {
    throw configError('ADMIN_EMAIL must be a valid email address.');
  }
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    throw configError('ADMIN_PASSWORD must contain 8–128 characters.');
  }

  return {
    name: name.trim(),
    email: email.trim().toLowerCase(),
    password,
  };
}

export async function provisionAtlasFirstAdmin({ credentials, UserModel = User }) {
  return createFirstAdmin({ ...credentials, UserModel });
}
