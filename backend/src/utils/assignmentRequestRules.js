import { AppError } from './AppError.js';

export function validateAssignmentBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || Object.keys(body).length !== 1 || !Object.hasOwn(body, 'staffId')
    || typeof body.staffId !== 'string' || !/^[a-f\d]{24}$/i.test(body.staffId)) {
    throw new AppError('Provide only a valid staffId.', 400, 'VALIDATION_ERROR');
  }
  return { staffId: String(body.staffId) };
}
