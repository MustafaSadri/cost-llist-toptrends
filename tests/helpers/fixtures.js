// Sheet layouts used ONLY by the automated tests. They imitate the real tab structure
// (header row, blank rows, "DATE: 7.9.2026" separators, duplicates, text prices).

export const HEADER = ['ITEM NAME', 'RATE', 'DOLLAR', 'RMB', 'DATE UPDATED'];

export function cargoRows() {
  return [
    ['Cost List TopTrend24 - CARGO'],
    [],
    HEADER,
    ['LED Strip Light 5m', 850, 3.1, 22, 46272], // 2026-09-07 as a sheet serial
    ['Phone Holder Magnetic', '1,200', '4.25', '30', '7.9.2026'],
    [],
    ['', '', '', '', ''],
    ['Kitchen Scale Digital', 1500, 5.5, 38.5, '12/09/2026'],
    ['Wireless Mouse', 'N/A', '', '', ''],
    ['KITCHEN SECTION'],
    ['Shared Item', 100, 1, 7, '2026-09-01'],
  ];
}

export function containerRows() {
  return [
    HEADER,
    ['DATE: 7.9.2026'],
    ['LED Strip Light 5m', 600, 2.2, 15.5, ''],
    ['Water Bottle 1L', 250, 0.9, 6.3, ''],
    [],
    ['DATE: 20.10.2026', '', '', '', ''],
    ['Water Bottle 1L', 270, 0.95, 6.8, ''],
    ['Shared Item', 80, 0.8, 5.6, ''],
    ['Garden Hose 15m', 900, 3.3, 23, '21-Oct-2026'],
  ];
}

/** Fetcher compatible with runSync({ fetcher }) built from mutable row arrays. */
export function makeFetcher(state) {
  return async (category) => {
    const rows = state[category];
    if (rows instanceof Error) throw rows;
    return { unformatted: rows, formatted: rows.map((r) => r.map((v) => (v === null || v === undefined ? '' : String(v)))) };
  };
}
