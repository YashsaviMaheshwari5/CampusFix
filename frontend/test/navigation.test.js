import test from 'node:test';
import assert from 'node:assert/strict';
import { getSidebarMenuItems } from '../src/utils/navigation.js';

test('student, staff and admin navigation exposes only role-supported workflows', () => {
  const ids = (role) => getSidebarMenuItems(role).map(({ id }) => id);
  assert.deepEqual(ids('student'), ['dashboard', 'complaints', 'report', 'notifications', 'knowledge', 'feedback']);
  assert.deepEqual(ids('staff'), ['dashboard', 'staff-complaints', 'notifications', 'knowledge', 'feedback']);
  assert.deepEqual(ids('admin'), [
    'dashboard', 'staff-complaints', 'notifications', 'knowledge', 'feedback',
    'admin-analytics', 'admin-staff', 'admin-departments',
  ]);
});
