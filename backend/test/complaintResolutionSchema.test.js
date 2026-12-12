import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import Complaint from '../src/models/Complaint.js';

function fields(resolutionHistory = []) {
  const owner = new mongoose.Types.ObjectId();
  return {
    title: 'Broken classroom air conditioner',
    description: 'The air conditioner is not cooling the room.',
    category: 'Maintenance',
    location: 'Block B, Room 204',
    priority: 'Medium',
    submittedBy: owner,
    resolutionHistory: resolutionHistory.map((cycle) => ({ submittedBy: owner, ...cycle })),
    owner,
  };
}

test('resolution cycle schema supplies a cycle ID, pending decision, timestamps and empty evidence', async () => {
  const values = fields([{ summary: 'Replaced the damaged wall control.' }]);
  const complaint = new Complaint(values);
  await complaint.validate();

  const [cycle] = complaint.resolutionHistory;
  assert.ok(cycle._id instanceof mongoose.Types.ObjectId, 'embedded _id is the unique resolution cycle ID');
  assert.equal(cycle.summary, 'Replaced the damaged wall control.');
  assert.equal(String(cycle.submittedBy), String(values.owner));
  assert.ok(cycle.submittedAt instanceof Date);
  assert.deepEqual(cycle.evidence, []);
  assert.equal(cycle.decision, 'pending');
  assert.equal(cycle.respondedBy, null);
  assert.equal(cycle.respondedAt, null);
  assert.equal(cycle.reworkNote, '');
});

test('resolution summary is required and response attribution must match a decided cycle', async () => {
  const owner = new mongoose.Types.ObjectId();
  const noSummary = new Complaint(fields([{ submittedBy: owner }]));
  await assert.rejects(noSummary.validate(), (error) => Boolean(error.errors['resolutionHistory.0.summary']));

  const missingResponseAttribution = new Complaint(fields([{
    summary: 'The broken fixture was repaired.', decision: 'confirmed',
  }]));
  await assert.rejects(missingResponseAttribution.validate(), (error) => Boolean(error.errors['resolutionHistory.0.decision']));

  const pendingWithResponse = new Complaint(fields([{
    summary: 'The broken fixture was repaired.', respondedBy: owner, respondedAt: new Date(),
  }]));
  await assert.rejects(pendingWithResponse.validate(), (error) => Boolean(error.errors['resolutionHistory.0.decision']));
});

test('resolution evidence metadata is validated without storing file contents', async () => {
  const values = fields([{
    summary: 'The repaired fixture is working.',
    evidence: [{ filename: 'proof-image.png', originalName: 'repair.png', mimeType: 'image/png', size: 2048 }],
  }]);
  const complaint = new Complaint(values);
  await complaint.validate();
  const [evidence] = complaint.resolutionHistory[0].evidence;
  assert.ok(evidence._id instanceof mongoose.Types.ObjectId);
  assert.equal(evidence.filename, 'proof-image.png');
  assert.equal(evidence.originalName, 'repair.png');
  assert.equal(evidence.mimeType, 'image/png');
  assert.equal(evidence.size, 2048);
  assert.ok(evidence.uploadedAt instanceof Date);

  const invalidEvidence = new Complaint(fields([{
    summary: 'The repaired fixture is working.', evidence: [{ size: -1 }],
  }]));
  await assert.rejects(invalidEvidence.validate());
});

test('admin intervention history validates action, reason, actor, statuses, and timestamp', async () => {
  const actor = new mongoose.Types.ObjectId();
  const complaint = new Complaint({ ...fields(), status: 'Reopened', interventionHistory: [{
    action: 'reopen', reason: 'An inspection found incomplete work.', actor,
    previousStatus: 'Closed', resultingStatus: 'Reopened',
  }] });
  await complaint.validate();
  const [intervention] = complaint.interventionHistory;
  assert.ok(intervention._id instanceof mongoose.Types.ObjectId);
  assert.ok(intervention.at instanceof Date);
  assert.equal(String(intervention.actor), String(actor));

  const invalidAction = new Complaint({ ...fields(), interventionHistory: [{
    action: 'close', reason: 'Not supported.', actor, previousStatus: 'Resolved', resultingStatus: 'Closed',
  }] });
  await assert.rejects(invalidAction.validate());
});

test('multiple resolution cycles retain separate IDs and prior history', async () => {
  const owner = new mongoose.Types.ObjectId();
  const staff = new mongoose.Types.ObjectId();
  const firstCycle = {
    summary: 'Reset the network access point.', submittedBy: staff,
    decision: 'rework_requested', respondedBy: owner, respondedAt: new Date(), reworkNote: 'The room still has no connection.',
  };
  const secondCycle = { summary: 'Replaced the network access point.', submittedBy: staff };
  const complaint = new Complaint(fields([firstCycle, secondCycle]));
  await complaint.validate();

  assert.equal(complaint.resolutionHistory.length, 2);
  assert.notEqual(String(complaint.resolutionHistory[0]._id), String(complaint.resolutionHistory[1]._id));
  assert.equal(complaint.resolutionHistory[0].decision, 'rework_requested');
  assert.equal(complaint.resolutionHistory[0].reworkNote, firstCycle.reworkNote);
  assert.equal(complaint.resolutionHistory[1].decision, 'pending');
  assert.equal(complaint.resolutionHistory[0].summary, firstCycle.summary);
});

test('the schema supports all lifecycle states while preserving assignment and status history fields', async () => {
  const complaint = new Complaint(fields());
  for (const status of ['Closed', 'Reopened']) {
    complaint.status = status;
    await complaint.validate();
  }
  assert.ok(Complaint.schema.path('assignmentHistory'));
  assert.ok(Complaint.schema.path('resolutionHistory'));
  assert.ok(Complaint.schema.path('statusHistory'));
});
