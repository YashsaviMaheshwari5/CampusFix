import { AppError } from './AppError.js';
import { complaintStatuses } from './complaintRules.js';

const categories = ['Maintenance', 'Cleanliness', 'Electricity', 'Internet', 'Water', 'Other'];
const priorities = ['Low', 'Medium', 'High'];
const allowedKeys = new Set(['from', 'to', 'bucket', 'departmentId', 'category', 'status', 'priority', 'compare']);
const DAY = 24 * 60 * 60 * 1000;

function isUtcDateOnly(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function validateAnalyticsQuery(query = {}) {
  const unexpected = Object.keys(query).find((key) => !allowedKeys.has(key));
  if (unexpected) throw new AppError(`Unexpected analytics filter: ${unexpected}.`, 400, 'VALIDATION_ERROR');
  if (!isUtcDateOnly(query.from) || !isUtcDateOnly(query.to)) {
    throw new AppError('Provide from and to dates in YYYY-MM-DD format (UTC).', 400, 'VALIDATION_ERROR');
  }
  const from = new Date(`${query.from}T00:00:00.000Z`);
  const to = new Date(`${query.to}T23:59:59.999Z`);
  const days = Math.floor((new Date(`${query.to}T00:00:00.000Z`) - from) / DAY) + 1;
  if (from > to || days > 365) throw new AppError('Date range must be valid and no longer than 365 days.', 400, 'VALIDATION_ERROR');
  const bucket = query.bucket || 'day';
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && typeof value !== 'string') throw new AppError(`Choose one valid ${key} value.`, 400, 'VALIDATION_ERROR');
  }
  if (!['day', 'week', 'month'].includes(bucket)) throw new AppError('Choose a day, week, or month time bucket.', 400, 'VALIDATION_ERROR');
  if (query.departmentId && !/^[a-f\d]{24}$/i.test(String(query.departmentId))) throw new AppError('Choose a valid department.', 400, 'VALIDATION_ERROR');
  if (query.category && !categories.includes(String(query.category))) throw new AppError('Choose a valid complaint category.', 400, 'VALIDATION_ERROR');
  if (query.status && !complaintStatuses.includes(String(query.status))) throw new AppError('Choose a valid complaint status.', 400, 'VALIDATION_ERROR');
  if (query.priority && !priorities.includes(String(query.priority))) throw new AppError('Choose a valid complaint priority.', 400, 'VALIDATION_ERROR');
  const compare = query.compare === undefined ? true : query.compare === 'true';
  if (query.compare !== undefined && !['true', 'false'].includes(query.compare)) throw new AppError('Choose a valid comparison option.', 400, 'VALIDATION_ERROR');
  return { from, to, bucket, departmentId: query.departmentId || '', category: query.category || '', status: query.status || '', priority: query.priority || '', compare };
}

export function buildAnalyticsMatch(filters, categoryCodes) {
  const match = { createdAt: { $gte: filters.from, $lte: filters.to } };
  if (filters.category) match.category = filters.category;
  else if (categoryCodes) match.category = { $in: categoryCodes };
  if (filters.status) match.status = filters.status;
  if (filters.priority) match.priority = filters.priority;
  return match;
}

export function previousPeriod(filters) {
  const duration = filters.to.getTime() - filters.from.getTime() + 1;
  const to = new Date(filters.from.getTime() - 1);
  return { ...filters, from: new Date(to.getTime() - duration + 1), to };
}
