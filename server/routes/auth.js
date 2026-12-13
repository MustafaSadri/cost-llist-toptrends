import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { query } from '../db/pool.js';
import {
  clearSession, hashPassword, issueSession, publicUser, requireAuth, requireLoginMode, validatePasswordStrength, verifyPassword,
} from '../auth/auth.js';
import { ah, HttpError } from '../util/http.js';

export const authRouter = Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => `${req.ip}|${String(req.body?.email || '').toLowerCase()}`,
  message: { error: 'Too many sign-in attempts. Please wait 15 minutes and try again.' },
});

let dummyHashPromise;
const dummyHash = () => (dummyHashPromise ??= hashPassword('placeholder-password-0'));

authRouter.post('/login', requireLoginMode, loginLimiter, ah(async (req, res) => {
  const body = z.object({ email: z.string().trim().toLowerCase().min(3).max(200), password: z.string().min(1).max(200) }).parse(req.body);
  const { rows } = await query('SELECT * FROM users WHERE email = $1', [body.email]);
  const user = rows[0];
  // Always run bcrypt so response time does not reveal whether the email exists.
  const ok = await verifyPassword(body.password, user?.password_hash || (await dummyHash()));
  if (!user || !ok) throw new HttpError(401, 'Incorrect email or password.');
  if (!user.is_active) throw new HttpError(403, 'This account has been deactivated. Contact your administrator.');
  await query('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id]);
  issueSession(res, user);
  res.json({ user: publicUser(user) });
}));

authRouter.post('/logout', (req, res) => {
  clearSession(res);
  res.json({ ok: true });
});

authRouter.get('/me', (req, res) => {
  res.json({ user: req.user ? publicUser(req.user) : null });
});

authRouter.post('/change-password', requireLoginMode, requireAuth, ah(async (req, res) => {
  const body = z.object({ currentPassword: z.string().min(1).max(200), newPassword: z.string().max(200) }).parse(req.body);
  if (!(await verifyPassword(body.currentPassword, req.user.password_hash))) {
    throw new HttpError(400, 'Your current password is incorrect.');
  }
  const problem = validatePasswordStrength(body.newPassword);
  if (problem) throw new HttpError(400, problem);
  const { rows } = await query(
    `UPDATE users SET password_hash = $2, token_version = token_version + 1, updated_at = now() WHERE id = $1 RETURNING *`,
    [req.user.id, await hashPassword(body.newPassword)],
  );
  issueSession(res, rows[0]); // keep this device signed in; other devices are signed out
  res.json({ ok: true });
}));
