/**
 * Receipt printing for 80mm thermal printers.
 *
 * The receipt is rendered into a hidden iframe and printed from there, so only the bill is sent to the
 * printer. When Chrome/Edge runs with `--kiosk-printing`, `print()` goes straight to the default printer
 * with no dialog (true one-click printing); otherwise the browser's print dialog opens with the receipt.
 */
import { api } from './api';
import { dateTime } from './format';

export interface Invoice {
  _id: string; number: string; orderNumber: string; orderType: string; tableName?: string; customerName?: string; customerPhone?: string; createdAt: string;
  items: { name: string; variant?: string; addons: string[]; quantity: number; unitPrice: number; lineTotal: number }[];
  subtotal: number; discount: number; taxes: { name: string; amount: number }[]; serviceCharge: number; deliveryCharge: number; packagingCharge: number; roundOff: number; grandTotal: number; paidAmount: number; status: string;
  payments: { _id: string; method: string; amount: number; change?: number; kind: string }[];
  branch: { name: string; address?: string; phone?: string; gstin?: string; settings?: { invoiceFooter?: string } };
  restaurant: { name: string };
}

const PREF = 'rms.autoPrint';
export const autoPrintPref = {
  get: () => typeof window !== 'undefined' && localStorage.getItem(PREF) !== '0',
  set: (v: boolean) => localStorage.setItem(PREF, v ? '1' : '0'),
};

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const amt = (n: number) => n.toFixed(2);
const title = (s: string) => s.toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/** Self-contained HTML for one receipt (also used for the on-screen preview). */
export function receiptHtml(inv: Invoice) {
  const row = (l: string, v: string, cls = '') => `<div class="r ${cls}"><span>${esc(l)}</span><span>${esc(v)}</span></div>`;
  const [d, t] = dateTime(inv.createdAt).split(', ');
  return `<div class="rcpt">
    <div class="c"><div class="h">${esc(inv.restaurant.name)}</div><div>${esc(inv.branch.name)}</div>
      ${inv.branch.address ? `<div>${esc(inv.branch.address)}</div>` : ''}${inv.branch.phone ? `<div>Ph ${esc(inv.branch.phone)}</div>` : ''}${inv.branch.gstin ? `<div>GSTIN ${esc(inv.branch.gstin)}</div>` : ''}</div>
    <hr/>${row(`Bill: ${inv.number}`, d ?? '')}${row(`Order: ${inv.orderNumber}`, t ?? '')}${row(title(inv.orderType), inv.tableName ?? '')}
    ${inv.customerName ? row(inv.customerName, inv.customerPhone ?? '') : ''}<hr/>
    ${inv.items.map((i) => `${row(`${i.name}${i.variant ? ` (${i.variant})` : ''}`, amt(i.lineTotal))}<div class="s">${i.quantity} x ${amt(i.unitPrice)}${i.addons.length ? ` + ${esc(i.addons.join(', '))}` : ''}</div>`).join('')}
    <hr/>${row('Subtotal', amt(inv.subtotal))}${inv.discount ? row('Discount', `-${amt(inv.discount)}`) : ''}
    ${inv.taxes.map((x) => row(x.name, amt(x.amount))).join('')}
    ${inv.serviceCharge ? row('Service charge', amt(inv.serviceCharge)) : ''}${inv.deliveryCharge ? row('Delivery', amt(inv.deliveryCharge)) : ''}
    ${inv.packagingCharge ? row('Packaging', amt(inv.packagingCharge)) : ''}${inv.roundOff ? row('Round off', amt(inv.roundOff)) : ''}
    <hr/>${row('TOTAL', `Rs ${amt(inv.grandTotal)}`, 'b')}
    ${inv.payments.map((p) => row(`${p.kind === 'REFUND' ? 'Refund' : 'Paid'} - ${title(p.method)}`, amt(p.amount)) + (p.change ? row('  Change', amt(p.change)) : '')).join('')}
    <hr/><div class="c">${esc(inv.branch.settings?.invoiceFooter ?? 'Thank you!')}</div>
  </div>`;
}

export const RECEIPT_CSS = `
  .rcpt{width:72mm;font:12px/1.45 ui-monospace,Menlo,Consolas,monospace;color:#000;background:#fff}
  .rcpt .c{text-align:center}.rcpt .h{font-size:15px;font-weight:700}
  .rcpt .r{display:flex;justify-content:space-between;gap:8px}.rcpt .r span:last-child{white-space:nowrap}
  .rcpt .b{font-size:14px;font-weight:700}.rcpt .s{padding-left:8px;font-size:11px}
  .rcpt hr{border:0;border-top:1px dashed #000;margin:6px 0}`;

/** Prints a receipt via a hidden iframe. Resolves once the print job has been handed to the browser. */
export function printHtml(html: string) {
  return new Promise<void>((resolve) => {
    const f = document.createElement('iframe');
    f.setAttribute('aria-hidden', 'true');
    Object.assign(f.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
    document.body.appendChild(f);
    const doc = f.contentDocument!;
    doc.open();
    doc.write(`<!doctype html><html><head><title>Receipt</title><style>@page{size:80mm auto;margin:3mm}html,body{margin:0}${RECEIPT_CSS}</style></head><body>${html}</body></html>`);
    doc.close();
    let finished = false;
    const done = () => { if (finished) return; finished = true; setTimeout(() => f.remove(), 1000); resolve(); };
    f.contentWindow!.addEventListener('afterprint', done, { once: true });
    setTimeout(() => { f.contentWindow!.focus(); f.contentWindow!.print(); setTimeout(done, 60_000); }, 50);
  });
}

export async function printInvoice(invoiceId: string) {
  const inv = (await api.get<Invoice>(`/billing/invoices/${invoiceId}`)).data;
  await printHtml(receiptHtml(inv));
}
