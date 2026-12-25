import type { ClientSession } from 'mongoose';
import { Counter } from '../common/counter.model';

/** EAN-13 check digit for the first 12 digits (weights 1,3,1,3…). */
export function ean13CheckDigit(d12: string) {
  const sum = d12.split('').reduce((a, c, i) => a + Number(c) * (i % 2 ? 3 : 1), 0);
  return String((10 - (sum % 10)) % 10);
}

export const isValidEan13 = (code: string) => /^\d{13}$/.test(code) && ean13CheckDigit(code.slice(0, 12)) === code[12];

/** Codes a scanner can produce: EAN/UPC digits or Code 128 text. */
export const BARCODE_PATTERN = /^[A-Za-z0-9\-./]{4,48}$/;
export const normalizeCode = (code: string) => code.trim().toUpperCase();

/**
 * Internal EAN-13 codes in the GS1 in-store range (prefix 20–29), so they never collide with
 * real product barcodes: 29… for ingredient packs, 28… for batch/lot labels.
 */
export const INTERNAL_PREFIX = { pack: '29', batch: '28' } as const;

export async function nextInternalCode(kind: keyof typeof INTERNAL_PREFIX, session?: ClientSession) {
  const prefix = INTERNAL_PREFIX[kind];
  const c = await Counter.findOneAndUpdate({ _id: `BARCODE:${prefix}` }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after', session });
  const d12 = prefix + String(c!.seq).padStart(10, '0');
  return d12 + ean13CheckDigit(d12);
}
