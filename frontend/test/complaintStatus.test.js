import test from 'node:test';
import assert from 'node:assert/strict';
import {
  complaintStatuses,
  complaintStatusDisplayLabel,
  getComplaintTransitionAction,
  canManageComplaints,
  getAllowedStatusTransitions,
} from '../src/utils/complaintStatus.js';

test('all supported complaint statuses are listed', () => {
  assert.deepEqual(complaintStatuses, [
    'Submitted', 'Acknowledged', 'In Progress',
    'Resolved', 'Closed', 'Reopened', 'Rejected',
  ]);
});

test('resolved complaints display the student confirmation label', () => {
  assert.equal(
    complaintStatusDisplayLabel('Resolved'),
    'Resolved (Awaiting Student Confirmation)'
  );
  assert.equal(complaintStatusDisplayLabel('Submitted'), 'Submitted');
  assert.equal(complaintStatusDisplayLabel(null), 'Unknown');
});

test('valid complaint transitions return the correct action', () => {
  assert.equal(getComplaintTransitionAction('Submitted', 'Acknowledged'), 'status');
  assert.equal(getComplaintTransitionAction('In Progress', 'Resolved'), 'resolution-submission');
  assert.equal(getComplaintTransitionAction('Resolved', 'Closed'), 'student-resolution-response');
  assert.equal(getComplaintTransitionAction('Closed', 'Reopened'), 'admin-intervention');
});

test('invalid transitions return null and unchanged valid statuses are no-ops', () => {
  assert.equal(getComplaintTransitionAction('Submitted', 'Closed'), null);
  assert.equal(getComplaintTransitionAction('Unknown', 'Submitted'), null);
  assert.equal(getComplaintTransitionAction('Submitted', 'Submitted'), 'no-op');
});

test('only staff and admins can manage complaints', () => {
  assert.equal(canManageComplaints('staff'), true);
  assert.equal(canManageComplaints('admin'), true);
  assert.equal(canManageComplaints('student'), false);
});

test('allowed transitions depend on the user role', () => {
  assert.deepEqual(
    getAllowedStatusTransitions('Submitted', 'staff'),
    ['Acknowledged', 'In Progress', 'Rejected']
  );
  assert.deepEqual(
    getAllowedStatusTransitions('Submitted', 'student'),
    []
  );
  assert.deepEqual(
    getAllowedStatusTransitions('Reopened', 'staff'),
    ['In Progress']
  );
  assert.deepEqual(
    getAllowedStatusTransitions('Closed', 'admin'),
    []
  );
});
