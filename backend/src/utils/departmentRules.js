import { AppError } from './AppError.js';

export const departmentCategories = ['Maintenance', 'Cleanliness', 'Electricity', 'Internet', 'Water', 'Other'];

function invalid(message) { throw new AppError(message, 400, 'VALIDATION_ERROR'); }

export function validateDepartmentBody(body, { partial = false } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) invalid('Provide a valid department object.');
  const allowed = ['code', 'name', 'description', 'categoryCodes'];
  if (Object.keys(body).some((key) => !allowed.includes(key))) invalid('Department contains unsupported fields.');
  if (!partial && ['code', 'name'].some((key) => body[key] === undefined)) invalid('Department code and name are required.');
  const fields = {};
  if (body.code !== undefined) {
    if (typeof body.code !== 'string' || !/^[a-z0-9][a-z0-9_-]{1,19}$/i.test(body.code.trim())) invalid('Code must be 2–20 letters, numbers, underscores, or hyphens.');
    fields.code = body.code.trim().toUpperCase();
  }
  if (body.name !== undefined) {
    if (typeof body.name !== 'string' || body.name.trim().length < 2 || body.name.trim().length > 100) invalid('Name must contain 2–100 characters.');
    fields.name = body.name.trim();
  }
  if (body.description !== undefined) {
    if (typeof body.description !== 'string' || body.description.trim().length > 1000) invalid('Description must be 1000 characters or fewer.');
    fields.description = body.description.trim();
  }
  if (body.categoryCodes !== undefined) {
    if (!Array.isArray(body.categoryCodes) || body.categoryCodes.some((code) => !departmentCategories.includes(code)) || new Set(body.categoryCodes).size !== body.categoryCodes.length) invalid('Choose valid, non-duplicate complaint categories.');
    fields.categoryCodes = body.categoryCodes;
  }
  return fields;
}

export function validateMembershipBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 1 || !Array.isArray(body.departmentIds)) invalid('Provide departmentIds as an array.');
  const ids = body.departmentIds;
  if (ids.some((id) => typeof id !== 'string') || new Set(ids).size !== ids.length) invalid('Department IDs must be unique strings.');
  return ids;
}
