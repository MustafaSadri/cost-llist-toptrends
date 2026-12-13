// Checks the Google Sheets connection WITHOUT touching the database:
// lists the tabs and shows how the CARGO / CONTAINER rows are understood.
import { config, CATEGORIES } from '../config.js';
import { fetchTab, listTabs, serviceAccountEmail } from '../sheets/googleSheets.js';
import { groupByProduct, parseTab } from '../sheets/parser.js';

try {
  console.log('Service account :', serviceAccountEmail() || '(not configured)');
  console.log('Spreadsheet ID  :', config.google.spreadsheetId || '(not configured)');
  const info = await listTabs();
  console.log(`Spreadsheet     : "${info.title}"`);
  console.log('Tabs            :', info.tabs.join(', '));
  for (const category of CATEGORIES) {
    const raw = await fetchTab(category);
    const parsed = parseTab({ category, ...raw, dateOrder: config.sync.dateOrder });
    const products = groupByProduct(parsed.records);
    console.log(`\n=== ${category} (tab "${config.google.tabs[category]}") ===`);
    console.log(parsed.stats);
    console.log(`Distinct items: ${products.length}`);
    parsed.warnings.forEach((w) => console.log('WARNING:', w));
    console.log('First 5 rows as understood by the app:');
    console.table(parsed.records.slice(0, 5).map((r) => ({ row: r.sheetRow, name: r.name, rate: r.rate ?? r.rateText, dollar: r.dollar ?? r.dollarText, rmb: r.rmb ?? r.rmbText, date: r.dateUpdated })));
  }
  console.log('\nConnection OK.');
} catch (err) {
  console.error('\nCHECK FAILED:', err.message);
  process.exitCode = 1;
}
