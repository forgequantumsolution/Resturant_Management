import { Divider } from '@astryxdesign/core/Divider';
import { VStack } from '@astryxdesign/core/Stack';
import { TotalRow } from '@/components/common/page';
import { money } from '@/lib/format';
import type { Order } from '@/lib/types';

export function BillSummary({ order }: { order: Pick<Order, 'subtotal' | 'discount' | 'taxes' | 'serviceCharge' | 'deliveryCharge' | 'packagingCharge' | 'roundOff' | 'grandTotal' | 'paidAmount'>; compact?: boolean }) {
  return (
    <VStack gap={1.5}>
      <TotalRow label="Subtotal" value={money(order.subtotal)} />
      {!!order.discount?.amount && <TotalRow tone="accent" label={`Discount${order.discount.coupon ? ` (${order.discount.coupon})` : ''}`} value={`−${money(order.discount.amount)}`} />}
      {order.taxes.map((t) => <TotalRow key={t.name} label={t.name} value={money(t.amount)} />)}
      {!!order.serviceCharge && <TotalRow label="Service charge" value={money(order.serviceCharge)} />}
      {!!order.deliveryCharge && <TotalRow label="Delivery charge" value={money(order.deliveryCharge)} />}
      {!!order.packagingCharge && <TotalRow label="Packaging" value={money(order.packagingCharge)} />}
      {!!order.roundOff && <TotalRow label="Round off" value={money(order.roundOff)} />}
      <Divider />
      <TotalRow strong label="Total" value={money(order.grandTotal)} />
      {order.paidAmount > 0 && <TotalRow label="Paid" value={money(order.paidAmount)} />}
    </VStack>
  );
}
