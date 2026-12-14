import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canCreateComplaint,
  canViewComplaint,
  canEditComplaint,
  canDeleteComplaint,
} from '../src/utils/complaintRules.js';

test('only students can create complaints', () => {
  assert.equal(canCreateComplaint('student'), true);
  assert.equal(canCreateComplaint('staff'), false);
  assert.equal(canCreateComplaint('admin'), false);
});

test('students can view only their own complaints', () => {
  assert.equal(canViewComplaint('student', '101', 101), true);
  assert.equal(canViewComplaint('student', '101', '102'), false);
  assert.equal(canViewComplaint('staff', '101', '102'), true);
  assert.equal(canViewComplaint('admin', '101', '102'), true);
  assert.equal(canViewComplaint('unknown', '101', '102'), false);
});

test('students can edit only their own early-stage complaints', () => {
  assert.equal(canEditComplaint('student', '101', 101, 'Submitted'), true);
  assert.equal(canEditComplaint('student', '101', 101, 'Acknowledged'), true);
  assert.equal(canEditComplaint('student', '101', 101, 'In Progress'), false);
  assert.equal(canEditComplaint('student', '102', 101, 'Submitted'), false);
  assert.equal(canEditComplaint('staff', '101', 101, 'Submitted'), false);
  assert.equal(canEditComplaint('admin', '101', 101, 'Submitted'), false);
});

test('complaint deletion follows student ownership and admin permissions', () => {
  assert.equal(canDeleteComplaint('student', '101', 101, 'Submitted'), true);
  assert.equal(canDeleteComplaint('student', '101', 101, 'Acknowledged'), true);
  assert.equal(canDeleteComplaint('student', '102', 101, 'Submitted'), false);
  assert.equal(canDeleteComplaint('student', '101', 101, 'Resolved'), false);
  assert.equal(canDeleteComplaint('staff', '101', 101, 'Submitted'), false);
  assert.equal(canDeleteComplaint('admin', '999', 101, 'Resolved'), true);
});
