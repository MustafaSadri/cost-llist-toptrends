// Applies database migrations (also runs automatically when the server starts).
import { runMigrations } from '../db/migrate.js';
import { pool } from '../db/pool.js';

runMigrations()
  .then(() => console.log('Database is up to date.'))
  .catch((err) => { console.error(err.message); process.exitCode = 1; })
  .finally(() => pool.end());
