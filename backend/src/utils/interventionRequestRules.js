import { AppError } from './AppError.js';

const MAX_INTERVENTION_REASON = 1000;

export function validateInterventionBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || Object.keys(body).some((key) => !['action', 'reason'].includes(key))
    || !['reopen', 'close'].includes(body.action)
    || typeof body.reason !== 'string') {
    throw new AppError('Provide an allowed intervention action and reason.', 400, 'VALIDATION_ERROR');
  }
  const reason = body.reason.trim();
  if (reason.length < 3 || reason.length > MAX_INTERVENTION_REASON) {
    throw new AppError(`The intervention reason must contain 3–${MAX_INTERVENTION_REASON} characters.`, 400, 'VALIDATION_ERROR');
  }
  return { action: body.action, reason };
}
