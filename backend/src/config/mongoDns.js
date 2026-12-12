import dns from 'node:dns';
import { isIP } from 'node:net';

export function parseMongoDnsServers(value) {
  if (typeof value !== 'string' || value.trim() === '') return [];
  const servers = value.split(',').map((server) => server.trim());
  if (servers.some((server) => !server || isIP(server) === 0)) {
    throw new Error('MONGODB_DNS_SERVERS must be a comma-separated list of IPv4 or IPv6 addresses.');
  }
  return servers;
}

export function configureMongoDns({ value, resolver = dns } = {}) {
  const servers = parseMongoDnsServers(value);
  if (servers.length) resolver.setServers(servers);
  return servers.length > 0;
}
