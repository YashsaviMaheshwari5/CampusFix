import { AppError } from './AppError.js';
import { complaintStatuses } from './complaintRules.js';

const categories = ['Maintenance', 'Cleanliness', 'Electricity', 'Internet', 'Water', 'Other'];
const allowed = new Set(['departmentId', 'category', 'status', 'from', 'to']);
const DAY = 86_400_000;

function dateOnly(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function validateAdminWorkloadQuery(query = {}) {
  const unexpected = Object.keys(query).find((key) => !allowed.has(key));
  if (unexpected) throw new AppError(`Unexpected workload filter: ${unexpected}.`, 400, 'VALIDATION_ERROR');
  for (const [key, value] of Object.entries(query)) {
    if (typeof value !== 'string') throw new AppError(`Choose one valid ${key} value.`, 400, 'VALIDATION_ERROR');
  }
  if (query.departmentId && !/^[a-f\d]{24}$/i.test(query.departmentId)) throw new AppError('Choose a valid department.', 400, 'VALIDATION_ERROR');
  if (query.category && !categories.includes(query.category)) throw new AppError('Choose a valid category.', 400, 'VALIDATION_ERROR');
  if (query.status && !complaintStatuses.includes(query.status)) throw new AppError('Choose a valid complaint status.', 400, 'VALIDATION_ERROR');
  if (Boolean(query.from) !== Boolean(query.to) || (query.from && (!dateOnly(query.from) || !dateOnly(query.to)))) {
    throw new AppError('Provide both filter dates in YYYY-MM-DD UTC format.', 400, 'VALIDATION_ERROR');
  }
  let from = null; let to = null;
  if (query.from) {
    from = new Date(`${query.from}T00:00:00.000Z`);
    to = new Date(`${query.to}T23:59:59.999Z`);
    const days = Math.floor((to.getTime() - from.getTime()) / DAY) + 1;
    if (days < 1 || days > 365) throw new AppError('Date range must be no longer than 365 days.', 400, 'VALIDATION_ERROR');
  }
  return { departmentId: query.departmentId || '', category: query.category || '', status: query.status || '', from, to };
}

export function buildWorkloadMatch(filters, categoryCodes = null) {
  const match = {};
  if (filters.category) match.category = filters.category;
  else if (categoryCodes) match.category = { $in: categoryCodes };
  if (filters.status) match.status = filters.status;
  if (filters.from) match.createdAt = { $gte: filters.from, $lte: filters.to };
  return match;
}
