// Central configuration. Every value comes from environment variables so that
// no secret ever lives in the source code.

function int(name, fallback, min, max) {
  const raw = process.env[name];
  const n = raw === undefined || raw === '' ? fallback : Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(n, min), max);
}

function bool(name, fallback) {
  const raw = (process.env[name] ?? '').trim().toLowerCase();
  if (!raw) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(raw);
}

/** Accepts either a bare spreadsheet ID or a full Google Sheets URL. */
export function extractSpreadsheetId(value) {
  if (!value) return '';
  const m = String(value).match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return m ? m[1] : String(value).trim();
}

const isProduction = process.env.NODE_ENV === 'production';

export const config = {
  isProduction,
  port: int('PORT', 3000, 1, 65535),
  databaseUrl: process.env.DATABASE_URL || '',
  // Render's managed Postgres requires SSL from outside its network; internal URLs work either way.
  databaseSsl: process.env.DATABASE_SSL
    ? bool('DATABASE_SSL', false)
    : /render\.com|neon\.tech|supabase\.co/.test(process.env.DATABASE_URL || ''),

  // LOGIN_REQUIRED=false opens the app to anyone who has the link (no login page).
  loginRequired: bool('LOGIN_REQUIRED', true),
  jwtSecret: process.env.JWT_SECRET || '',
  sessionDays: int('SESSION_DAYS', 7, 1, 90),

  adminEmail: (process.env.ADMIN_EMAIL || '').trim().toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD || '',
  adminName: process.env.ADMIN_NAME || 'Administrator',

  google: {
    spreadsheetId: extractSpreadsheetId(process.env.GOOGLE_SHEET_ID || process.env.GOOGLE_SHEET_URL),
    serviceAccountJson: process.env.GOOGLE_SERVICE_ACCOUNT_JSON || '',
    credentialsFile: process.env.GOOGLE_APPLICATION_CREDENTIALS || '',
    tabs: {
      CARGO: process.env.SHEET_TAB_CARGO || 'CARGO',
      CONTAINER: process.env.SHEET_TAB_CONTAINER || 'CONTAINER',
    },
  },

  sync: {
    enabled: bool('SYNC_ENABLED', true),
    intervalMinutes: int('SYNC_INTERVAL_MINUTES', 3, 1, 60),
    // Day/month order for text dates such as 7.9.2026. DMY = 7 September 2026.
    dateOrder: (process.env.DATE_ORDER || 'DMY').toUpperCase() === 'MDY' ? 'MDY' : 'DMY',
    // Safety net: if a sync would delete more than this share of a tab's products at once,
    // deletions are skipped and a warning is shown (protects against an accidentally cleared tab).
    maxDeleteRatio: Math.min(Math.max(Number(process.env.SYNC_MAX_DELETE_RATIO || 0.5), 0), 1),
  },
};

export const CATEGORIES = ['CARGO', 'CONTAINER'];

export function assertRuntimeConfig() {
  const problems = [];
  if (!config.databaseUrl) problems.push('DATABASE_URL is not set.');
  if (!config.jwtSecret || config.jwtSecret.length < 32) {
    problems.push('JWT_SECRET must be set to a random string of at least 32 characters.');
  }
  return problems;
}
