import test from 'node:test';
import assert from 'node:assert/strict';
import { File } from 'node:buffer';
import { ApiError, apiDownload } from '../src/services/api.js';
import { complaintService } from '../src/services/complaintService.js';
import { getAllowedStatusTransitions } from '../src/utils/complaintStatus.js';
import {
  canAdminIntervene,
  canRespondToResolution,
  canStartResolutionRequest,
  canSubmitResolution,
  complaintStatusLabel,
  latestPendingResolution,
  resolutionApiError,
  validateEvidenceFiles,
  validateInterventionReason,
  validateResolutionSummary,
  validateReworkNote,
} from '../src/utils/resolutionWorkflow.js';

const owner = { id: 'student-1', role: 'student' };
const assigned = { id: 'staff-1', role: 'staff' };
const complaint = {
  _id: 'complaint-1',
  submittedBy: 'student-1',
  assignedTo: 'staff-1',
  status: 'Resolved',
  resolutionHistory: [
    { _id: 'cycle-old', decision: 'rework_requested', reworkNote: 'The issue remains.' },
    { _id: 'cycle-current', decision: 'pending', summary: 'Repaired and tested.' },
  ],
};

test('student response controls require complaint ownership and a pending resolution', () => {
  assert.equal(latestPendingResolution(complaint)._id, 'cycle-current');
  assert.equal(canRespondToResolution(complaint, owner), true);
  assert.equal(canRespondToResolution(complaint, { id: 'student-2', role: 'student' }), false);
  assert.equal(canRespondToResolution(complaint, assigned), false);
  assert.equal(canRespondToResolution({ ...complaint, status: 'Closed' }, owner), false);
  assert.equal(canRespondToResolution({ ...complaint, resolutionHistory: [] }, owner), false);
});

test('staff resolution controls require the current assignee and In Progress status', () => {
  assert.equal(canSubmitResolution({ ...complaint, status: 'In Progress' }, assigned), true);
  assert.equal(canSubmitResolution({ ...complaint, status: 'In Progress' }, { id: 'staff-2', role: 'staff' }), false);
  assert.equal(canSubmitResolution({ ...complaint, status: 'In Progress', assignedTo: null }, assigned), false);
  assert.equal(canSubmitResolution(complaint, { id: 'admin-1', role: 'admin' }), false);
  assert.deepEqual(getAllowedStatusTransitions('Reopened', 'staff'), ['In Progress'], 'eligible assigned staff retain the existing resume action');
});

test('admin intervention controls are limited to Closed/Rejected and admin-only', () => {
  const admin = { id: 'admin-1', role: 'admin' };
  assert.equal(canAdminIntervene({ status: 'Closed' }, admin), true);
  assert.equal(canAdminIntervene({ status: 'Rejected' }, admin), true);
  assert.equal(canAdminIntervene({ status: 'Resolved' }, admin), false);
  assert.equal(canAdminIntervene({ status: 'Closed' }, assigned), false);
  assert.equal(validateInterventionReason('   '), 'Enter a meaningful reason (at least 3 characters).');
  assert.equal(validateInterventionReason('Inspection confirmed more work is needed.'), '');
  assert.match(validateInterventionReason('x'.repeat(1001)), /1000 characters/);
});

test('resolution summaries, rework notes, and duplicate-request state are validated', () => {
  assert.match(validateResolutionSummary('   '), /summary/i);
  assert.equal(validateResolutionSummary('  Replaced the faulty valve.  '), '');
  assert.match(validateResolutionSummary('x'.repeat(3001)), /3000 characters/);
  assert.match(validateReworkNote('  '), /at least 3/);
  assert.equal(validateReworkNote('  The leak remains.  '), '');
  assert.equal(canStartResolutionRequest(false), true);
  assert.equal(canStartResolutionRequest(true), false, 'a second request is blocked while the first is pending');
});

test('evidence selection enforces image MIME/extension, count, and size rules', () => {
  const valid = { name: 'repair.png', type: 'image/png', size: 1024 };
  assert.equal(validateEvidenceFiles([valid]), '');
  assert.match(validateEvidenceFiles([{ ...valid, name: 'repair.jpg' }]), /matching JPEG/);
  assert.match(validateEvidenceFiles([{ ...valid, size: 5 * 1024 * 1024 + 1 }]), /5 MiB/);
  assert.match(validateEvidenceFiles(Array.from({ length: 4 }, (_, index) => ({ ...valid, name: `repair-${index}.png` }))), /no more than 3/);
});

test('Resolved status announces student confirmation only while a resolution is pending', () => {
  assert.equal(complaintStatusLabel('Resolved', complaint), 'Resolved (Awaiting Student Confirmation)');
  assert.equal(complaintStatusLabel('Resolved', { ...complaint, status: 'Closed' }), 'Resolved');
  assert.equal(complaintStatusLabel('Reopened', complaint), 'Reopened');
});

test('resolution submissions use multipart evidence and existing response/intervention APIs use allowlisted JSON', async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    return new Response(JSON.stringify({ success: true, data: { complaint: { _id: 'complaint-1' } } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const image = new File(['png'], 'repair.png', { type: 'image/png' });
  await complaintService.submitResolution('complaint-1', { summary: 'Repair completed.', evidence: [image] });
  await complaintService.respondToResolution('complaint-1', { resolutionId: 'resolution-1', decision: 'request_rework', reworkNote: 'Still leaking.' });
  await complaintService.intervene('complaint-1', { action: 'reopen', reason: 'Inspection requires follow-up.' });

  assert.ok(requests[0].options.body instanceof FormData);
  assert.equal(requests[0].options.body.get('summary'), 'Repair completed.');
  assert.equal(requests[0].options.body.getAll('evidence').length, 1);
  assert.equal(requests[0].options.method, 'POST');
  assert.equal(requests[0].options.headers['Content-Type'], undefined, 'browser supplies multipart boundary');
  assert.ok(requests[1].url.endsWith('/complaints/complaint-1/resolution-response'));
  assert.deepEqual(JSON.parse(requests[1].options.body), { resolutionId: 'resolution-1', decision: 'request_rework', reworkNote: 'Still leaking.' });
  assert.ok(requests[2].url.endsWith('/admin/complaints/complaint-1/interventions'));
  assert.deepEqual(JSON.parse(requests[2].options.body), { action: 'reopen', reason: 'Inspection requires follow-up.' });
});

test('evidence download uses credentialed API access and surfaces authorization/conflict errors', async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return new Response(new Blob(['image data'], { type: 'image/png' }), { status: 200 });
  };
  const blob = await complaintService.downloadResolutionEvidence('c1', 'r1', 'e1');
  assert.equal(await blob.text(), 'image data');
  assert.ok(request.url.endsWith('/complaints/c1/resolutions/r1/evidence/e1'));
  assert.equal(request.options.credentials, 'include');

  globalThis.fetch = async () => new Response(JSON.stringify({ error: { code: 'STALE_INTERVENTION', message: 'Reload and try again.' } }), { status: 409 });
  await assert.rejects(apiDownload('/admin/complaints/c1/interventions'), (error) => error instanceof ApiError && error.status === 409 && error.code === 'STALE_INTERVENTION');
  assert.equal(resolutionApiError({ status: 409, message: 'Reload and try again.' }), 'Reload and try again.');
});

test('assignment and ordinary status service contracts remain intact', async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    return new Response(JSON.stringify({ success: true, data: { complaint: { _id: 'c1' }, staff: [] } }), { status: 200 });
  };
  await complaintService.assign('c1', 'staff-1');
  await complaintService.updateStatus('c1', { status: 'In Progress' });
  assert.ok(requests[0].url.endsWith('/admin/complaints/c1/assignment'));
  assert.deepEqual(JSON.parse(requests[0].options.body), { staffId: 'staff-1' });
  assert.ok(requests[1].url.endsWith('/staff/complaints/c1/status'));
  assert.equal(requests[1].options.method, 'PATCH');
});
