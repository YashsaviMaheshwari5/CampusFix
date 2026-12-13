import mongoose from 'mongoose';
import { AppError } from './AppError.js';

const MAX_RESOLUTION_SUMMARY = 3000;
const MAX_REWORK_NOTE = 1000;

export function validateResolutionSubmissionBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || Object.keys(body).some((key) => key !== 'summary')
    || typeof body.summary !== 'string') {
    throw new AppError('Provide only a resolution summary.', 400, 'VALIDATION_ERROR');
  }
  const summary = body.summary.trim();
  if (summary.length < 1 || summary.length > MAX_RESOLUTION_SUMMARY) {
    throw new AppError(`The resolution summary must contain 1–${MAX_RESOLUTION_SUMMARY} characters.`, 400, 'VALIDATION_ERROR');
  }
  return { summary };
}

export function validateResolutionResponseBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || Object.keys(body).some((key) => !['resolutionId', 'decision', 'reworkNote'].includes(key))) {
    throw new AppError('Provide a resolution ID and a valid decision.', 400, 'VALIDATION_ERROR');
  }
  if (typeof body.resolutionId !== 'string' || !/^[a-f\d]{24}$/i.test(body.resolutionId)) {
    throw new AppError('A valid resolution ID is required.', 400, 'VALIDATION_ERROR');
  }
  if (!['confirm', 'request_rework'].includes(body.decision)) {
    throw new AppError('Decision must be confirm or request_rework.', 400, 'VALIDATION_ERROR');
  }

  if (body.decision === 'request_rework') {
    if (typeof body.reworkNote !== 'string') {
      throw new AppError('A rework note is required when requesting more work.', 400, 'VALIDATION_ERROR');
    }
    const reworkNote = body.reworkNote.trim();
    if (reworkNote.length < 3 || reworkNote.length > MAX_REWORK_NOTE) {
      throw new AppError(`The rework note must contain 3–${MAX_REWORK_NOTE} characters.`, 400, 'VALIDATION_ERROR');
    }
    return { resolutionId: body.resolutionId, decision: body.decision, reworkNote };
  }

  if (Object.hasOwn(body, 'reworkNote')) {
    throw new AppError('A rework note can only be sent when requesting more work.', 400, 'VALIDATION_ERROR');
  }
  return { resolutionId: body.resolutionId, decision: body.decision };
}

export function validateResolutionIds({ complaintId, userId, resolutionId }) {
  for (const [value, label] of [[complaintId, 'complaint ID'], [userId, 'user ID'], ...(resolutionId === undefined ? [] : [[resolutionId, 'resolution ID']])]) {
    if (!mongoose.isValidObjectId(value)) throw new AppError(`A valid ${label} is required.`, 400, 'INVALID_ID');
  }
}
