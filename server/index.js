import { assertRuntimeConfig, config } from './config.js';
import { pool, query } from './db/pool.js';
import { runMigrations } from './db/migrate.js';
import { hashPassword, validatePasswordStrength } from './auth/auth.js';
import { createApp } from './app.js';
import { startScheduler, stopScheduler } from './sync/scheduler.js';
import { logger } from './util/logger.js';

/** Creates the first administrator from ADMIN_EMAIL / ADMIN_PASSWORD when no users exist yet. */
async function ensureFirstAdmin() {
  const { rows } = await query('SELECT count(*)::int AS n FROM users');
  if (rows[0].n > 0) return;
  if (!config.adminEmail || !config.adminPassword) {
    logger.warn('No users exist yet. Set ADMIN_EMAIL and ADMIN_PASSWORD (or run "npm run create-admin") to create the first administrator.');
    return;
  }
  const problem = validatePasswordStrength(config.adminPassword);
  if (problem) {
    logger.error(`ADMIN_PASSWORD rejected: ${problem}`);
    return;
  }
  await query('INSERT INTO users (email, name, role, password_hash) VALUES ($1, $2, $3, $4)', [
    config.adminEmail, config.adminName, 'admin', await hashPassword(config.adminPassword),
  ]);
  logger.info(`Created first administrator account: ${config.adminEmail}`);
}

async function main() {
  const problems = assertRuntimeConfig();
  if (problems.length) {
    problems.forEach((p) => logger.error(p));
    process.exit(1);
  }
  await runMigrations();
  await ensureFirstAdmin();

  const app = createApp();
  const server = app.listen(config.port, () => logger.info(`Cost List Top Trends listening on port ${config.port}`));
  await startScheduler();

  const shutdown = (signal) => {
    logger.info(`${signal} received, shutting down…`);
    stopScheduler();
    server.close(() => pool.end().finally(() => process.exit(0)));
    setTimeout(() => process.exit(0), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  logger.error('Failed to start', { error: err.message });
  process.exit(1);
});
