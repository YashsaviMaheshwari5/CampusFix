import test from 'node:test';
import assert from 'node:assert/strict';
import { createComplaintNotificationPublisher, notificationsEnabled } from '../src/services/notificationService.js';
import { authorizeComplaintMessage } from '../src/services/messageAccess.js';
import { parseNotificationPage, validateMessageBody } from '../src/utils/notificationRules.js';
import Notification from '../src/models/Notification.js';
import { ensureNotificationIndexes, findDuplicateNotificationEvents, notificationEventIndexName } from '../src/services/notificationIndexes.js';
import ComplaintMessage from '../src/models/ComplaintMessage.js';
import Complaint from '../src/models/Complaint.js';
import { notifications, notificationUnreadCount, readNotification, readAllNotifications, dismissNotification } from '../src/controllers/otherController.js';
import { createMessage } from '../src/controllers/communicationController.js';

const complaint = { _id: 'complaint1', title: 'Broken classroom light', category: 'Maintenance', submittedBy: 'student1', assignedTo: 'staff1' };

function fakeUsers(users, admins = []) {
  return { find(query) {
    const rows = query.role === 'admin' ? admins : users.filter((user) => query._id.$in.map(String).includes(String(user._id)));
    return { select() { return this; }, lean: async () => rows };
  } };
}

test('notification publisher sends assignment events to the owner and eligible current assignee, and excludes actor', async () => {
  const records = new Map();
  const NotificationModel = { async updateOne(filter, update) {
    const key = `${filter.user}:${filter.eventKey}`;
    if (records.has(key)) return { upsertedCount: 0 };
    records.set(key, update.$setOnInsert);
    return { upsertedCount: 1 };
  } };
  const UserModel = fakeUsers([
    { _id: 'student1', role: 'student', active: true, preferences: {} },
    { _id: 'staff1', role: 'staff', active: true, preferences: {} },
    { _id: 'staff2', role: 'staff', active: true, preferences: { notifications: false } },
  ]);
  const publish = createComplaintNotificationPublisher({ NotificationModel, UserModel, staffCanAccess: async (id) => id === 'staff1' });
  const result = await publish({ event: 'assigned', eventKey: 'assignment:1', complaint, actorId: 'admin1' });
  assert.equal(result.upserted, 2);
  assert.deepEqual([...records.keys()].sort(), ['staff1:assignment:1', 'student1:assignment:1']);
  assert.equal((await publish({ event: 'assigned', eventKey: 'assignment:1', complaint, actorId: 'admin1' })).upserted, 0);
  assert.equal(records.size, 2);
});

test('unread count and mark-all operate only on the authenticated account', async (t) => {
  let updateFilter;
  let aggregatePipeline;
  t.mock.method(Notification, 'aggregate', async (pipeline) => { aggregatePipeline = pipeline; return [{ count: 4 }]; });
  t.mock.method(Notification, 'updateMany', async (filter, update) => { updateFilter = filter; assert.ok(update.$set.readAt instanceof Date); return { modifiedCount: 2 }; });
  const req = { user: { _id: 'staff1', role: 'admin' } };
  const countResponse = { json(body) { this.body = body; } };
  await notificationUnreadCount(req, countResponse);
  assert.equal(countResponse.body.data.unread, 4);
  assert.deepEqual(aggregatePipeline[0], { $match: { user: 'staff1', dismissedAt: null } });
  const allResponse = { json(body) { this.body = body; } };
  await readAllNotifications(req, allResponse);
  assert.deepEqual(updateFilter, { user: 'staff1', readAt: null, dismissedAt: null });
  assert.equal(allResponse.body.data.updated, 2);
});

test('new complaint notifications target active admins, not unrelated students', async () => {
  const records = [];
  const NotificationModel = { async updateOne(filter, update) { records.push({ filter, value: update.$setOnInsert }); return { upsertedCount: 1 }; } };
  const UserModel = fakeUsers([], [{ _id: 'admin1' }, { _id: 'admin2' }]);
  const publish = createComplaintNotificationPublisher({ NotificationModel, UserModel });
  await publish({ event: 'submitted', eventKey: 'submitted:1', complaint });
  assert.deepEqual(records.map((row) => String(row.filter.user)).sort(), ['admin1', 'admin2']);
  assert.ok(records.every((row) => row.value.complaint === complaint._id));
});

test('notification delivery respects disabled preference and suppresses out-of-scope staff recipients', async () => {
  const records = [];
  const NotificationModel = { async updateOne(filter) { records.push(filter); return { upsertedCount: 1 }; } };
  const UserModel = fakeUsers([
    { _id: 'student1', role: 'student', active: true, preferences: { notifications: false } },
    { _id: 'staff1', role: 'staff', active: true, preferences: {} },
  ]);
  const publish = createComplaintNotificationPublisher({ NotificationModel, UserModel, staffCanAccess: async () => false });
  await publish({ event: 'message', eventKey: 'message:1', complaint, actorId: 'admin1' });
  assert.deepEqual(records, []);
  assert.equal(notificationsEnabled({ notifications: false }), false);
});

test('conversation access requires student ownership and staff scope; only assigned staff can send', async () => {
  await authorizeComplaintMessage({ role: 'student', userId: 'student1', complaint });
  await assert.rejects(authorizeComplaintMessage({ role: 'student', userId: 'student2', complaint }), { code: 'NOT_FOUND' });
  await assert.rejects(authorizeComplaintMessage({ role: 'staff', userId: 'staff1', complaint, action: 'read', staffCanAccess: async () => false }), { code: 'NOT_FOUND' });
  await authorizeComplaintMessage({ role: 'staff', userId: 'staff1', complaint, action: 'send', staffCanAccess: async () => true });
  await authorizeComplaintMessage({ role: 'staff', userId: 'staff2', complaint, action: 'read', staffCanAccess: async () => true });
  await assert.rejects(authorizeComplaintMessage({ role: 'staff', userId: 'staff2', complaint, action: 'send', staffCanAccess: async () => true }), { code: 'FORBIDDEN' });
  await authorizeComplaintMessage({ role: 'admin', userId: 'admin1', complaint });
});

test('conversation message validation rejects empty, oversized, extra and non-string fields', () => {
  assert.equal(validateMessageBody({ body: '  Please check the room  ' }), 'Please check the room');
  for (const body of [{ body: '  ' }, { body: 'x'.repeat(4001) }, { body: 123 }, { body: 'Valid body', internal: true }, [], null]) {
    assert.throws(() => validateMessageBody(body), { code: 'VALIDATION_ERROR' });
  }
});

test('notification pagination validates bounds and rejects non-numeric values', () => {
  assert.deepEqual(parseNotificationPage({ page: '2', limit: '50' }), { page: 2, limit: 50 });
  for (const query of [{ page: '0' }, { limit: '51' }, { page: '1.5' }, { limit: 'abc' }]) assert.throws(() => parseNotificationPage(query), { code: 'VALIDATION_ERROR' });
});

test('notification and conversation schemas enforce safe fields and deduplication indexes', () => {
  const notificationIndexes = Notification.schema.indexes();
  assert.ok(notificationIndexes.some(([keys, options]) => keys.user === 1 && keys.eventKey === 1 && options.unique && options.partialFilterExpression));
  const message = new ComplaintMessage({ complaint: '507f1f77bcf86cd799439011', sender: '507f1f77bcf86cd799439012', body: 'A public update' });
  assert.equal(message.validateSync(), undefined);
  const invalid = new ComplaintMessage({ complaint: '507f1f77bcf86cd799439011', sender: '507f1f77bcf86cd799439012', body: ' ' });
  assert.ok(invalid.validateSync());
});

test('notification index setup checks duplicate legacy event keys before creating unique indexes', async (t) => {
  const duplicateError = { _id: { user: 'u1', eventKey: 'event-1' }, count: 2 };
  t.mock.method(Notification, 'aggregate', async () => [duplicateError]);
  let created = false;
  t.mock.method(Notification.collection, 'createIndex', async () => { created = true; });
  assert.deepEqual(await findDuplicateNotificationEvents(), duplicateError);
  await assert.rejects(ensureNotificationIndexes(), { code: 'DUPLICATE_NOTIFICATION_EVENT' });
  assert.equal(created, false, 'do not introduce a unique index that cannot be built over existing data');
});

test('notification indexes are explicitly created after a clean legacy-data preflight', async (t) => {
  t.mock.method(Notification, 'aggregate', async () => []);
  const created = [];
  t.mock.method(Notification.collection, 'createIndex', async (keys, options) => { created.push({ keys, options }); });
  await ensureNotificationIndexes();
  assert.equal(created.length, 3);
  assert.equal(created[0].options.name, notificationEventIndexName);
  assert.equal(created[0].options.unique, true);
  assert.deepEqual(created[0].options.partialFilterExpression, { eventKey: { $type: 'string' } });
});

test('notification listing, reading, and dismissal always scope database operations to the authenticated user', async (t) => {
  let pipeline;
  const updates = [];
  t.mock.method(Notification, 'aggregate', async (stages) => { pipeline = stages; return [{ rows: [{ _id: 'notice1', user: 'user1' }], total: [{ count: 1 }], unread: [{ count: 1 }] }]; });
  t.mock.method(Notification, 'findOne', async (filter) => { assert.equal(String(filter.user), 'user1'); return { _id: 'notice1', user: 'user1', complaint: null }; });
  t.mock.method(Notification, 'findOneAndUpdate', async (filter) => { updates.push(filter); return { _id: 'notice1' }; });
  const listResponse = { json(body) { this.body = body; } };
  const req = { user: { _id: 'user1', role: 'student' }, query: {} };
  await notifications(req, listResponse);
  assert.deepEqual(pipeline[0], { $match: { user: 'user1', dismissedAt: null } });
  assert.ok(pipeline.some((stage) => stage.$match?.$or?.some((part) => part['complaintDoc.submittedBy'] === req.user._id)));
  assert.equal(listResponse.body.data.unread, 1);

  for (const controller of [readNotification, dismissNotification]) {
    const response = { json(body) { this.body = body; } };
    await controller({ params: { id: 'notice1' }, user: { _id: 'user1' } }, response);
    assert.equal(String(updates.at(-1).user), 'user1');
    assert.equal(updates.at(-1).dismissedAt, null);
  }
});

test('cross-owner student cannot create a complaint message and no message is persisted', async (t) => {
  const existing = { _id: 'complaint1', submittedBy: 'student1', assignedTo: 'staff1', category: 'Maintenance' };
  t.mock.method(Complaint, 'findById', () => ({ select: async () => existing }));
  let persisted = false;
  t.mock.method(ComplaintMessage, 'create', async () => { persisted = true; });
  await assert.rejects(createMessage({
    params: { id: '507f1f77bcf86cd799439011' },
    user: { _id: 'student2', role: 'student' },
    body: { body: 'Trying to cross the owner boundary' },
  }, {}), { code: 'NOT_FOUND' });
  assert.equal(persisted, false);
});
