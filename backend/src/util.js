// Small shared helpers: validation, auth middleware, rate limiting.
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { supabaseConfigured, verifySupabaseToken, provisionLocalUser } from './supabase.js';

// ---- JWT secret -------------------------------------------------------------
// Never hardcode a secret. In production you MUST set JWT_SECRET. For local
// development we generate an ephemeral one (existing sessions reset on restart).
export const JWT_SECRET =
  process.env.JWT_SECRET || (() => {
    if (process.env.NODE_ENV === 'production') {
      console.warn('[security] JWT_SECRET is not set — using an ephemeral random secret. Set JWT_SECRET in your environment for production!');
    } else {
      console.warn('[security] JWT_SECRET not set; using an ephemeral dev secret (sessions reset on restart).');
    }
    return crypto.randomBytes(32).toString('hex');
  })();

export function signToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '30d' });
}

// ---- Cookie-based auth middleware -------------------------------------------
function readToken(req) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) return header.slice(7);
  const cookie = req.headers.cookie || '';
  for (const part of cookie.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === 'sb_token') return decodeURIComponent(v.join('='));
  }
  return null;
}

// Express 4 does not catch async middleware rejections — wrap everything.
async function requireAuthAsync(req, res, next) {
  const header = req.headers.authorization || '';
  const token = readToken(req);
  if (!token) return res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Please log in to continue.' } });

  // Preferred path: a Supabase access token (browser signs in via Supabase Auth).
  if (header.startsWith('Bearer ') && supabaseConfigured) {
    const supa = await verifySupabaseToken(token);
    if (!supa) {
      return res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Your session has expired. Please log in again.' } });
    }
    const local = provisionLocalUser(supa);
    req.userId = local.id;
    req.authVia = 'supabase';
    return next();
  }

  // Fallback path: legacy first-party JWT cookie (or Bearer when Supabase is off).
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.userId = payload.sub;
    req.authVia = 'legacy';
    next();
  } catch {
    return res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Your session has expired. Please log in again.' } });
  }
}

export function requireAuth(req, res, next) {
  Promise.resolve().then(() => requireAuthAsync(req, res, next)).catch(next);
}

export function setAuthCookie(res, token) {
  const secure = process.env.COOKIE_SECURE === 'true' || process.env.NODE_ENV === 'production';
  const parts = [
    `sb_token=${encodeURIComponent(token)}`,
    'Path=/', 'HttpOnly', 'SameSite=Lax',
    `Max-Age=${30 * 24 * 3600}`,
  ];
  if (secure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearAuthCookie(res) {
  res.setHeader('Set-Cookie', 'sb_token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
}

// ---- Validation helpers -----------------------------------------------------
export const isEmail = (s) => typeof s === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s) && s.length <= 254;
export const isTime = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
export const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
export const isUUID = (s) => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
export const trimTo = (s, max) => String(s ?? '').trim().slice(0, max);

export function passwordProblem(pw) {
  if (typeof pw !== 'string' || pw.length < 8) return 'Password must be at least 8 characters long.';
  if (pw.length > 128) return 'Password is too long (max 128 characters).';
  if (!/[a-zA-Z]/.test(pw) || !/[0-9]/.test(pw)) return 'Password must contain at least one letter and one number.';
  return null;
}

export function clampInt(v, min, max, fallback) {
  const n = Number.parseInt(v, 10);
  if (Number.isNaN(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function httpError(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

export const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// ---- Naive in-memory rate limiter (per IP) ----------------------------------
const buckets = new Map();
export function rateLimit({ windowMs = 15 * 60 * 1000, max = 30 } = {}) {
  return (req, res, next) => {
    const key = `${req.ip || req.socket.remoteAddress || 'unknown'}:${req.baseUrl}${req.path}`;
    const now = Date.now();
    const hits = (buckets.get(key) || []).filter((t) => now - t < windowMs);
    if (hits.length >= max) {
      return res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Too many attempts. Please wait a few minutes and try again.' } });
    }
    hits.push(now);
    buckets.set(key, hits);
    next();
  };
}

// ---- Timestamps --------------------------------------------------------------
export const nowIso = () => new Date().toISOString();
