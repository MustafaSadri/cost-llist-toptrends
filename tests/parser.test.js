import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupByProduct, parseTab, SheetFormatError } from '../server/sheets/parser.js';
import { parseDate, parseNumber, serialToISO } from '../server/sheets/values.js';
import { cargoRows, containerRows, HEADER } from './helpers/fixtures.js';

test('parseNumber handles numbers, separators and currency text', () => {
  assert.equal(parseNumber(12.5), 12.5);
  assert.equal(parseNumber('1,200'), 1200);
  assert.equal(parseNumber('Rs 1,250.50'), 1250.5);
  assert.equal(parseNumber('$3.10'), 3.1);
  assert.equal(parseNumber('¥ 30'), 30);
  assert.equal(parseNumber(' 22 '), 22);
  assert.equal(parseNumber('N/A'), null);
  assert.equal(parseNumber('12 per dozen'), null);
  assert.equal(parseNumber(''), null);
  assert.equal(parseNumber(undefined), null);
});

test('parseDate handles the date styles used in the sheet', () => {
  assert.equal(parseDate('7.9.2026'), '2026-09-07');
  assert.equal(parseDate('DATE: 7.9.2026'), '2026-09-07');
  assert.equal(parseDate('date:20.10.2026'), '2026-10-20');
  assert.equal(parseDate('12/09/2026'), '2026-09-12');
  assert.equal(parseDate('12/09/2026', 'MDY'), '2026-12-09');
  assert.equal(parseDate('25/12/26', 'MDY'), '2026-12-25'); // falls back when only one order is valid
  assert.equal(parseDate('2026-09-01'), '2026-09-01');
  assert.equal(parseDate('21-Oct-2026'), '2026-10-21');
  assert.equal(parseDate('Oct 21, 2026'), '2026-10-21');
  assert.equal(parseDate('7th September 2026'), '2026-09-07');
  assert.equal(parseDate(serialIso('2026-09-07')), '2026-09-07');
  assert.equal(parseDate('7.7..2026'), '2026-07-07');
  assert.equal(parseDate('DATE  : 16.11.2026'), '2026-11-16');
  assert.equal(parseDate('Date : 11.11.2026'), '2026-11-11');
  assert.equal(parseDate('DATE 28.5.2025'), '2025-05-28');
  assert.equal(parseDate('7.7.20226'), null); // a wrong year is never guessed
  assert.equal(parseDate('31.2.2026'), null);
  assert.equal(parseDate('hello'), null);
  assert.equal(serialToISO(5), null);
});

function serialIso(iso) {
  return Date.UTC(...iso.split('-').map((v, i) => Number(v) - (i === 1 ? 1 : 0))) / 86400000 + 25569;
}

test('CARGO tab: header detection, blank rows, labels and values', () => {
  const rows = cargoRows();
  rows[3][4] = serialIso('2026-09-07');
  const { records, stats } = parseTab({ category: 'CARGO', unformatted: rows });
  assert.deepEqual(records.map((r) => r.name), [
    'LED Strip Light 5m', 'Phone Holder Magnetic', 'Kitchen Scale Digital', 'Wireless Mouse', 'Shared Item',
  ]);
  assert.equal(stats.blankRows, 2);
  assert.equal(stats.labelRows, 1); // "KITCHEN SECTION"
  const led = records[0];
  assert.equal(led.sheetRow, 4);
  assert.equal(led.rate, 850);
  assert.equal(led.dateUpdated, '2026-09-07');
  const phone = records[1];
  assert.equal(phone.rate, 1200);
  assert.equal(phone.dollar, 4.25);
  assert.equal(phone.dateUpdated, '2026-09-07');
  const mouse = records[3];
  assert.equal(mouse.rate, null);
  assert.equal(mouse.rateText, 'N/A');
  assert.ok(records.every((r) => r.category === 'CARGO'));
});

test('CONTAINER tab: date separators apply to the rows below them', () => {
  const { records, stats } = parseTab({ category: 'CONTAINER', unformatted: containerRows() });
  assert.equal(stats.separatorRows, 2);
  const byRow = Object.fromEntries(records.map((r) => [r.sheetRow, r]));
  assert.equal(byRow[3].dateUpdated, '2026-09-07'); // LED under DATE: 7.9.2026
  assert.equal(byRow[7].dateUpdated, '2026-10-20'); // Water bottle under DATE: 20.10.2026
  assert.equal(byRow[9].dateUpdated, '2026-10-21'); // own date wins over the separator
  assert.ok(records.every((r) => r.category === 'CONTAINER'));
});

test('duplicates within one tab collapse to one product with the newest price as current', () => {
  const { records } = parseTab({ category: 'CONTAINER', unformatted: containerRows() });
  const products = groupByProduct(records);
  const water = products.find((p) => p.nameKey === 'WATER BOTTLE 1L');
  assert.equal(water.occurrences, 2);
  assert.equal(water.current.rate, 270);
  assert.equal(water.rows[0].rate, 250);
  assert.equal(products.length, 4);
});

test('columns are found by name even if the order changes', () => {
  const rows = [
    ['DATE UPDATED', 'RMB', 'ITEM NAME', 'DOLLAR', 'RATE'],
    ['1.10.2026', 10, 'Thing', 1.5, 200],
  ];
  const { records } = parseTab({ category: 'CARGO', unformatted: rows });
  assert.equal(records[0].name, 'Thing');
  assert.equal(records[0].rate, 200);
  assert.equal(records[0].rmb, 10);
  assert.equal(records[0].dateUpdated, '2026-10-01');
});

test('repeated header rows inside the data are ignored', () => {
  const rows = [HEADER, ['A', 1, 1, 1, ''], HEADER, ['B', 2, 2, 2, '']];
  const { records, stats } = parseTab({ category: 'CARGO', unformatted: rows });
  assert.deepEqual(records.map((r) => r.name), ['A', 'B']);
  assert.equal(stats.repeatedHeaderRows, 1);
});

test('a tab without a recognisable header is rejected instead of guessed', () => {
  assert.throws(() => parseTab({ category: 'CARGO', unformatted: [['foo', 'bar'], ['1', '2']] }), SheetFormatError);
});
