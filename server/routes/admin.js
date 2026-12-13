import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { query } from '../db/pool.js';
import {
  hashPassword, publicUser, requireLoginMode, requireRole, ROLES, validatePasswordStrength,
} from '../auth/auth.js';
import { listTabs, serviceAccountEmail, sheetsConfigured } from '../sheets/googleSheets.js';
import { forceDeletions, runSync } from '../sync/syncEngine.js';
import { schedulerState } from '../sync/scheduler.js';
import { ah, HttpError } from '../util/http.js';

export const adminRouter = Router();

// ---------- Synchronisation ----------

function runDto(r) {
  return {
    id: r.id, trigger: r.trigger, status: r.status, startedAt: r.started_at, finishedAt: r.finished_at,
    durationMs: r.duration_ms, stats: r.stats, warnings: r.warnings, error: r.error, triggeredBy: r.triggered_by_name || null,
  };
}

// Managers may look at sync status; only admins can trigger or change anything.
adminRouter.get('/sync', requireRole('manager'), ah(async (_req, res) => {
  const { rows } = await query(
    `SELECT s.*, u.name AS triggered_by_name FROM sync_runs s LEFT JOIN users u ON u.id = s.triggered_by
      ORDER BY s.started_at DESC LIMIT 30`,
  );
  const id = config.google.spreadsheetId;
  res.json({
    configured: sheetsConfigured(),
    scheduler: schedulerState(),
    spreadsheetId: id ? `${id.slice(0, 6)}…${id.slice(-4)}` : null,
    tabs: config.google.tabs,
    serviceAccountEmail: serviceAccountEmail(),
    dateOrder: config.sync.dateOrder,
    runs: rows.map(runDto),
  });
}));

adminRouter.post('/sync', requireRole('admin'), ah(async (req, res) => {
  if (!sheetsConfigured()) throw new HttpError(400, 'Google Sheets is not configured yet (GOOGLE_SHEET_ID / GOOGLE_SERVICE_ACCOUNT_JSON).');
  const result = await runSync({ trigger: 'manual', userId: req.user.id });
  if (result.skipped) throw new HttpError(409, result.reason);
  res.json(result);
}));

adminRouter.post('/sync/check', requireRole('admin'), ah(async (_req, res) => {
  if (!sheetsConfigured()) throw new HttpError(400, 'Google Sheets is not configured yet (GOOGLE_SHEET_ID / GOOGLE_SERVICE_ACCOUNT_JSON).');
  try {
    const info = await listTabs();
    const expected = Object.values(config.google.tabs);
    res.json({ ok: true, title: info.title, tabs: info.tabs, missingTabs: expected.filter((t) => !info.tabs.includes(t)) });
  } catch (err) {
    throw new HttpError(502, err.message);
  }
}));

adminRouter.post('/sync/force-deletions', requireRole('admin'), ah(async (req, res) => {
  const { category } = z.object({ category: z.enum(['CARGO', 'CONTAINER']) }).parse(req.body);
  const deleted = await forceDeletions(category, null);
  res.json({ ok: true, deleted });
}));

// ---------- Users ----------

const userCreateSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  name: z.string().trim().min(1).max(100),
  role: z.enum(ROLES),
  password: z.string().max(200),
});

const userUpdateSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  role: z.enum(ROLES).optional(),
  isActive: z.boolean().optional(),
  password: z.string().max(200).optional(),
});

adminRouter.get('/users', requireLoginMode, requireRole('admin'), ah(async (_req, res) => {
  const { rows } = await query('SELECT * FROM users ORDER BY created_at ASC');
  res.json({ users: rows.map(publicUser) });
}));

adminRouter.post('/users', requireLoginMode, requireRole('admin'), ah(async (req, res) => {
  const body = userCreateSchema.parse(req.body);
  const problem = validatePasswordStrength(body.password);
  if (problem) throw new HttpError(400, problem);
  const exists = await query('SELECT 1 FROM users WHERE email = $1', [body.email]);
  if (exists.rowCount) throw new HttpError(409, 'A user with this email already exists.');
  const { rows } = await query(
    'INSERT INTO users (email, name, role, password_hash) VALUES ($1, $2, $3, $4) RETURNING *',
    [body.email, body.name, body.role, await hashPassword(body.password)],
  );
  res.status(201).json({ user: publicUser(rows[0]) });
}));

async function activeAdminCount() {
  const { rows } = await query(`SELECT count(*)::int AS n FROM users WHERE role = 'admin' AND is_active`);
  return rows[0].n;
}

adminRouter.patch('/users/:id', requireLoginMode, requireRole('admin'), ah(async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  const body = userUpdateSchema.parse(req.body);
  const { rows: found } = await query('SELECT * FROM users WHERE id = $1', [id]);
  const target = found[0];
  if (!target) throw new HttpError(404, 'User not found.');

  const losesAdmin = target.role === 'admin' && target.is_active &&
    ((body.role && body.role !== 'admin') || body.isActive === false);
  if (losesAdmin && (await activeAdminCount()) <= 1) {
    throw new HttpError(400, 'You cannot remove the last active administrator.');
  }
  if (id === req.user.id && (body.isActive === false || (body.role && body.role !== 'admin'))) {
    throw new HttpError(400, 'You cannot deactivate or demote your own account.');
  }

  const sets = [];
  const params = [id];
  const set = (col, val) => { params.push(val); sets.push(`${col} = $${params.length}`); };
  if (body.name !== undefined) set('name', body.name);
  if (body.role !== undefined) set('role', body.role);
  if (body.isActive !== undefined) set('is_active', body.isActive);
  if (body.password) {
    const problem = validatePasswordStrength(body.password);
    if (problem) throw new HttpError(400, problem);
    set('password_hash', await hashPassword(body.password));
  }
  if (!sets.length) return res.json({ user: publicUser(target) });
  // Any change to password, role or status signs that user out everywhere.
  if (body.password || body.role !== undefined || body.isActive !== undefined) sets.push('token_version = token_version + 1');
  sets.push('updated_at = now()');
  const { rows } = await query(`UPDATE users SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, params);
  res.json({ user: publicUser(rows[0]) });
}));

adminRouter.delete('/users/:id', requireLoginMode, requireRole('admin'), ah(async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (id === req.user.id) throw new HttpError(400, 'You cannot delete your own account.');
  const { rows } = await query('SELECT * FROM users WHERE id = $1', [id]);
  if (!rows[0]) throw new HttpError(404, 'User not found.');
  if (rows[0].role === 'admin' && rows[0].is_active && (await activeAdminCount()) <= 1) {
    throw new HttpError(400, 'You cannot delete the last active administrator.');
  }
  await query('DELETE FROM users WHERE id = $1', [id]);
  res.json({ ok: true });
}));

// ---------- Settings ----------

const calculatorSchema = z.object({
  currencyLabel: z.string().trim().min(1).max(20),
  usdToLocal: z.number().min(0).max(1e7),
  rmbToLocal: z.number().min(0).max(1e7),
  defaultDutyPercent: z.number().min(0).max(1000),
  defaultMarginPercent: z.number().min(0).max(1000),
});

adminRouter.get('/settings/calculator', requireRole('viewer'), ah(async (_req, res) => {
  const { rows } = await query(`SELECT value, updated_at FROM app_settings WHERE key = 'calculator'`);
  res.json({ settings: rows[0]?.value || {}, updatedAt: rows[0]?.updated_at || null });
}));

adminRouter.put('/settings/calculator', requireRole('admin'), ah(async (req, res) => {
  const value = calculatorSchema.parse(req.body);
  await query(
    `INSERT INTO app_settings (key, value, updated_at, updated_by) VALUES ('calculator', $1, now(), $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by`,
    [JSON.stringify(value), req.user.id],
  );
  res.json({ settings: value });
}));
