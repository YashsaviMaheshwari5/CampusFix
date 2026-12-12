import mongoose from 'mongoose';
import process from 'node:process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../src/config/env.js';
import Department from '../src/models/Department.js';
import User from '../src/models/User.js';
import { ensureDepartmentIndexes } from '../src/services/departmentIndexes.js';
import { seedDemoAccounts, validateDemoSeedTarget } from '../src/services/demoSeed.js';

export async function runDemoSeed({ args = process.argv.slice(2), config = env } = {}) {
  const target = validateDemoSeedTarget({ nodeEnv: config.nodeEnv, mongoUri: config.mongoUri, args });
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 5000 });
  try {
    await ensureDepartmentIndexes();
    const result = await seedDemoAccounts({ UserModel: User, DepartmentModel: Department });
    console.log(`Demo accounts are ready for ${target.hostname}/${target.databaseName}.`);
    console.log(`Prepared ${result.createdOrUpdated} demo accounts and active department ${result.department.code}.`);
    return result;
  } finally {
    await mongoose.disconnect();
  }
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : '';
if (invokedPath && fileURLToPath(import.meta.url) === invokedPath) {
  runDemoSeed().catch((error) => {
    if (['DEMO_EMAIL_IN_USE', 'DEMO_ROLE_CONFLICT', 'DEMO_DEPARTMENT_CODE_IN_USE'].includes(error.code)) {
      console.error(error.message);
    } else {
      console.error('Demo seed failed. Check that the database is reachable and the configured target is permitted. No credentials were logged.');
    }
    process.exitCode = 1;
  });
}
