import Notification from '../models/Notification.js';
import { AppError } from '../utils/AppError.js';

export const notificationEventIndexName = 'uniq_notification_user_eventKey';

export async function findDuplicateNotificationEvents() {
  const [duplicate] = await Notification.aggregate([
    { $match: { eventKey: { $type: 'string' } } },
    { $group: { _id: { user: '$user', eventKey: '$eventKey' }, count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } },
    { $limit: 1 },
  ]);
  return duplicate || null;
}

/** Read-check existing data first; create only indexes required by M7, preserving all records. */
export async function ensureNotificationIndexes() {
  const duplicate = await findDuplicateNotificationEvents();
  if (duplicate) throw new AppError('Duplicate notification event keys exist for a user; resolve these records before creating the deduplication index.', 409, 'DUPLICATE_NOTIFICATION_EVENT');
  await Notification.collection.createIndex({ user: 1, eventKey: 1 }, {
    unique: true,
    partialFilterExpression: { eventKey: { $type: 'string' } },
    name: notificationEventIndexName,
  });
  await Notification.collection.createIndex({ user: 1, dismissedAt: 1, createdAt: -1 });
  await Notification.collection.createIndex({ user: 1, readAt: 1, dismissedAt: 1 });
}
