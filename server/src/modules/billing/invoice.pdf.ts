import PDFDocument from 'pdfkit';
import type { Response } from 'express';

interface InvoiceLike {
  number: string; createdAt?: Date; orderNumber?: string; orderType?: string; tableName?: string; customerName?: string; customerPhone?: string;
  items: { name?: string | null; variant?: string | null; quantity?: number | null; unitPrice?: number | null; lineTotal?: number | null }[];
  subtotal?: number | null; discount?: number | null; taxes: { name?: string | null; amount?: number | null }[]; serviceCharge?: number | null;
  deliveryCharge?: number | null; packagingCharge?: number | null; roundOff?: number | null; grandTotal: number; paidAmount?: number | null; status?: string;
}
interface BranchLike { name: string; address?: string | null; phone?: string | null; gstin?: string | null; settings?: { currencySymbol?: string | null; invoiceFooter?: string | null } | null }

const money = (n?: number | null) => (n ?? 0).toFixed(2);

/** 80mm thermal-receipt layout (226pt wide), streamed as PDF. */
export function streamInvoicePdf(res: Response, inv: InvoiceLike, branch: BranchLike, restaurantName: string) {
  const W = 226, M = 10, height = 360 + inv.items.length * 26 + inv.taxes.length * 12;
  const doc = new PDFDocument({ size: [W, height], margins: { top: M, bottom: M, left: M, right: M } });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${inv.number}.pdf"`);
  doc.pipe(res);
  const inner = W - M * 2;
  const row = (l: string, r: string, bold = false) => {
    const y = doc.y;
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').text(l, M, y, { width: inner - 70 });
    doc.text(r, M + inner - 70, y, { width: 70, align: 'right' });
  };
  const rule = () => { doc.moveDown(0.3); doc.moveTo(M, doc.y).lineTo(W - M, doc.y).dash(2, { space: 2 }).stroke().undash(); doc.moveDown(0.3); };

  doc.font('Helvetica-Bold').fontSize(12).text(restaurantName, { align: 'center' });
  doc.font('Helvetica').fontSize(7.5).text(branch.name, { align: 'center' });
  if (branch.address) doc.text(branch.address, { align: 'center' });
  if (branch.phone) doc.text(`Ph: ${branch.phone}`, { align: 'center' });
  if (branch.gstin) doc.text(`GSTIN: ${branch.gstin}`, { align: 'center' });
  rule();
  doc.fontSize(8);
  row(`Invoice: ${inv.number}`, new Date(inv.createdAt ?? Date.now()).toLocaleDateString('en-IN'));
  row(`Order: ${inv.orderNumber ?? ''}`, new Date(inv.createdAt ?? Date.now()).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }));
  row(`${(inv.orderType ?? '').replace('_', ' ')}`, inv.tableName ?? '');
  if (inv.customerName) row(`Customer: ${inv.customerName}`, inv.customerPhone ?? '');
  rule();
  row('Item', 'Amount', true);
  doc.moveDown(0.2);
  for (const it of inv.items) {
    row(`${it.name}${it.variant ? ` (${it.variant})` : ''}`, money(it.lineTotal));
    doc.fillColor('#555').text(`  ${it.quantity} x ${money(it.unitPrice)}`, M).fillColor('black');
  }
  rule();
  row('Subtotal', money(inv.subtotal));
  if (inv.discount) row('Discount', `-${money(inv.discount)}`);
  for (const t of inv.taxes) row(t.name ?? 'Tax', money(t.amount));
  if (inv.serviceCharge) row('Service charge', money(inv.serviceCharge));
  if (inv.deliveryCharge) row('Delivery', money(inv.deliveryCharge));
  if (inv.packagingCharge) row('Packaging', money(inv.packagingCharge));
  if (inv.roundOff) row('Round off', money(inv.roundOff));
  rule();
  doc.fontSize(10);
  row('TOTAL', `${branch.settings?.currencySymbol === '₹' ? 'Rs.' : branch.settings?.currencySymbol ?? ''} ${money(inv.grandTotal)}`, true);
  doc.fontSize(8);
  row('Paid', money(inv.paidAmount));
  row('Status', inv.status ?? '');
  rule();
  doc.fontSize(7.5).text(branch.settings?.invoiceFooter ?? 'Thank you!', { align: 'center' });
  doc.end();
}
