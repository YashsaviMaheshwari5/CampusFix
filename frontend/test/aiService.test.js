import test from 'node:test';
import assert from 'node:assert/strict';
import { aiService } from '../src/services/aiService.js';

test('student report AI methods are removed while shared Knowledge Base and admin insights remain', () => {
  assert.equal(aiService.classifyComplaint, undefined);
  assert.equal(aiService.assistComplaint, undefined);
  assert.equal(typeof aiService.answerKnowledge, 'function');
  assert.equal(typeof aiService.adminInsights, 'function');
});

test('Knowledge answers and admin insights use separate role-specific APIs', async (t) => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url, options });
    return { ok: true, status: 200, json: async () => ({ success: true, data: {} }) };
  });
  await aiService.answerKnowledge({ question: 'How can I report an issue?' });
  await aiService.adminInsights({ from: '2026-01-01', to: '2026-01-31', bucket: 'week', compare: 'true' });
  assert.match(requests[0].url, /\/ai\/knowledge-answer$/);
  assert.match(requests[1].url, /\/admin\/ai\/insights$/);
  assert.equal(requests[1].options.method, 'POST');
});
