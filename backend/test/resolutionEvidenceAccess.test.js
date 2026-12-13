import test from 'node:test';
import assert from 'node:assert/strict';
import process from 'node:process';
import mongoose from 'mongoose';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const uploadDirectory = await mkdtemp(path.join(os.tmpdir(), 'campusfix-resolution-access-'));
process.env.CAMPUSFIX_UPLOAD_DIR = uploadDirectory;
const [{ default: Complaint }, { default: User }, { default: Department }, resolutions, complaintController] = await Promise.all([
  import('../src/models/Complaint.js'),
  import('../src/models/User.js'),
  import('../src/models/Department.js'),
  import('../src/controllers/complaintResolutionController.js'),
  import('../src/controllers/complaintController.js'),
]);

const complaintId = '507f191e810c19729de860a1';
const ownerId = '507f191e810c19729de860a2';
const staffId = '507f191e810c19729de860a3';
const adminId = '507f191e810c19729de860a4';
const departmentId = '507f191e810c19729de860a5';
const resolutionId = '507f191e810c19729de860a6';
const evidenceId = '507f191e810c19729de860a7';
const storedFilename = '11223344-5566-4788-99aa-bbccddeeff00.png';

function query(value) {
  return {
    select() { return this; },
    populate() { return this; },
    session() { return this; },
    lean() { return Promise.resolve(value); },
    then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); },
  };
}

function item(overrides = {}) {
  return {
    _id: complaintId,
    submittedBy: ownerId,
    category: 'Maintenance',
    status: 'Closed',
    attachments: [],
    resolutionHistory: [{
      _id: resolutionId,
      summary: 'Repair summary.',
      decision: 'confirmed',
      evidence: [{ _id: evidenceId, filename: storedFilename, originalName: 'repair.png', mimeType: 'image/png', size: 12, uploadedAt: new Date() }],
    }],
    interventionHistory: [{ _id: 'intervention-id', action: 'reopen', reason: 'Inspection follow-up.', actor: adminId }],
    toObject() {
      return {
        _id: this._id,
        submittedBy: this.submittedBy,
        category: this.category,
        status: this.status,
        attachments: this.attachments,
        assignmentHistory: [{ assignedBy: adminId }],
        resolutionHistory: this.resolutionHistory,
        interventionHistory: this.interventionHistory,
      };
    },
    ...overrides,
  };
}

function response() {
  return {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    type(value) { this.mimeType = value; return this; },
    sendFile(filePath, callback) { this.filePath = filePath; callback?.(null); return this; },
    end() { this.ended = true; },
  };
}

test.after(async () => rm(uploadDirectory, { recursive: true, force: true }));

test('owner, active scoped staff, and admin can retrieve resolution evidence without receiving its path', async (t) => {
  await writeFile(path.join(uploadDirectory, storedFilename), 'image-data');
  const complaint = item();
  t.mock.method(Complaint, 'findById', () => query(complaint));
  const params = { id: complaintId, resolutionId, evidenceId };

  const ownerResponse = response();
  await resolutions.getResolutionEvidence({ user: { _id: ownerId, role: 'student' }, params }, ownerResponse, (error) => { throw error; });
  assert.equal(ownerResponse.filePath, path.join(uploadDirectory, storedFilename));
  assert.equal(ownerResponse.mimeType, 'image/png');

  const adminResponse = response();
  await resolutions.getResolutionEvidence({ user: { _id: adminId, role: 'admin' }, params }, adminResponse, (error) => { throw error; });
  assert.equal(adminResponse.filePath, path.join(uploadDirectory, storedFilename));

  t.mock.method(User, 'findOne', () => query({ active: true, departmentMemberships: [{ department: departmentId, active: true }] }));
  t.mock.method(Department, 'find', () => query([{ categoryCodes: ['Maintenance'] }]));
  const staffResponse = response();
  await resolutions.getResolutionEvidence({ user: { _id: staffId, role: 'staff' }, params }, staffResponse, (error) => { throw error; });
  assert.equal(staffResponse.filePath, path.join(uploadDirectory, storedFilename));
  assert.equal(await readFile(staffResponse.filePath, 'utf8'), 'image-data');
});

test('unrelated student and out-of-scope staff cannot retrieve resolution evidence', async (t) => {
  const complaint = item();
  t.mock.method(Complaint, 'findById', () => query(complaint));
  const params = { id: complaintId, resolutionId, evidenceId };
  let sent = false;
  const sink = response();
  sink.sendFile = () => { sent = true; };

  await assert.rejects(
    resolutions.getResolutionEvidence({ user: { _id: adminId, role: 'student' }, params }, sink, () => {}),
    (error) => error.statusCode === 403,
  );
  t.mock.method(User, 'findOne', () => query({ active: true, departmentMemberships: [{ department: departmentId, active: true }] }));
  t.mock.method(Department, 'find', () => query([{ categoryCodes: ['Electricity'] }]));
  await assert.rejects(
    resolutions.getResolutionEvidence({ user: { _id: staffId, role: 'staff' }, params }, sink, () => {}),
    (error) => error.statusCode === 404,
  );
  assert.equal(sent, false);
});

test('complaint detail hides storage keys and intervention history from students', async (t) => {
  const complaint = item();
  t.mock.method(Complaint, 'findById', () => query(complaint));
  const res = response();
  await complaintController.getOne({ user: { _id: ownerId, role: 'student' }, params: { id: complaintId } }, res);
  const serialized = res.body.data.complaint;
  assert.equal(Object.hasOwn(serialized, 'assignmentHistory'), false);
  assert.equal(Object.hasOwn(serialized, 'interventionHistory'), false);
  assert.equal(Object.hasOwn(serialized.resolutionHistory[0].evidence[0], 'filename'), false);
  assert.equal(serialized.resolutionHistory[0].evidence[0].originalName, 'repair.png');
  assert.equal(serialized.resolutionHistory[0].evidence[0]._id, evidenceId);

  const adminResponse = response();
  await complaintController.getOne({ user: { _id: adminId, role: 'admin' }, params: { id: complaintId } }, adminResponse);
  const adminView = adminResponse.body.data.complaint;
  assert.equal(adminView.interventionHistory[0].reason, 'Inspection follow-up.');
  assert.equal(Object.hasOwn(adminView.resolutionHistory[0].evidence[0], 'filename'), false);
});

test('complaint deletion removes resolution evidence and existing complaint attachments safely', async (t) => {
  const attachmentName = '00112233-4455-4677-8899-aabbccddeeff.jpg';
  await Promise.all([storedFilename, attachmentName].map((name) => writeFile(path.join(uploadDirectory, name), 'stored')));
  const complaint = item({
    attachments: [{ filename: attachmentName }],
    async deleteOne() { this.deleted = true; },
  });
  t.mock.method(Complaint, 'findById', () => query(complaint));
  const res = response();
  await complaintController.remove({ user: { _id: adminId, role: 'admin' }, params: { id: complaintId } }, res);
  assert.equal(complaint.deleted, true);
  assert.equal(res.statusCode, 204);
  await assert.rejects(readFile(path.join(uploadDirectory, storedFilename)));
  await assert.rejects(readFile(path.join(uploadDirectory, attachmentName)));
});

test('failed resolution database write cleans up uploaded evidence files', async (t) => {
  const filename = '99887766-5544-4332-8899-aabbccddeeff.png';
  const filePath = path.join(uploadDirectory, filename);
  await writeFile(filePath, 'pending-upload');
  const current = item({ status: 'In Progress', assignedTo: staffId });
  t.mock.method(mongoose, 'startSession', async () => ({
    async withTransaction(callback) { return callback({ transaction: true }); },
    async endSession() {},
  }));
  t.mock.method(Complaint, 'findById', () => query(current));
  t.mock.method(Department, 'findOne', () => query({ _id: departmentId }));
  t.mock.method(Department, 'findOneAndUpdate', () => query({ _id: departmentId }));
  t.mock.method(User, 'findOneAndUpdate', () => query({ _id: staffId }));
  t.mock.method(Complaint, 'findOneAndUpdate', () => query(null));

  await assert.rejects(
    resolutions.submitResolution({
      user: { _id: staffId, role: 'staff' },
      params: { id: complaintId },
      body: { summary: 'Repair completed.' },
      files: [{ path: filePath, filename, originalname: 'repair.png', mimetype: 'image/png', size: 12 }],
    }, response()),
    (error) => error.statusCode === 409 && error.code === 'STALE_RESOLUTION',
  );
  await assert.rejects(readFile(filePath));
});
