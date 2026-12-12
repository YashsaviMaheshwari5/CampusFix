import mongoose from 'mongoose';
import { AppError } from '../utils/AppError.js';

function transactionUnsupported(error) {
  const message = `${error?.message || ''} ${error?.cause?.message || ''}`;
  return error?.code === 20
    || error?.codeName === 'IllegalOperation'
    || /Transaction numbers are only allowed|transactions? (?:are )?not supported|does not support transactions/i.test(message);
}

export async function withEligibilityTransaction(work) {
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(
      () => work(session),
      { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, readPreference: 'primary' },
    );
  } catch (error) {
    if (transactionUnsupported(error)) {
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
