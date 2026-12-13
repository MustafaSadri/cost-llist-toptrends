import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestDb, stopTestDb } from './helpers/testDb.js';
import { cargoRows, containerRows, HEADER, makeFetcher } from './helpers/fixtures.js';

let runSync, query, pool, runMigrations;
const state = {};

before(async () => {
  await startTestDb();
  ({ runSync } = await import('../server/sync/syncEngine.js'));
  ({ query, pool } = await import('../server/db/pool.js'));
  ({ runMigrations } = await import('../server/db/migrate.js'));
  await runMigrations();
  state.CARGO = cargoRows();
  state.CONTAINER = containerRows();
});

after(async () => {
  await pool.end();
  await stopTestDb();
});

const sync = () => runSync({ trigger: 'cli', fetcher: makeFetcher(state) });
const product = async (category, nameKey) =>
  (await query('SELECT * FROM products WHERE category=$1 AND name_key=$2', [category, nameKey])).rows[0];
const historyOf = async (id) =>
  (await query('SELECT * FROM price_history WHERE product_id=$1 ORDER BY id', [id])).rows;

test('initial import keeps CARGO and CONTAINER separate', async () => {
  const r = await sync();
  assert.equal(r.status, 'success');
  assert.equal(r.stats.CARGO.added, 5);
  assert.equal(r.stats.CONTAINER.added, 4);

  const cargoShared = await product('CARGO', 'SHARED ITEM');
  const contShared = await product('CONTAINER', 'SHARED ITEM');
  assert.ok(cargoShared && contShared);
  assert.notEqual(cargoShared.id, contShared.id);
  assert.equal(cargoShared.rate, 100);
  assert.equal(contShared.rate, 80);

  const cargoLed = await product('CARGO', 'LED STRIP LIGHT 5M');
  const contLed = await product('CONTAINER', 'LED STRIP LIGHT 5M');
  assert.equal(cargoLed.rate, 850);
  assert.equal(contLed.rate, 600);
  assert.equal(contLed.date_updated, '2026-09-07'); // from the DATE separator

  const water = await product('CONTAINER', 'WATER BOTTLE 1L');
  assert.equal(water.rate, 270);
  assert.equal(water.occurrences, 2);
  assert.equal((await historyOf(water.id)).length, 2); // both shipments kept as history

  const { rows } = await query('SELECT count(*)::int n FROM change_log');
  assert.equal(rows[0].n, 0, 'the first import is not reported as hundreds of "added" changes');
});

test('re-running without sheet changes changes nothing', async () => {
  const before = (await query('SELECT count(*)::int n FROM price_history')).rows[0].n;
  const r = await sync();
  assert.equal(r.stats.CARGO.unchanged, 5);
  assert.equal(r.stats.CONTAINER.unchanged, 4);
  assert.equal(r.stats.CARGO.modified + r.stats.CONTAINER.modified, 0);
  assert.equal((await query('SELECT count(*)::int n FROM price_history')).rows[0].n, before);
  assert.equal((await query('SELECT count(*)::int n FROM products')).rows[0].n, 9, 'no duplicate records');
});

test('a price change in CARGO is detected and never touches CONTAINER', async () => {
  const contBefore = await product('CONTAINER', 'SHARED ITEM');
  state.CARGO = cargoRows();
  state.CARGO[10] = ['Shared Item', 120, 1.2, 8.4, '2026-11-01'];
  const r = await sync();
  assert.equal(r.stats.CARGO.modified, 1);
  assert.equal(r.stats.CONTAINER.modified, 0);
  const cargo = await product('CARGO', 'SHARED ITEM');
  assert.equal(cargo.rate, 120);
  const hist = await historyOf(cargo.id);
  assert.deepEqual(hist.map((h) => h.rate), [100, 120]);
  const contAfter = await product('CONTAINER', 'SHARED ITEM');
  assert.equal(contAfter.rate, contBefore.rate);
  assert.equal(contAfter.row_hash, contBefore.row_hash);
  const log = (await query(`SELECT * FROM change_log WHERE product_id=$1`, [cargo.id])).rows;
  assert.equal(log[0].change_type, 'modified');
  assert.equal(log[0].before.rate, 100);
  assert.equal(log[0].after.rate, 120);
});

test('price returning to an earlier value is still recorded in history', async () => {
  state.CARGO[10] = ['Shared Item', 100, 1, 7, '2026-09-01'];
  await sync();
  const cargo = await product('CARGO', 'SHARED ITEM');
  assert.deepEqual((await historyOf(cargo.id)).map((h) => h.rate), [100, 120, 100]);
});

test('inserting rows above existing ones (row numbers shift) is not a modification', async () => {
  state.CARGO.splice(3, 0, ['New Product X', 10, 0.1, 0.7, '1.11.2026']);
  const r = await sync();
  assert.equal(r.stats.CARGO.added, 1);
  assert.equal(r.stats.CARGO.modified, 0);
  assert.equal((await product('CARGO', 'LED STRIP LIGHT 5M')).sheet_row, 5);
});

test('deleted rows are soft-deleted (history kept) and restored when they come back', async () => {
  const removed = state.CARGO.splice(3, 1);
  let r = await sync();
  assert.equal(r.stats.CARGO.deleted, 1);
  const p = await product('CARGO', 'NEW PRODUCT X');
  assert.equal(p.is_deleted, true);
  assert.equal((await historyOf(p.id)).length, 1);

  state.CARGO.splice(3, 0, removed[0]);
  r = await sync();
  assert.equal(r.stats.CARGO.restored, 1);
  assert.equal((await product('CARGO', 'NEW PRODUCT X')).is_deleted, false);
});

test('an accidentally cleared tab does not wipe the database', async () => {
  const saved = state.CONTAINER;
  state.CONTAINER = [HEADER];
  const r = await sync();
  assert.equal(r.stats.CONTAINER.deleted, 0);
  assert.equal(r.stats.CONTAINER.deletionsSkipped, 4);
  assert.ok(r.warnings.some((w) => w.includes('NOT applied')));
  const active = (await query(`SELECT count(*)::int n FROM products WHERE category='CONTAINER' AND NOT is_deleted`)).rows[0].n;
  assert.equal(active, 4);
  state.CONTAINER = saved;
});

test('an error in one tab does not stop the other tab', async () => {
  const saved = state.CONTAINER;
  state.CONTAINER = new Error('Simulated Google error');
  state.CARGO[4] = ['LED Strip Light 5m', 999, 3.1, 22, '1.12.2026'];
  const r = await sync();
  assert.equal(r.status, 'partial');
  assert.match(r.error, /CONTAINER: Simulated Google error/);
  assert.equal(r.stats.CARGO.modified, 1);
  assert.equal((await product('CARGO', 'LED STRIP LIGHT 5M')).rate, 999);
  assert.equal((await product('CONTAINER', 'LED STRIP LIGHT 5M')).rate, 600);
  state.CONTAINER = saved;
  const runs = (await query(`SELECT status FROM sync_runs ORDER BY id DESC LIMIT 1`)).rows;
  assert.equal(runs[0].status, 'partial');
});

test('two syncs at the same time: the second one is skipped', async () => {
  const [a, b] = await Promise.all([sync(), sync()]);
  assert.equal([a, b].filter((x) => x.skipped).length, 1);
});
