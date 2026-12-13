import fs from 'node:fs';
import { GoogleAuth } from 'google-auth-library';
import { config } from '../config.js';

// READ-ONLY scope: the application can never change the Google Sheet.
const SCOPES = ['https://www.googleapis.com/auth/spreadsheets.readonly'];
const API = 'https://sheets.googleapis.com/v4/spreadsheets';

let authClientPromise = null;

export class SheetsConfigError extends Error {}

function loadCredentials() {
  const raw = config.google.serviceAccountJson.trim();
  if (raw) {
    let text = raw;
    if (!text.startsWith('{')) {
      // Allow base64-encoded JSON as well (handy for some hosting dashboards).
      text = Buffer.from(text, 'base64').toString('utf8');
    }
    try {
      const creds = JSON.parse(text);
      if (!creds.client_email || !creds.private_key) throw new Error('missing client_email/private_key');
      return creds;
    } catch (err) {
      throw new SheetsConfigError(`GOOGLE_SERVICE_ACCOUNT_JSON is not a valid service-account key (${err.message}).`);
    }
  }
  if (config.google.credentialsFile) {
    if (!fs.existsSync(config.google.credentialsFile)) {
      throw new SheetsConfigError(`GOOGLE_APPLICATION_CREDENTIALS file not found: ${config.google.credentialsFile}`);
    }
    return JSON.parse(fs.readFileSync(config.google.credentialsFile, 'utf8'));
  }
  throw new SheetsConfigError('Google credentials are not configured. Set GOOGLE_SERVICE_ACCOUNT_JSON.');
}

export function sheetsConfigured() {
  return Boolean(config.google.spreadsheetId && (config.google.serviceAccountJson || config.google.credentialsFile));
}

export function serviceAccountEmail() {
  try {
    return loadCredentials().client_email;
  } catch {
    return null;
  }
}

async function getAuthClient() {
  if (!authClientPromise) {
    const credentials = loadCredentials();
    authClientPromise = new GoogleAuth({ credentials, scopes: SCOPES }).getClient().catch((err) => {
      authClientPromise = null;
      throw err;
    });
  }
  return authClientPromise;
}

async function apiGet(url) {
  const client = await getAuthClient();
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await client.request({ url, method: 'GET', timeout: 30_000 });
      return res.data;
    } catch (err) {
      lastErr = err;
      const status = err.response?.status;
      // Retry only temporary problems (rate limit / Google server errors / network).
      if (status && status < 500 && status !== 429) break;
      await new Promise((r) => setTimeout(r, attempt * 2000));
    }
  }
  throw friendlyError(lastErr);
}

function friendlyError(err) {
  const status = err?.response?.status;
  const msg = err?.response?.data?.error?.message || err?.message || String(err);
  if (status === 403) {
    return new Error(
      `Google denied access (403). Share the spreadsheet with the service account ${serviceAccountEmail() || ''} as Viewer, and make sure the Google Sheets API is enabled. Details: ${msg}`,
    );
  }
  if (status === 404) return new Error(`Spreadsheet not found (404). Check GOOGLE_SHEET_ID. Details: ${msg}`);
  if (status === 400 && /Unable to parse range/i.test(msg)) {
    return new Error(`A tab was not found. Check that the tabs are named exactly "${config.google.tabs.CARGO}" and "${config.google.tabs.CONTAINER}". Details: ${msg}`);
  }
  return new Error(`Google Sheets request failed${status ? ` (${status})` : ''}: ${msg}`);
}

function quoteTab(name) {
  return `'${name.replace(/'/g, "''")}'`;
}

/** Lists the tab names of the spreadsheet (used by the connection check). */
export async function listTabs() {
  const id = config.google.spreadsheetId;
  if (!id) throw new SheetsConfigError('GOOGLE_SHEET_ID is not set.');
  const data = await apiGet(`${API}/${encodeURIComponent(id)}?fields=properties.title,sheets.properties.title`);
  return { title: data.properties?.title, tabs: (data.sheets || []).map((s) => s.properties.title) };
}

/**
 * Reads ONE tab (CARGO or CONTAINER) on its own, so a problem in one tab never affects the
 * other. Fetched twice: raw values (numbers / date serials) and the formatted text
 * employees see. Returns { unformatted, formatted }.
 */
export async function fetchTab(category) {
  const id = config.google.spreadsheetId;
  if (!id) throw new SheetsConfigError('GOOGLE_SHEET_ID is not set.');
  const range = `${quoteTab(config.google.tabs[category])}!A1:Z`;
  const url = (render) =>
    `${API}/${encodeURIComponent(id)}/values/${encodeURIComponent(range)}?` +
    new URLSearchParams({ valueRenderOption: render, dateTimeRenderOption: 'SERIAL_NUMBER', majorDimension: 'ROWS' });
  const [unf, fmt] = await Promise.all([apiGet(url('UNFORMATTED_VALUE')), apiGet(url('FORMATTED_VALUE'))]);
  return { unformatted: unf.values || [], formatted: fmt.values || [] };
}
