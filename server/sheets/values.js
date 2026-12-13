// Helpers that turn raw Google Sheets cell values into clean numbers and dates.

const MONTHS = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
  january: 1, february: 2, march: 3, april: 4, june: 6, july: 7, august: 8, september: 9,
  october: 10, november: 11, december: 12,
};

export function isBlank(v) {
  return v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
}

export function cellText(v) {
  if (isBlank(v)) return '';
  return String(v).replace(/\s+/g, ' ').trim();
}

/** Upper-case, single-spaced key used to match the same item between syncs. */
export function normaliseName(name) {
  return cellText(name).toUpperCase();
}

/**
 * Parses a price cell. Numbers pass through; text like "1,250", "Rs 1250", "$12.50",
 * "¥ 30" is cleaned. Returns null when the cell does not contain a single clear number.
 */
export function parseNumber(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (isBlank(v)) return null;
  let s = String(v).trim();
  s = s.replace(/^(rs\.?|pkr|inr|usd|us\$|rmb|cny|aed)\s*/i, '');
  s = s.replace(/\s*(rs\.?|pkr|inr|usd|rmb|cny|aed)$/i, '');
  s = s.replace(/[$¥€£₹,\s]/g, '');
  if (/^\(\d+(\.\d+)?\)$/.test(s)) s = '-' + s.slice(1, -1);
  if (!/^-?\d+(\.\d+)?$|^-?\.\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function validDate(y, m, d) {
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function fullYear(y) {
  const n = Number(y);
  return y.length <= 2 ? 2000 + n : n;
}

/** Google Sheets serial date (days since 1899-12-30) -> 'YYYY-MM-DD'. */
export function serialToISO(serial) {
  if (typeof serial !== 'number' || !Number.isFinite(serial)) return null;
  if (serial < 32874 || serial > 73051) return null; // 1990-01-01 .. 2099-12-31
  const ms = Math.round((Math.floor(serial) - 25569) * 86400 * 1000);
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Parses a date cell into 'YYYY-MM-DD' or null.
 * Supports serial numbers, 7.9.2026, 07/09/26, 2026-09-07, 7 Sep 2026, Sep 7, 2026 and
 * strings prefixed with "DATE:". order = 'DMY' (default) or 'MDY' for ambiguous numeric dates.
 */
export function parseDate(v, order = 'DMY') {
  if (typeof v === 'number') return serialToISO(v);
  if (isBlank(v)) return null;
  let s = String(v).trim().replace(/^date\s*(updated)?\s*[:\-–.]?\s*/i, '').trim();
  s = s.replace(/(\d)(st|nd|rd|th)\b/gi, '$1');
  s = s.replace(/([./\-])\s*\1+/g, '$1'); // typing slip: "7.7..2026" -> "7.7.2026"

  let m = s.match(/^(\d{4})[./\-](\d{1,2})[./\-](\d{1,2})(?:\s|T|$)/);
  if (m) return validDate(+m[1], +m[2], +m[3]);

  m = s.match(/^(\d{1,2})\s*[./\-]\s*(\d{1,2})\s*[./\-]\s*(\d{2}|\d{4})(?:\s|$)/);
  if (m) {
    const a = +m[1];
    const b = +m[2];
    const y = fullYear(m[3]);
    const [d, mo] = order === 'MDY' ? [b, a] : [a, b];
    return validDate(y, mo, d) ?? validDate(y, d, mo); // fall back if only the other order is valid
  }

  m = s.match(/^(\d{1,2})[\s\-.,/]*([a-z]{3,9})[\s\-.,/]*(\d{2}|\d{4})$/i);
  if (m && MONTHS[m[2].toLowerCase()]) return validDate(fullYear(m[3]), MONTHS[m[2].toLowerCase()], +m[1]);

  m = s.match(/^([a-z]{3,9})[\s\-.,/]*(\d{1,2})[\s\-.,/]+(\d{2}|\d{4})$/i);
  if (m && MONTHS[m[1].toLowerCase()]) return validDate(fullYear(m[3]), MONTHS[m[1].toLowerCase()], +m[2]);

  return null;
}

/** True when the text looks like a separator such as "DATE: 7.9.2026". */
export function separatorDate(v, order) {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (!/^date\b/i.test(s)) return null;
  if (/^date\s*updated\s*$/i.test(s)) return null; // that's a header, not a separator
  return parseDate(s, order);
}
