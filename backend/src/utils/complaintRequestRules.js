import { AppError } from './AppError.js';

const complaintFieldRules = {
  title: { min: 5, max: 150 },
  description: { min: 10, max: 5000 },
  category: { values: ['Maintenance', 'Cleanliness', 'Electricity', 'Internet', 'Water', 'Other'] },
  location: { min: 1, max: 200 },
  priority: { values: ['Low', 'Medium', 'High'] },
};

export function validateComplaintFields(body, { partial = false } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError('Provide complaint fields as an object.', 400, 'VALIDATION_ERROR');
  }

  const keys = Object.keys(body);
  if (keys.length === 0 || keys.some((key) => !Object.hasOwn(complaintFieldRules, key))) {
    throw new AppError('Provide only editable complaint fields.', 400, 'VALIDATION_ERROR');
  }
  if (!partial && Object.keys(complaintFieldRules).some((key) => !keys.includes(key))) {
    throw new AppError('Complete all required complaint fields.', 400, 'VALIDATION_ERROR');
  }

  const fields = {};
  for (const key of keys) {
    const value = body[key];
    const rule = complaintFieldRules[key];
    if (typeof value !== 'string') {
      throw new AppError(`Choose a valid ${key}.`, 400, 'VALIDATION_ERROR');
    }
    const normalized = value.trim();
    if (rule.values && !rule.values.includes(normalized)) {
      throw new AppError(`Choose a valid ${key}.`, 400, 'VALIDATION_ERROR');
    }
    if (!rule.values && (normalized.length < rule.min || normalized.length > rule.max)) {
      throw new AppError(`${key} must contain ${rule.min}–${rule.max} characters.`, 400, 'VALIDATION_ERROR');
    }
    fields[key] = normalized;
  }
  return fields;
}

export function validateStatusUpdateBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError('Provide a status and optional note.', 400, 'VALIDATION_ERROR');
  }
  const keys = Object.keys(body);
  if (typeof body.status !== 'string' || !body.status.trim() || keys.some((key) => !['status', 'note'].includes(key))) {
    throw new AppError('Provide only a status and optional note.', 400, 'VALIDATION_ERROR');
  }
  if (body.note !== undefined && (typeof body.note !== 'string' || body.note.trim().length > 500)) {
    throw new AppError('The status note must be 500 characters or fewer.', 400, 'VALIDATION_ERROR');
  }
  return { status: body.status.trim(), note: body.note?.trim() || '' };
}
