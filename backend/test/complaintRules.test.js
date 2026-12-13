import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canPerformLifecycleTransition,
  canTransitionComplaintStatus,
  canUseOrdinaryStatusEndpoint,
  complaintStatuses,
  getComplaintTransitionAction,
  isComplaintStatus,
} from '../src/utils/complaintRules.js';

test('accepts the lifecycle statuses and rejects unsupported values', () => {
  assert.deepEqual(complaintStatuses, [
    'Submitted', 'Acknowledged', 'In Progress', 'Resolved', 'Closed', 'Reopened', 'Rejected',
  ]);
  for (const status of complaintStatuses) assert.equal(isComplaintStatus(status), true);
  assert.equal(isComplaintStatus('Pending'), false);
  assert.equal(isComplaintStatus('Resolution Rejected'), false, 'student rework requests are not the complaint Rejected status');
});

test('defines the full lifecycle transition graph and action owner for each transition', () => {
  const expected = [
    ['Submitted', 'Acknowledged', 'status'],
    ['Submitted', 'In Progress', 'status'],
    ['Submitted', 'Rejected', 'status'],
    ['Acknowledged', 'In Progress', 'status'],
    ['Acknowledged', 'Rejected', 'status'],
    ['In Progress', 'Resolved', 'resolution-submission'],
    ['In Progress', 'Rejected', 'status'],
    ['Resolved', 'Closed', 'student-resolution-response'],
    ['Resolved', 'Reopened', 'student-resolution-response'],
    ['Reopened', 'In Progress', 'resume'],
    ['Closed', 'Reopened', 'admin-intervention'],
    ['Rejected', 'Reopened', 'admin-intervention'],
  ];
  for (const [from, to, action] of expected) {
    assert.equal(canTransitionComplaintStatus(from, to), true, `${from} -> ${to}`);
    assert.equal(getComplaintTransitionAction(from, to), action);
  }
  for (const [from, to] of [
    ['Submitted', 'Resolved'], ['Resolved', 'In Progress'], ['Closed', 'Submitted'], ['Rejected', 'Closed'],
  ]) {
    assert.equal(canTransitionComplaintStatus(from, to), false, `${from} -> ${to}`);
    assert.equal(getComplaintTransitionAction(from, to), null);
  }
  assert.equal(canTransitionComplaintStatus('Submitted', 'Submitted'), true);
});

test('ordinary status endpoint cannot bypass resolution, student response, or admin intervention workflows', () => {
  assert.equal(canUseOrdinaryStatusEndpoint('staff', 'Submitted', 'Acknowledged'), true);
  assert.equal(canUseOrdinaryStatusEndpoint('admin', 'Acknowledged', 'In Progress'), true);
  assert.equal(canUseOrdinaryStatusEndpoint('staff', 'In Progress', 'Rejected'), true);
  assert.equal(canUseOrdinaryStatusEndpoint('staff', 'In Progress', 'Resolved'), false);
  assert.equal(canUseOrdinaryStatusEndpoint('admin', 'Resolved', 'Closed'), false);
  assert.equal(canUseOrdinaryStatusEndpoint('admin', 'Resolved', 'Reopened'), false);
  assert.equal(canUseOrdinaryStatusEndpoint('admin', 'Closed', 'Reopened'), false);
  assert.equal(canUseOrdinaryStatusEndpoint('staff', 'Reopened', 'In Progress'), true);
  assert.equal(canUseOrdinaryStatusEndpoint('admin', 'Reopened', 'In Progress'), false);
});

test('dedicated lifecycle actions are role restricted', () => {
  assert.equal(canPerformLifecycleTransition('staff', 'In Progress', 'Resolved', 'resolution-submission'), true);
  assert.equal(canPerformLifecycleTransition('admin', 'In Progress', 'Resolved', 'resolution-submission'), false);
  assert.equal(canPerformLifecycleTransition('student', 'Resolved', 'Closed', 'student-resolution-response'), true);
  assert.equal(canPerformLifecycleTransition('staff', 'Resolved', 'Reopened', 'student-resolution-response'), false);
  assert.equal(canPerformLifecycleTransition('staff', 'Reopened', 'In Progress', 'resume'), true);
  assert.equal(canPerformLifecycleTransition('admin', 'Rejected', 'Reopened', 'admin-intervention'), true);
  assert.equal(canPerformLifecycleTransition('student', 'Rejected', 'Reopened', 'admin-intervention'), false);
});
