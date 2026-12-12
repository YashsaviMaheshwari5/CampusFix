import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAnalyticsMatch, previousPeriod, validateAnalyticsQuery } from '../src/utils/analyticsRequestRules.js';

const valid = { from: '2026-01-01', to: '2026-12-31', bucket: 'month' };

test('analytics query accepts the maximum inclusive 365 UTC days and builds a cohort match', () => {
  const filters = validateAnalyticsQuery(valid);
  assert.equal(filters.compare, true);
  assert.deepEqual(buildAnalyticsMatch(filters, null), {
    createdAt: { $gte: new Date('2026-01-01T00:00:00.000Z'), $lte: new Date('2026-12-31T23:59:59.999Z') },
  });
});

test('analytics query rejects overlong ranges, invalid enums, arrays and unexpected fields', () => {
  for (const query of [
    { ...valid, to: '2027-01-01' },
    { ...valid, bucket: 'year' },
    { ...valid, status: ['Closed'] },
    { ...valid, surprise: '1' },
  ]) assert.throws(() => validateAnalyticsQuery(query), (error) => error.statusCode === 400);
});

test('department category, status, priority filters are composed and previous period has equal duration', () => {
  const filters = validateAnalyticsQuery({ ...valid, from: '2026-02-01', to: '2026-02-28', category: 'Water', status: 'Closed', priority: 'High', compare: 'false' });
  assert.deepEqual(buildAnalyticsMatch(filters, ['Water', 'Electricity']), {
    createdAt: { $gte: new Date('2026-02-01T00:00:00.000Z'), $lte: new Date('2026-02-28T23:59:59.999Z') },
    category: 'Water', status: 'Closed', priority: 'High',
  });
  const previous = previousPeriod(filters);
  assert.equal(previous.to.getTime() - previous.from.getTime(), filters.to.getTime() - filters.from.getTime());
  assert.equal(filters.compare, false);
});
