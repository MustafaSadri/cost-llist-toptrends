import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestDb, stopTestDb } from './helpers/testDb.js';
import { cargoRows, containerRows, makeFetcher } from './helpers/fixtures.js';

let server, base, pool;
const H = { 'content-type': 'application/json', 'x-requested-with': 'cost-intelligence' };

class Session {
  cookie = '';
  async req(method, path, body, headers = H) {
    const res = await fetch(base + path, {
      method,
      headers: { ...headers, ...(this.cookie ? { cookie: this.cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, data, headers: res.headers };
  }
  get = (p) => this.req('GET', p);
  post = (p, b) => this.req('POST', p, b);
}

const admin = new Session();
const viewer = new Session();
const manager = new Session();

before(async () => {
  await startTestDb();
  const { runMigrations } = await import('../server/db/migrate.js');
  ({ pool } = await import('../server/db/pool.js'));
  const { hashPassword } = await import('../server/auth/auth.js');
  const { runSync } = await import('../server/sync/syncEngine.js');
  const { createApp } = await import('../server/app.js');
  await runMigrations();
  await pool.query(`INSERT INTO users (email, name, role, password_hash) VALUES ('admin@test.local', 'Admin', 'admin', $1)`, [
    await hashPassword('AdminPass123'),
  ]);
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

test('health check works without signing in', async () => {
  const r = await new Session().get('/healthz');
  assert.equal(r.status, 200);
});

test('API requires sign-in', async () => {
  const r = await new Session().get('/api/products?q=led');
  assert.equal(r.status, 401);
});

test('wrong password is rejected; right password signs in', async () => {
  assert.equal((await admin.post('/api/auth/login', { email: 'admin@test.local', password: 'wrong' })).status, 401);
  const r = await admin.post('/api/auth/login', { email: 'ADMIN@test.local', password: 'AdminPass123' });
  assert.equal(r.status, 200);
  assert.equal(r.data.user.role, 'admin');
  assert.equal((await admin.get('/api/auth/me')).data.user.email, 'admin@test.local');
});

test('requests without the security header are blocked (CSRF protection)', async () => {
  const r = await admin.req('POST', '/api/auth/logout', null, { 'content-type': 'application/json' });
  assert.equal(r.status, 403);
});

test('admin creates manager and viewer accounts', async () => {
  let r = await admin.post('/api/admin/users', { email: 'viewer@test.local', name: 'View Only', role: 'viewer', password: 'short' });
  assert.equal(r.status, 400);
  r = await admin.post('/api/admin/users', { email: 'viewer@test.local', name: 'View Only', role: 'viewer', password: 'ViewerPass1' });
  assert.equal(r.status, 201);
  r = await admin.post('/api/admin/users', { email: 'manager@test.local', name: 'Mgr', role: 'manager', password: 'ManagerPass1' });
  assert.equal(r.status, 201);
  assert.equal((await admin.post('/api/admin/users', { email: 'viewer@test.local', name: 'X', role: 'viewer', password: 'ViewerPass1' })).status, 409);
  assert.equal((await viewer.post('/api/auth/login', { email: 'viewer@test.local', password: 'ViewerPass1' })).status, 200);
  assert.equal((await manager.post('/api/auth/login', { email: 'manager@test.local', password: 'ManagerPass1' })).status, 200);
});

test('"All" lists Cargo and Container together, each row keeping its own label and price', async () => {
  const r = await viewer.get('/api/products?q=led%20strip');
  assert.equal(r.status, 200);
  const items = r.data.groups.ALL.items;
  assert.equal(items.length, 2);
  const cargo = items.find((i) => i.category === 'CARGO');
  const container = items.find((i) => i.category === 'CONTAINER');
  assert.equal(cargo.rate, 850);
  assert.equal(container.rate, 600);
  assert.notEqual(cargo.id, container.id, 'two separate records, never merged');
  const all = await viewer.get('/api/products');
  const dates = all.data.groups.ALL.items.map((i) => i.dateUpdated).filter(Boolean);
  assert.deepEqual(dates, [...dates].sort().reverse(), 'combined list is newest first');
  assert.equal(all.data.groups.ALL.total, 9);
  const only = await viewer.get('/api/products?q=led&category=CONTAINER');
  assert.deepEqual(Object.keys(only.data.groups), ['CONTAINER']);
});

test('search tolerates typos (fuzzy fallback)', async () => {
  const r = await viewer.get('/api/products?q=kichen%20scale&category=CARGO');
  assert.equal(r.data.groups.CARGO.fuzzy, true);
  assert.equal(r.data.groups.CARGO.items[0].name, 'Kitchen Scale Digital');
});

test('sorting and filters', async () => {
  let r = await viewer.get('/api/products?category=CARGO&sort=rate&dir=desc');
  const rates = r.data.groups.CARGO.items.map((i) => i.rate).filter((v) => v !== null);
  assert.deepEqual(rates, [...rates].sort((a, b) => b - a));
  r = await viewer.get('/api/products?category=CONTAINER&rateMin=260&rateMax=700');
  assert.deepEqual(r.data.groups.CONTAINER.items.map((i) => i.name).sort(), ['LED Strip Light 5m', 'Water Bottle 1L']);
  r = await viewer.get('/api/products?category=CONTAINER&dateFrom=2026-10-01');
  assert.equal(r.data.groups.CONTAINER.total, 3);
  r = await viewer.get('/api/products?category=CARGO&missingPrice=only');
  assert.deepEqual(r.data.groups.CARGO.items.map((i) => i.name), ['Wireless Mouse']);
  r = await viewer.get('/api/products?q=%25');
  assert.equal(r.status, 200, 'special characters are safe');
});

test('autocomplete suggestions are newest first and include the date', async () => {
  const r = await viewer.get('/api/products/suggest?q=wat');
  assert.equal(r.data.suggestions[0].name, 'Water Bottle 1L');
  assert.equal(r.data.suggestions[0].category, 'CONTAINER');
  assert.equal(r.data.suggestions[0].dateUpdated, '2026-10-20');
  const all = (await viewer.get('/api/products/suggest?q=e')).data.suggestions;
  const dates = all.map((s) => s.dateUpdated || '');
  assert.deepEqual(dates, [...dates].sort().reverse(), 'sorted by date, newest first');
});

test('results are sorted newest DATE UPDATED first by default (also when searching)', async () => {
  const r = await viewer.get('/api/products?category=CONTAINER');
  assert.deepEqual(r.data.groups.CONTAINER.items.map((i) => i.dateUpdated), ['2026-10-21', '2026-10-20', '2026-10-20', '2026-09-07']);
  const s = await viewer.get('/api/products?category=CARGO&q=i');
  const d = s.data.groups.CARGO.items.map((i) => i.dateUpdated).filter(Boolean);
  assert.deepEqual(d, [...d].sort().reverse());
});

test('recent changes list shows edits made in the sheet', async () => {
  const { runSync } = await import('../server/sync/syncEngine.js');
  const cargo = cargoRows();
  cargo[3] = ['LED Strip Light 5m', 900, 3.3, 23, '1.12.2026'];
  await runSync({ trigger: 'cli', fetcher: makeFetcher({ CARGO: cargo, CONTAINER: containerRows() }) });
  const r = await viewer.get('/api/changes');
  assert.equal(r.status, 200);
  assert.equal(r.data.items[0].type, 'modified');
  assert.equal(r.data.items[0].name, 'LED Strip Light 5m');
  assert.equal(r.data.items[0].before.rate, 850);
  assert.equal(r.data.items[0].after.rate, 900);
  assert.equal((await viewer.get('/api/changes?category=CONTAINER')).data.total, 0);
});

test('product details include history and the same item in the other category', async () => {
  const s = await viewer.get('/api/products?q=water&category=CONTAINER');
  const id = s.data.groups.CONTAINER.items[0].id;
  const r = await viewer.get(`/api/products/${id}`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.history.map((h) => h.rate), [250, 270]);
  const shared = (await viewer.get('/api/products?q=shared&category=CARGO')).data.groups.CARGO.items[0];
  const d = await viewer.get(`/api/products/${shared.id}`);
  assert.equal(d.data.product.category, 'CARGO');
  assert.equal(d.data.counterpart.category, 'CONTAINER');
  assert.equal(d.data.counterpart.rate, 80);
});

test('role permissions are enforced', async () => {
  assert.equal((await viewer.get('/api/export?category=ALL')).status, 403);
  assert.equal((await viewer.get('/api/admin/users')).status, 403);
  assert.equal((await viewer.post('/api/admin/sync')).status, 403);
  assert.equal((await manager.get('/api/admin/sync')).status, 200);
  assert.equal((await manager.post('/api/admin/sync')).status, 403);
  assert.equal((await manager.get('/api/admin/users')).status, 403);
});

test('Excel export has separate CARGO and CONTAINER sheets', async () => {
  const r = await manager.get('/api/export?category=ALL');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /spreadsheetml/);
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(r.data);
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['CARGO', 'CONTAINER', 'Export info']);
  assert.equal(wb.getWorksheet('CARGO').rowCount, 6);
  assert.equal(wb.getWorksheet('CONTAINER').rowCount, 5);
});

test('manual sync without Google configuration gives a clear message', async () => {
  const r = await admin.post('/api/admin/sync');
  assert.equal(r.status, 400);
  assert.match(r.data.error, /not configured/);
});

test('the last administrator cannot be removed or demoted', async () => {
  const users = (await admin.get('/api/admin/users')).data.users;
  const me = users.find((u) => u.email === 'admin@test.local');
  const r = await admin.req('PATCH', `/api/admin/users/${me.id}`, { role: 'viewer' });
  assert.equal(r.status, 400);
  assert.equal((await admin.req('DELETE', `/api/admin/users/${me.id}`)).status, 400);
});

test('deactivating a user signs them out immediately', async () => {
  const users = (await admin.get('/api/admin/users')).data.users;
  const v = users.find((u) => u.email === 'viewer@test.local');
  assert.equal((await admin.req('PATCH', `/api/admin/users/${v.id}`, { isActive: false })).status, 200);
  assert.equal((await viewer.get('/api/products?q=led')).status, 401);
  assert.equal((await viewer.post('/api/auth/login', { email: 'viewer@test.local', password: 'ViewerPass1' })).status, 403);
});

test('change password signs out other sessions', async () => {
  const other = new Session();
  await other.post('/api/auth/login', { email: 'manager@test.local', password: 'ManagerPass1' });
  const r = await manager.post('/api/auth/change-password', { currentPassword: 'ManagerPass1', newPassword: 'NewManager22' });
  assert.equal(r.status, 200);
  assert.equal((await manager.get('/api/admin/sync')).status, 200, 'current device stays signed in');
  assert.equal((await other.get('/api/admin/sync')).status, 401, 'other devices are signed out');
});
