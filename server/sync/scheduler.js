import { config } from '../config.js';
import { sheetsConfigured } from '../sheets/googleSheets.js';
import { logger } from '../util/logger.js';
import { cleanupInterruptedRuns, runSync } from './syncEngine.js';

let timer = null;
let nextRunAt = null;
let stopped = false;

export function schedulerState() {
  return {
    enabled: config.sync.enabled && sheetsConfigured(),
    intervalMinutes: config.sync.intervalMinutes,
    nextRunAt,
  };
}

async function tick(trigger) {
  try {
    const result = await runSync({ trigger });
    if (result.skipped) logger.info(`Scheduled sync skipped: ${result.reason}`);
  } catch (err) {
    logger.error('Scheduled sync crashed', { error: err.message });
  } finally {
    scheduleNext();
  }
}

function scheduleNext() {
  if (stopped) return;
  const ms = config.sync.intervalMinutes * 60_000;
  nextRunAt = new Date(Date.now() + ms).toISOString();
  timer = setTimeout(() => tick('scheduled'), ms);
  timer.unref?.();
}

export async function startScheduler() {
  if (!config.sync.enabled) {
    logger.warn('Automatic sync is disabled (SYNC_ENABLED=false).');
    return;
  }
  if (!sheetsConfigured()) {
    logger.warn('Automatic sync is not running: GOOGLE_SHEET_ID and GOOGLE_SERVICE_ACCOUNT_JSON must be set.');
    return;
  }
  await cleanupInterruptedRuns().catch(() => {});
  logger.info(`Automatic sync every ${config.sync.intervalMinutes} minute(s).`);
  nextRunAt = new Date(Date.now() + 5000).toISOString();
  timer = setTimeout(() => tick('startup'), 5000); // first sync shortly after start-up
  timer.unref?.();
}

export function stopScheduler() {
  stopped = true;
  if (timer) clearTimeout(timer);
}
