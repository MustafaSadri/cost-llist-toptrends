// Starts a throw-away PostgreSQL server for the automated tests and points the app at it.
// Must be imported BEFORE any server module (they read DATABASE_URL on import).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const req = createRequire(path.join(root, 'tools', 'local-db', 'package.json'));

let server = null;

export async function startTestDb() {
  if (process.env.TEST_DATABASE_URL) {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  } else {
    const { default: EmbeddedPostgres } = await import(pathToFileURL(req.resolve('embedded-postgres')).href);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-testdb-'));
    const port = 55000 + Math.floor(Math.random() * 4000);
    server = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'test', port, persistent: false, onLog: () => {} });
    await server.initialise();
    await server.start();
    process.env.DATABASE_URL = `postgres://postgres:test@localhost:${port}/postgres`;
  }
  process.env.JWT_SECRET = 'test-secret-test-secret-test-secret-1234';
  process.env.SYNC_ENABLED = 'false';
  process.env.DATABASE_SSL = 'false';
}

export async function stopTestDb() {
  if (server) await server.stop();
}
