import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { requireAuth } from '../auth/auth.js';
import { normaliseName } from '../sheets/values.js';
import { ah } from '../util/http.js';

export const changesRouter = Router();

const schema = z.object({
  category: z.enum(['ALL', 'CARGO', 'CONTAINER']).optional().default('ALL'),
  type: z.enum(['all', 'added', 'modified', 'deleted', 'restored']).optional().default('all'),
  q: z.string().max(200).optional().default(''),
  days: z.preprocess((v) => (v === undefined || v === '' ? undefined : Number(v)), z.number().int().min(1).max(3650).optional()),
  page: z.preprocess((v) => (v === undefined ? 1 : Number(v)), z.number().int().min(1).max(100000)),
  pageSize: z.preprocess((v) => (v === undefined ? 50 : Number(v)), z.number().int().min(1).max(200)),
});

/**
 * History of changes picked up from the Google Sheet (like the sheet's own version history):
 * new rows, price/date changes, removed rows and rows that came back. Newest first.
 */
changesRouter.get('/changes', requireAuth, ah(async (req, res) => {
  const f = schema.parse(req.query);
  const params = [];
  const where = [];
  const add = (sql, value) => {
    params.push(value);
    where.push(sql.replace('?', `$${params.length}`));
  };
  if (f.category !== 'ALL') add('c.category = ?', f.category);
  if (f.type !== 'all') add('c.change_type = ?', f.type);
  if (f.days) add('c.created_at >= now() - make_interval(days => ?::int)', f.days);
  const q = normaliseName(f.q);
  if (q) add(`p.name_key LIKE ? ESCAPE '\\'`, `%${q.replace(/[\\%_]/g, (ch) => '\\' + ch)}%`);
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const [count, rows, totals] = await Promise.all([
    query(`SELECT count(*)::int AS n FROM change_log c JOIN products p ON p.id = c.product_id ${whereSql}`, params),
    query(
      `SELECT c.id, c.product_id, c.category, c.change_type, c.before, c.after, c.created_at, c.sync_run_id,
              p.name, p.is_deleted
         FROM change_log c JOIN products p ON p.id = c.product_id
         ${whereSql}
        ORDER BY c.created_at DESC, c.id DESC
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, f.pageSize, (f.page - 1) * f.pageSize],
    ),
    query(`
      SELECT count(*) FILTER (WHERE created_at >= now() - interval '24 hours')::int AS day,
             count(*) FILTER (WHERE created_at >= now() - interval '7 days')::int AS week,
             count(*)::int AS total
        FROM change_log`),
  ]);

  res.json({
    total: count.rows[0].n,
    page: f.page,
    pageSize: f.pageSize,
    counts: totals.rows[0],
    items: rows.rows.map((c) => ({
      id: c.id,
      productId: c.product_id,
      category: c.category,
      type: c.change_type,
      name: c.name,
      isDeleted: c.is_deleted,
      before: c.before,
      after: c.after,
      at: c.created_at,
      syncRunId: c.sync_run_id,
    })),
  });
}));
