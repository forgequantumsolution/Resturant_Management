'use client';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { ChefHat, CreditCard, Minus, Plus, Printer, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { TotalRow } from '@/components/common/page';
import { StatusBadge } from '@/components/common/status-badge';
import { errorMessage } from '@/lib/api';
import { useBranch } from '@/lib/auth-store';
import { money } from '@/lib/format';
import { printInvoice } from '@/lib/print';
import type { Order } from '@/lib/types';
import { BillSummary } from './bill-summary';
import type { CartLine } from './customize-dialog';

/** Client-side estimate for unsent lines; the server is authoritative once the order exists. */
function estimate(lines: CartLine[], branchTaxRate: number) {
  const subtotal = lines.reduce((a, l) => a + l.unitPrice * l.quantity, 0);
  const tax = lines.reduce((a, l) => a + (l.unitPrice * l.quantity * (l.item.taxRate ?? branchTaxRate)) / 100, 0);
  return { subtotal, tax, total: Math.round(subtotal + tax) };
}

interface Props {
  lines: CartLine[];
  order: Order | null;
  onQty: (key: string, q: number) => void;
  onRemove: (key: string) => void;
  onNote: (key: string, n: string) => void;
  onCancelItem: (itemId: string) => void;
  onSend: () => void;
  onPay: () => void;
  onClearOrder: () => void;
  sending: boolean;
  canPay: boolean;
  /** Order details (type, table, customer, address) rendered above the lines. */
  details?: React.ReactNode;
}

export function CartPanel({ lines, order, onQty, onRemove, onNote, onCancelItem, onSend, onPay, onClearOrder, sending, canPay, details }: Props) {
  const branch = useBranch();
  const taxRate = (branch?.settings.taxes ?? []).reduce((a, t) => a + t.rate, 0);
  const est = estimate(lines, taxRate);
  const sentItems = order?.items.filter((i) => i.status !== 'PENDING') ?? [];
  const paidUp = !!order && order.paidAmount > 0 && order.paidAmount >= order.grandTotal;
  const [printing, setPrinting] = useState(false);
  const printBill = async () => {
    if (!order?.invoice) return;
    setPrinting(true);
    try { await printInvoice(String(order.invoice)); } catch (e) { toast.error(errorMessage(e)); } finally { setPrinting(false); }
  };
  return (
    <Card padding={0} height="100%">
      <VStack height="100%" gap={0}>
        <HStack paddingInline={4} paddingBlock={3} justify="between" align="center">
          <VStack gap={0.5}>
            <Heading level={2}>{order ? order.number : 'New order'}</Heading>
            <Text type="supporting">{order ? `${order.tableName} · ${order.status.toLowerCase()}` : `${lines.length} item${lines.length === 1 ? '' : 's'} in cart`}</Text>
          </VStack>
          {order && <Button label="Close" variant="ghost" size="sm" icon={<Icon icon={X} />} onClick={onClearOrder} />}
        </HStack>
        <Divider />
        {details}
        <Divider />

        <StackItem size="fill" isScrollable>
          {sentItems.length > 0 && (
            <VStack gap={1} paddingInline={4} paddingBlock={2}>
              <Text type="supporting" size="xsm" weight="semibold">SENT TO KITCHEN</Text>
              {sentItems.map((i) => {
                const cancelled = i.status === 'CANCELLED';
                return (
                  <HStack key={i._id} gap={2} align="center">
                    <Text type="supporting" hasTabularNumbers>{i.quantity}×</Text>
                    <StackItem size="fill"><Text size="sm" maxLines={1} hasStrikethrough={cancelled} color={cancelled ? 'secondary' : undefined}>{i.name}{i.variant?.name ? ` · ${i.variant.name}` : ''}</Text></StackItem>
                    <StatusBadge status={i.status} />
                    <Text size="sm" hasTabularNumbers>{money(i.lineTotal)}</Text>
                    {!cancelled && i.status !== 'SERVED'
                      ? <IconButton label="Cancel item" tooltip="Cancel item" size="sm" variant="ghost" icon={<Icon icon={X} />} onClick={() => onCancelItem(i._id)} />
                      : null}
                  </HStack>
                );
              })}
              <Divider />
            </VStack>
          )}
          {lines.length === 0 && !sentItems.length && (
            <VStack paddingBlock={8}><EmptyState isCompact icon={<Icon icon={ChefHat} size="lg" color="secondary" />} title="Tap items to start an order" /></VStack>
          )}
          <VStack gap={0}>
            {lines.map((l, idx) => (
              <VStack key={l.key} gap={1.5} paddingInline={4} paddingBlock={2}>
                {idx > 0 && <Divider />}
                <HStack gap={2} align="start">
                  <StackItem size="fill">
                    <VStack gap={0.5}>
                      <Text size="sm" weight="medium" maxLines={1}>{l.item.name}</Text>
                      <Text type="supporting" size="xsm">{[l.variant, ...l.addons].filter(Boolean).join(' · ') || money(l.unitPrice)}</Text>
                    </VStack>
                  </StackItem>
                  <HStack gap={1} align="center">
                    <IconButton label={l.quantity > 1 ? 'Decrease quantity' : 'Remove item'} size="sm" icon={<Icon icon={l.quantity > 1 ? Minus : Trash2} color={l.quantity > 1 ? undefined : 'error'} />} onClick={() => (l.quantity > 1 ? onQty(l.key, l.quantity - 1) : onRemove(l.key))} />
                    <Text weight="semibold" hasTabularNumbers>{l.quantity}</Text>
                    <IconButton label="Increase quantity" size="sm" icon={<Icon icon={Plus} />} onClick={() => onQty(l.key, l.quantity + 1)} />
                  </HStack>
                  <Text size="sm" hasTabularNumbers>{money(l.unitPrice * l.quantity)}</Text>
                </HStack>
                <TextInput label="Note for kitchen" isLabelHidden size="sm" value={l.notes ?? ''} onChange={(v) => onNote(l.key, v)} placeholder="Note for kitchen" />
              </VStack>
            ))}
          </VStack>
        </StackItem>

        <Divider />
        <VStack gap={3} padding={4}>
          {order && !lines.length ? <BillSummary order={order} /> : (
            <VStack gap={1}>
              {order && <TotalRow label="Current bill" value={money(order.grandTotal)} />}
              <TotalRow label="New items" value={money(est.subtotal)} />
              <TotalRow label="Tax (est.)" value={money(est.tax)} />
              <Divider />
              <TotalRow strong label="Estimated total" value={money((order?.grandTotal ?? 0) + est.total)} />
            </VStack>
          )}
          <Grid columns={2} gap={2}>
            <Button label="Send KOT" size="lg" width="100%" icon={<Icon icon={ChefHat} />} isDisabled={!lines.length} isLoading={sending} onClick={onSend} />
            {paidUp && !lines.length
              ? <Button label="Print bill" variant="primary" size="lg" width="100%" icon={<Icon icon={Printer} />} isLoading={printing} onClick={printBill} />
              : <Button label={order?.paidAmount ? 'Collect balance' : 'Pay'} variant="primary" size="lg" width="100%" icon={<Icon icon={CreditCard} />} isDisabled={(!order && !lines.length) || !canPay} onClick={onPay} />}
          </Grid>
        </VStack>
      </VStack>
    </Card>
  );
}
