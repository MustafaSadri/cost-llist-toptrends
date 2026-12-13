const nf2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const nfInt = new Intl.NumberFormat('en-US');

export function fmtNumber(v, digits) {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  if (digits !== undefined) {
    return new Intl.NumberFormat('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);
  }
  return nf2.format(v);
}

export const fmtInt = (v) => (v === null || v === undefined ? '—' : nfInt.format(v));

/** Shows the numeric value, or the original sheet text (e.g. "N/A") when it was not a number. */
export function priceDisplay(value, text) {
  if (value !== null && value !== undefined) return fmtNumber(value);
  return text || '—';
}

export const PRICE_FIELDS = [
  { key: 'rate', label: 'Rate', prefix: '' },
  { key: 'dollar', label: 'Dollar', prefix: '$' },
  { key: 'rmb', label: 'RMB', prefix: '¥' },
];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 'YYYY-MM-DD' -> '7 Sep 2026' (no timezone conversion). */
export function fmtDate(iso) {
  if (!iso) return '—';
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return String(iso);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

export function fmtDateTime(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  return d.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function timeAgo(ts) {
  if (!ts) return 'never';
  const s = Math.round((Date.now() - new Date(ts).getTime()) / 1000);
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} day${d === 1 ? '' : 's'} ago`;
  return fmtDateTime(ts);
}

export function daysSince(iso) {
  if (!iso) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const then = Date.UTC(y, m - 1, d);
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((today - then) / 86400000);
}

export function pctChange(from, to) {
  if (typeof from !== 'number' || typeof to !== 'number' || from === 0) return null;
  return ((to - from) / Math.abs(from)) * 100;
}

export function fmtPct(p, digits = 1) {
  if (p === null || p === undefined || !Number.isFinite(p)) return '—';
  const sign = p > 0 ? '+' : '';
  return `${sign}${p.toFixed(digits)}%`;
}

export function fmtDuration(ms) {
  if (ms === null || ms === undefined) return '—';
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}
