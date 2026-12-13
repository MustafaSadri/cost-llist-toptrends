// LOGIN_REQUIRED=false: no login page, everyone gets full access, account features are off.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestDb, stopTestDb } from './helpers/testDb.js';
import { cargoRows, containerRows, makeFetcher } from './helpers/fixtures.js';

let server, base, pool;
const H = { 'content-type': 'application/json', 'x-requested-with': 'cost-intelligence' };
const get = (p) => fetch(base + p).then(async (r) => ({ status: r.status, data: await r.json().catch(() => null) }));
const post = (p, b) => fetch(base + p, { method: 'POST', headers: H, body: JSON.stringify(b || {}) }).then(async (r) => ({ status: r.status, data: await r.json().catch(() => null) }));

before(async () => {
  await startTestDb();
  process.env.LOGIN_REQUIRED = 'false';
  const { runMigrations } = await import('../server/db/migrate.js');
  ({ pool } = await import('../server/db/pool.js'));
  const { runSync } = await import('../server/sync/syncEngine.js');
  const { createApp } = await import('../server/app.js');
  await runMigrations();
  await runSync({ trigger: 'cli', fetcher: makeFetcher({ CARGO: cargoRows(), CONTAINER: containerRows() }) });
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server?.close();
  await pool.end();
  await stopTestDb();
});

test('everyone is signed in automatically as a guest', async () => {
  const r = await get('/api/auth/me');
  assert.equal(r.data.user.guest, true);
});

test('search, analytics and export work without logging in', async () => {
  assert.equal((await get('/api/products?q=led')).status, 200);
  assert.equal((await get('/api/analytics')).status, 200);
  assert.equal((await fetch(base + '/api/export?category=ALL')).status, 200);
});

test('settings can be saved without an account', async () => {
  const r = await fetch(base + '/api/admin/settings/calculator', {
    method: 'PUT', headers: H,
    body: JSON.stringify({ currencyLabel: 'INR', usdToLocal: 87, rmbToLocal: 12, defaultDutyPercent: 0, defaultMarginPercent: 0 }),
  });
  assert.equal(r.status, 200);
});

test('account features are switched off', async () => {
  assert.equal((await get('/api/admin/users')).status, 400);
  assert.equal((await post('/api/auth/login', { email: 'a@b.c', password: 'x' })).status, 400);
});
