import test from 'node:test';
import assert from 'node:assert/strict';
import { complaintService } from '../src/services/complaintService.js';
import { notificationService } from '../src/services/notificationService.js';

test('notification service uses paginated authenticated routes for read, dismissal, and unread count', async (t) => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url: String(url), options });
    return new Response(JSON.stringify({ success: true, data: { unread: 3, notifications: [], pagination: { page: 1, pages: 0, total: 0 } } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  t.after(() => { globalThis.fetch = originalFetch; });
  await notificationService.list(2, 10);
  await notificationService.unreadCount();
  await notificationService.read('notice-id');
  await notificationService.readAll();
  await notificationService.dismiss('notice-id');
  assert.match(requests[0].url, /\/notifications\?page=2&limit=10$/);
  assert.ok(requests[1].url.endsWith('/notifications/unread-count'));
  assert.equal(requests[2].options.method, 'PATCH');
  assert.equal(requests[3].options.method, 'PATCH');
  assert.equal(requests[4].options.method, 'DELETE');
  assert.ok(requests.every(({ options }) => options.credentials === 'include'));
});

test('complaint conversation client uses complaint-scoped routes and safe text payload', async (t) => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url: String(url), options });
    return new Response(JSON.stringify({ success: true, data: { messages: [], pagination: { page: 1, pages: 0 }, message: { body: 'Hello' } } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  t.after(() => { globalThis.fetch = originalFetch; });
  await complaintService.messages('complaint-id', 3, 30);
  await complaintService.sendMessage('complaint-id', 'A public update');
  assert.match(requests[0].url, /\/complaints\/complaint-id\/messages\?page=3&limit=30$/);
  assert.ok(requests[1].url.endsWith('/complaints/complaint-id/messages'));
  assert.equal(requests[1].options.method, 'POST');
  assert.deepEqual(JSON.parse(requests[1].options.body), { body: 'A public update' });
});
