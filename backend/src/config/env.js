// Environment variables deployment-specific config/secrets rakhte hain; dotenv local .env ko process.env me load karta hai.
// process global Node object hai; JWT secret, database URL, port aur frontend origin yahan se read hote hain.
import dotenv from 'dotenv';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
export const envFilePath = fileURLToPath(new URL('../../.env', import.meta.url));
dotenv.config({ path: envFilePath });

export function mapAiEnvironment(source = process.env) {
  return {
    aiChatCompletionsUrl: source.AI_CHAT_COMPLETIONS_URL || '',
    aiApiKey: source.AI_API_KEY || '',
    aiModel: source.AI_MODEL || '',
    aiTimeoutMs: Math.min(30000, Math.max(1000, Number(source.AI_TIMEOUT_MS) || 15000)),
  };
}

export function resolveClientOrigins({ nodeEnv, clientOrigin, configuredOrigins = [] }) {
  const explicitOrigins = configuredOrigins.map((origin) => origin.trim()).filter(Boolean);
  if (explicitOrigins.length) return [...new Set(explicitOrigins)];

  const origins = [clientOrigin];
  if (nodeEnv === 'development' || nodeEnv === 'test') {
    const loopbackOrigins = ['http://localhost:5173', 'http://127.0.0.1:5173'];
    if (loopbackOrigins.includes(clientOrigin)) origins.push(...loopbackOrigins);
  }
  return [...new Set(origins)];
}

const nodeEnv = process.env.NODE_ENV || 'development';
const clientOrigin = process.env.CLIENT_ORIGIN || 'http://localhost:5173';
const configuredClientOrigins = process.env.CLIENT_ORIGINS
  ? process.env.CLIENT_ORIGINS.split(',')
  : [];

export const env = {
  nodeEnv,
  port: Number(process.env.PORT) || 4000,
  clientOrigin,
  clientOrigins: resolveClientOrigins({ nodeEnv, clientOrigin, configuredOrigins: configuredClientOrigins }),
  mongoUri: process.env.MONGODB_URI || '',
  mongoDnsServers: process.env.MONGODB_DNS_SERVERS || '',
  jwtSecret: process.env.JWT_SECRET || '',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1d',
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  allowStandaloneMongoFallback: nodeEnv === 'development' && process.env.ALLOW_STANDALONE_MONGO_FALLBACK === 'true',
  adminName: process.env.ADMIN_NAME || '',
  adminEmail: process.env.ADMIN_EMAIL || '',
  adminPassword: process.env.ADMIN_PASSWORD || '',
  ...mapAiEnvironment(process.env),
};
