import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';

function transactionUnsupported(error) {
  const message = `${error?.message || ''} ${error?.cause?.message || ''}`;
  return error?.code === 20
    || error?.codeName === 'IllegalOperation'
    || /Transaction numbers are only allowed|transactions? (?:are )?not supported|does not support transactions/i.test(message);
}

let loggedStandaloneFallback = false;

export async function withEligibilityTransaction(work) {
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(
      () => work(session),
      { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, readPreference: 'primary' },
    );
  } catch (error) {
    if (transactionUnsupported(error)) {
      if (env.allowStandaloneMongoFallback) {
        if (!loggedStandaloneFallback) {
          loggedStandaloneFallback = true;
          console.warn('MongoDB transactions are unavailable on this standalone instance; running eligibility write without a transaction because ALLOW_STANDALONE_MONGO_FALLBACK=true in development.');
        }
        return await work(null);
      }
      throw new AppError('This operation requires a MongoDB replica set or sharded cluster with transaction support.', 503, 'TRANSACTIONS_REQUIRED');
    }
    if (error?.hasErrorLabel?.('TransientTransactionError')) {
      throw new AppError('Eligibility changed during the operation. Reload and try again.', 409, 'ELIGIBILITY_CHANGED');
    }
    throw error;
  } finally {
    await session.endSession();
  }
}
