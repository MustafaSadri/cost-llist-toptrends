import path from 'node:path';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const port = Number(process.env.LOCAL_DB_PORT || 5433);
const dataDir = process.env.LOCAL_DB_DIR || path.join(root, '.local-db-data');
const fs = await import('node:fs');
const isNew = !fs.existsSync(path.join(dataDir, 'PG_VERSION'));

const pgServer = new EmbeddedPostgres({ databaseDir: dataDir, user: 'postgres', password: 'localdev', port, persistent: true, onLog: () => {} });
if (isNew) await pgServer.initialise();
await pgServer.start();

const admin = new pg.Client({ connectionString: `postgres://postgres:localdev@localhost:${port}/postgres` });
await admin.connect();
const dbName = process.env.LOCAL_DB_NAME || 'cost_intelligence';
const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
if (!exists.rowCount) await admin.query(`CREATE DATABASE "${dbName}"`);
await admin.end();

console.log('\nLocal PostgreSQL is running.');
console.log(`DATABASE_URL=postgres://postgres:localdev@localhost:${port}/${dbName}`);
console.log('Leave this window open. Press Ctrl+C to stop.\n');

const stop = async () => { await pgServer.stop().catch(() => {}); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
setInterval(() => {}, 1 << 30);
