import crypto from 'node:crypto';
import { CATEGORIES, config } from '../config.js';
import { pool, withTransaction } from '../db/pool.js';
import { groupByProduct, parseTab } from '../sheets/parser.js';
import { fetchTab } from '../sheets/googleSheets.js';
import { logger } from '../util/logger.js';

const SYNC_LOCK_ID = 8834121; // Postgres advisory lock: only one sync at a time, across all servers

const hash = (obj) => crypto.createHash('sha1').update(JSON.stringify(obj)).digest('hex');

export function priceFingerprint(r) {
  return hash([r.rate, r.dollar, r.rmb, r.dateUpdated, r.rateText, r.dollarText, r.rmbText]);
}

export function rowHash(r) {
  return hash([r.name, r.rate, r.dollar, r.rmb, r.rateText, r.dollarText, r.rmbText, r.dateUpdated, r.dateText]);
}

function snapshot(r) {
  return {
    name: r.name,
    rate: r.rate ?? null,
    dollar: r.dollar ?? null,
    rmb: r.rmb ?? null,
    rateText: r.rateText ?? r.rate_text ?? null,
    dollarText: r.dollarText ?? r.dollar_text ?? null,
    rmbText: r.rmbText ?? r.rmb_text ?? null,
    dateUpdated: r.dateUpdated ?? r.date_updated ?? null,
    sheetRow: r.sheetRow ?? r.sheet_row ?? null,
  };
}

/**
 * Applies the parsed records of ONE tab to the database inside one transaction.
 * Only rows with category = `category` are ever read or written here, so CARGO and
 * CONTAINER can never overwrite each other.
 */
export async function applyCategory(category, records, runId) {
  const counts = { added: 0, modified: 0, deleted: 0, restored: 0, unchanged: 0, historyAdded: 0, duplicateRows: 0, deletionsSkipped: 0 };
  const warnings = [];
  const groups = groupByProduct(records);

  await withTransaction(async (db) => {
    const { rows: existingRows } = await db.query(
      `SELECT id, name, name_key, rate, dollar, rmb, rate_text, dollar_text, rmb_text, date_updated,
              row_hash, price_fingerprint, is_deleted
         FROM products WHERE category = $1 FOR UPDATE`,
      [category],
    );
    const existing = new Map(existingRows.map((r) => [r.name_key, r]));
    const initialImport = existingRows.length === 0;

    const { rows: histRows } = await db.query('SELECT product_id, fingerprint FROM price_history WHERE category = $1', [category]);
    const history = new Map();
    for (const h of histRows) {
      if (!history.has(h.product_id)) history.set(h.product_id, new Set());
      history.get(h.product_id).add(h.fingerprint);
    }

    const insertHistory = async (productId, rec, source) => {
      const fp = priceFingerprint(rec);
      await db.query(
        `INSERT INTO price_history (product_id, category, rate, dollar, rmb, date_updated, fingerprint, source, sheet_row)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [productId, category, rec.rate, rec.dollar, rec.rmb, rec.dateUpdated, fp, source, rec.sheetRow],
      );
      if (!history.has(productId)) history.set(productId, new Set());
      history.get(productId).add(fp);
      counts.historyAdded++;
    };

    const logChange = (productId, type, before, after) =>
      db.query(
        `INSERT INTO change_log (sync_run_id, product_id, category, change_type, before, after)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [runId, productId, category, type, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null],
      );

    for (const group of groups) {
      const cur = group.current;
      const rh = rowHash(cur);
      const pf = priceFingerprint(cur);
      counts.duplicateRows += group.occurrences - 1;
      const prev = existing.get(group.nameKey);
      let productId;

      if (!prev) {
        const { rows } = await db.query(
          `INSERT INTO products (category, name, name_key, rate, dollar, rmb, rate_text, dollar_text, rmb_text,
                                 date_updated, date_text, section_date, sheet_row, occurrences, row_hash, price_fingerprint)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
          [category, cur.name, cur.nameKey, cur.rate, cur.dollar, cur.rmb, cur.rateText, cur.dollarText, cur.rmbText,
            cur.dateUpdated, cur.dateText, cur.sectionDate, cur.sheetRow, group.occurrences, rh, pf],
        );
        productId = rows[0].id;
        counts.added++;
        if (!initialImport) await logChange(productId, 'added', null, snapshot(cur));
      } else {
        productId = prev.id;
        const changed = prev.row_hash !== rh;
        await db.query(
          `UPDATE products SET name=$2, rate=$3, dollar=$4, rmb=$5, rate_text=$6, dollar_text=$7, rmb_text=$8,
                  date_updated=$9, date_text=$10, section_date=$11, sheet_row=$12, occurrences=$13,
                  row_hash=$14, price_fingerprint=$15, is_deleted=FALSE, deleted_at=NULL, last_seen_at=now()
                  ${changed || prev.is_deleted ? ', last_changed_at=now()' : ''}
            WHERE id=$1`,
          [productId, cur.name, cur.rate, cur.dollar, cur.rmb, cur.rateText, cur.dollarText, cur.rmbText,
            cur.dateUpdated, cur.dateText, cur.sectionDate, cur.sheetRow, group.occurrences, rh, pf],
        );
        if (prev.is_deleted) {
          counts.restored++;
          await logChange(productId, 'restored', null, snapshot(cur));
        } else if (changed) {
          counts.modified++;
          await logChange(productId, 'modified', snapshot(prev), snapshot(cur));
        } else {
          counts.unchanged++;
        }
      }

      // Price history: every distinct price/date seen for this item (oldest first), plus an
      // extra entry whenever the current price changes back to an earlier value.
      const seen = history.get(productId) || new Set();
      let currentInsertedNow = false;
      for (const rec of group.rows) {
        if (!seen.has(priceFingerprint(rec))) {
          await insertHistory(productId, rec, 'sheet');
          if (rec === cur) currentInsertedNow = true;
        }
      }
      if (prev && !prev.is_deleted && prev.price_fingerprint !== pf && !currentInsertedNow) {
        await insertHistory(productId, cur, 'change');
      }
    }

    // Deleted rows: present in the database, missing from the sheet.
    const present = new Set(groups.map((g) => g.nameKey));
    const active = existingRows.filter((r) => !r.is_deleted);
    const toDelete = active.filter((r) => !present.has(r.name_key));
    if (toDelete.length) {
      const ratio = toDelete.length / active.length;
      const suspicious = groups.length === 0 || (active.length >= 10 && ratio > config.sync.maxDeleteRatio);
      if (suspicious) {
        counts.deletionsSkipped = toDelete.length;
        warnings.push(
          `${category}: ${toDelete.length} of ${active.length} items are missing from the sheet. Deletions were NOT applied as a safety measure (the tab may have been cleared by mistake). If this is intended, an administrator can force it from the Sync page.`,
        );
      } else {
        for (const r of toDelete) {
          await db.query('UPDATE products SET is_deleted=TRUE, deleted_at=now(), last_changed_at=now() WHERE id=$1', [r.id]);
          await logChange(r.id, 'deleted', snapshot(r), null);
          counts.deleted++;
        }
      }
    }
  });

  return { counts, warnings, pendingDeletes: counts.deletionsSkipped };
}

/** Applies pending deletions that were held back by the safety check (admin action). */
export async function forceDeletions(category, runId, fetcher = fetchTab) {
  const raw = await fetcher(category);
  const parsed = parseTab({ category, ...raw, dateOrder: config.sync.dateOrder });
  const present = new Set(parsed.records.map((r) => r.nameKey));
  return withTransaction(async (db) => {
    const { rows } = await db.query('SELECT * FROM products WHERE category=$1 AND is_deleted=FALSE FOR UPDATE', [category]);
    let deleted = 0;
    for (const r of rows) {
      if (present.has(r.name_key)) continue;
      await db.query('UPDATE products SET is_deleted=TRUE, deleted_at=now(), last_changed_at=now() WHERE id=$1', [r.id]);
      await db.query(
        `INSERT INTO change_log (sync_run_id, product_id, category, change_type, before) VALUES ($1,$2,$3,'deleted',$4)`,
        [runId, r.id, category, JSON.stringify(snapshot(r))],
      );
      deleted++;
    }
    return deleted;
  });
}

/**
 * Runs one full synchronisation of CARGO and CONTAINER. Each tab is fetched, parsed and saved
 * independently: an error in one tab never blocks or corrupts the other.
 * Returns { skipped: true } when another sync is already running.
 */
export async function runSync({ trigger = 'scheduled', userId = null, fetcher = fetchTab } = {}) {
  const lockClient = await pool.connect();
  let locked = false;
  try {
    const { rows: lockRows } = await lockClient.query('SELECT pg_try_advisory_lock($1) AS ok', [SYNC_LOCK_ID]);
    if (!lockRows[0].ok) return { skipped: true, reason: 'Another synchronisation is already running.' };
    locked = true;

    const started = Date.now();
    const { rows: runRows } = await pool.query(
      `INSERT INTO sync_runs (trigger, triggered_by, status) VALUES ($1, $2, 'running') RETURNING id`,
      [trigger, userId],
    );
    const runId = runRows[0].id;
    const stats = {};
    const warnings = [];
    const errors = [];

    for (const category of CATEGORIES) {
      const t0 = Date.now();
      try {
        const raw = await fetcher(category);
        const parsed = parseTab({ category, ...raw, dateOrder: config.sync.dateOrder });
        warnings.push(...parsed.warnings);
        const result = await applyCategory(category, parsed.records, runId);
        warnings.push(...result.warnings);
        stats[category] = { ...parsed.stats, ...result.counts, ms: Date.now() - t0 };
      } catch (err) {
        logger.error(`Sync of ${category} failed`, { error: err.message });
        errors.push(`${category}: ${err.message}`);
        stats[category] = { error: err.message, ms: Date.now() - t0 };
      }
    }

    const status = errors.length === 0 ? 'success' : errors.length === CATEGORIES.length ? 'failed' : 'partial';
    const durationMs = Date.now() - started;
    await pool.query(
      `UPDATE sync_runs SET status=$2, finished_at=now(), duration_ms=$3, stats=$4, warnings=$5, error=$6 WHERE id=$1`,
      [runId, status, durationMs, JSON.stringify(stats), JSON.stringify(warnings), errors.length ? errors.join('\n') : null],
    );
    const summary = CATEGORIES.map((c) =>
      stats[c].error ? `${c}: ERROR` : `${c}: +${stats[c].added} ~${stats[c].modified} -${stats[c].deleted} (${stats[c].validRows} rows)`,
    ).join(' | ');
    logger.info(`Sync #${runId} ${status} in ${durationMs} ms — ${summary}`);
    return { skipped: false, runId, status, durationMs, stats, warnings, error: errors.join('\n') || null };
  } finally {
    if (locked) await lockClient.query('SELECT pg_advisory_unlock($1)', [SYNC_LOCK_ID]).catch(() => {});
    lockClient.release();
  }
}

/** Marks runs left in 'running' state by a crash/restart as failed. */
export async function cleanupInterruptedRuns() {
  await pool.query(
    `UPDATE sync_runs SET status='failed', finished_at=now(), error='Interrupted (the server restarted during the sync).'
      WHERE status='running' AND started_at < now() - interval '10 minutes'`,
  );
}
