'use client';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { ClickableCard } from '@astryxdesign/core/ClickableCard';
import { Collapsible } from '@astryxdesign/core/Collapsible';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Kbd } from '@astryxdesign/core/Kbd';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Switch } from '@astryxdesign/core/Switch';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { ToggleButton, ToggleButtonGroup } from '@astryxdesign/core/ToggleButton';
import { Banknote, CheckCircle2, CreditCard, Globe, Plus, Printer, Smartphone, Split, Star, Tag, Trash2, Wallet } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { TotalRow } from '@/components/common/page';
import { useMutate } from '@/hooks/use-mutate';
import { api, errorMessage } from '@/lib/api';
import { useCan } from '@/lib/auth-store';
import { money } from '@/lib/format';
import { autoPrintPref, printInvoice } from '@/lib/print';
import type { Order } from '@/lib/types';
import { newKey } from '@/lib/utils';

const METHODS = [
  { key: 'CASH', label: 'Cash', icon: Banknote }, { key: 'UPI', label: 'UPI', icon: Smartphone }, { key: 'CARD', label: 'Card', icon: CreditCard },
  { key: 'ONLINE', label: 'Online', icon: Globe }, { key: 'WALLET', label: 'Wallet', icon: Wallet }, { key: 'LOYALTY', label: 'Points', icon: Star },
] as const;
/** One-tap methods shown as large buttons; shortcut keys 1–3. */
const QUICK = METHODS.slice(0, 3);

interface Line { key: string; method: string; amount: string; tendered: string; reference: string }
const line = (method = 'CASH', amount = ''): Line => ({ key: newKey(), method, amount, tendered: '', reference: '' });
/** Keeps typed amounts numeric: digits and one decimal point. */
const numeric = (v: string) => v.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1');

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Cash notes a guest is likely to hand over for this amount. */
function cashNotes(due: number) {
  const opts = [due, Math.ceil(due / 50) * 50, Math.ceil(due / 100) * 100, Math.ceil(due / 500) * 500, Math.ceil(due / 2000) * 2000];
  return [...new Set(opts.map((v) => Math.round(v)))].filter((v) => v >= due).slice(0, 5);
}

/**
 * Settles an order. Built for rush hour: one tap on Cash / UPI / Card settles the full amount and,
 * with "Print bill" on, sends the receipt straight to the printer. Split / partial payments and
 * discounts are tucked behind toggles. Every payment line carries an idempotency key.
 */
export function PaymentDialog({ order, open, onOpenChange, onPaid }: { order: Order | null; open: boolean; onOpenChange: (o: boolean) => void; onPaid?: (order: Order, invoiceId: string, printed: boolean) => void }) {
  const [current, setCurrent] = useState<Order | null>(order);
  const [split, setSplit] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [tendered, setTendered] = useState('');
  const [showDisc, setShowDisc] = useState(false);
  const [coupon, setCoupon] = useState('');
  const [disc, setDisc] = useState<{ type: 'PERCENT' | 'FLAT'; value: string; reason: string }>({ type: 'PERCENT', value: '', reason: '' });
  const [autoPrint, setAutoPrint] = useState(true);
  const [keys] = useState(() => ({ CASH: newKey(), UPI: newKey(), CARD: newKey() } as Record<string, string>));
  const canDiscount = useCan('pos', 'edit');

  const due = current ? r2(current.grandTotal - current.paidAmount) : 0;
  const reset = (o: Order) => { setCurrent(o); setLines([line('CASH', String(r2(o.grandTotal - o.paidAmount)))]); setTendered(''); for (const k of Object.keys(keys)) keys[k] = newKey(); };
  useEffect(() => { if (open && order) { reset(order); setSplit(false); setShowDisc(false); setCoupon(''); setAutoPrint(autoPrintPref.get()); } }, [open, order]); // eslint-disable-line react-hooks/exhaustive-deps

  const allocated = useMemo(() => lines.reduce((a, l) => a + (Number(l.amount) || 0), 0), [lines]);
  const remaining = r2(due - allocated);
  const change = Number(tendered) > due ? r2(Number(tendered) - due) : 0;

  const applyDiscount = useMutate((body: object) => api.post<Order>(`/orders/${current!._id}/discount`, body), {
    onSuccess: (r) => { reset(r.data); toast.success(r.data.discount?.amount ? `Discount ${money(r.data.discount.amount)} applied` : 'Discount removed'); },
    invalidate: ['/orders'],
  });

  type Pay = { method: string; amount: number; tendered?: number; reference?: string; idempotencyKey: string };
  const pay = useMutate(
    (payments: Pay[]) => api.post<{ order: Order; invoice: { _id: string; number: string } }>(`/billing/orders/${current!._id}/pay`, { payments }),
    {
      invalidate: ['/orders', '/tables', '/reports/dashboard', '/kitchen'],
      silent: true,
      onSuccess: (r) => {
        const o = r.data.order;
        if (o.paymentStatus !== 'PAID') { toast.success(`Payment recorded · ${money(r2(o.grandTotal - o.paidAmount))} still due`); reset(o); setSplit(false); return; }
        const printed = autoPrint;
        toast.success(`Paid · ${r.data.invoice.number}`, { description: printed ? 'Printing the bill…' : undefined });
        if (printed) printInvoice(r.data.invoice._id).catch((e) => toast.error(`Print failed: ${errorMessage(e)}`));
        onOpenChange(false);
        onPaid?.(o, r.data.invoice._id, printed);
      },
    },
  );
  const run = (payments: Pay[]) => pay.mutate(payments, { onError: (e) => toast.error(errorMessage(e)) });

  const quickPay = (method: string) => {
    if (due <= 0 || pay.isPending) return;
    run([{ method, amount: due, tendered: method === 'CASH' && Number(tendered) > due ? Number(tendered) : undefined, idempotencyKey: keys[method] }]);
  };
  const splitPay = () => run(lines.filter((l) => Number(l.amount) > 0).map((l) => ({
    method: l.method, amount: Number(l.amount), tendered: l.method === 'CASH' && l.tendered ? Number(l.tendered) : undefined, reference: l.reference || undefined, idempotencyKey: l.key,
  })));

  // Keys 1/2/3 pay the full amount by cash/UPI/card when not typing in a field.
  useEffect(() => {
    if (!open || split) return;
    const h = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || e.metaKey || e.ctrlKey || e.altKey) return;
      const m = QUICK[Number(e.key) - 1];
      if (m) { e.preventDefault(); quickPay(m.key); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  const set = (k: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === k ? { ...l, ...patch } : l)));
  const togglePrint = (v: boolean) => { setAutoPrint(v); autoPrintPref.set(v); };
  if (!current) return null;
  const live = current.items.filter((i) => i.status !== 'CANCELLED');
  const cash = Number(tendered);

  return (
    <Dialog isOpen={open} onOpenChange={onOpenChange} width={980} maxHeight="92dvh" purpose="form">
      <VStack gap={4}>
        <DialogHeader title={`Settle ${current.number}`} subtitle={`${current.tableName ?? ''} · ${live.reduce((a, i) => a + i.quantity, 0)} items`} onOpenChange={onOpenChange} />
        <Grid columns={{ minWidth: 340, max: 2 }} gap={5} align="start">
          {/* Bill */}
          <Card variant="muted" padding={4}>
            <VStack gap={3}>
              <VStack gap={1.5} isScrollable height={live.length > 7 ? 208 : undefined}>
                {live.map((i) => (
                  <HStack key={i._id} gap={2}>
                    <Text type="supporting" hasTabularNumbers>{i.quantity}×</Text>
                    <StackItem size="fill"><Text size="sm" maxLines={1}>{i.name}{i.variant?.name ? ` · ${i.variant.name}` : ''}</Text></StackItem>
                    <Text size="sm" hasTabularNumbers>{money(i.lineTotal)}</Text>
                  </HStack>
                ))}
              </VStack>
              <Divider />
              <VStack gap={1}>
                <TotalRow label="Subtotal" value={money(current.subtotal)} />
                {!!current.discount?.amount && <TotalRow tone="accent" label={`Discount${current.discount.coupon ? ` (${current.discount.coupon})` : ''}`} value={`−${money(current.discount.amount)}`} />}
                {current.taxes.map((t) => <TotalRow key={t.name} label={t.name} value={money(t.amount)} />)}
                {!!current.serviceCharge && <TotalRow label="Service charge" value={money(current.serviceCharge)} />}
                {!!current.deliveryCharge && <TotalRow label="Delivery" value={money(current.deliveryCharge)} />}
                {!!current.packagingCharge && <TotalRow label="Packaging" value={money(current.packagingCharge)} />}
                {!!current.roundOff && <TotalRow label="Round off" value={money(current.roundOff)} />}
                <Divider />
                <TotalRow strong label="Total" value={money(current.grandTotal)} />
                {current.paidAmount > 0 && <TotalRow tone="accent" label="Paid so far" value={money(current.paidAmount)} />}
              </VStack>

              {canDiscount && current.paymentStatus === 'UNPAID' && (
                <Card padding={3}>
                  <Collapsible isOpen={showDisc} onOpenChange={setShowDisc} trigger={<HStack gap={2} align="center"><Icon icon={Tag} size="sm" color="secondary" /><Text weight="medium">Discount or coupon</Text></HStack>}>
                    <VStack gap={2} paddingBlockStart={2}>
                      <HStack gap={2} align="end">
                        <StackItem size="fill"><TextInput label="Coupon code" isLabelHidden placeholder="Coupon code" value={coupon} onChange={(v) => setCoupon(v.toUpperCase())} /></StackItem>
                        <Button label="Apply" isDisabled={!coupon} isLoading={applyDiscount.isPending} onClick={() => applyDiscount.mutate({ coupon })} />
                      </HStack>
                      <HStack gap={2} align="center" wrap="wrap">
                        <SegmentedControl label="Discount type" size="sm" value={disc.type} onChange={(t) => setDisc({ ...disc, type: t as 'PERCENT' | 'FLAT' })}>
                          <SegmentedControlItem value="PERCENT" label="%" />
                          <SegmentedControlItem value="FLAT" label="₹" />
                        </SegmentedControl>
                        <TextInput label="Discount value" isLabelHidden placeholder="Value" inputMode="decimal" width={88} value={disc.value} onChange={(v) => setDisc({ ...disc, value: numeric(v) })} />
                        <StackItem size="fill"><TextInput label="Discount reason" isLabelHidden placeholder="Reason" value={disc.reason} onChange={(v) => setDisc({ ...disc, reason: v })} /></StackItem>
                        <Button label="Set" isDisabled={!disc.value} onClick={() => applyDiscount.mutate({ type: disc.type, value: Number(disc.value), reason: disc.reason })} />
                      </HStack>
                      {!!current.discount?.amount && <HStack><Button label="Remove discount" variant="ghost" size="sm" onClick={() => applyDiscount.mutate({})} /></HStack>}
                    </VStack>
                  </Collapsible>
                </Card>
              )}
            </VStack>
          </Card>

          {/* Payment */}
          <VStack gap={4}>
            {due <= 0 ? (
              <PaidState order={current} onClose={() => onOpenChange(false)} />
            ) : (
              <>
                <Card variant="orange" padding={4}>
                  <VStack gap={0.5}>
                    <Text type="supporting" weight="semibold" size="xsm">{current.paidAmount > 0 ? 'BALANCE TO COLLECT' : 'AMOUNT TO COLLECT'}</Text>
                    <Text type="display-2" weight="bold" hasTabularNumbers>{money(due)}</Text>
                  </VStack>
                </Card>

                {!split ? (
                  <>
                    <Grid columns={3} gap={2}>
                      {QUICK.map((m, i) => (
                        <ClickableCard key={m.key} label={`Pay ${money(due)} by ${m.label}`} padding={3} elevation="low" isDisabled={pay.isPending} onClick={() => quickPay(m.key)}>
                          <VStack gap={1.5} align="center">
                            <HStack justify="end" width="100%"><Kbd keys={String(i + 1)} /></HStack>
                            <Icon icon={m.icon} size="lg" color="accent" />
                            <Text size="lg" weight="semibold">{m.label}</Text>
                            <Text type="supporting" size="xsm" hasTabularNumbers>Pay {money(due)}</Text>
                          </VStack>
                        </ClickableCard>
                      ))}
                    </Grid>

                    <Card padding={3}>
                      <VStack gap={2}>
                        <Text type="supporting" weight="medium">Cash received (optional): tap a note to see the change</Text>
                        <HStack gap={2} wrap="wrap" align="center">
                          <ToggleButtonGroup label="Cash received" value={cashNotes(due).includes(cash) ? String(cash) : null} onChange={(v) => setTendered(typeof v === 'string' ? v : '')}>
                            {cashNotes(due).map((v) => <ToggleButton key={v} value={String(v)} label={money(v)} />)}
                          </ToggleButtonGroup>
                          <TextInput label="Other amount" isLabelHidden inputMode="decimal" width={112} value={tendered} onChange={(v) => setTendered(numeric(v))} placeholder="Other" />
                        </HStack>
                        {cash > 0 && (
                          <Card variant={cash >= due ? 'green' : 'yellow'} padding={3}>
                            <HStack justify="between" align="center">
                              <Text weight="medium">{cash >= due ? 'Return change' : 'Short by'}</Text>
                              <Text size="2xl" weight="bold" hasTabularNumbers>{money(cash >= due ? change : r2(due - cash))}</Text>
                            </HStack>
                          </Card>
                        )}
                      </VStack>
                    </Card>

                    <HStack gap={2} wrap="wrap" justify="between">
                      <HStack gap={2} wrap="wrap">
                        {METHODS.slice(3).map((m) => <Button key={m.key} label={m.label} size="sm" icon={<Icon icon={m.icon} />} isDisabled={pay.isPending} onClick={() => { setSplit(true); setLines([line(m.key, String(due))]); }} />)}
                      </HStack>
                      <Button label="Split / partial" size="sm" icon={<Icon icon={Split} />} onClick={() => { setSplit(true); setLines([line('CASH', String(due))]); }} />
                    </HStack>
                  </>
                ) : (
                  <VStack gap={3}>
                    {lines.map((l, idx) => (
                      <Card key={l.key} padding={3}>
                        <VStack gap={2}>
                          <HStack justify="between" align="center">
                            <Text type="supporting" weight="medium">Payment {idx + 1}</Text>
                            {lines.length > 1 && <IconButton label="Remove payment" size="sm" variant="ghost" icon={<Icon icon={Trash2} />} onClick={() => setLines(lines.filter((x) => x.key !== l.key))} />}
                          </HStack>
                          <SegmentedControl label={`Payment ${idx + 1} method`} layout="fill" size="sm" value={l.method} onChange={(method) => set(l.key, { method })}>
                            {METHODS.map((m) => <SegmentedControlItem key={m.key} value={m.key} label={m.label} icon={<Icon icon={m.icon} size="sm" />} />)}
                          </SegmentedControl>
                          <HStack gap={2}>
                            <StackItem size="fill"><TextInput label="Amount" isLabelHidden size="lg" inputMode="decimal" value={l.amount} onChange={(v) => set(l.key, { amount: numeric(v) })} placeholder="Amount" /></StackItem>
                            {l.method === 'CASH'
                              ? <StackItem size="fill"><TextInput label="Cash received" isLabelHidden size="lg" inputMode="decimal" value={l.tendered} onChange={(v) => set(l.key, { tendered: numeric(v) })} placeholder="Cash received" /></StackItem>
                              : l.method !== 'LOYALTY' && <StackItem size="fill"><TextInput label="Transaction reference" isLabelHidden size="lg" value={l.reference} onChange={(v) => set(l.key, { reference: v })} placeholder="Txn reference" /></StackItem>}
                          </HStack>
                          {l.method === 'CASH' && Number(l.tendered) > Number(l.amount) && <Text weight="medium" color="accent">Return change {money(r2(Number(l.tendered) - Number(l.amount)))}</Text>}
                        </VStack>
                      </Card>
                    ))}
                    <HStack justify="between" align="center">
                      <Button label="Add payment" variant="ghost" size="sm" icon={<Icon icon={Plus} />} onClick={() => setLines([...lines, line('UPI', remaining > 0 ? String(remaining) : '')])} />
                      {remaining !== 0 && <Text weight="medium" color="accent" hasTabularNumbers>{remaining > 0 ? `${money(remaining)} left (partial)` : `${money(-remaining)} over the due amount`}</Text>}
                    </HStack>
                    <HStack gap={2}>
                      <Button label="Back" size="lg" onClick={() => { setSplit(false); setLines([line('CASH', String(due))]); }} />
                      <StackItem size="fill">
                        <Button variant="primary" size="lg" width="100%" isDisabled={allocated <= 0 || remaining < 0} isLoading={pay.isPending} onClick={splitPay}
                          label={remaining > 0 ? `Record ${money(allocated)} (partial)` : `Complete payment · ${money(allocated)}`} />
                      </StackItem>
                    </HStack>
                  </VStack>
                )}

                <Card padding={3}>
                  <Switch label="Print bill after payment" description="Sends the receipt to the printer as soon as payment succeeds" labelIcon={Printer} labelPosition="start" labelSpacing="spread" width="100%" value={autoPrint} onChange={togglePrint} />
                </Card>
              </>
            )}
          </VStack>
        </Grid>
      </VStack>
    </Dialog>
  );
}

/** Shown when nothing is left to collect: the bill can be (re)printed in one tap. */
function PaidState({ order, onClose }: { order: Order; onClose: () => void }) {
  const [printing, setPrinting] = useState(false);
  const print = async () => {
    if (!order.invoice) return;
    setPrinting(true);
    try { await printInvoice(String(order.invoice)); } catch (e) { toast.error(errorMessage(e)); } finally { setPrinting(false); }
  };
  return (
    <VStack gap={3} align="center" paddingBlock={8}>
      <Icon icon={CheckCircle2} size="lg" color="success" />
      <VStack gap={1} align="center">
        <Heading level={2}>Paid in full</Heading>
        <Text type="supporting" justify="center">{money(order.paidAmount)} received · nothing left to collect</Text>
      </VStack>
      {!['COMPLETED', 'CANCELLED'].includes(order.status) && <Text type="supporting" size="sm" justify="center">The order closes automatically once all items are served.</Text>}
      <HStack gap={2}>
        <Button label="Close" size="lg" onClick={onClose} />
        {order.invoice && <Button label="Print bill" variant="primary" size="lg" icon={<Icon icon={Printer} />} isLoading={printing} onClick={print} />}
      </HStack>
    </VStack>
  );
}
