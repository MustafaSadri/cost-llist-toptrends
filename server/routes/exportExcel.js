import { Router } from 'express';
import ExcelJS from 'exceljs';
import { requireRole } from '../auth/auth.js';
import { categoriesFor, filterSchema, searchCategory } from '../services/productQuery.js';
import { ah } from '../util/http.js';

export const exportRouter = Router();

const MAX_ROWS = 50_000;
const COLORS = { CARGO: 'FF0369A1', CONTAINER: 'FFB45309' };

function asDate(iso) {
  if (!iso) return null;
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/** Excel export of the current search/filters. CARGO and CONTAINER go to separate worksheets. */
exportRouter.get('/export', requireRole('manager'), ah(async (req, res) => {
  const f = filterSchema.parse({ ...req.query, page: 1, pageSize: 1 });
  if (req.user.role === 'viewer') f.status = 'active';

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Cost List Top Trends';
  wb.created = new Date();

  for (const category of categoriesFor(f)) {
    const { items } = await searchCategory(f, category, { limit: MAX_ROWS, offset: 0, withHistoryCount: false });
    const ws = wb.addWorksheet(category, { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = [
      { header: 'ITEM NAME', key: 'name', width: 48 },
      { header: 'RATE', key: 'rate', width: 14, style: { numFmt: '#,##0.00' } },
      { header: 'DOLLAR', key: 'dollar', width: 14, style: { numFmt: '#,##0.00' } },
      { header: 'RMB', key: 'rmb', width: 14, style: { numFmt: '#,##0.00' } },
      { header: 'DATE UPDATED', key: 'date', width: 16, style: { numFmt: 'dd-mmm-yyyy' } },
      { header: 'CATEGORY', key: 'category', width: 13 },
      { header: 'SHEET ROW', key: 'row', width: 11 },
      { header: 'STATUS', key: 'status', width: 11 },
    ];
    for (const p of items) {
      ws.addRow({
        name: p.name,
        rate: p.rate ?? p.rateText ?? null,
        dollar: p.dollar ?? p.dollarText ?? null,
        rmb: p.rmb ?? p.rmbText ?? null,
        date: p.dateUpdated ? asDate(p.dateUpdated) : p.dateText,
        category: p.category,
        row: p.sheetRow,
        status: p.isDeleted ? 'Deleted' : 'Active',
      });
    }
    const header = ws.getRow(1);
    header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS[category] } };
    header.alignment = { vertical: 'middle' };
    header.height = 22;
    ws.autoFilter = { from: 'A1', to: 'H1' };
  }

  const info = wb.addWorksheet('Export info');
  info.columns = [{ width: 22 }, { width: 60 }];
  info.addRows([
    ['Exported at', new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC'],
    ['Exported by', `${req.user.name} (${req.user.email})`],
    ['Category', f.category],
    ['Search', f.q || '(none)'],
    ['Status', f.status],
  ]);
  info.getColumn(1).font = { bold: true };

  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="cost-list-${f.category.toLowerCase()}-${stamp}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
}));
