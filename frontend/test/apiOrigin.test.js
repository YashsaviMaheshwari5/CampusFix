import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultApiBaseUrl, resolveApiBaseUrl } from '../src/services/api.js';

test('frontend API follows the current loopback hostname to preserve cookie site context', () => {
  assert.equal(defaultApiBaseUrl({ protocol: 'http:', hostname: '127.0.0.1' }), 'http://127.0.0.1:4000/api');
  assert.equal(defaultApiBaseUrl({ protocol: 'http:', hostname: 'localhost' }), 'http://localhost:4000/api');
  assert.equal(defaultApiBaseUrl(), 'http://localhost:4000/api');
});

test('production frontend uses a same-origin relative API base unless explicitly configured', () => {
  assert.equal(resolveApiBaseUrl({ production: true }), '/api');
  assert.equal(resolveApiBaseUrl({ production: true, configuredUrl: '/api' }), '/api');
  assert.equal(resolveApiBaseUrl({ production: true, configuredUrl: 'https://api.example.test/api' }), 'https://api.example.test/api');
});

test('development frontend keeps its existing local API default', () => {
  assert.equal(resolveApiBaseUrl({ production: false, location: { protocol: 'http:', hostname: 'localhost' } }), 'http://localhost:4000/api');
});
