import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import db, { newId, DATA_DIR } from '../db.js';
import {
  requireAuth, signToken, setAuthCookie, clearAuthCookie,
  isEmail, passwordProblem, trimTo, rateLimit, asyncHandler, nowIso,
} from '../util.js';
import { sendMail } from '../mailer.js';

const router = Router();
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email });
const getProfile = (userId) => db.prepare('SELECT * FROM profiles WHERE user_id = ?').get(userId);

router.post('/register', rateLimit({ windowMs: 15 * 60 * 1000, max: 20 }), asyncHandler(async (req, res) => {
  const name = trimTo(req.body?.name, 80);
  const email = trimTo(req.body?.email, 254).toLowerCase();
  const password = String(req.body?.password ?? '');
  if (name.length < 2) return res.status(400).json({ error: { code: 'VALIDATION', message: 'Please enter your full name.' } });
  if (!isEmail(email)) return res.status(400).json({ error: { code: 'VALIDATION', message: 'Please enter a valid email address.' } });
  const pwProblem = passwordProblem(password);
  if (pwProblem) return res.status(400).json({ error: { code: 'VALIDATION', message: pwProblem } });

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) return res.status(409).json({ error: { code: 'EMAIL_TAKEN', message: 'An account with this email already exists. Try logging in instead.' } });

  const id = newId();
  const hash = await bcrypt.hash(password, 10);
  db.prepare('INSERT INTO users (id, name, email, password_hash) VALUES (?,?,?,?)').run(id, name, email, hash);
  db.prepare('INSERT INTO profiles (user_id) VALUES (?)').run(id);

  setAuthCookie(res, signToken({ sub: id }));
  res.status(201).json({ user: { id, name, email }, onboardingCompleted: false });
}));

router.post('/login', rateLimit({ windowMs: 15 * 60 * 1000, max: 20 }), asyncHandler(async (req, res) => {
  const email = trimTo(req.body?.email, 254).toLowerCase();
  const password = String(req.body?.password ?? '');
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  // Constant-ish behaviour: compare against a dummy hash when the user is missing.
  const hash = user?.password_hash || '$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinva';
  const ok = await bcrypt.compare(password, hash);
  if (!user || !ok) {
    return res.status(401).json({ error: { code: 'BAD_CREDENTIALS', message: 'Incorrect email or password.' } });
  }
  setAuthCookie(res, signToken({ sub: user.id }));
  const profile = getProfile(user.id);
  res.json({ user: publicUser(user), onboardingCompleted: Boolean(profile?.onboarding_completed) });
}));

router.post('/logout', (req, res) => {
  clearAuthCookie(res);
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  const user = db.prepare('SELECT id, name, email FROM users WHERE id = ?').get(req.userId);
  if (!user) { clearAuthCookie(res); return res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Account no longer exists.' } }); }
  res.json({ user, profile: getProfile(user.id) });
});

router.post('/forgot-password', rateLimit({ windowMs: 15 * 60 * 1000, max: 10 }), asyncHandler(async (req, res) => {
  const email = trimTo(req.body?.email, 254).toLowerCase();
  const user = isEmail(email) ? db.prepare('SELECT * FROM users WHERE email = ?').get(email) : null;
  // Always respond the same way — never reveal whether the email exists.
  if (user) {
    db.prepare('UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL').run(nowIso(), user.id);
    const raw = crypto.randomBytes(32).toString('hex');
    const expires = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    db.prepare('INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at) VALUES (?,?,?,?)').run(newId(), user.id, sha256(raw), expires);
    const origin = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
    await sendMail({
      to: user.email,
      subject: 'Reset your StudyBuddy password',
      text: `Hi ${user.name},\n\nUse this link within 30 minutes to reset your password:\n${origin}/reset-password?token=${raw}\n\nIf you did not request this, you can ignore this email.`,
    });
  }
  res.json({ ok: true, message: 'If an account exists for that email, a reset link has been sent. (Self-hosted installs log the link to the server console; set RESEND_API_KEY to deliver real email.)' });
}));

router.post('/reset-password', rateLimit({ windowMs: 15 * 60 * 1000, max: 10 }), asyncHandler(async (req, res) => {
  const token = String(req.body?.token ?? '');
  const password = String(req.body?.password ?? '');
  const pwProblem = passwordProblem(password);
  if (pwProblem) return res.status(400).json({ error: { code: 'VALIDATION', message: pwProblem } });
  const row = db.prepare('SELECT * FROM password_reset_tokens WHERE token_hash = ?').get(sha256(token));
  if (!row || row.used_at || new Date(row.expires_at) < new Date()) {
    return res.status(400).json({ error: { code: 'BAD_TOKEN', message: 'This reset link is invalid or has expired. Please request a new one.' } });
  }
  const hash = await bcrypt.hash(password, 10);
  db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(hash, nowIso(), row.user_id);
  db.prepare('UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL').run(nowIso(), row.user_id);
  res.json({ ok: true });
}));

router.post('/change-password', requireAuth, rateLimit({ windowMs: 15 * 60 * 1000, max: 10 }), asyncHandler(async (req, res) => {
  const current = String(req.body?.currentPassword ?? '');
  const next = String(req.body?.newPassword ?? '');
  const pwProblem = passwordProblem(next);
  if (pwProblem) return res.status(400).json({ error: { code: 'VALIDATION', message: pwProblem } });
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId);
  if (user?.password_hash === 'supabase-managed') {
    return res.status(400).json({ error: { code: 'USE_SUPABASE_AUTH', message: 'This account signs in with Supabase Auth. Use "Forgot password?" on the login page to change your password.' } });
  }
  const ok = user ? await bcrypt.compare(current, user.password_hash) : false;
  if (!ok) return res.status(400).json({ error: { code: 'BAD_CREDENTIALS', message: 'Your current password is incorrect.' } });
  db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(await bcrypt.hash(next, 10), nowIso(), user.id);
  res.json({ ok: true });
}));

// Account deletion: removes the user row; every owned record cascades away.
router.delete('/account', requireAuth, asyncHandler(async (req, res) => {
  const password = String(req.body?.password ?? '');
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId);
  let ok = false;
  if (user?.password_hash === 'supabase-managed') {
    // Identity already proven by the verified Supabase bearer token in requireAuth.
    ok = req.authVia === 'supabase';
  } else {
    ok = user ? await bcrypt.compare(password, user.password_hash) : false;
  }
  if (!ok) return res.status(400).json({ error: { code: 'BAD_CREDENTIALS', message: 'Your password is incorrect. Account was not deleted.' } });

  // Remove uploaded files from disk (best effort).
  try {
    const uploads = db.prepare('SELECT stored_name FROM uploaded_files WHERE user_id = ?').all(req.userId);
    for (const u of uploads) {
      if (u.stored_name) fs.rmSync(`${DATA_DIR}/uploads/${u.stored_name}`, { force: true });
    }
  } catch { /* ignore */ }

  db.prepare('DELETE FROM users WHERE id = ?').run(req.userId); // cascades to all owned tables
  clearAuthCookie(res);
  res.json({ ok: true });
}));

export default router;
