import { describe, expect, it } from 'vitest';
import { computeTotals, type PricingSettings } from '../modules/billing/pricing';

const gst: PricingSettings = { taxes: [{ name: 'CGST', rate: 2.5 }, { name: 'SGST', rate: 2.5 }], taxInclusive: false, serviceChargePercent: 5, serviceChargeOnTypes: ['DINE_IN'], deliveryCharge: 40, packagingCharge: 20 };
const lines = [{ unitPrice: 349, quantity: 2, taxRate: 5 }, { unitPrice: 70, quantity: 1, taxRate: 5 }];

describe('computeTotals', () => {
  it('splits GST into CGST/SGST and adds dine-in service charge', () => {
    const t = computeTotals(lines, gst, 'DINE_IN');
    expect(t.subtotal).toBe(768);
    expect(t.taxes).toEqual([{ name: 'CGST', amount: 19.2 }, { name: 'SGST', amount: 19.2 }]);
    expect(t.serviceCharge).toBe(38.4);
    expect(t.grandTotal).toBe(845);
    expect(t.roundOff).toBeCloseTo(845 - (768 + 38.4 + 38.4), 2);
  });

  it('applies a percent discount before tax and caps it', () => {
    const t = computeTotals(lines, gst, 'TAKEAWAY', { type: 'PERCENT', value: 50, maxDiscount: 100 });
    expect(t.discountAmount).toBe(100);
    expect(t.taxTotal).toBeCloseTo((768 - 100) * 0.05, 1);
    expect(t.serviceCharge).toBe(0);
    expect(t.packagingCharge).toBe(20);
  });

  it('never discounts below zero', () => {
    const t = computeTotals(lines, gst, 'DINE_IN', { type: 'FLAT', value: 5000 });
    expect(t.discountAmount).toBe(768);
    expect(t.taxTotal).toBe(0);
    expect(t.grandTotal).toBe(0);
  });

  it('adds delivery and packaging charges to delivery orders', () => {
    const t = computeTotals(lines, gst, 'DELIVERY');
    expect(t.deliveryCharge).toBe(40);
    expect(t.packagingCharge).toBe(20);
  });

  it('extracts tax from tax-inclusive prices', () => {
    const t = computeTotals([{ unitPrice: 105, quantity: 1, taxRate: 5 }], { ...gst, taxInclusive: true, serviceChargePercent: 0 }, 'DINE_IN');
    expect(t.subtotal).toBe(100);
    expect(t.taxTotal).toBe(5);
    expect(t.grandTotal).toBe(105);
  });

  it('ignores cancelled lines', () => {
    const t = computeTotals([...lines, { unitPrice: 999, quantity: 3, taxRate: 5, cancelled: true }], gst, 'DINE_IN');
    expect(t.subtotal).toBe(768);
  });
});
