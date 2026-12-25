'use client';
import { Button } from '@astryxdesign/core/Button';
import { ClickableCard } from '@astryxdesign/core/ClickableCard';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Grid } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
import { Kbd } from '@astryxdesign/core/Kbd';
import { List, ListItem } from '@astryxdesign/core/List';
import { Popover } from '@astryxdesign/core/Popover';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardList, Search, SearchX } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { confirm } from '@/components/common/confirm';
import { FoodTypeMark, StatusBadge } from '@/components/common/status-badge';
import { CartPanel } from '@/components/pos/cart-panel';
import { OrderDetails, type PosContext } from '@/components/pos/context-bar';
import { CustomizeDialog, priceOf, type CartLine } from '@/components/pos/customize-dialog';
import { PaymentDialog } from '@/components/pos/payment-dialog';
import { ReceiptDialog } from '@/components/pos/receipt-dialog';
import { useApi } from '@/hooks/use-list';
import { useRealtime } from '@/hooks/use-realtime';
import { api, ApiError, errorMessage } from '@/lib/api';
import { useAuth, useBranch, useCan } from '@/lib/auth-store';
import { ago, money } from '@/lib/format';
import type { MenuItem, Order } from '@/lib/types';
import { newKey } from '@/lib/utils';

interface Catalog { categories: { _id: string; name: string; color: string }[]; items: MenuItem[] }
const emptyCtx: PosContext = { type: 'DINE_IN', guests: 2, address: '' };

function Pos() {
  const params = useSearchParams();
  const qc = useQueryClient();
  const branchId = useAuth((s) => s.branchId);
  const canPay = useCan('pos', 'create');
  const branch = useBranch();
  const catalog = useApi<Catalog>(['/menu/items/pos-catalog'], '/menu/items/pos-catalog');
  const [cat, setCat] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [lines, setLines] = useState<CartLine[]>([]);
  const [ctx, setCtxState] = useState<PosContext>(emptyCtx);
  const [orderId, setOrderId] = useState<string | null>(params.get('order'));
  const [customize, setCustomize] = useState<MenuItem | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [receipt, setReceipt] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const setCtx = (p: Partial<PosContext>) => setCtxState((c) => ({ ...c, ...p }));

  const orderQ = useQuery({ queryKey: ['/orders/detail', orderId], queryFn: async () => (await api.get<Order>(`/orders/${orderId}`)).data, enabled: !!orderId });
  const order = orderQ.data ?? null;
  useRealtime(['order:updated', 'kot:updated'], ['/orders']);

  // Deep links: /pos?table=<id> starts a dine-in order on that table.
  useEffect(() => {
    const t = params.get('table');
    if (!t) return;
    api.get<{ _id: string }[]>('/tables/floor').then((r) => { const tb = (r.data as PosContext['table'][]).find((x) => x?._id === t); if (tb) setCtx({ type: 'DINE_IN', table: tb }); });
  }, [params]);
  // Switching branch clears the POS; the first render must not, or ?order= deep links are lost.
  const lastBranch = useRef(branchId);
  useEffect(() => {
    if (lastBranch.current === branchId) return;
    lastBranch.current = branchId;
    setLines([]); setOrderId(null); setCtxState(emptyCtx);
  }, [branchId]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === '/' && document.activeElement?.tagName !== 'INPUT') { e.preventDefault(); document.querySelector<HTMLInputElement>('input[name="pos-search"]')?.focus(); } };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  const items = useMemo(() => {
    const all = catalog.data?.items ?? [];
    const s = search.trim().toLowerCase();
    return all.filter((i) => (cat === 'all' || String(typeof i.category === 'string' ? i.category : i.category._id) === cat) && (!s || i.name.toLowerCase().includes(s) || i.code?.toLowerCase().includes(s)));
  }, [catalog.data, cat, search]);

  const add = (l: Omit<CartLine, 'key'>) => setLines((ls) => {
    const same = ls.find((x) => x.item._id === l.item._id && x.variant === l.variant && x.addons.join() === l.addons.join() && !x.notes && !l.notes);
    return same ? ls.map((x) => (x === same ? { ...x, quantity: x.quantity + l.quantity } : x)) : [...ls, { ...l, key: newKey() }];
  });
  const tap = (i: MenuItem) => {
    if (!i.available) return toast.error(`${i.name} is not available right now`);
    if (i.variants.length || i.addons.length) setCustomize(i);
    else add({ item: i, addons: [], quantity: 1, unitPrice: priceOf(i) });
  };

  const payload = () => lines.map((l) => ({ menuItem: l.item._id, quantity: l.quantity, variant: l.variant, addons: l.addons, notes: l.notes }));
  const warnShortage = (s?: { ingredient: string; required: number; available: number; unit: string }[]) => {
    if (s?.length) toast.warning('Low stock for this order', { description: s.slice(0, 3).map((x) => `${x.ingredient}: need ${x.required} ${x.unit}, have ${x.available}`).join(' · ') });
  };

  /** Creates the order (or appends to the open one) and sends new lines to the kitchen. */
  const submit = async (): Promise<Order | null> => {
    if (!lines.length) return order;
    if (!order && ctx.type === 'DINE_IN' && !ctx.table && !(ctx.noTable && !branch?.settings.requireTableForDineIn)) { toast.error('Select a table, or choose “No table” for a counter order'); return null; }
    if (!order && ctx.type === 'DELIVERY' && (!ctx.address || (!ctx.customer && !ctx.newCustomer))) { toast.error('Delivery needs a customer and an address'); return null; }
    setSending(true);
    try {
      let o: Order;
      if (order) {
        const r = await api.post<{ order: Order; shortages: [] }>(`/orders/${order._id}/items`, { items: payload() });
        o = r.data.order; warnShortage(r.data.shortages);
      } else {
        const r = await api.post<{ order: Order; shortages: [] }>('/orders', {
          type: ctx.type, table: ctx.type === 'DINE_IN' ? ctx.table?._id : undefined, guests: ctx.type === 'DINE_IN' ? ctx.guests : undefined,
          customer: ctx.customer ? { id: ctx.customer._id } : ctx.newCustomer ? ctx.newCustomer : undefined,
          delivery: ctx.type === 'DELIVERY' ? { address: ctx.address } : undefined, items: payload(),
        });
        o = r.data.order; warnShortage(r.data.shortages);
      }
      toast.success(`KOT sent · ${o.number}`);
      setLines([]);
      setOrderId(o._id);
      qc.setQueryData(['/orders/detail', o._id], o);
      qc.invalidateQueries({ predicate: (q) => ['/tables', '/orders', '/kitchen'].some((k) => String(q.queryKey[0]).startsWith(k)) });
      return o;
    } catch (e) {
      const details = e instanceof ApiError ? (e.details as { shortages?: { ingredient: string }[] })?.shortages : undefined;
      toast.error(errorMessage(e), details ? { description: details.map((s) => s.ingredient).join(', ') } : undefined);
      return null;
    } finally { setSending(false); }
  };

  const pay = async () => { const o = lines.length ? await submit() : order; if (o) { await orderQ.refetch(); setPayOpen(true); } };
  const cancelItem = async (itemId: string) => {
    const reason = await confirm({ title: 'Cancel this item?', description: 'Stock is reversed per branch rules and the kitchen is notified.', confirmLabel: 'Cancel item', danger: true, reason: 'Reason (e.g. guest changed mind)' });
    if (reason === false || !order) return;
    try { await api.post(`/orders/${order._id}/items/${itemId}/cancel`, { reason }); orderQ.refetch(); toast.success('Item cancelled'); } catch (e) { toast.error(errorMessage(e)); }
  };
  const reset = () => { setLines([]); setOrderId(null); setCtxState(emptyCtx); };

  const catOf = (i: MenuItem) => String(typeof i.category === 'string' ? i.category : i.category._id);
  const tabs = [{ _id: 'all', name: 'All items' }, ...(catalog.data?.categories ?? [])];

  return (
    // astryx-exception: two-pane POS (menu | 400px cart) that stacks below lg; Grid has no fixed-track columns
    <HStack className="grid h-full min-h-0 grid-cols-1 gap-3 lg:grid-rows-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_400px] xl:grid-cols-[minmax(0,1fr)_420px]">
      <VStack gap={3} height="100%">
        <HStack gap={2} align="center">
          <StackItem size="fill">
            <TextInput label="Search menu" isLabelHidden htmlName="pos-search" size="lg" startIcon={Search} value={search} onChange={setSearch} hasClear placeholder="Search menu by name or code" width="100%" />
          </StackItem>
          <Kbd keys="/" />
          <OpenOrders onPick={(id) => { setLines([]); setOrderId(id); }} />
        </HStack>
        <TabList value={cat} onChange={setCat} hasDivider>
          {tabs.map((c) => {
            const n = c._id === 'all' ? catalog.data?.items.length : catalog.data?.items.filter((i) => catOf(i) === c._id).length;
            return <Tab key={c._id} value={c._id} label={c.name} endContent={n != null ? <Text type="supporting" size="xsm" hasTabularNumbers>{n}</Text> : undefined} />;
          })}
        </TabList>
        {/* astryx-exception: caps the menu at 55vh when the cart stacks below it on narrow screens */}
        <StackItem size="fill" isScrollable className="max-lg:max-h-[55vh]">
          <VStack paddingBlockEnd={2}>
            {catalog.isLoading ? (
              <Grid columns={{ minWidth: 150 }} gap={2}>{Array.from({ length: 12 }).map((_, i) => <Skeleton key={i} height={96} index={i} />)}</Grid>
            ) : !items.length ? (
              <VStack paddingBlock={10}><EmptyState isCompact icon={<Icon icon={SearchX} size="lg" color="secondary" />} title={search ? `No items match “${search}”` : 'No items in this category'} /></VStack>
            ) : (
              <Grid columns={{ minWidth: 150 }} gap={2}>
                {items.map((i) => {
                  const inCart = lines.filter((l) => l.item._id === i._id).reduce((a, l) => a + l.quantity, 0);
                  return (
                    <ClickableCard key={i._id} label={`${i.name}, ${money(i.price)}${i.available ? '' : ', unavailable'}`} padding={3} height="100%"
                      variant={inCart ? 'orange' : 'default'} elevation={inCart ? 'low' : 'none'} isDisabled={!i.available} onClick={() => { tap(i); }}>
                      <VStack gap={2} height="100%" minHeight={72} justify="between">
                        <HStack gap={1.5} align="start">
                          <FoodTypeMark type={i.foodType} />
                          <StackItem size="fill"><Text size="sm" weight="medium" maxLines={2}>{i.name}</Text></StackItem>
                          {inCart > 0 && <Text size="sm" weight="bold" color="accent" hasTabularNumbers>×{inCart}</Text>}
                        </HStack>
                        <HStack justify="between" align="end">
                          <Text weight="semibold" hasTabularNumbers>{money(i.price)}</Text>
                          {!i.available ? <Text type="supporting" size="xsm">Unavailable</Text> : i.variants.length > 0 ? <Text type="supporting" size="xsm">{i.variants.length} sizes</Text> : null}
                        </HStack>
                      </VStack>
                    </ClickableCard>
                  );
                })}
              </Grid>
            )}
          </VStack>
        </StackItem>
      </VStack>

      <CartPanel
        lines={lines} order={order} sending={sending} canPay={canPay}
        details={<OrderDetails ctx={ctx} setCtx={setCtx} order={order} hasItems={lines.length > 0} />}
        onQty={(k, q) => setLines((ls) => ls.map((l) => (l.key === k ? { ...l, quantity: q } : l)))}
        onRemove={(k) => setLines((ls) => ls.filter((l) => l.key !== k))}
        onNote={(k, n) => setLines((ls) => ls.map((l) => (l.key === k ? { ...l, notes: n } : l)))}
        onCancelItem={cancelItem} onSend={submit} onPay={pay} onClearOrder={reset}
      />

      <CustomizeDialog item={customize} onClose={() => setCustomize(null)} onAdd={add} />
      <PaymentDialog order={order} open={payOpen} onOpenChange={setPayOpen} onPaid={(_o, inv, printed) => { if (!printed) setReceipt(inv); reset(); }} />
      <ReceiptDialog invoiceId={receipt} open={!!receipt} onOpenChange={(o) => !o && setReceipt(null)} />
    </HStack>
  );
}

function OpenOrders({ onPick }: { onPick: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const q = useApi<Order[]>(['/orders', 'open-pos'], '/orders', { status: 'OPEN', limit: 50, sort: '-createdAt' }, { enabled: open });
  return (
    <Popover
      label="Open orders"
      isOpen={open}
      onOpenChange={setOpen}
      alignment="end"
      width={384}
      padding={0}
      content={
        <VStack>
          <HStack padding={3}><Text weight="semibold">Open orders</Text></HStack>
          <VStack isScrollable height={q.data && q.data.length > 6 ? 384 : undefined}>
            {q.data && !q.data.length && <VStack padding={6} align="center"><Text type="supporting">No open orders</Text></VStack>}
            {!q.data && <VStack padding={3} gap={2}><Skeleton height={40} /><Skeleton height={40} index={1} /></VStack>}
            {!!q.data?.length && (
              <List hasDividers density="compact">
                {q.data.map((o) => (
                  <ListItem key={o._id} label={`${o.tableName} · ${o.number}`} description={`${o.items.length} items · ${ago(o.createdAt)}`}
                    endContent={<VStack gap={0.5} align="end"><Text size="sm" weight="medium" hasTabularNumbers>{money(o.grandTotal)}</Text><StatusBadge status={o.paymentStatus === 'UNPAID' ? o.status : o.paymentStatus} /></VStack>}
                    onClick={() => { onPick(o._id); setOpen(false); }} />
                ))}
              </List>
            )}
          </VStack>
        </VStack>
      }
    >
      <Button label="Open orders" size="lg" icon={<Icon icon={ClipboardList} />} />
    </Popover>
  );
}

export default function PosPage() { return <Suspense><Pos /></Suspense>; }
