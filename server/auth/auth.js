import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { query } from '../db/pool.js';
import { HttpError } from '../util/http.js';

export const COOKIE_NAME = 'ci_session';
export const ROLES = ['admin', 'manager', 'viewer'];
const ROLE_RANK = { viewer: 1, manager: 2, admin: 3 };

export const hashPassword = (pw) => bcrypt.hash(pw, 12);
export const verifyPassword = (pw, hash) => bcrypt.compare(pw, hash);

export function validatePasswordStrength(pw) {
  if (typeof pw !== 'string' || pw.length < 8) return 'Password must be at least 8 characters.';
  if (pw.length > 200) return 'Password is too long.';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Password must contain letters and numbers.';
  return null;
}

/** The visitor used when LOGIN_REQUIRED=false: full access, but no account to manage. */
export const GUEST_USER = Object.freeze({
  id: null,
  email: '',
  name: 'Guest',
  role: 'admin',
  is_active: true,
  token_version: 0,
  created_at: null,
  last_login_at: null,
  guest: true,
});

export function publicUser(u) {
  return {
    guest: Boolean(u.guest),
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    isActive: u.is_active,
    createdAt: u.created_at,
    lastLoginAt: u.last_login_at,
  };
}

export function issueSession(res, user) {
  const token = jwt.sign({ sub: user.id, tv: user.token_version }, config.jwtSecret, {
    expiresIn: `${config.sessionDays}d`,
  });
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: config.isProduction,
    sameSite: 'lax',
    maxAge: config.sessionDays * 86400_000,
    path: '/',
  });
}

export function clearSession(res) {
  res.clearCookie(COOKIE_NAME, { path: '/' });
}

/** Loads the signed-in user (if any) on every API request. */
export async function loadUser(req, _res, next) {
  if (!config.loginRequired) {
    req.user = GUEST_USER;
    return next();
  }
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) return next();
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    const { rows } = await query('SELECT * FROM users WHERE id = $1', [payload.sub]);
    const user = rows[0];
    if (user && user.is_active && user.token_version === payload.tv) req.user = user;
  } catch {
    // invalid / expired token: treated as signed out
  }
  next();
}

export function requireAuth(req, _res, next) {
  if (!req.user) return next(new HttpError(401, 'Please sign in.'));
  next();
}

export function requireRole(minRole) {
  return (req, _res, next) => {
    if (!req.user) return next(new HttpError(401, 'Please sign in.'));
    if (ROLE_RANK[req.user.role] < ROLE_RANK[minRole]) {
      return next(new HttpError(403, 'You do not have permission for this action.'));
    }
    next();
  };
}

/** Blocks account features (users, passwords) while the login is switched off. */
export function requireLoginMode(_req, _res, next) {
  if (!config.loginRequired) {
    return next(new HttpError(400, 'Login is switched off (LOGIN_REQUIRED=false), so user accounts are not used.'));
  }
  next();
}

/**
 * CSRF protection: state-changing requests must carry a custom header, which browsers
 * do not allow other websites to add. Combined with SameSite cookies this blocks CSRF.
 */
export function csrfGuard(req, _res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('x-requested-with') !== 'cost-intelligence') {
    return next(new HttpError(403, 'Request blocked (missing security header).'));
  }
  next();
}
