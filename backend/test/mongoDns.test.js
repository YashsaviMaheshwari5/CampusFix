import test from 'node:test';
import assert from 'node:assert/strict';
import { configureMongoDns, parseMongoDnsServers } from '../src/config/mongoDns.js';

test('Mongo DNS configuration is opt-in and preserves OS defaults when unset', () => {
  let called = false;
  const resolver = { setServers() { called = true; } };
  assert.deepEqual(parseMongoDnsServers(''), []);
  assert.equal(configureMongoDns({ value: '', resolver }), false);
  assert.equal(called, false);
});

test('Mongo DNS configuration applies explicit IPv4 and IPv6 literal resolvers', () => {
  let configured;
  const resolver = { setServers(servers) { configured = servers; } };
  assert.equal(configureMongoDns({ value: ' 192.0.2.53, 198.51.100.53 ', resolver }), true);
  assert.deepEqual(configured, ['192.0.2.53', '198.51.100.53']);
  assert.deepEqual(parseMongoDnsServers('2001:db8::53'), ['2001:db8::53']);
});

test('Mongo DNS configuration rejects hostnames and malformed resolver lists', () => {
  for (const value of ['dns.example.test', '192.0.2.53,', ',192.0.2.53', 'not-an-ip']) {
    assert.throws(() => parseMongoDnsServers(value), /MONGODB_DNS_SERVERS/);
  }
});
