import { AppError } from './AppError.js';

export function parseNotificationPage(query = {}) {
  if (Object.keys(query).some((key) => !['page', 'limit'].includes(key))) throw new AppError('Only page and limit filters are supported.', 400, 'VALIDATION_ERROR');
  const page = query.page === undefined ? 1 : Number(query.page);
  const limit = query.limit === undefined ? 20 : Number(query.limit);
  if (!Number.isInteger(page) || page < 1 || page > 10000 || !Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new AppError('Use a page from 1–10000 and a limit from 1–50.', 400, 'VALIDATION_ERROR');
  }
  return { page, limit };
}

export function validateMessageBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || Object.keys(body).length !== 1 || Object.keys(body)[0] !== 'body'
    || typeof body.body !== 'string') {
    throw new AppError('Provide only a message body.', 400, 'VALIDATION_ERROR');
  }
  const text = body.body.trim();
  if (!text || text.length > 4000) throw new AppError('Messages must contain 1–4000 characters.', 400, 'VALIDATION_ERROR');
  return text;
}
