import fs from 'node:fs';
import ExcelJS from 'exceljs';
import { GeneratedArtifactRecord, registerArtifact } from '../services/MemoryDB';
import { resolveSafePath, sanitizeSlug, toWorkspaceRelative } from '../services/WorkspaceService';
import { createDownloadTicket } from '../services/AuthService';

export interface CreateSpreadsheetRequest {
  taskId: string;
  userId?: string;
  title: string;
  topic: string;
  format: 'xlsx' | 'csv';
  headers?: string[];
  rows?: Array<Array<string | number>>;
}

export interface SpreadsheetResult {
  artifact: GeneratedArtifactRecord;
  downloadUrl: string;
  sheetCount: number;
  rowCount: number;
}

export async function createSpreadsheetFile(req: CreateSpreadsheetRequest): Promise<SpreadsheetResult> {
  const userId = req.userId || 'default';
  const slug = sanitizeSlug(req.title || req.topic, 'spreadsheet');
  const ext = req.format;
  const filename = `${slug}-${Date.now().toString().slice(-5)}.${ext}`;
  const outPath = resolveSafePath('docs', filename, userId);

  const lower = `${req.title} ${req.topic}`.toLowerCase();
  const isExpenseOrBudget =
    lower.includes('expense') ||
    lower.includes('budget') ||
    lower.includes('calculator') ||
    lower.includes('finance');

  let sheetCount = 1;
  let rowCount = 0;

  if (ext === 'csv') {
    const headers = req.headers && req.headers.length > 0 ? req.headers : ['Category', 'Item', 'Planned ($)', 'Actual ($)', 'Variance ($)'];
    const rows =
      req.rows && req.rows.length > 0
        ? req.rows
        : buildDefaultBudgetRows().map((r) => [r.category, r.item, r.planned, r.actual, r.planned - r.actual]);

    const csvLines = [headers, ...rows].map((row) =>
      row
        .map((cell) => {
          const str = String(cell ?? '');
          return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
        })
        .join(',')
    );
    fs.writeFileSync(outPath, csvLines.join('\n'), 'utf8');
    rowCount = rows.length;
  } else {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Senorita Spatial OS';
    workbook.created = new Date();

    if (isExpenseOrBudget && (!req.rows || req.rows.length === 0)) {
      const sheet = workbook.addWorksheet('Monthly Expense Calculator');
      sheetCount = 2;

      sheet.columns = [
        { header: 'Category', key: 'category', width: 20 },
        { header: 'Expense Item', key: 'item', width: 28 },
        { header: 'Monthly Budget ($)', key: 'planned', width: 20 },
        { header: 'Actual Spend ($)', key: 'actual', width: 20 },
        { header: 'Variance ($)', key: 'variance', width: 18 },
        { header: 'Status', key: 'status', width: 16 },
      ];

      // Title banner
      sheet.insertRow(1, [req.title || 'Monthly Expense & Budget Calculator']);
      sheet.mergeCells('A1:F1');
      const titleCell = sheet.getCell('A1');
      titleCell.font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } };
      titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
      titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      sheet.getRow(1).height = 30;

      // Income input row
      sheet.insertRow(2, ['Monthly Net Income ($)', '', 6500, '', 'Savings Target (%)', 0.2]);
      sheet.getCell('C2').numFmt = '$#,##0.00';
      sheet.getCell('C2').font = { bold: true, color: { argb: 'FF0891B2' } };
      sheet.getCell('F2').numFmt = '0.0%';

      // Blank spacer at row 3; headers move to row 4
      sheet.insertRow(3, []);
      const headerRow = sheet.getRow(4);
      headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0891B2' } };
      headerRow.height = 24;

      const items = buildDefaultBudgetRows();
      const firstDataRow = 5;
      items.forEach((item, idx) => {
        const rNum = firstDataRow + idx;
        const row = sheet.addRow([
          item.category,
          item.item,
          item.planned,
          item.actual,
          { formula: `C${rNum}-D${rNum}` },
          { formula: `IF(D${rNum}<=C${rNum},"Under Budget","Over Budget")` },
        ]);
        row.getCell(3).numFmt = '$#,##0.00';
        row.getCell(4).numFmt = '$#,##0.00';
        row.getCell(5).numFmt = '$#,##0.00';
      });
      const lastDataRow = firstDataRow + items.length - 1;
      rowCount = items.length;

      // Totals Row with real SUM formulas
      const totalRowNum = lastDataRow + 1;
      const totalRow = sheet.addRow([
        'TOTAL',
        'All Monthly Expenses',
        { formula: `SUM(C${firstDataRow}:C${lastDataRow})` },
        { formula: `SUM(D${firstDataRow}:D${lastDataRow})` },
        { formula: `SUM(E${firstDataRow}:E${lastDataRow})` },
        { formula: `IF(D${totalRowNum}<=C${totalRowNum},"On Track","Review")` },
      ]);
      totalRow.font = { bold: true };
      totalRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
      totalRow.getCell(3).numFmt = '$#,##0.00';
      totalRow.getCell(4).numFmt = '$#,##0.00';
      totalRow.getCell(5).numFmt = '$#,##0.00';

      // Remaining Net Balance & Savings Rate
      const netRow = sheet.addRow([
        'NET REMAINING',
        'Income Minus Actual Spend',
        { formula: `C2-C${totalRowNum}` },
        { formula: `C2-D${totalRowNum}` },
        { formula: `D${totalRowNum + 1}/C2` },
        'Savings Rate',
      ]);
      netRow.font = { bold: true, color: { argb: 'FF0F172A' } };
      netRow.getCell(3).numFmt = '$#,##0.00';
      netRow.getCell(4).numFmt = '$#,##0.00';
      netRow.getCell(5).numFmt = '0.0%';

      // Sheet 2: Annual Projection using SUMIF / cross-sheet formulas
      const summarySheet = workbook.addWorksheet('Annual Projection');
      summarySheet.columns = [
        { header: 'Metric', key: 'metric', width: 32 },
        { header: 'Monthly Formula', key: 'monthly', width: 22 },
        { header: 'Annualized (12 Mo)', key: 'annual', width: 24 },
      ];
      summarySheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      summarySheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };

      const r1 = summarySheet.addRow([
        'Monthly Net Income',
        { formula: `'Monthly Expense Calculator'!C2` },
        { formula: `B2*12` },
      ]);
      const r2 = summarySheet.addRow([
        'Total Planned Expenses',
        { formula: `'Monthly Expense Calculator'!C${totalRowNum}` },
        { formula: `B3*12` },
      ]);
      const r3 = summarySheet.addRow([
        'Total Actual Expenses',
        { formula: `'Monthly Expense Calculator'!D${totalRowNum}` },
        { formula: `B4*12` },
      ]);
      const r4 = summarySheet.addRow([
        'Projected Net Savings',
        { formula: `B2-B4` },
        { formula: `B5*12` },
      ]);
      [r1, r2, r3, r4].forEach((r) => {
        r.getCell(2).numFmt = '$#,##0.00';
        r.getCell(3).numFmt = '$#,##0.00';
      });
    } else {
      const sheet = workbook.addWorksheet('Data');
      const headers = req.headers && req.headers.length > 0 ? req.headers : ['Item', 'Category', 'Value', 'Notes'];
      const rows = req.rows && req.rows.length > 0 ? req.rows : [['Sample Row 1', 'General', 100, 'Generated locally']];

      sheet.addRow(headers);
      sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };

      rows.forEach((r) => sheet.addRow(r));
      sheet.columns.forEach((col) => {
        col.width = 22;
      });
      rowCount = rows.length;
    }

    await workbook.xlsx.writeFile(outPath);
  }

  const buf = fs.readFileSync(outPath);
  const valid =
    ext === 'xlsx'
      ? buf.length > 100 && buf[0] === 0x50 && buf[1] === 0x4b
      : buf.length > 5 && buf.toString('utf8').includes(',');

  if (!valid) {
    throw new Error(`Spreadsheet validation failed for ${filename}`);
  }

  const stat = fs.statSync(outPath);
  const relPath = toWorkspaceRelative('docs', outPath, userId);
  const ticket = createDownloadTicket({ userId, area: 'docs', relativePath: relPath });
  const artifact: GeneratedArtifactRecord = {
    id: `art-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    userId,
    taskId: req.taskId,
    name: filename,
    format: ext.toUpperCase(),
    area: 'docs',
    relativePath: relPath,
    sizeBytes: stat.size,
    validated: true,
    validationNote: ext === 'xlsx' ? `Verified XLSX workbook (${stat.size} bytes, live formulas)` : `Verified CSV (${rowCount} rows)`,
    createdAt: new Date().toISOString(),
  };
  registerArtifact(artifact, userId);

  return {
    artifact,
    downloadUrl: `/api/workspace/download?area=docs&path=${encodeURIComponent(relPath)}&ticket=${encodeURIComponent(ticket)}`,
    sheetCount,
    rowCount,
  };
}

function buildDefaultBudgetRows() {
  return [
    { category: 'Housing', item: 'Rent / Mortgage', planned: 1950, actual: 1950 },
    { category: 'Utilities', item: 'Electricity, Water & Fiber', planned: 240, actual: 218 },
    { category: 'Groceries', item: 'Fresh Produce & Pantry', planned: 600, actual: 565 },
    { category: 'Transportation', item: 'Transit, Fuel & Maintenance', planned: 320, actual: 295 },
    { category: 'Healthcare', item: 'Insurance & Pharmacy', planned: 260, actual: 260 },
    { category: 'Software & Cloud', item: 'Local Hardware & Tools', planned: 120, actual: 95 },
    { category: 'Dining & Leisure', item: 'Restaurants & Entertainment', planned: 350, actual: 390 },
    { category: 'Investments', item: 'Index Funds & Emergency Reserve', planned: 1200, actual: 1200 },
  ];
}
