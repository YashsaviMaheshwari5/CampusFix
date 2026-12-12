import test from 'node:test';
import assert from 'node:assert/strict';
import { getReadiness } from '../src/routes/api.js';
import { resolveClientOrigins } from '../src/config/env.js';

test('readiness fails with HTTP 503 while MongoDB is disconnected', () => {
  assert.deepEqual(getReadiness(0), { statusCode: 503, body: { success: false, data: { status: 'not_ready', database: 'disconnected' } } });
});

test('readiness returns HTTP 200 only when MongoDB is connected', () => {
  assert.deepEqual(getReadiness(1), { statusCode: 200, body: { success: true, data: { status: 'ready', database: 'connected' } } });
});

test('development CORS accepts localhost aliases but explicit origins stay exact', () => {
  assert.deepEqual(resolveClientOrigins({ nodeEnv: 'development', clientOrigin: 'http://localhost:5173' }), [
    'http://localhost:5173', 'http://127.0.0.1:5173',
  ]);
  assert.deepEqual(resolveClientOrigins({ nodeEnv: 'production', clientOrigin: 'https://campus.example' }), [
    'https://campus.example',
  ]);
  assert.deepEqual(resolveClientOrigins({
    nodeEnv: 'development', clientOrigin: 'http://localhost:5173', configuredOrigins: ['https://portal.example'],
  }), ['https://portal.example']);
});`n