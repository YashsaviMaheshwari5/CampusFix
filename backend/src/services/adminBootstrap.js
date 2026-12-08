import User from '../models/User.js';
import { hashPassword } from '../utils/password.js';

const emailPattern = /^\S+@\S+\.\S+$/;

export function validateAdminBootstrapConfig({ nodeEnv, mongoUri, name, email, password }) {
  if (nodeEnv !== 'development') throw new Error('Admin bootstrap is permitted only in development mode.');
  if (!mongoUri) throw new Error('MONGODB_URI must point to the local campusfix development database.');
  if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 100) throw new Error('ADMIN_NAME must contain 2–100 characters.');
  if (typeof email !== 'string' || !emailPattern.test(email.trim())) throw new Error('ADMIN_EMAIL must be a valid email address.');
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) throw new Error('ADMIN_PASSWORD must contain 8–128 characters.');

  let uri;
  try { uri = new URL(mongoUri); } catch { throw new Error('MONGODB_URI must be a valid local MongoDB URI.'); }
  const hostname = uri.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const databaseName = decodeURIComponent(uri.pathname.replace(/^\//, ''));
  if (uri.protocol !== 'mongodb:' || !['localhost', '127.0.0.1', '::1'].includes(hostname) || databaseName !== 'campusfix') {
    throw new Error('Admin bootstrap is restricted to mongodb://localhost or 127.0.0.1 using the campusfix database.');
  }

  return {
    name: name.trim(),
    email: email.trim().toLowerCase(),
    password,
  };
}

export async function createFirstAdmin({ name, email, password, UserModel = User }) {
  const normalizedEmail = email.trim().toLowerCase();
  if (await UserModel.exists({ email: normalizedEmail })) {
    const error = new Error('An account already uses ADMIN_EMAIL. No account was modified.');
    error.code = 'ADMIN_EMAIL_IN_USE';
    throw error;
  }
  if (await UserModel.exists({ role: 'admin' })) {
    const error = new Error('An administrator already exists. First-admin bootstrap can only run once.');
    error.code = 'ADMIN_ALREADY_EXISTS';
    throw error;
  }

  const passwordHash = await hashPassword(password);
  let user;
  try {
    user = await UserModel.create({
      name: name.trim(),
      email: normalizedEmail,
      passwordHash,
      role: 'admin',
    });
  } catch (error) {
    if (error.code === 11000 && error.keyPattern?.email) {
      const duplicate = new Error('An account already uses ADMIN_EMAIL. No account was modified.');
      duplicate.code = 'ADMIN_EMAIL_IN_USE';
      throw duplicate;
    }
    throw error;
  }

  return { id: String(user._id), role: user.role };
}
