import test from 'node:test';
import assert from 'node:assert/strict';
import process from 'node:process';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
const { withEligibilityTransaction } = await import('../src/services/eligibilityTransaction.js');

test('eligibility work receives a MongoDB session and ends it after commit', async (t) => {
  const session = {
    async withTransaction(callback, options) {
      assert.deepEqual(options, {
        readConcern: { level: 'snapshot' },
        writeConcern: { w: 'majority' },
        readPreference: 'primary',
      });
      return callback(this);
    },
    async endSession() { this.ended = true; },
  };
  t.mock.method(mongoose, 'startSession', async () => session);

  const result = await withEligibilityTransaction(async (receivedSession) => {
    assert.equal(receivedSession, session);
    return 'committed';
  });
  assert.equal(result, 'committed');
  assert.equal(session.ended, true);
});

test('unsupported MongoDB transactions fail closed without sequential fallback', async (t) => {
  let workRan = false;
  t.mock.method(mongoose, 'startSession', async () => ({
    async withTransaction() {
      const error = new Error('Transaction numbers are only allowed on a replica set member or mongos');
      error.code = 20;
      error.codeName = 'IllegalOperation';
      throw error;
    },
    async endSession() {},
  }));

  await assert.rejects(withEligibilityTransaction(async () => { workRan = true; }), (error) => (
    error.statusCode === 503 && error.code === 'TRANSACTIONS_REQUIRED'
  ));
  assert.equal(workRan, false);
});
