'use client';
import JsBarcode from 'jsbarcode';

/** EAN-13 when the code is a valid 13-digit EAN, Code 128 for anything else a scanner can read. */
export function barcodeFormat(code: string) {
  if (/^\d{13}$/.test(code)) {
    const sum = code.slice(0, 12).split('').reduce((a, c, i) => a + Number(c) * (i % 2 ? 3 : 1), 0);
    if ((10 - (sum % 10)) % 10 === Number(code[12])) return 'EAN13';
  }
  return 'CODE128';
}

/** The barcode as standalone SVG markup (for labels and previews). */
export function barcodeSvg(code: string, o: { height?: number; width?: number; fontSize?: number } = {}) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  JsBarcode(svg, code, { format: barcodeFormat(code), height: o.height ?? 48, width: o.width ?? 1.6, fontSize: o.fontSize ?? 13, margin: 4, background: '#ffffff', lineColor: '#000000', flat: true });
  return svg.outerHTML;
}

export interface Label { code: string; title: string; lines?: string[]; copies?: number }
export type LabelLayout = 'roll' | 'sheet';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Label CSS: 50×25 mm thermal roll (one label per page) or an A4 sheet of 3×8 labels. */
export const LABEL_CSS = {
  roll: '@page{size:50mm 25mm;margin:0}body{margin:0}.l{width:50mm;height:25mm;box-sizing:border-box;padding:1.2mm 2mm;page-break-after:always;overflow:hidden}',
  sheet: '@page{size:A4;margin:8mm}body{margin:0}.g{display:grid;grid-template-columns:repeat(3,1fr);gap:2mm}.l{height:34mm;box-sizing:border-box;padding:2mm 3mm;border:0.2mm dashed #bbb;overflow:hidden;break-inside:avoid}',
  base: 'body{font-family:ui-sans-serif,system-ui,sans-serif;color:#000}.t{font-size:9pt;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.s{font-size:7pt;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.b svg{display:block;width:100%;height:auto;max-height:13mm}',
};

export function labelsHtml(labels: Label[], layout: LabelLayout) {
  const one = (l: Label) => `<div class="l"><div class="t">${esc(l.title)}</div>${(l.lines ?? []).map((x) => `<div class="s">${esc(x)}</div>`).join('')}<div class="b">${barcodeSvg(l.code, { height: layout === 'roll' ? 36 : 44 })}</div></div>`;
  const all = labels.flatMap((l) => Array.from({ length: Math.max(1, l.copies ?? 1) }, () => one(l))).join('');
  return layout === 'sheet' ? `<div class="g">${all}</div>` : all;
}

/** Prints barcode labels through a hidden iframe (the same way receipts print). */
export function printLabels(labels: Label[], layout: LabelLayout = 'roll') {
  const f = document.createElement('iframe');
  f.setAttribute('aria-hidden', 'true');
  Object.assign(f.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
  document.body.appendChild(f);
  const doc = f.contentDocument!;
  doc.open();
  doc.write(`<!doctype html><html><head><title>Labels</title><style>${LABEL_CSS.base}${LABEL_CSS[layout]}</style></head><body>${labelsHtml(labels, layout)}</body></html>`);
  doc.close();
  const done = () => setTimeout(() => f.remove(), 1000);
  f.contentWindow!.addEventListener('afterprint', done, { once: true });
  setTimeout(() => { f.contentWindow!.focus(); f.contentWindow!.print(); setTimeout(done, 60_000); }, 80);
}

/** A short beep for scan feedback (higher for success, lower for errors). */
export function beep(ok = true) {
  try {
    const ctx = new AudioContext();
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.frequency.value = ok ? 1320 : 330; o.type = 'square'; g.gain.value = 0.05;
    o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + (ok ? 0.08 : 0.25));
    o.onended = () => ctx.close();
  } catch { /* audio not available */ }
}
