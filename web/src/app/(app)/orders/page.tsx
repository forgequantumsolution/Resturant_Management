'use client';
import { Icon } from '@astryxdesign/core/Icon';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { Bike, ClipboardList, ShoppingBag, Utensils } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { DataTable, type Column } from '@/components/common/data-table';
import { EmptyState, PageHeader } from '@/components/common/page';
import { StatusBadge } from '@/components/common/status-badge';
import { OrderSheet } from '@/components/orders/order-sheet';
import { useList } from '@/hooks/use-list';
import { useRealtime } from '@/hooks/use-realtime';
import { useCan } from '@/lib/auth-store';
import { csvColumns } from '@/lib/csv';
import { money, time, date } from '@/lib/format';
import type { Order } from '@/lib/types';

const TYPE_ICON = { DINE_IN: Utensils, TAKEAWAY: ShoppingBag, DELIVERY: Bike } as const;
const TYPES = [{ value: 'DINE_IN', label: 'Dine-in' }, { value: 'TAKEAWAY', label: 'Takeaway' }, { value: 'DELIVERY', label: 'Delivery' }];
const PAYMENTS = [{ value: 'UNPAID', label: 'Unpaid' }, { value: 'PARTIAL', label: 'Partial' }, { value: 'PAID', label: 'Paid' }, { value: 'REFUNDED', label: 'Refunded' }];

function OrdersInner() {
  const params = useSearchParams();
  const [selected, setSelected] = useState<string | null>(params.get('id'));
  const idParam = params.get('id');
  useEffect(() => { if (idParam) setSelected(idParam); }, [idParam]);
  const canCreate = useCan('pos', 'create');
  const list = useList<Order>('/orders', { status: 'OPEN', range: 'today', sort: '-createdAt' }, { view: 'orders' });
  useRealtime(['order:updated', 'order:created', 'kot:updated'], ['/orders']);

  const columns: Column<Order>[] = [
    { key: 'number', header: 'Order', csv: (o) => o.number, cell: (o) => (
      <HStack gap={2} align="center">
        <Icon icon={TYPE_ICON[o.type]} color="secondary" size="sm" label={o.type.replace('_', ' ').toLowerCase()} />
        <VStack gap={0}><Text weight="medium">{o.number}</Text><Text type="supporting" size="sm">{date(o.createdAt)} · {time(o.createdAt)}</Text></VStack>
      </HStack>
    ) },
    { key: 'where', header: 'Table / customer', csv: (o) => `${o.tableName ?? o.type} · ${o.customerName ?? 'Walk-in'}`, cell: (o) => (
      <VStack gap={0}><Text>{o.tableName ?? o.type.replace('_', ' ').toLowerCase()}</Text><Text type="supporting" size="sm">{o.customerName ?? 'Walk-in'}{o.customerPhone && ` · ${o.customerPhone}`}</Text></VStack>
    ) },
    { key: 'items', header: 'Items', csv: (o) => o.items.filter((i) => i.status !== 'CANCELLED').reduce((a, i) => a + i.quantity, 0), cell: (o) => <Text type="supporting">{o.items.filter((i) => i.status !== 'CANCELLED').reduce((a, i) => a + i.quantity, 0)} items</Text> },
    { key: 'waiter', header: 'Staff', csv: (o) => o.waiter?.name ?? '', cell: (o) => <Text type="supporting">{o.waiter?.name ?? '—'}</Text> },
    { key: 'status', header: 'Status', csv: (o) => o.status, cell: (o) => <StatusBadge status={o.status} /> },
    { key: 'pay', header: 'Payment', csv: (o) => o.paymentStatus, cell: (o) => <StatusBadge status={o.paymentStatus} /> },
    { key: 'total', header: 'Total', align: 'right', csv: (o) => o.grandTotal, cell: (o) => <Text weight="medium" hasTabularNumbers>{money(o.grandTotal)}</Text> },
  ];

  return (
    <>
      <PageHeader
        title="Orders" description="Every dine-in, takeaway and delivery order"
        view={list.view} searchPlaceholder="Order no, customer, phone, table…" columns={columns}
        filters={[
          { name: 'status', label: 'Status', options: [{ value: 'OPEN', label: 'Open' }, { value: 'COMPLETED', label: 'Completed' }, { value: 'CANCELLED', label: 'Cancelled' }] },
          { name: 'type', label: 'Order type', options: TYPES },
          { name: 'paymentStatus', label: 'Payment', options: PAYMENTS },
          { name: 'range', label: 'Date', type: 'dateRange', presets: ['today', 'yesterday', 'week', 'month'] },
        ]}
        primary={{ label: 'New order', href: '/pos', isHidden: !canCreate }}
        exportCsv={{ path: '/orders', filename: 'orders', columns: csvColumns(columns) }}
      />
      <DataTable
        columns={columns} rows={list.items} loading={list.isLoading} error={list.error} onRetry={list.refetch}
        meta={list.meta} onPage={list.setPage} hidden={list.view.hidden}
        onRowClick={(o) => setSelected(o._id)} rowKey={(o) => o._id}
        empty={<EmptyState icon={ClipboardList} title="No orders match these filters" isCompact />}
      />
      <OrderSheet orderId={selected} onClose={() => setSelected(null)} onOpenOrder={setSelected} />
    </>
  );
}

export default function OrdersPage() {
  return <Suspense><OrdersInner /></Suspense>;
}
