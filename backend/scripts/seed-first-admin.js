import mongoose from 'mongoose';
import process from 'node:process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../src/config/env.js';
import User from '../src/models/User.js';
import { createFirstAdmin, validateAdminBootstrapConfig } from '../src/services/adminBootstrap.js';

export async function seedFirstAdmin() {
  const credentials = validateAdminBootstrapConfig({
    nodeEnv: env.nodeEnv,
    mongoUri: env.mongoUri,
    name: env.adminName,
    email: env.adminEmail,
    password: env.adminPassword,
  });

  await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 5000 });
  try {
    await createFirstAdmin({ ...credentials, UserModel: User });
    console.log('First administrator account created. You can now use Admin Login.');
  } finally {
    await mongoose.disconnect();
  }
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : '';
if (invokedPath && fileURLToPath(import.meta.url) === invokedPath) {
  seedFirstAdmin().catch((error) => {
    if (error.code === 'ADMIN_EMAIL_IN_USE' || error.code === 'ADMIN_ALREADY_EXISTS') {
      console.error(error.message);
    } else {
      console.error('Admin seed failed. Verify the local development MongoDB and bootstrap environment values. No credentials were logged.');
    }
    process.exitCode = 1;
  });
}
