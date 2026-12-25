import { describe, expect, it } from 'vitest';
import { compatibleUnits, convert } from '../modules/inventory/units';

describe('unit conversion', () => {
  it('converts recipe units into stock units', () => {
    expect(convert(250, 'g', 'kg')).toBe(0.25);
    expect(convert(30, 'ml', 'l')).toBe(0.03);
    expect(convert(2, 'dozen', 'pcs')).toBe(24);
    expect(convert(1.5, 'kg', 'kg')).toBe(1.5);
  });
  it('rejects conversions across dimensions', () => {
    expect(() => convert(1, 'kg', 'l')).toThrow(/Cannot convert/);
  });
  it('lists compatible units', () => {
    expect(compatibleUnits('kg')).toEqual(['kg', 'g']);
  });
});
