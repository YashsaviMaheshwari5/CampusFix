import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultApiBaseUrl } from '../src/services/api.js';

test('frontend API follows the current loopback hostname to preserve cookie site context', () => {
  assert.equal(defaultApiBaseUrl({ protocol: 'http:', hostname: '127.0.0.1' }), 'http://127.0.0.1:4000/api');
  assert.equal(defaultApiBaseUrl({ protocol: 'http:', hostname: 'localhost' }), 'http://localhost:4000/api');
  assert.equal(defaultApiBaseUrl(), 'http://localhost:4000/api');
});
