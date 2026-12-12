import test from 'node:test';
import assert from 'node:assert/strict';
import { env, envFilePath, mapAiEnvironment } from '../src/config/env.js';
import { requestAiJson, providerConfigured } from '../src/services/aiProvider.js';
import { retrieveKnowledge } from '../src/services/knowledgeArticles.js';
import {
  validateInsightsOutput, validateInsightsRequest,
  validateKnowledgeAnswer, validateKnowledgeQuestion,
} from '../src/utils/aiRequestRules.js';
import { buildInsightsSnapshot } from '../src/controllers/aiController.js';
import router from '../src/routes/api.js';

function withProvider(t) {
  const old = { url: env.aiChatCompletionsUrl, key: env.aiApiKey, model: env.aiModel, timeout: env.aiTimeoutMs };
  t.after(() => { env.aiChatCompletionsUrl = old.url; env.aiApiKey = old.key; env.aiModel = old.model; env.aiTimeoutMs = old.timeout; });
  env.aiChatCompletionsUrl = 'https://ai.example.test/v1/chat/completions';
  env.aiApiKey = 'test-key'; env.aiModel = 'test-model'; env.aiTimeoutMs = 1000;
}

function providerResponse(payload, options = {}) {
  const raw = typeof payload === 'string' ? payload : JSON.stringify(payload);
  return {
    ok: options.ok ?? true,
    status: options.status ?? 200,
    headers: { get: () => options.contentType ?? 'application/json; charset=utf-8' },
    text: async () => raw,
  };
}

test('Knowledge Base and admin insight input validators allow expected fields and reject malformed input', () => {
  assert.deepEqual(validateKnowledgeQuestion({ question: 'How do I report Wi-Fi?' }), { question: 'How do I report Wi-Fi?' });
  assert.throws(() => validateKnowledgeQuestion({ question: 'How do I report Wi-Fi?', complaintId: 'x' }), { code: 'VALIDATION_ERROR' });
  assert.equal(validateInsightsRequest({ from: '2026-01-01', to: '2026-01-31', bucket: 'week', compare: 'true' }).bucket, 'week');
});

test('Knowledge Base and admin insight response validators reject invalid provider output', () => {
  const sources = retrieveKnowledge('How should I report a campus maintenance issue?');
  assert.ok(sources.length > 0);
  assert.equal(validateKnowledgeAnswer({ answer: 'Include the location.', sourceIds: [sources[0].id] }, sources).sources.length, 1);
  assert.throws(() => validateKnowledgeAnswer({ answer: 'Answer', sourceIds: ['made-up'] }, sources), { code: 'AI_INVALID_OUTPUT' });
  assert.deepEqual(validateInsightsOutput({ insights: [{ type: 'pattern', title: 'More maintenance reports', description: 'This category had the largest count.', dataBasis: 'Maintenance 12 of 20 from 2026-01-01 to 2026-01-31.' }] }, { from: '2026-01-01', to: '2026-01-31' }).length, 1);
  assert.throws(() => validateInsightsOutput({ insights: [{ type: 'pattern', title: 'More reports', description: 'A pattern.', dataBasis: 'Maintenance 12 of 20.' }] }, { from: '2026-01-01', to: '2026-01-31' }), { code: 'AI_INVALID_OUTPUT' });
  assert.throws(() => validateInsightsOutput({ insights: [{ type: 'ranking', title: 'x', description: 'y', dataBasis: 'z' }] }), { code: 'AI_INVALID_OUTPUT' });
});

test('knowledge retrieval cites available articles and no-source questions retrieve nothing', () => {
  const sources = retrieveKnowledge('wifi network connection help');
  assert.ok(sources.some((source) => source.id === 'campus-wifi'));
  assert.deepEqual(retrieveKnowledge('scholarship office transfer credit policy'), []);
});

test('provider configuration absence is explicit and never generates a fallback answer', async (t) => {
  const old = { url: env.aiChatCompletionsUrl, key: env.aiApiKey, model: env.aiModel };
  t.after(() => { env.aiChatCompletionsUrl = old.url; env.aiApiKey = old.key; env.aiModel = old.model; });
  env.aiChatCompletionsUrl = ''; env.aiApiKey = ''; env.aiModel = '';
  assert.equal(providerConfigured(), false);
  await assert.rejects(requestAiJson({ system: 'test', user: 'test' }), { code: 'AI_UNAVAILABLE', statusCode: 503 });
});

test('provider readiness requires URL, key, and model; timeout is optional', () => {
  assert.equal(providerConfigured({ aiChatCompletionsUrl: '', aiApiKey: 'key', aiModel: 'model' }), false);
  assert.equal(providerConfigured({ aiChatCompletionsUrl: 'https://provider.example/v1/chat/completions', aiApiKey: '', aiModel: 'model' }), false);
  assert.equal(providerConfigured({ aiChatCompletionsUrl: 'https://provider.example/v1/chat/completions', aiApiKey: 'key', aiModel: '' }), false);
  assert.equal(providerConfigured({ aiChatCompletionsUrl: 'https://provider.example/v1/chat/completions', aiApiKey: 'test-key', aiModel: 'test-model', aiTimeoutMs: 15000 }), true);
});

test('backend env loader maps the four documented AI names and defaults missing values safely', () => {
  assert.match(envFilePath.replaceAll('\\', '/'), /\/backend\/\.env$/);
  const missing = mapAiEnvironment({});
  assert.deepEqual(missing, { aiChatCompletionsUrl: '', aiApiKey: '', aiModel: '', aiTimeoutMs: 15000 });
  assert.equal(providerConfigured(missing), false);
  const loaded = mapAiEnvironment({
    AI_CHAT_COMPLETIONS_URL: 'https://provider.example/v1/chat/completions',
    AI_API_KEY: 'test-only-key',
    AI_MODEL: 'test-model',
    AI_TIMEOUT_MS: '23000',
  });
  assert.deepEqual(loaded, {
    aiChatCompletionsUrl: 'https://provider.example/v1/chat/completions',
    aiApiKey: 'test-only-key', aiModel: 'test-model', aiTimeoutMs: 23000,
  });
  assert.equal(providerConfigured(loaded), true);
});

test('provider responses are parsed; provider failures and timeouts are normalized', async (t) => {
  withProvider(t);
  t.mock.method(globalThis, 'fetch', async () => providerResponse({ choices: [{ message: { content: '{"ok":true}' } }] }));
  assert.deepEqual(await requestAiJson({ system: 'system', user: 'user' }), { ok: true });
});

test('Gemini compatible response supports fenced JSON and text-part content', async (t) => {
  withProvider(t);
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => providerResponse({
    choices: [{ finish_reason: 'stop', message: { content: [{ type: 'text', text: '```json\n{"ok":' }, { type: 'text', text: 'true}\n```' }] } }],
  }));
  assert.deepEqual(await requestAiJson({ system: 'system', user: 'user' }), { ok: true });
  const request = JSON.parse(fetchMock.mock.calls[0].arguments[1].body);
  assert.equal(request.model, 'test-model');
  assert.deepEqual(request.response_format, { type: 'json_object' });
  assert.equal(request.messages[1].content, 'user');
});

test('provider empty content, malformed JSON and unexpected response shape have distinct errors', async (t) => {
  withProvider(t);
  const cases = [
    [{ choices: [{ message: { content: '  ' } }] }, 'AI_EMPTY_CONTENT'],
    [{ choices: [{ message: { content: null } }] }, 'AI_EMPTY_CONTENT'],
    [{ choices: [{ message: {} }] }, 'AI_EMPTY_CONTENT'],
    [{ choices: [{ message: { content: '{broken' } }] }, 'AI_MALFORMED_JSON'],
    [{ candidates: [{ content: 'not OpenAI compatible' }] }, 'AI_UNEXPECTED_RESPONSE'],
    [{ choices: [{ message: { content: { text: '{"ok":true}' } } }] }, 'AI_UNEXPECTED_RESPONSE'],
  ];
  let currentPayload;
  t.mock.method(globalThis, 'fetch', async () => providerResponse(currentPayload));
  for (const [payload, code] of cases) {
    currentPayload = payload;
    await assert.rejects(requestAiJson({ system: 'system', user: 'user' }), { code, statusCode: 502 });
  }
});

test('malformed provider response JSON is distinguished from malformed completion JSON', async (t) => {
  withProvider(t);
  t.mock.method(globalThis, 'fetch', async () => providerResponse('{not valid provider json'));
  await assert.rejects(requestAiJson({ system: 'system', user: 'user' }), { code: 'AI_MALFORMED_RESPONSE', statusCode: 502 });
});

test('provider diagnostics omit response values and request contents', async (t) => {
  withProvider(t);
  const messages = [];
  t.mock.method(console, 'warn', (...args) => messages.push(args.join(' ')));
  t.mock.method(globalThis, 'fetch', async () => providerResponse({
    id: 'private-response-id', choices: [{ finish_reason: 'stop', message: { content: 'private complaint text' } }],
  }));
  await assert.rejects(requestAiJson({ system: 'private system', user: 'private complaint text' }), { code: 'AI_MALFORMED_JSON' });
  assert.equal(messages.length, 1);
  assert.match(messages[0], /"status":200/);
  assert.match(messages[0], /"contentType":"application\/json; charset=utf-8"/);
  assert.match(messages[0], /"responseKeys":\["id","choices"\]/);
  assert.match(messages[0], /"finishReason":"stop"/);
  assert.match(messages[0], /"contentLength":22/);
  assert.equal(/private|complaint|response-id/.test(messages[0]), false);
});

test('provider HTTP error is surfaced without request contents', async (t) => {
  withProvider(t);
  t.mock.method(globalThis, 'fetch', async () => providerResponse('', { ok: false, status: 429 }));
  await assert.rejects(requestAiJson({ system: 'private system', user: 'sensitive complaint text' }), (error) => error.code === 'AI_PROVIDER_HTTP_ERROR' && error.message.includes('429') && !error.message.includes('sensitive'));
});

test('provider timeout is normalized', async (t) => {
  withProvider(t);
  env.aiTimeoutMs = 1;
  t.mock.method(globalThis, 'fetch', (_url, { signal }) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true })));
  await assert.rejects(requestAiJson({ system: 'system', user: 'content' }), { code: 'AI_TIMEOUT', statusCode: 504 });
});

test('admin insight provider snapshot contains aggregate-only data', () => {
  const snapshot = buildInsightsSnapshot({
    summary: { total: 1, byStatus: { Submitted: 1 } }, previousPeriodComparison: null,
    categoryDistribution: [{ category: 'Water', count: 1, currentDepartment: 'Facilities', studentName: 'PRIVATE' }],
    departmentComparison: [{ name: 'Facilities', total: 1, closed: 0, pending: 1, awaitingConfirmation: 0, rejected: 0, privateNote: 'PRIVATE' }],
    trends: { newComplaints: [{ bucket: '2026-01-01', count: 1, title: 'PRIVATE' }] },
  }, { from: new Date('2026-01-01T00:00:00Z'), to: new Date('2026-01-02T00:00:00Z'), departmentId: '', category: '', status: '', priority: '' });
  assert.equal(JSON.stringify(snapshot).includes('PRIVATE'), false);
  assert.equal(snapshot.totalUniqueComplaints, 1);
});

test('student complaint-assistance AI routes are removed while Knowledge Base and admin insight routes remain protected', () => {
  const routeFor = (path, method) => router.stack.find((layer) => layer.route?.path === path && layer.route.methods[method])?.route;
  assert.equal(routeFor('/ai/complaint-classification', 'post'), undefined);
  assert.equal(routeFor('/ai/complaint-assistance', 'post'), undefined);
  const knowledgeRoute = routeFor('/ai/knowledge-answer', 'post');
  assert.ok(knowledgeRoute);
  assert.match(knowledgeRoute.stack[0].handle.name, /requireAuth/);
  const route = routeFor('/admin/ai/insights', 'post');
  assert.ok(route);
  assert.match(route.stack[0].handle.name, /requireAuth/);
  const roleGuard = route.stack[1].handle;
  assert.equal(roleGuard({ user: { role: 'admin' } }, {}, (error) => error || true), true);
  assert.equal(roleGuard({ user: { role: 'student' } }, {}, (error) => error).statusCode, 403);
});
