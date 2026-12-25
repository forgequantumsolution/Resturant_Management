import { round2 } from '../../core/validate';

export interface PricingSettings {
  taxes: { name: string; rate: number }[];
  taxInclusive: boolean;
  serviceChargePercent: number;
  serviceChargeOnTypes: string[];
  deliveryCharge: number;
  packagingCharge: number;
}

export interface PricingLine { unitPrice: number; quantity: number; taxRate: number; cancelled?: boolean }
export interface DiscountInput { type?: 'PERCENT' | 'FLAT'; value?: number; maxDiscount?: number }

/**
 * Pure pricing engine. Discount is applied pre-tax and allocated across lines pro-rata so each
 * line is taxed on its discounted value. An item-level tax rate is split across the branch tax
 * components (e.g. 18% → CGST 9% + SGST 9%).
 */
export function computeTotals(lines: PricingLine[], s: PricingSettings, orderType: string, discount?: DiscountInput) {
  const live = lines.filter((l) => !l.cancelled);
  const gross = live.reduce((a, l) => a + l.unitPrice * l.quantity, 0);
  const branchRate = s.taxes.reduce((a, t) => a + t.rate, 0) || 1;

  // In tax-inclusive mode the menu price already contains tax, so derive the net first.
  const nets = live.map((l) => {
    const g = l.unitPrice * l.quantity;
    return s.taxInclusive ? g / (1 + l.taxRate / 100) : g;
  });
  const subtotal = nets.reduce((a, n) => a + n, 0);

  let discountAmount = 0;
  if (discount?.type && discount.value) {
    discountAmount = discount.type === 'PERCENT' ? (subtotal * discount.value) / 100 : discount.value;
    if (discount.maxDiscount) discountAmount = Math.min(discountAmount, discount.maxDiscount);
    discountAmount = Math.min(discountAmount, subtotal);
  }
  const factor = subtotal ? (subtotal - discountAmount) / subtotal : 0;

  const taxMap = new Map<string, number>(s.taxes.map((t) => [t.name, 0]));
  live.forEach((l, i) => {
    const taxable = nets[i] * factor;
    for (const t of s.taxes) taxMap.set(t.name, (taxMap.get(t.name) ?? 0) + (taxable * l.taxRate * (t.rate / branchRate)) / 100);
  });
  const taxes = [...taxMap.entries()].map(([name, amount]) => ({ name, amount: round2(amount) })).filter((t) => t.amount > 0);
  const taxTotal = round2(taxes.reduce((a, t) => a + t.amount, 0));
  const afterDiscount = subtotal - discountAmount;

  const serviceCharge = s.serviceChargeOnTypes.includes(orderType) ? round2((afterDiscount * s.serviceChargePercent) / 100) : 0;
  const deliveryCharge = orderType === 'DELIVERY' && live.length ? s.deliveryCharge : 0;
  const packagingCharge = orderType !== 'DINE_IN' && live.length ? s.packagingCharge : 0;

  const exact = afterDiscount + taxTotal + serviceCharge + deliveryCharge + packagingCharge;
  const grandTotal = Math.round(exact);
  return {
    gross: round2(gross),
    subtotal: round2(subtotal),
    discountAmount: round2(discountAmount),
    taxes,
    taxTotal,
    serviceCharge,
    deliveryCharge,
    packagingCharge,
    roundOff: round2(grandTotal - exact),
    grandTotal,
  };
}
