'use client';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Grid } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
import { Link } from '@astryxdesign/core/Link';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { ToggleButton, ToggleButtonGroup } from '@astryxdesign/core/ToggleButton';
import { Bike, CheckCircle2, Clock, MapPin, Package, Phone, Timer, UserRound, XCircle } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { EmptyState, ErrorState, PageHeader, StatCard } from '@/components/common/page';
import { StatusBadge } from '@/components/common/status-badge';
import { useApi } from '@/hooks/use-list';
import { useMutate } from '@/hooks/use-mutate';
import { useCan } from '@/lib/auth-store';
import { useListView } from '@/hooks/use-list-view';
import { useRealtime } from '@/hooks/use-realtime';
import { api } from '@/lib/api';
import type { CsvColumn } from '@/lib/csv';
import { money, time } from '@/lib/format';

type DStatus = 'PENDING' | 'ASSIGNED' | 'PICKED_UP' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'FAILED';
interface DOrder {
  _id: string; number: string; status: string; customerName?: string; customerPhone?: string; grandTotal: number; paymentStatus: string; createdAt: string;
  items: { name: string; quantity: number }[];
  delivery?: { address?: string; landmark?: string; partner?: string; partnerName?: string; status?: DStatus; eta?: string; assignedAt?: string; pickedAt?: string; deliveredAt?: string; distanceKm?: number; notes?: string };
}
interface Partner { _id: string; firstName: string; lastName?: string; phone?: string }

const COLUMNS: { key: string; title: string; match: DStatus[]; icon: typeof Bike; color: 'warning' | 'info' | 'purple' | 'success' | 'error' }[] = [
  { key: 'pending', title: 'Awaiting partner', match: ['PENDING'], icon: Package, color: 'warning' },
  { key: 'assigned', title: 'Assigned', match: ['ASSIGNED'], icon: UserRound, color: 'info' },
  { key: 'transit', title: 'On the way', match: ['PICKED_UP', 'OUT_FOR_DELIVERY'], icon: Bike, color: 'purple' },
  { key: 'done', title: 'Delivered', match: ['DELIVERED'], icon: CheckCircle2, color: 'success' },
  { key: 'failed', title: 'Failed', match: ['FAILED'], icon: XCircle, color: 'error' },
];

const NEXT: Partial<Record<DStatus, { status: DStatus; label: string }>> = {
  ASSIGNED: { status: 'PICKED_UP', label: 'Picked up' },
  PICKED_UP: { status: 'OUT_FOR_DELIVERY', label: 'Out for delivery' },
  OUT_FOR_DELIVERY: { status: 'DELIVERED', label: 'Delivered' },
};

const DELIVERY_CSV: CsvColumn<DOrder>[] = [
  { key: 'number', header: 'Order' }, { key: 'createdAt', header: 'Placed' },
  { key: 'customerName', header: 'Customer' }, { key: 'customerPhone', header: 'Phone' },
  { key: 'address', header: 'Address', value: (o) => o.delivery?.address },
  { key: 'partner', header: 'Partner', value: (o) => o.delivery?.partnerName },
  { key: 'status', header: 'Delivery status', value: (o) => statusOf(o) },
  { key: 'grandTotal', header: 'Total' }, { key: 'paymentStatus', header: 'Payment' },
];

const statusOf = (o: DOrder): DStatus => (o.status === 'CANCELLED' ? 'FAILED' : o.delivery?.status ?? 'PENDING');

export default function DeliveryPage() {
  const q = useApi<DOrder[]>(['/orders', 'delivery-board'], '/orders', { type: 'DELIVERY', range: 'today', limit: 100 });
  useRealtime(['order:new', 'order:updated'], ['/orders']);
  const canEdit = useCan('delivery', 'edit');
  const canCreate = useCan('pos', 'create');
  const view = useListView('delivery');
  const [assignFor, setAssignFor] = useState<DOrder | null>(null);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 30_000); return () => clearInterval(t); }, []);

  const all = useMemo(() => (q.data ?? []).filter((o) => o.status !== 'CANCELLED' || o.delivery?.status), [q.data]);
  const needle = view.search.trim().toLowerCase();
  const orders = useMemo(() => (needle ? all.filter((o) => [o.number, o.customerName, o.customerPhone, o.delivery?.address, o.delivery?.partnerName].some((x) => x?.toLowerCase().includes(needle))) : all), [all, needle]);
  const stats = useMemo(() => {
    const done = orders.filter((o) => o.delivery?.status === 'DELIVERED' && o.delivery.deliveredAt);
    const mins = done.filter((o) => o.delivery!.assignedAt).map((o) => (+new Date(o.delivery!.deliveredAt!) - +new Date(o.delivery!.assignedAt!)) / 60000);
    const withEta = done.filter((o) => o.delivery!.eta);
    const onTime = withEta.filter((o) => +new Date(o.delivery!.deliveredAt!) <= +new Date(o.delivery!.eta!)).length;
    return {
      active: orders.filter((o) => ['PENDING', 'ASSIGNED', 'PICKED_UP', 'OUT_FOR_DELIVERY'].includes(statusOf(o))).length,
      delivered: done.length,
      avg: mins.length ? Math.round(mins.reduce((a, b) => a + b, 0) / mins.length) : null,
      onTime: withEta.length ? Math.round((onTime / withEta.length) * 100) : null,
    };
  }, [orders]);

  const update = useMutate(({ id, status }: { id: string; status: DStatus }) => api.post(`/orders/${id}/delivery/status`, { status }), { success: 'Delivery updated', invalidate: ['/orders'] });
  const cols = COLUMNS.filter((c) => c.key !== 'failed' || orders.some((o) => statusOf(o) === 'FAILED'));

  return (
    <VStack gap={4}>
      <PageHeader
        title="Delivery" description="Today's delivery orders, live"
        view={view} searchPlaceholder="Order no, customer, phone, address, partner…"
        primary={{ label: 'New delivery order', href: '/pos', isHidden: !canCreate }}
        exportCsv={{ path: '/orders', filename: 'deliveries', query: { type: 'DELIVERY', range: 'today' }, columns: DELIVERY_CSV }}
      />
      <Grid columns={{ minWidth: 200, max: 4 }} gap={3}>
        <StatCard label="In progress" value={stats.active} icon={Bike} loading={q.isLoading} />
        <StatCard label="Delivered today" value={stats.delivered} icon={CheckCircle2} loading={q.isLoading} />
        <StatCard label="Avg. delivery time" value={stats.avg === null ? '—' : `${stats.avg} min`} hint="From partner assignment" icon={Timer} loading={q.isLoading} />
        <StatCard label="On-time rate" value={stats.onTime === null ? '—' : `${stats.onTime}%`} hint="Delivered within ETA" icon={Clock} loading={q.isLoading} />
      </Grid>
      {q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
        <Grid columns={{ minWidth: 240, max: cols.length }} gap={3} align="stretch">
          {cols.map((c) => {
            const list = orders.filter((o) => c.match.includes(statusOf(o)));
            return (
              <Card key={c.key} variant="muted" padding={0} minHeight={192}>
                <VStack>
                  <HStack gap={2} align="center" paddingInline={3} paddingBlock={2}>
                    <Icon icon={c.icon} size="sm" color={c.color} />
                    <StackItem size="fill"><Text weight="semibold" size="sm">{c.title}</Text></StackItem>
                    <Text type="supporting" size="sm" hasTabularNumbers>{q.isLoading ? '…' : list.length}</Text>
                  </HStack>
                  <VStack gap={2} padding={2}>
                    {q.isLoading ? <><Skeleton height={128} /><Skeleton height={128} index={1} /></> : !list.length ? (
                      <VStack paddingBlock={8} align="center"><Text type="supporting" size="sm">Nothing here</Text></VStack>
                    ) : list.map((o) => (
                      <DeliveryCard key={o._id} order={o} canEdit={canEdit} busy={update.isPending && update.variables?.id === o._id}
                        onAssign={() => setAssignFor(o)} onStatus={(status) => update.mutate({ id: o._id, status })} />
                    ))}
                  </VStack>
                </VStack>
              </Card>
            );
          })}
        </Grid>
      )}
      {!q.isLoading && !q.isError && !orders.length && <EmptyState icon={Bike} title={needle ? 'No deliveries match your search' : 'No delivery orders today'} description="Delivery orders created at the POS will appear here in real time." />}
      <AssignDialog order={assignFor} onClose={() => setAssignFor(null)} />
    </VStack>
  );
}

function DeliveryCard({ order: o, canEdit, busy, onAssign, onStatus }: { order: DOrder; canEdit: boolean; busy: boolean; onAssign: () => void; onStatus: (s: DStatus) => void }) {
  const s = statusOf(o);
  const d = o.delivery ?? {};
  const next = NEXT[s];
  const etaMin = d.eta && !['DELIVERED', 'FAILED'].includes(s) ? Math.round((+new Date(d.eta) - Date.now()) / 60000) : null;
  const items = o.items?.reduce((a, i) => a + i.quantity, 0) ?? 0;
  return (
    <Card padding={3}>
      <VStack gap={2}>
        <HStack gap={2} justify="between" align="start">
          <VStack gap={0}>
            <Text weight="semibold">#{o.number}</Text>
            <Text type="supporting" size="sm">{time(o.createdAt)} · {items} item{items === 1 ? '' : 's'}</Text>
          </VStack>
          <VStack gap={0.5} align="end">
            <Text weight="semibold" hasTabularNumbers>{money(o.grandTotal)}</Text>
            <StatusBadge status={o.paymentStatus} />
          </VStack>
        </HStack>
        {(o.customerName || o.customerPhone) && (
          <HStack gap={1.5} align="center">
            <Icon icon={UserRound} size="sm" color="secondary" />
            <StackItem size="fill"><Text size="sm" weight="medium">{o.customerName ?? 'Guest'}</Text></StackItem>
            {o.customerPhone && <Link href={`tel:${o.customerPhone}`} color="secondary" type="supporting">{o.customerPhone}</Link>}
          </HStack>
        )}
        {d.address && (
          <HStack gap={1.5} align="start">
            <Icon icon={MapPin} size="sm" color="secondary" />
            <Text type="supporting" size="sm">{d.address}{d.landmark ? ` (near ${d.landmark})` : ''}{d.distanceKm ? ` · ${d.distanceKm} km` : ''}</Text>
          </HStack>
        )}
        {d.partnerName && <HStack gap={1.5} align="center"><Icon icon={Bike} size="sm" color="secondary" /><Text size="sm">{d.partnerName}</Text></HStack>}
        {etaMin !== null && <HStack><Badge variant={etaMin < 0 ? 'error' : etaMin <= 5 ? 'warning' : 'info'} label={etaMin < 0 ? `${-etaMin} min late` : `ETA ${etaMin} min`} /></HStack>}
        {s === 'DELIVERED' && d.deliveredAt && <HStack gap={1} align="center"><Icon icon={CheckCircle2} size="xsm" color="success" /><Text size="sm">Delivered at {time(d.deliveredAt)}{d.eta && +new Date(d.deliveredAt) > +new Date(d.eta) ? ' (late)' : ''}</Text></HStack>}
        {canEdit && s !== 'DELIVERED' && s !== 'FAILED' && (
          <HStack gap={1.5}>
            {s === 'PENDING' ? <Button label="Assign partner" size="sm" variant="primary" width="100%" onClick={onAssign} /> : (
              <>
                {next && <StackItem size="fill"><Button label={next.label} size="sm" variant="primary" width="100%" isLoading={busy} onClick={() => onStatus(next.status)} /></StackItem>}
                {s === 'ASSIGNED' && <Button label="Reassign" size="sm" onClick={onAssign} />}
                {s !== 'ASSIGNED' && <Button label="Failed" size="sm" isDisabled={busy} onClick={() => onStatus('FAILED')} />}
              </>
            )}
          </HStack>
        )}
      </VStack>
    </Card>
  );
}

function AssignDialog({ order, onClose }: { order: DOrder | null; onClose: () => void }) {
  const partners = useApi<Partner[]>(['/employees', 'delivery-partners'], '/employees', { isDeliveryPartner: true, status: 'ACTIVE', limit: 100 });
  const [partner, setPartner] = useState('');
  const [eta, setEta] = useState<number>(30);
  useEffect(() => { if (order) { setPartner(order.delivery?.partner ?? ''); setEta(30); } }, [order]);
  const valid = !!partner && Number.isInteger(eta) && eta >= 5 && eta <= 180;
  const assign = useMutate(() => api.post(`/orders/${order!._id}/delivery/assign`, { partner, etaMinutes: eta }), { success: 'Partner assigned', invalidate: ['/orders'], onSuccess: onClose });
  const close = (o: boolean) => { if (!o) onClose(); };
  return (
    <Dialog isOpen={!!order} onOpenChange={close} width={420} purpose="form">
      <VStack gap={4}>
        <DialogHeader title={`Assign delivery · #${order?.number ?? ''}`} subtitle={order?.delivery?.address} onOpenChange={close} />
        <Selector
          label="Delivery partner"
          width="100%"
          isLoading={partners.isLoading}
          placeholder={partners.data?.length ? 'Select a partner' : 'No delivery partners'}
          description={!partners.isLoading && !partners.data?.length ? 'Mark employees as delivery partners in Staff.' : undefined}
          value={partner || undefined}
          onChange={(v) => setPartner(v ?? '')}
          options={(partners.data ?? []).map((p) => ({ value: p._id, label: `${[p.firstName, p.lastName].filter(Boolean).join(' ')}${p.phone ? ` · ${p.phone}` : ''}` }))}
        />
        <NumberInput label="Estimated time" units="min" description="5 to 180 minutes" min={5} max={180} isIntegerOnly width="100%" value={eta} onChange={setEta}
          status={partner && !valid ? { type: 'error', message: 'Enter 5 to 180' } : undefined} />
        <ToggleButtonGroup label="Quick ETA" size="sm" value={String(eta)} onChange={(v) => v && setEta(Number(v))}>
          {[15, 20, 30, 45, 60].map((m) => <ToggleButton key={m} value={String(m)} label={`${m}m`} />)}
        </ToggleButtonGroup>
        <HStack gap={2} justify="end">
          <Button label="Cancel" variant="ghost" onClick={onClose} />
          <Button label="Assign" variant="primary" isDisabled={!valid} isLoading={assign.isPending} onClick={() => assign.mutate(undefined)} />
        </HStack>
      </VStack>
    </Dialog>
  );
}
