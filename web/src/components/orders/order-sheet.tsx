'use client';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Divider } from '@astryxdesign/core/Divider';
import { Drawer, DrawerHeader } from '@astryxdesign/core/Drawer';
import { Grid } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { ArrowLeftRight, Ban, ChefHat, CheckCircle2, CreditCard, FileText, GitMerge, Receipt, RotateCcw, Scissors, SquarePlus, Utensils, X } from 'lucide-react';
import { useState } from 'react';
import { confirm } from '@/components/common/confirm';
import { ErrorState, KeyValue } from '@/components/common/page';
import { StatusBadge } from '@/components/common/status-badge';
import { BillSummary } from '@/components/pos/bill-summary';
import { PaymentDialog } from '@/components/pos/payment-dialog';
import { ReceiptDialog } from '@/components/pos/receipt-dialog';
import { useApi } from '@/hooks/use-list';
import { useMutate } from '@/hooks/use-mutate';
import { api, download } from '@/lib/api';
import { useCan } from '@/lib/auth-store';
import { dateTime, money, time } from '@/lib/format';
import type { Kot, Order, Table } from '@/lib/types';
import { newKey, titleCase } from '@/lib/utils';

type Detail = Order & {
  kots: Kot[];
  invoice?: { _id: string; number: string; grandTotal: number; paidAmount: number; status: string } | null;
  payments: { _id: string; method: string; amount: number; kind: string; reference?: string; createdAt: string; user?: { name: string }; reason?: string }[];
  statusHistory: { status: string; at: string; by?: { name: string } }[];
};
const INVALIDATE = ['/orders', '/tables', '/kitchen', '/billing', '/reports'];
type Mode = null | 'pay' | 'receipt' | 'transfer' | 'merge' | 'split' | 'refund';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <VStack gap={2}><Heading level={3}>{title}</Heading>{children}</VStack>;
}

export function OrderSheet({ orderId, onClose, onOpenOrder }: { orderId: string | null; onClose: () => void; onOpenOrder?: (id: string) => void }) {
  const q = useApi<Detail>(['/orders', orderId], `/orders/${orderId}`, undefined, { enabled: !!orderId });
  const [mode, setMode] = useState<Mode>(null);
  const can = { edit: useCan('orders', 'edit'), approve: useCan('orders', 'approve'), pay: useCan('pos', 'create'), pos: useCan('pos', 'edit'), tables: useCan('tables', 'edit') };
  const o = q.data;
  const post = useMutate((v: { path: string; body?: unknown; ok?: string }) => api.post(v.path, v.body ?? {}), { invalidate: INVALIDATE });
  const run = (path: string, body?: unknown) => post.mutate({ path: `/orders/${orderId}${path}`, body });

  const open = o && !['COMPLETED', 'CANCELLED'].includes(o.status);
  const due = o ? Math.max(0, +(o.grandTotal - o.paidAmount).toFixed(2)) : 0;
  const pending = o?.items.filter((i) => i.status === 'PENDING').length ?? 0;
  const cancelItem = async (itemId: string, name: string) => {
    const reason = await confirm({ title: `Cancel ${name}?`, description: 'Stock already used for this item follows the branch reversal rule.', danger: true, confirmLabel: 'Cancel item', reason: 'Reason' });
    if (reason !== false) run(`/items/${itemId}/cancel`, { reason });
  };
  const cancelOrder = async () => {
    const reason = await confirm({ title: `Cancel order ${o!.number}?`, description: o!.paidAmount > 0 ? 'Refund the payments first.' : 'This voids the bill and frees the table.', danger: true, confirmLabel: 'Cancel order', reason: 'Reason' });
    if (reason !== false) run('/cancel', { reason });
  };
  const close = (v: boolean) => { if (!v) onClose(); };

  return (
    <Drawer isOpen={!!orderId} onOpenChange={close} label={o ? `Order ${o.number}` : 'Order'} width={640}>
      <Layout
        header={<DrawerHeader title={o ? `Order ${o.number}` : 'Order'} subtitle={o ? `${titleCase(o.type)} · ${dateTime(o.createdAt)}` : undefined} onOpenChange={close} hasDivider />}
        content={
          <LayoutContent>
            {q.isLoading && <VStack gap={3}><Skeleton height={80} /><Skeleton height={192} index={1} /><Skeleton height={128} index={2} /></VStack>}
            {!!q.error && <ErrorState error={q.error} onRetry={q.refetch} />}
            {o && (
              <VStack gap={5}>
                <HStack gap={3} align="center" wrap="wrap">
                  <StatusBadge status={o.status} /><StatusBadge status={o.paymentStatus} />
                  {o.priority !== 'NORMAL' && <Badge variant="error" label={o.priority} />}
                  {o.invoice && <Text type="supporting">Invoice {o.invoice.number}</Text>}
                </HStack>
                <KeyValue cols={3} items={[
                  ['Table', o.tableName ?? '—'], ['Guests', o.guests ?? '—'], ['Staff', o.waiter?.name ?? '—'],
                  ['Customer', o.customerName ?? 'Walk-in'], ['Phone', o.customerPhone ?? '—'],
                  ['Due', <Text key="d" weight={due > 0 ? 'semibold' : undefined} color={due > 0 ? 'accent' : undefined} hasTabularNumbers>{money(due)}</Text>],
                ]} />
                {o.delivery?.address && (
                  <Card variant="muted" padding={3}>
                    <VStack gap={1}>
                      <HStack gap={2} align="center"><Text weight="medium">Delivery</Text><StatusBadge status={o.delivery.status} /></HStack>
                      <Text type="supporting">{o.delivery.address}</Text>
                      {o.delivery.partnerName && <Text type="supporting" size="sm">Rider: {o.delivery.partnerName}{o.delivery.eta && ` · ETA ${time(o.delivery.eta)}`}</Text>}
                    </VStack>
                  </Card>
                )}

                <Section title="Items">
                  <Card padding={0}>
                    <List hasDividers density="compact">
                      {o.items.map((i) => (
                        <ListItem
                          key={i._id}
                          align="start"
                          startContent={<Text weight="semibold" hasTabularNumbers>{i.quantity}×</Text>}
                          label={<Text weight={i.status === 'CANCELLED' ? undefined : 'medium'} color={i.status === 'CANCELLED' ? 'secondary' : undefined} hasStrikethrough={i.status === 'CANCELLED'}>{i.name}{i.variant?.name ? ` · ${i.variant.name}` : ''}</Text>}
                          description={(i.addons.length > 0 || i.notes || i.cancelledReason) ? [i.addons.map((a) => `+ ${a.name}`).join(', '), i.notes, i.cancelledReason && `Cancelled: ${i.cancelledReason}`].filter(Boolean).join(' · ') : undefined}
                          endContent={
                            <HStack gap={3} align="center">
                              <StatusBadge status={i.status} />
                              <Text hasTabularNumbers>{money(i.lineTotal)}</Text>
                              {open && can.edit && i.status !== 'CANCELLED' && i.status !== 'SERVED' && <IconButton label={`Cancel ${i.name}`} size="sm" variant="ghost" icon={<Icon icon={X} />} onClick={() => cancelItem(i._id, i.name)} />}
                            </HStack>
                          }
                        />
                      ))}
                    </List>
                  </Card>
                  <Card padding={3}><BillSummary order={o} /></Card>
                </Section>

                {o.kots.length > 0 && (
                  <Section title="Kitchen tickets">
                    <Grid columns={{ minWidth: 220, max: 2 }} gap={2}>
                      {o.kots.map((k) => (
                        <Card key={k._id} padding={3}>
                          <VStack gap={1}>
                            <HStack justify="between" align="center">
                              <HStack gap={1} align="center"><Icon icon={ChefHat} size="sm" /><Text weight="medium" size="sm">{k.number}</Text></HStack>
                              <StatusBadge status={k.status} />
                            </HStack>
                            <Text type="supporting" size="sm">{k.items.map((x) => `${x.quantity}× ${x.name}`).join(', ')}</Text>
                            <Text type="supporting" size="sm">{time(k.createdAt)}{k.readyAt && ` → ready ${time(k.readyAt)}`}{k.chefName && ` · ${k.chefName}`}</Text>
                          </VStack>
                        </Card>
                      ))}
                    </Grid>
                  </Section>
                )}

                {o.payments.length > 0 && (
                  <Section title="Payments">
                    <Card padding={0}>
                      <List hasDividers density="compact">
                        {o.payments.map((p) => (
                          <ListItem
                            key={p._id}
                            startContent={<Icon icon={p.kind === 'REFUND' ? RotateCcw : CreditCard} color={p.kind === 'REFUND' ? 'error' : 'success'} size="sm" />}
                            label={`${titleCase(p.method)}${p.reference ? ` · ${p.reference}` : ''}`}
                            description={`${dateTime(p.createdAt)}${p.user ? ` · ${p.user.name}` : ''}${p.reason ? ` · ${p.reason}` : ''}`}
                            endContent={<Text hasTabularNumbers color={p.kind === 'REFUND' ? 'accent' : undefined}>{p.kind === 'REFUND' ? '−' : ''}{money(p.amount)}</Text>}
                          />
                        ))}
                      </List>
                    </Card>
                  </Section>
                )}

                <Section title="Timeline">
                  <List density="compact">
                    {o.statusHistory.map((h, idx) => (
                      <ListItem
                        key={idx}
                        startContent={<StatusDot variant={idx === o.statusHistory.length - 1 ? 'accent' : 'neutral'} label={titleCase(h.status)} />}
                        label={titleCase(h.status)}
                        description={`${dateTime(h.at)}${h.by ? ` · ${h.by.name}` : ''}`}
                      />
                    ))}
                  </List>
                </Section>
              </VStack>
            )}
          </LayoutContent>
        }
        footer={o && (
          <LayoutFooter hasDivider>
            <HStack gap={2} wrap="wrap">
              {open && can.edit && <Button label="Add items" size="sm" href={`/pos?order=${o._id}`} icon={<Icon icon={SquarePlus} />} />}
              {open && can.edit && pending > 0 && <Button label={`Send ${pending} to kitchen`} size="sm" isLoading={post.isPending} icon={<Icon icon={ChefHat} />} onClick={() => run('/send-to-kitchen')} />}
              {open && can.edit && o.items.some((i) => i.status === 'READY') && <Button label="Mark served" size="sm" icon={<Icon icon={Utensils} />} onClick={() => run('/serve')} />}
              {open && can.pay && due > 0 && <Button label={`Settle ${money(due)}`} size="sm" variant="primary" icon={<Icon icon={CreditCard} />} onClick={() => setMode('pay')} />}
              {open && can.edit && due === 0 && o.paidAmount > 0 && <Button label="Complete" size="sm" variant="primary" icon={<Icon icon={CheckCircle2} />} onClick={() => run('/complete')} />}
              {o.invoice && <Button label="Receipt" size="sm" icon={<Icon icon={Receipt} />} onClick={() => setMode('receipt')} />}
              {o.invoice && <Button label="PDF" size="sm" icon={<Icon icon={FileText} />} onClick={() => download(`/billing/invoices/${o.invoice!._id}/pdf`, undefined, true)} />}
              {open && o.type === 'DINE_IN' && can.tables && <Button label={o.table ? 'Transfer' : 'Assign table'} size="sm" variant="ghost" icon={<Icon icon={ArrowLeftRight} />} onClick={() => setMode('transfer')} />}
              {open && o.type === 'DINE_IN' && can.pos && <Button label="Merge" size="sm" variant="ghost" icon={<Icon icon={GitMerge} />} onClick={() => setMode('merge')} />}
              {open && can.pos && o.paidAmount === 0 && o.items.filter((i) => i.status !== 'CANCELLED').length > 1 && <Button label="Split" size="sm" variant="ghost" icon={<Icon icon={Scissors} />} onClick={() => setMode('split')} />}
              {o.invoice && o.paidAmount > 0 && can.approve && <Button label="Refund" size="sm" variant="ghost" icon={<Icon icon={RotateCcw} />} onClick={() => setMode('refund')} />}
              {o.status !== 'CANCELLED' && can.approve && <Button label="Cancel order" size="sm" variant="destructive" icon={<Icon icon={Ban} />} onClick={cancelOrder} />}
            </HStack>
          </LayoutFooter>
        )}
      />
      {o && (
        <>
          <PaymentDialog order={mode === 'pay' ? o : null} open={mode === 'pay'} onOpenChange={(v) => !v && setMode(null)} onPaid={(_o, _inv, printed) => { setMode(printed ? null : 'receipt'); q.refetch(); }} />
          <ReceiptDialog invoiceId={mode === 'receipt' ? (o.invoice?._id ?? null) : null} open={mode === 'receipt' && !!o.invoice} onOpenChange={(v) => !v && setMode(null)} />
          {mode === 'transfer' && <TransferDialog order={o} onClose={() => setMode(null)} />}
          {mode === 'merge' && <MergeDialog order={o} onClose={() => setMode(null)} />}
          {mode === 'split' && <SplitDialog order={o} onClose={() => setMode(null)} onSplit={onOpenOrder} />}
          {mode === 'refund' && o.invoice && <RefundDialog order={o} invoiceId={o.invoice._id} onClose={() => setMode(null)} />}
        </>
      )}
    </Drawer>
  );
}

/** Small dialog frame shared by the order actions. */
function ActionDialog({ title, subtitle, onClose, children, actions }: { title: string; subtitle?: string; onClose: () => void; children: React.ReactNode; actions: React.ReactNode }) {
  return (
    <Dialog isOpen onOpenChange={(v) => !v && onClose()} width={440} purpose="form">
      <VStack gap={4}>
        <DialogHeader title={title} subtitle={subtitle} onOpenChange={(v) => !v && onClose()} />
        {children}
        <HStack gap={2} justify="end"><Button label="Cancel" variant="ghost" onClick={onClose} />{actions}</HStack>
      </VStack>
    </Dialog>
  );
}

function TransferDialog({ order, onClose }: { order: Order; onClose: () => void }) {
  const tables = useApi<Table[]>(['/tables/floor'], '/tables/floor');
  const [table, setTable] = useState('');
  const free = (tables.data ?? []).filter((t) => !t.currentOrder && ['AVAILABLE', 'RESERVED'].includes(t.status));
  const m = useMutate(() => api.post(`/orders/${order._id}/transfer`, { table }), { invalidate: INVALIDATE, success: order.table ? 'Order moved' : 'Table assigned', onSuccess: onClose });
  return (
    <ActionDialog
      title={order.table ? 'Transfer table' : 'Assign table'}
      subtitle={order.table ? `Move ${order.number} from ${order.tableName}` : `Seat counter order ${order.number} at a table`}
      onClose={onClose}
      actions={<Button label={order.table ? 'Transfer' : 'Assign'} variant="primary" isDisabled={!table} isLoading={m.isPending} onClick={() => m.mutate(undefined)} />}
    >
      <Selector label="New table" placeholder="Select a free table" width="100%" value={table || undefined} onChange={(v) => setTable(v ?? '')} options={free.map((t) => ({ value: t._id, label: `${t.name} · ${t.area} · ${t.capacity} seats` }))} emptyText="No free tables" />
    </ActionDialog>
  );
}

function CheckRow({ label, value, checked, onChange }: { label: string; value: string; checked: boolean; onChange: (c: boolean) => void }) {
  return (
    <HStack gap={3} align="center" justify="between">
      <StackItem size="fill"><CheckboxInput label={label} value={checked} onChange={onChange} /></StackItem>
      <Text hasTabularNumbers>{value}</Text>
    </HStack>
  );
}

function MergeDialog({ order, onClose }: { order: Order; onClose: () => void }) {
  const others = useApi<Order[]>(['/orders', 'merge'], '/orders', { status: 'OPEN', type: 'DINE_IN', limit: 100 });
  const [ids, setIds] = useState<string[]>([]);
  const list = (others.data ?? []).filter((x) => x._id !== order._id && x.paidAmount === 0);
  const m = useMutate(() => api.post(`/orders/${order._id}/merge`, { orders: ids }), { invalidate: INVALIDATE, success: 'Bills merged', onSuccess: onClose });
  return (
    <ActionDialog
      title="Merge bills"
      subtitle={`Selected orders are moved into ${order.number}; their tables are freed.`}
      onClose={onClose}
      actions={<Button label={`Merge ${ids.length || ''}`.trim()} variant="primary" isDisabled={!ids.length} isLoading={m.isPending} onClick={() => m.mutate(undefined)} />}
    >
      <VStack gap={2}>
        {!list.length && <Text type="supporting">No other unpaid dine-in orders.</Text>}
        {list.map((x) => <CheckRow key={x._id} label={`${x.tableName} · ${x.number}`} value={money(x.grandTotal)} checked={ids.includes(x._id)} onChange={(c) => setIds(c ? [...ids, x._id] : ids.filter((i) => i !== x._id))} />)}
      </VStack>
    </ActionDialog>
  );
}

function SplitDialog({ order, onClose, onSplit }: { order: Order; onClose: () => void; onSplit?: (id: string) => void }) {
  const [ids, setIds] = useState<string[]>([]);
  const items = order.items.filter((i) => i.status !== 'CANCELLED');
  const total = items.filter((i) => ids.includes(i._id)).reduce((a, i) => a + i.lineTotal, 0);
  const m = useMutate(() => api.post<{ original: Order; split: Order }>(`/orders/${order._id}/split`, { items: ids }), {
    invalidate: INVALIDATE, success: 'Bill split into a new order', onSuccess: (r) => { onClose(); const id = (r as { data?: { split?: Order } })?.data?.split?._id; if (id) onSplit?.(id); },
  });
  return (
    <ActionDialog
      title="Split bill"
      subtitle="Selected items move to a separate bill for the same table."
      onClose={onClose}
      actions={<Button label="Split" variant="primary" isDisabled={!ids.length || ids.length === items.length} isLoading={m.isPending} onClick={() => m.mutate(undefined)} />}
    >
      <VStack gap={2}>
        {items.map((i) => <CheckRow key={i._id} label={`${i.quantity}× ${i.name}`} value={money(i.lineTotal)} checked={ids.includes(i._id)} onChange={(c) => setIds(c ? [...ids, i._id] : ids.filter((x) => x !== i._id))} />)}
        <Divider />
        <HStack justify="end" gap={2}><Text type="supporting">New bill subtotal:</Text><Text weight="semibold" hasTabularNumbers>{money(total)}</Text></HStack>
      </VStack>
    </ActionDialog>
  );
}

function RefundDialog({ order, invoiceId, onClose }: { order: Order; invoiceId: string; onClose: () => void }) {
  const [amount, setAmount] = useState<number>(order.paidAmount);
  const [method, setMethod] = useState('CASH');
  const [reason, setReason] = useState('');
  const [key] = useState(newKey);
  const m = useMutate(() => api.post(`/billing/invoices/${invoiceId}/refund`, { amount: Number(amount), method, reason, idempotencyKey: key }), { invalidate: INVALIDATE, success: 'Refund recorded', onSuccess: onClose });
  const valid = Number(amount) > 0 && Number(amount) <= order.paidAmount && reason.trim().length >= 3;
  return (
    <ActionDialog
      title="Refund"
      subtitle={`Paid so far: ${money(order.paidAmount)}`}
      onClose={onClose}
      actions={<Button label={`Refund ${money(Number(amount) || 0)}`} variant="destructive" isDisabled={!valid} isLoading={m.isPending} onClick={() => m.mutate(undefined)} />}
    >
      <VStack gap={4}>
        <NumberInput label="Amount" isRequired value={amount} onChange={setAmount} min={0} max={order.paidAmount} step={0.01} width="100%" />
        <Selector label="Refund via" width="100%" value={method} onChange={(v) => setMethod(v ?? 'CASH')} options={['CASH', 'UPI', 'CARD', 'ONLINE', 'WALLET'].map((x) => ({ value: x, label: titleCase(x) }))} />
        <TextInput label="Reason" isRequired value={reason} onChange={setReason} placeholder="Wrong item, guest complaint…" width="100%" />
      </VStack>
    </ActionDialog>
  );
}
