import { Router } from 'express';
import { query } from '../db/pool.js';
import { requireAuth } from '../auth/auth.js';
import { categoriesFor, filterSchema, PRODUCT_COLUMNS, searchCategory, toProductDto } from '../services/productQuery.js';
import { schedulerState } from '../sync/scheduler.js';
import { sheetsConfigured } from '../sheets/googleSheets.js';
import { ah, HttpError } from '../util/http.js';

export const productsRouter = Router();
productsRouter.use(requireAuth);

const canSeeDeleted = (user) => user.role !== 'viewer';

/**
 * Main search. category=ALL returns one combined newest-first list (every row keeps its own
 * CARGO/CONTAINER label); CARGO or CONTAINER returns only that tab.
 */
productsRouter.get('/products', ah(async (req, res) => {
  const f = filterSchema.parse(req.query);
  if (!canSeeDeleted(req.user)) f.status = 'active';
  res.json({ groups: { [f.category]: await searchCategory(f, f.category) } });
}));

/** Autocomplete suggestions (fast, small). */
productsRouter.get('/products/suggest', ah(async (req, res) => {
  // Suggestions are ordered newest DATE UPDATED first, like the main results.
  const f = filterSchema.parse({ q: req.query.q, category: req.query.category, pageSize: 6, sort: 'date', dir: 'desc' });
  if (!f.q.trim()) return res.json({ suggestions: [] });
  const suggestions = [];
  for (const category of categoriesFor(f)) {
    const r = await searchCategory(f, category, { limit: f.category === 'ALL' ? 6 : 10, offset: 0, withHistoryCount: false });
    suggestions.push(...r.items.map((p) => ({
      id: p.id, name: p.name, category: p.category, rate: p.rate, dollar: p.dollar, rmb: p.rmb, dateUpdated: p.dateUpdated, sheetRow: p.sheetRow,
    })));
  }
  // Merge Cargo + Container suggestions into one newest-first list.
  suggestions.sort((a, b) => (b.dateUpdated || '').localeCompare(a.dateUpdated || '') || (b.sheetRow || 0) - (a.sheetRow || 0));
  res.json({ suggestions });
}));

/** Product details: current values, full price history, change log, and the same item in the other category. */
productsRouter.get('/products/:id', ah(async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isFinite(id)) throw new HttpError(400, 'Invalid product id.');
  const { rows } = await query(`SELECT ${PRODUCT_COLUMNS}, p.name_key FROM products p WHERE p.id = $1`, [id]);
  const p = rows[0];
  if (!p || (p.is_deleted && !canSeeDeleted(req.user))) throw new HttpError(404, 'Product not found.');

  const [history, changes, counterpart] = await Promise.all([
    query(
      `SELECT id, rate, dollar, rmb, date_updated, source, sheet_row, observed_at FROM price_history
        WHERE product_id = $1 ORDER BY date_updated ASC NULLS FIRST, observed_at ASC, id ASC`,
      [id],
    ),
    query(
      `SELECT id, change_type, before, after, created_at FROM change_log WHERE product_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [id],
    ),
    query(
      `SELECT ${PRODUCT_COLUMNS} FROM products p WHERE p.name_key = $1 AND p.category <> $2 AND p.is_deleted = FALSE`,
      [p.name_key, p.category],
    ),
  ]);

  res.json({
    product: toProductDto(p),
    history: history.rows.map((h) => ({
      id: h.id, rate: h.rate, dollar: h.dollar, rmb: h.rmb, dateUpdated: h.date_updated,
      source: h.source, sheetRow: h.sheet_row, observedAt: h.observed_at,
    })),
    changes: changes.rows.map((c) => ({ id: c.id, type: c.change_type, before: c.before, after: c.after, at: c.created_at })),
    counterpart: counterpart.rows[0] ? toProductDto(counterpart.rows[0]) : null,
  });
}));

/** Header summary: counts and sync status (visible to every signed-in user). */
productsRouter.get('/summary', ah(async (_req, res) => {
  const [counts, lastRun, lastSuccess] = await Promise.all([
    query(`SELECT category, count(*) FILTER (WHERE NOT is_deleted)::int AS active, max(last_changed_at) AS last_changed
             FROM products GROUP BY category`),
    query('SELECT id, status, started_at, finished_at, error, warnings FROM sync_runs ORDER BY started_at DESC LIMIT 1'),
    query(`SELECT finished_at FROM sync_runs WHERE status IN ('success','partial') ORDER BY started_at DESC LIMIT 1`),
  ]);
  const byCat = Object.fromEntries(counts.rows.map((r) => [r.category, { active: r.active, lastChanged: r.last_changed }]));
  const run = lastRun.rows[0];
  res.json({
    counts: { CARGO: byCat.CARGO?.active || 0, CONTAINER: byCat.CONTAINER?.active || 0 },
    sync: {
      configured: sheetsConfigured(),
      ...schedulerState(),
      lastRun: run
        ? { id: run.id, status: run.status, startedAt: run.started_at, finishedAt: run.finished_at, hasError: Boolean(run.error), warningCount: run.warnings?.length || 0 }
        : null,
      lastSuccessAt: lastSuccess.rows[0]?.finished_at || null,
    },
  });
}));
