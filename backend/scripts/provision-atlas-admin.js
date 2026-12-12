import mongoose from 'mongoose';
import process from 'node:process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import User from '../src/models/User.js';
import {
  inspectMongoTarget,
  loadAtlasAdminEnvironment,
  provisionAtlasFirstAdmin,
  validateAtlasAdminProvisioning,
} from '../src/services/atlasAdminProvisioning.js';

function readOption(args, name) {
  const index = args.indexOf(name);
  return index < 0 ? undefined : args[index + 1];
}

export async function provisionAtlasAdmin({ args = process.argv.slice(2), UserModel = User, mongooseClient = mongoose } = {}) {
  const config = loadAtlasAdminEnvironment();
  const targetDiagnostics = inspectMongoTarget(config.mongoUri);
  console.log('MongoDB target diagnostics', {
    parsedHostname: targetDiagnostics.parsedHostname,
    parsedDatabasePathname: targetDiagnostics.parsedDatabasePathname,
    effectiveDatabaseName: targetDiagnostics.effectiveDatabaseName,
  });

  const credentials = validateAtlasAdminProvisioning({
    nodeEnv: config.nodeEnv,
    mongoUri: config.mongoUri,
    name: config.adminName,
    email: config.adminEmail,
    password: config.adminPassword,
    confirmationFlag: args.includes('--confirm-atlas-admin-create'),
    confirmationTarget: readOption(args, '--confirm-target'),
  });

  await mongooseClient.connect(config.mongoUri, { serverSelectionTimeoutMS: 8000 });
  try {
    const result = await provisionAtlasFirstAdmin({ credentials, UserModel });
    console.log('First administrator provisioned in the approved Atlas development database.');
    return result;
  } finally {
    await mongooseClient.disconnect();
  }
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : '';
if (invokedPath && fileURLToPath(import.meta.url) === invokedPath) {
  provisionAtlasAdmin().catch((error) => {
    const safeMessages = new Set([
      'ATLAS_ADMIN_CONFIG_INVALID',
      'ADMIN_EMAIL_IN_USE',
      'ADMIN_ALREADY_EXISTS',
    ]);
    if (safeMessages.has(error.code)) console.error(error.message);
    else console.error('Atlas admin provisioning failed. No credentials or connection details were logged.');
    process.exitCode = 1;
  });
}
