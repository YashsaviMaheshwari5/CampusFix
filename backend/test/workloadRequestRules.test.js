import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWorkloadMatch, validateAdminWorkloadQuery } from '../src/utils/workloadRequestRules.js';

test('admin workload query validates department, category, status and a maximum 365-day UTC cohort', () => {
  const filters = validateAdminWorkloadQuery({ departmentId: '507f191e810c19729de860a1', category: 'Water', status: 'Reopened', from: '2026-01-01', to: '2026-12-31' });
  assert.deepEqual(buildWorkloadMatch(filters, null), { category: 'Water', status: 'Reopened', createdAt: { $gte: new Date('2026-01-01T00:00:00.000Z'), $lte: new Date('2026-12-31T23:59:59.999Z') } });
  assert.throws(() => validateAdminWorkloadQuery({ from: '2026-01-01', to: '2027-01-01' }), (error) => error.statusCode === 400);
});

test('admin workload query rejects arrays, malformed filters, half-ranges and unexpected fields', () => {
  for (const query of [
    { category: ['Water'] }, { departmentId: 'nope' }, { status: 'Invented' },
    { from: '2026-01-01' }, { assignedTo: '507f191e810c19729de860a1' },
  ]) assert.throws(() => validateAdminWorkloadQuery(query), (error) => error.statusCode === 400);
});

test('department workload matching uses only the selected current category scope', () => {
  const filters = validateAdminWorkloadQuery({ departmentId: '507f191e810c19729de860a1', from: '2026-02-01', to: '2026-02-10' });
  assert.deepEqual(buildWorkloadMatch(filters, ['Water', 'Maintenance']), { category: { $in: ['Water', 'Maintenance'] }, createdAt: { $gte: new Date('2026-02-01T00:00:00.000Z'), $lte: new Date('2026-02-10T23:59:59.999Z') } });
});
