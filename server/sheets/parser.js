import { cellText, isBlank, normaliseName, parseDate, parseNumber, separatorDate } from './values.js';

// Header patterns. Columns are found by name, so moving or adding columns in the
// sheet does not break the sync.
const HEADER_PATTERNS = {
  name: /^(item\s*name|item|product(\s*name)?|description)$/i,
  rate: /^rate\b/i,
  dollar: /^(dollar|dollars|usd|\$|us\s*dollar)/i,
  rmb: /^(rmb|cny|yuan)/i,
  date: /^(date\s*updated|updated|date|last\s*updated)/i,
};

const HEADER_SCAN_ROWS = 25;

export class SheetFormatError extends Error {}

function findHeader(rows) {
  const limit = Math.min(rows.length, HEADER_SCAN_ROWS);
  for (let r = 0; r < limit; r++) {
    const row = rows[r] || [];
    const cols = {};
    row.forEach((cell, c) => {
      const t = cellText(cell);
      if (!t) return;
      for (const [key, re] of Object.entries(HEADER_PATTERNS)) {
        if (cols[key] === undefined && re.test(t)) {
          cols[key] = c;
          break;
        }
      }
    });
    if (cols.name !== undefined && (cols.rate !== undefined || cols.dollar !== undefined || cols.rmb !== undefined)) {
      return { headerIndex: r, cols };
    }
  }
  return null;
}

function priceCell(unf, fmt) {
  const value = parseNumber(unf);
  const text = cellText(fmt ?? unf);
  // Keep the original text only when it is not a plain number (e.g. "N/A", "12 per dozen").
  return { value, text: value === null && text ? text : null, present: !isBlank(unf) || !isBlank(fmt) };
}

/**
 * Turns the raw rows of one tab into clean records.
 *
 * @param {object} args
 * @param {'CARGO'|'CONTAINER'} args.category
 * @param {any[][]} args.unformatted values with valueRenderOption=UNFORMATTED_VALUE
 * @param {any[][]} [args.formatted] values with valueRenderOption=FORMATTED_VALUE (display text)
 * @param {'DMY'|'MDY'} [args.dateOrder]
 * @returns {{ records: object[], stats: object, warnings: string[] }}
 */
export function parseTab({ category, unformatted, formatted = [], dateOrder = 'DMY' }) {
  const rows = unformatted || [];
  const header = findHeader(rows);
  if (!header) {
    throw new SheetFormatError(
      `${category}: could not find the header row (expected columns such as "ITEM NAME", "RATE", "DOLLAR", "RMB", "DATE UPDATED" in the first ${HEADER_SCAN_ROWS} rows).`,
    );
  }
  const { headerIndex, cols } = header;
  const stats = {
    totalRows: Math.max(rows.length - headerIndex - 1, 0),
    validRows: 0,
    blankRows: 0,
    separatorRows: 0,
    labelRows: 0,
    repeatedHeaderRows: 0,
    unparsedDates: 0,
  };
  const warnings = [];
  const records = [];
  let sectionDate = null;

  for (let r = headerIndex + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const frow = formatted[r] || [];
    const sheetRow = r + 1; // 1-based row number as shown in Google Sheets

    if (row.every(isBlank)) {
      stats.blankRows++;
      continue;
    }

    // Date separator rows, e.g. "DATE: 7.9.2026" in any cell.
    const nonBlank = row.map((v, i) => ({ v, i })).filter((x) => !isBlank(x.v));
    const sepCell = nonBlank.find((x) => typeof x.v === 'string' && separatorDate(x.v, dateOrder));
    const pricesEmpty = ['rate', 'dollar', 'rmb'].every((k) => cols[k] === undefined || parseNumber(row[cols[k]]) === null);
    if (sepCell && pricesEmpty) {
      sectionDate = separatorDate(sepCell.v, dateOrder);
      stats.separatorRows++;
      continue;
    }
    if (sepCell === undefined && nonBlank.length && nonBlank.every((x) => typeof x.v === 'string' && /^date\s*[:\-]?\s*$/i.test(x.v.trim()))) {
      stats.separatorRows++; // "DATE:" with the date missing
      continue;
    }

    const nameText = cellText(row[cols.name]);
    if (!nameText) {
      // A lone date (e.g. "7.9.2026") in an otherwise empty row also starts a new date section.
      if (nonBlank.length === 1 && parseDate(nonBlank[0].v, dateOrder) && pricesEmpty) {
        sectionDate = parseDate(nonBlank[0].v, dateOrder);
        stats.separatorRows++;
      } else {
        stats.blankRows++;
      }
      continue;
    }

    if (HEADER_PATTERNS.name.test(nameText) && /^item/i.test(nameText)) {
      stats.repeatedHeaderRows++;
      continue;
    }

    const rate = cols.rate !== undefined ? priceCell(row[cols.rate], frow[cols.rate]) : { value: null, text: null, present: false };
    const dollar = cols.dollar !== undefined ? priceCell(row[cols.dollar], frow[cols.dollar]) : { value: null, text: null, present: false };
    const rmb = cols.rmb !== undefined ? priceCell(row[cols.rmb], frow[cols.rmb]) : { value: null, text: null, present: false };

    const dateRaw = cols.date !== undefined ? row[cols.date] : undefined;
    let dateUpdated = parseDate(dateRaw, dateOrder);
    const dateText = cols.date !== undefined ? cellText(frow[cols.date] ?? dateRaw) || null : null;

    if (!rate.present && !dollar.present && !rmb.present && !dateUpdated) {
      // Text in the name column with nothing else: a heading/label row, not a product.
      stats.labelRows++;
      continue;
    }

    if (!isBlank(dateRaw) && !dateUpdated) stats.unparsedDates++;
    if (!dateUpdated && sectionDate) dateUpdated = sectionDate;

    records.push({
      category,
      sheetRow,
      name: nameText,
      nameKey: normaliseName(nameText),
      rate: rate.value,
      dollar: dollar.value,
      rmb: rmb.value,
      rateText: rate.text,
      dollarText: dollar.text,
      rmbText: rmb.text,
      dateUpdated,
      dateText: dateUpdated ? null : dateText,
      sectionDate,
    });
    stats.validRows++;
  }

  if (stats.unparsedDates) {
    warnings.push(`${category}: ${stats.unparsedDates} row(s) have a DATE UPDATED value that could not be read as a date; the original text is kept.`);
  }
  return { records, stats, warnings };
}

/**
 * Collapses rows that share the same item name (within ONE tab) into a single product.
 * The current price is the row with the newest date (ties: the lowest row in the sheet,
 * i.e. the most recently entered). All distinct rows are kept as price-history entries.
 */
export function groupByProduct(records) {
  const groups = new Map();
  for (const rec of records) {
    if (!groups.has(rec.nameKey)) groups.set(rec.nameKey, []);
    groups.get(rec.nameKey).push(rec);
  }
  const products = [];
  for (const [nameKey, recs] of groups) {
    const sorted = [...recs].sort((a, b) => {
      const da = a.dateUpdated || '';
      const db = b.dateUpdated || '';
      if (da !== db) return da < db ? -1 : 1;
      return a.sheetRow - b.sheetRow;
    });
    const current = sorted[sorted.length - 1];
    products.push({ nameKey, current, rows: sorted, occurrences: recs.length });
  }
  return products;
}
