// Express app: Node HTTP requests ka middleware -> route -> response lifecycle yahan configure hota hai.
// express.json() JSON request body parse karta hai; middleware request inspect/modify ya next() se aage bhejta hai.
// REST API router, not-found handler aur centralized error middleware yahan mount kiye gaye hain.
// cors , helmet aur cookie-parser security aur cross-origin requests ke liye; rateLimit brute-force login attempts ko limit karta hai.
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { rateLimit } from 'express-rate-limit';
import api from './routes/api.js';
import { env } from './config/env.js';
import { notFound, errorHandler } from './middleware/errors.js';
import './services/notificationService.js';

export const app = express();
app.disable('x-powered-by');
app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));
app.use(cors({ origin: env.clientOrigins, credentials: true, methods: ['GET', 'POST', 'PATCH', 'DELETE'] }));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use((req, res, next) => {
  console.info(`${new Date().toISOString()} ${req.method} ${req.path}`);
  const origin = req.get('origin');
  if (['POST', 'PATCH', 'DELETE'].includes(req.method) && req.path.startsWith('/api/') && req.path !== '/api/auth/login' && req.path !== '/api/auth/register' && req.path !== '/api/auth/logout' && origin && !env.clientOrigins.includes(origin)) return res.status(403).json({ success: false, error: { code: 'INVALID_ORIGIN', message: 'Request origin is not allowed.' } });
  next();
});
app.use(['/api/auth/login', '/api/auth/register'], rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.nodeEnv === 'production' ? 30 : 200,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many authentication attempts. Please wait a few minutes and try again.' } },
}));
app.use(['/api/ai', '/api/admin/ai'], rateLimit({ windowMs: 15 * 60 * 1000, limit: 12, standardHeaders: 'draft-8', legacyHeaders: false }));
app.use('/api', api);
app.use(notFound);
app.use(errorHandler);
