import { Router } from 'express';
import { query } from '../db/pool.js';
import { requireRole } from '../auth/auth.js';
import { ah } from '../util/http.js';

export const analyticsRouter = Router();

const primary = (o) => {
  if (!o) return null;
  for (const k of ['rate', 'dollar', 'rmb']) {
    const v = o[k];
    if (typeof v === 'number' && v !== 0) return { key: k, value: v };
  }
  return null;
};

analyticsRouter.get('/analytics', requireRole('manager'), ah(async (_req, res) => {
  const [totals, monthly, activity, recent, stale, cross, syncHistory, movers] = await Promise.all([
    query(`
      SELECT category,
             count(*) FILTER (WHERE NOT is_deleted)::int AS active,
             count(*) FILTER (WHERE is_deleted)::int AS deleted,
             count(*) FILTER (WHERE NOT is_deleted AND rate IS NULL AND dollar IS NULL AND rmb IS NULL)::int AS no_price,
             count(*) FILTER (WHERE NOT is_deleted AND date_updated >= current_date - 30)::int AS updated_30d,
             count(*) FILTER (WHERE NOT is_deleted AND last_changed_at >= now() - interval '7 days')::int AS changed_7d,
             round(avg(rate) FILTER (WHERE NOT is_deleted), 2) AS avg_rate,
             round(avg(dollar) FILTER (WHERE NOT is_deleted), 2) AS avg_dollar,
             round(avg(rmb) FILTER (WHERE NOT is_deleted), 2) AS avg_rmb,
             max(date_updated) FILTER (WHERE NOT is_deleted) AS latest_date
        FROM products GROUP BY category`),
    query(`
      SELECT to_char(date_trunc('month', date_updated), 'YYYY-MM') AS month, category, count(*)::int AS n
        FROM products
       WHERE NOT is_deleted AND date_updated >= date_trunc('month', current_date) - interval '11 months'
       GROUP BY 1, 2 ORDER BY 1`),
    query(`
      SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS day, change_type, count(*)::int AS n
        FROM change_log WHERE created_at >= now() - interval '30 days'
       GROUP BY 1, 2 ORDER BY 1`),
    query(`
      SELECT c.id, c.product_id, c.category, c.change_type, c.before, c.after, c.created_at, p.name
        FROM change_log c JOIN products p ON p.id = c.product_id
       ORDER BY c.created_at DESC LIMIT 30`),
    query(`
      SELECT id, category, name, date_updated FROM products
       WHERE NOT is_deleted AND date_updated IS NOT NULL ORDER BY date_updated ASC LIMIT 10`),
    query(`
      SELECT a.id AS cargo_id, b.id AS container_id, a.name, a.rate AS cargo_rate, b.rate AS container_rate,
             a.dollar AS cargo_dollar, b.dollar AS container_dollar, a.rmb AS cargo_rmb, b.rmb AS container_rmb
        FROM products a JOIN products b ON a.name_key = b.name_key
       WHERE a.category = 'CARGO' AND b.category = 'CONTAINER' AND NOT a.is_deleted AND NOT b.is_deleted
       ORDER BY a.name_key`),
    query(`
      SELECT id, status, trigger, started_at, duration_ms FROM sync_runs
       ORDER BY started_at DESC LIMIT 40`),
    query(`
      SELECT c.product_id, c.category, c.before, c.after, c.created_at, p.name
        FROM change_log c JOIN products p ON p.id = c.product_id
       WHERE c.change_type = 'modified' AND c.created_at >= now() - interval '90 days' AND NOT p.is_deleted
       ORDER BY c.created_at DESC LIMIT 3000`),
  ]);

  // Price movers: compare the main price (Rate, else Dollar, else RMB) before/after each change.
  const latestPerProduct = new Map();
  for (const c of movers.rows) {
    const b = primary(c.before);
    const a = c.after?.[b?.key];
    if (!b || typeof a !== 'number' || a === b.value) continue;
    if (latestPerProduct.has(c.product_id)) continue;
    latestPerProduct.set(c.product_id, {
      productId: c.product_id, category: c.category, name: c.name, field: b.key,
      before: b.value, after: a, changePct: ((a - b.value) / Math.abs(b.value)) * 100, at: c.created_at,
    });
  }
  const moverList = [...latestPerProduct.values()];
  const increases = moverList.filter((m) => m.changePct > 0).sort((x, y) => y.changePct - x.changePct).slice(0, 8);
  const decreases = moverList.filter((m) => m.changePct < 0).sort((x, y) => x.changePct - y.changePct).slice(0, 8);

  const crossRows = cross.rows.map((r) => {
    const pick = ['rate', 'dollar', 'rmb'].find((k) => r[`cargo_${k}`] && r[`container_${k}`]);
    const diffPct = pick ? ((r[`container_${pick}`] - r[`cargo_${pick}`]) / Math.abs(r[`cargo_${pick}`])) * 100 : null;
    return {
      name: r.name, cargoId: r.cargo_id, containerId: r.container_id, field: pick || null,
      cargo: pick ? r[`cargo_${pick}`] : null, container: pick ? r[`container_${pick}`] : null, diffPct,
    };
  });

  res.json({
    totals: Object.fromEntries(totals.rows.map((t) => [t.category, {
      active: t.active, deleted: t.deleted, noPrice: t.no_price, updated30d: t.updated_30d, changed7d: t.changed_7d,
      avgRate: t.avg_rate, avgDollar: t.avg_dollar, avgRmb: t.avg_rmb, latestDate: t.latest_date,
    }])),
    monthly: monthly.rows,
    activity: activity.rows,
    recentChanges: recent.rows.map((c) => ({
      id: c.id, productId: c.product_id, category: c.category, type: c.change_type, name: c.name,
      before: c.before, after: c.after, at: c.created_at,
    })),
    stale: stale.rows.map((s) => ({ id: s.id, category: s.category, name: s.name, dateUpdated: s.date_updated })),
    crossCategory: {
      count: crossRows.length,
      items: crossRows.filter((r) => r.diffPct !== null).sort((a, b) => Math.abs(b.diffPct) - Math.abs(a.diffPct)).slice(0, 12),
    },
    movers: { increases, decreases },
    syncHistory: syncHistory.rows.reverse().map((s) => ({ id: s.id, status: s.status, trigger: s.trigger, startedAt: s.started_at, durationMs: s.duration_ms })),
  });
}));
