import { AppError } from './AppError.js';
import { validateMembershipBody } from './departmentRules.js';

const emailPattern = /^\S+@\S+\.\S+$/;
function reject(message) { throw new AppError(message, 400, 'VALIDATION_ERROR'); }
function validateName(value) {
  if (typeof value !== 'string' || value.trim().length < 2 || value.trim().length > 100) reject('Name must contain 2–100 characters.');
  return value.trim();
}
function validateEmail(value) {
  if (typeof value !== 'string' || !emailPattern.test(value.trim())) reject('Enter a valid email address.');
  return value.trim().toLowerCase();
}

export function validateStaffCreateBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) reject('Provide a valid staff account.');
  if (Object.keys(body).some((key) => !['name', 'email', 'password', 'departmentIds'].includes(key))) reject('Staff account contains unsupported fields.');
  if (body.name === undefined || body.email === undefined || body.password === undefined) reject('Name, email, and temporary password are required.');
  if (typeof body.password !== 'string' || body.password.length < 8 || body.password.length > 128) reject('Temporary password must contain 8–128 characters.');
  const departmentIds = body.departmentIds === undefined ? [] : validateMembershipBody({ departmentIds: body.departmentIds });
  return { name: validateName(body.name), email: validateEmail(body.email), password: body.password, departmentIds };
}

export function validateStaffUpdateBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) reject('Provide valid staff account fields.');
  if (Object.keys(body).some((key) => !['name', 'email', 'departmentIds'].includes(key))) reject('Staff account contains unsupported fields.');
  if (Object.keys(body).length === 0) reject('Provide at least one staff account field to update.');
  const fields = {};
  if (body.name !== undefined) fields.name = validateName(body.name);
  if (body.email !== undefined) fields.email = validateEmail(body.email);
  if (body.departmentIds !== undefined) fields.departmentIds = validateMembershipBody({ departmentIds: body.departmentIds });
  return fields;
}
