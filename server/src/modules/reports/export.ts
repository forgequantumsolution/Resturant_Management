import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import type { Response } from 'express';
import type { Column, Report } from './reports.service';

const fmt = (v: unknown, c: Column) => {
  if (v === null || v === undefined) return '';
  if (c.type === 'date') return new Date(v as string).toLocaleDateString('en-IN');
  if (c.type === 'money') return Number(v).toFixed(2);
  if (c.type === 'percent') return `${Number(v).toFixed(1)}%`;
  return String(v);
};

export function sendCsv(res: Response, r: Report, filename: string) {
  const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const lines = [r.columns.map((c) => esc(c.label)).join(',')];
  for (const row of [...r.rows, ...(r.totals ? [r.totals] : [])]) lines.push(r.columns.map((c) => esc(fmt(row[c.key], c))).join(','));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}.csv"`);
  res.send('\uFEFF' + lines.join('\n'));
}

export async function sendXlsx(res: Response, r: Report, filename: string, subtitle: string) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(r.title.slice(0, 31));
  ws.addRow([r.title]).font = { bold: true, size: 14 };
  ws.addRow([subtitle]).font = { color: { argb: 'FF6B7280' } };
  ws.addRow([]);
  const header = ws.addRow(r.columns.map((c) => c.label));
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.eachCell((cell) => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F2937' } }; });
  for (const row of r.rows) ws.addRow(r.columns.map((c) => (c.type === 'date' && row[c.key] ? new Date(row[c.key] as string) : row[c.key] ?? '')));
  if (r.totals) ws.addRow(r.columns.map((c) => r.totals![c.key] ?? '')).font = { bold: true };
  r.columns.forEach((c, i) => {
    const col = ws.getColumn(i + 1);
    col.width = Math.max(12, c.label.length + 4);
    if (c.type === 'money') col.numFmt = '#,##0.00';
    if (c.type === 'date') col.numFmt = 'dd-mmm-yyyy';
  });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
}

export function sendPdf(res: Response, r: Report, filename: string, subtitle: string) {
  const landscape = r.columns.length > 6;
  const doc = new PDFDocument({ size: 'A4', layout: landscape ? 'landscape' : 'portrait', margin: 36 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}.pdf"`);
  doc.pipe(res);
  const width = doc.page.width - 72;
  const colW = width / r.columns.length;
  doc.font('Helvetica-Bold').fontSize(15).text(r.title);
  doc.font('Helvetica').fontSize(9).fillColor('#6b7280').text(subtitle).fillColor('black').moveDown();
  if (r.summary) { doc.fontSize(9).text(r.summary.map((s) => `${s.label}: ${s.type === 'percent' ? `${s.value}%` : s.value}`).join('    ')); doc.moveDown(); }

  const drawRow = (cells: string[], bold = false, shade = false) => {
    if (doc.y > doc.page.height - 60) doc.addPage();
    const y = doc.y;
    if (shade) doc.rect(36, y - 2, width, 14).fill('#f3f4f6').fillColor('black');
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(7.5);
    cells.forEach((t, i) => {
      const numeric = ['money', 'number', 'percent'].includes(r.columns[i].type ?? '');
      doc.text(t, 36 + i * colW + 2, y, { width: colW - 4, align: numeric ? 'right' : 'left', lineBreak: false, ellipsis: true });
    });
    doc.y = y + 14;
  };
  drawRow(r.columns.map((c) => c.label), true, true);
  r.rows.forEach((row, idx) => drawRow(r.columns.map((c) => fmt(row[c.key], c)), false, idx % 2 === 1));
  if (r.totals) drawRow(r.columns.map((c) => fmt(r.totals![c.key], c)), true, true);
  doc.end();
}
