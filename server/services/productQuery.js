import { z } from 'zod';
import { query } from '../db/pool.js';
import { normaliseName } from '../sheets/values.js';

const num = z.preprocess((v) => (v === '' || v === undefined || v === null ? undefined : Number(v)), z.number().finite().optional());
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('').transform(() => undefined));

export const filterSchema = z.object({
  q: z.string().max(200).optional().default(''),
  category: z.enum(['ALL', 'CARGO', 'CONTAINER']).optional().default('ALL'),
  sort: z.enum(['relevance', 'name', 'rate', 'dollar', 'rmb', 'date', 'changed']).optional().default('date'),
  dir: z.enum(['asc', 'desc']).optional(),
  rateMin: num, rateMax: num,
  dollarMin: num, dollarMax: num,
  rmbMin: num, rmbMax: num,
  dateFrom: isoDate, dateTo: isoDate,
  changedDays: z.preprocess((v) => (v === '' || v === undefined ? undefined : Number(v)), z.number().int().min(1).max(3650).optional()),
  status: z.enum(['active', 'deleted', 'all']).optional().default('active'),
  missingPrice: z.enum(['any', 'only', 'exclude']).optional().default('any'),
  page: z.preprocess((v) => (v === undefined ? 1 : Number(v)), z.number().int().min(1).max(100000)),
  pageSize: z.preprocess((v) => (v === undefined ? 25 : Number(v)), z.number().int().min(1).max(200)),
});

const SORT_COLUMNS = {
  name: 'p.name_key',
  rate: 'p.rate',
  dollar: 'p.dollar',
  rmb: 'p.rmb',
  date: 'p.date_updated',
  changed: 'p.last_changed_at',
};

export const PRODUCT_COLUMNS = `p.id, p.category, p.name, p.rate, p.dollar, p.rmb, p.rate_text, p.dollar_text, p.rmb_text,
  p.date_updated, p.date_text, p.section_date, p.sheet_row, p.occurrences, p.is_deleted, p.deleted_at,
  p.first_seen_at, p.last_changed_at`;

export function toProductDto(r) {
  return {
    id: r.id,
    category: r.category,
    name: r.name,
    rate: r.rate,
    dollar: r.dollar,
    rmb: r.rmb,
    rateText: r.rate_text,
    dollarText: r.dollar_text,
    rmbText: r.rmb_text,
    dateUpdated: r.date_updated,
    dateText: r.date_text,
    sectionDate: r.section_date,
    sheetRow: r.sheet_row,
    occurrences: r.occurrences,
    isDeleted: r.is_deleted,
    deletedAt: r.deleted_at,
    firstSeenAt: r.first_seen_at,
    lastChangedAt: r.last_changed_at,
    ...(r.history_count !== undefined ? { historyCount: r.history_count } : {}),
  };
}

const escapeLike = (s) => s.replace(/[\\%_]/g, (c) => '\\' + c);

/**
 * Builds the WHERE clause for one category, or for both when category = 'ALL' (each row keeps
 * its own category: records are listed together, never merged). `fuzzy` switches the text
 * match from "contains every word" to trigram similarity (used when nothing matches).
 */
function buildWhere(f, category, fuzzy) {
  const params = [];
  const where = ['TRUE'];
  if (category !== 'ALL') {
    params.push(category);
    where.push('p.category = $1');
  }
  const add = (sql, value) => {
    params.push(value);
    where.push(sql.replace('?', `$${params.length}`));
  };
  if (f.status === 'active') where.push('p.is_deleted = FALSE');
  else if (f.status === 'deleted') where.push('p.is_deleted = TRUE');

  const q = normaliseName(f.q);
  if (q) {
    if (fuzzy) {
      add('word_similarity(?, p.name_key) >= 0.35', q);
    } else {
      for (const token of q.split(' ').slice(0, 8)) add(`p.name_key LIKE ? ESCAPE '\\'`, `%${escapeLike(token)}%`);
    }
  }
  for (const k of ['rate', 'dollar', 'rmb']) {
    if (f[`${k}Min`] !== undefined) add(`p.${k} >= ?`, f[`${k}Min`]);
    if (f[`${k}Max`] !== undefined) add(`p.${k} <= ?`, f[`${k}Max`]);
  }
  if (f.dateFrom) add('p.date_updated >= ?', f.dateFrom);
  if (f.dateTo) add('p.date_updated <= ?', f.dateTo);
  if (f.changedDays) add('p.last_changed_at >= now() - make_interval(days => ?::int)', f.changedDays);
  if (f.missingPrice === 'only') where.push('(p.rate IS NULL AND p.dollar IS NULL AND p.rmb IS NULL)');
  if (f.missingPrice === 'exclude') where.push('(p.rate IS NOT NULL OR p.dollar IS NOT NULL OR p.rmb IS NOT NULL)');
  return { where: where.join(' AND '), params, q };
}

function buildOrder(f, q, params, fuzzy) {
  const sort = f.sort === 'relevance' && !q ? 'date' : f.sort;
  if (sort === 'relevance') {
    params.push(q);
    const i = params.length;
    if (fuzzy) return `word_similarity($${i}, p.name_key) DESC, p.name_key ASC`;
    params.push(`${escapeLike(q)}%`);
    const j = params.length;
    return `CASE WHEN p.name_key = $${i} THEN 0 WHEN p.name_key LIKE $${j} ESCAPE '\\' THEN 1 ELSE 2 END,
         similarity(p.name_key, $${i}) DESC, p.name_key ASC`;
  }
  const defaultDir = ['date', 'changed'].includes(sort) ? 'desc' : 'asc';
  const dir = (f.dir || defaultDir) === 'desc' ? 'DESC' : 'ASC';
  // Newest first by DATE UPDATED; items with the same (or no) date: the row added last in the sheet first.
  if (sort === 'date') return `p.date_updated ${dir} NULLS LAST, p.sheet_row ${dir === 'DESC' ? 'DESC' : 'ASC'}, p.name_key ASC`;
  return `${SORT_COLUMNS[sort]} ${dir} NULLS LAST, p.name_key ASC`;
}

/** Search one category ('CARGO' / 'CONTAINER') or both mixed ('ALL'). Returns { items, total, page, pageSize, fuzzy }. */
export async function searchCategory(f, category, { limit, offset, withHistoryCount = true } = {}) {
  const pageSize = limit ?? f.pageSize;
  const off = offset ?? (f.page - 1) * f.pageSize;
  for (const fuzzy of [false, true]) {
    const { where, params, q } = buildWhere(f, category, fuzzy);
    if (fuzzy && (!q || q.length < 3)) break;
    const countRes = await query(`SELECT count(*)::int AS n FROM products p WHERE ${where}`, params);
    const total = countRes.rows[0].n;
    if (total === 0 && !fuzzy && q) continue; // nothing contains these words: try a fuzzy (typo-tolerant) match
    const order = buildOrder(f, q, params, fuzzy);
    params.push(pageSize, off);
    const histSql = withHistoryCount
      ? ', (SELECT count(*)::int FROM price_history h WHERE h.product_id = p.id) AS history_count'
      : '';
    const { rows } = await query(
      `SELECT ${PRODUCT_COLUMNS}${histSql} FROM products p WHERE ${where}
        ORDER BY ${order} LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    return { items: rows.map(toProductDto), total, page: f.page, pageSize, fuzzy };
  }
  return { items: [], total: 0, page: f.page, pageSize, fuzzy: false };
}

export function categoriesFor(f) {
  return f.category === 'ALL' ? ['CARGO', 'CONTAINER'] : [f.category];
}
