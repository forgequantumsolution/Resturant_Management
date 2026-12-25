import { describe, expect, it } from 'vitest';
import { ean13CheckDigit, isValidEan13, normalizeCode, BARCODE_PATTERN } from '../modules/inventory/barcode';

describe('barcodes', () => {
  it('computes EAN-13 check digits', () => {
    expect(ean13CheckDigit('400638133393')).toBe('1'); // 4006381333931
    expect(ean13CheckDigit('890123456789')).toBe('0'); // 8901234567890
    expect(isValidEan13('4006381333931')).toBe(true);
    expect(isValidEan13('4006381333932')).toBe(false);
    expect(isValidEan13('12345')).toBe(false);
  });
  it('builds valid internal codes in the GS1 in-store ranges', () => {
    const code = '29' + '1'.padStart(10, '0');
    expect(isValidEan13(code + ean13CheckDigit(code))).toBe(true);
  });
  it('normalises scanned codes', () => {
    expect(normalizeCode('  basmat95 ')).toBe('BASMAT95');
    expect(BARCODE_PATTERN.test('PKT-01/A')).toBe(true);
    expect(BARCODE_PATTERN.test('a b')).toBe(false);
  });
});
