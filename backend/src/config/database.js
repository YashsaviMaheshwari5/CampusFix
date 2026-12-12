
// Mongoose MongoDB driver/ODM hai: connectDatabase async network I/O ke zariye configured database se connect karta hai.
// MongoDB Atlas bhi MongoDB hi hai, bas hosted service; MONGODB_URI se local ya Atlas connection select hota hai.
import mongoose from 'mongoose';
import { env } from './env.js';
import { configureMongoDns } from './mongoDns.js';
import { ensureDepartmentIndexes } from '../services/departmentIndexes.js';
import { ensureNotificationIndexes } from '../services/notificationIndexes.js';

export async function connectDatabase() {
  // Optional process-local c-ares resolver override for SRV/TXT lookups.
  // Default behavior is unchanged unless MONGODB_DNS_SERVERS is configured.
  configureMongoDns({ value: env.mongoDnsServers });

  if (!env.mongoUri) {
    throw new Error(
      'MONGODB_URI is not configured. Copy backend/.env.example to backend/.env and set a database URL.'
    );
  }

  await mongoose.connect(env.mongoUri, {
    serverSelectionTimeoutMS: 8000,
  });

  console.log('MongoDB connected', {
    host: mongoose.connection.host,
    database: mongoose.connection.name,
  });

  try {
    await ensureDepartmentIndexes();
    await ensureNotificationIndexes();
  } catch (error) {
    // Keep API/database use fail-closed if startup constraints cannot be established.
    await mongoose.disconnect().catch(() => {});
    throw error;
  }
}
