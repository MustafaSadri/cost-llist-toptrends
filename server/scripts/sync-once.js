// Runs one synchronisation immediately and prints the result.
import { runMigrations } from '../db/migrate.js';
import { pool } from '../db/pool.js';
import { runSync } from '../sync/syncEngine.js';

try {
  await runMigrations();
  const result = await runSync({ trigger: 'cli' });
  console.log(JSON.stringify(result, null, 2));
  if (result.status === 'failed') process.exitCode = 1;
} catch (err) {
  console.error('Error:', err.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
