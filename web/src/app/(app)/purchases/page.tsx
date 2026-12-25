'use client';
import { Grid } from '@astryxdesign/core/Grid';
import { VStack } from '@astryxdesign/core/Stack';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { ClipboardList, Clock, PackageCheck, Truck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { DataTable, type Column } from '@/components/common/data-table';
import { PageHeader, StatCard } from '@/components/common/page';
import { StatusBadge } from '@/components/common/status-badge';
import { PurchaseOrderDialog } from '@/components/purchases/po-dialog';
import { useSuppliers } from '@/components/inventory/shared';
import { useApi, useList } from '@/hooks/use-list';
import { useCan } from '@/lib/auth-store';
import { csvColumns } from '@/lib/csv';
import { date, money } from '@/lib/format';
import { titleCase } from '@/lib/utils';

interface PO { _id: string; number: string; supplier: { name: string }; status: string; paymentStatus: string; grandTotal: number; paidAmount: number; invoice?: { amount?: number; dueDate?: string }; items: unknown[]; expectedDate?: string; requestedBy?: { name: string }; createdAt: string }
const TABS = [['', 'All'], ['PENDING_APPROVAL', 'Awaiting approval'], ['APPROVED', 'Approved'], ['ORDERED', 'Ordered'], ['PARTIALLY_RECEIVED', 'Partially received'], ['RECEIVED', 'Received'], ['DRAFT', 'Drafts'], ['CLOSED', 'Closed']];

export default function PurchasesPage() {
  const router = useRouter();
  const list = useList<PO>('/purchases', {}, { limit: 25, view: 'purchases' });
  const stats = useApi<{ _id: string; count: number; value: number }[]>(['/purchases/stats'], '/purchases/stats');
  const suppliers = useSuppliers();
  const canCreate = useCan('purchases', 'create');
  const [open, setOpen] = useState(false);
  const st = (k: string[]) => (stats.data ?? []).filter((s) => k.includes(s._id)).reduce((a, s) => ({ count: a.count + s.count, value: a.value + s.value }), { count: 0, value: 0 });
  const pending = st(['PENDING_APPROVAL']), inTransit = st(['APPROVED', 'ORDERED', 'PARTIALLY_RECEIVED']), received = st(['RECEIVED', 'CLOSED']);
  const status = (list.filters.status as string) ?? '';

  const columns: Column<PO>[] = [
    { key: 'number', header: 'PO', cell: (p) => <VStack gap={0.5}><Text weight="medium">{p.number}</Text><Text type="supporting" size="sm">{date(p.createdAt)} · {p.items.length} lines</Text></VStack> },
    { key: 'supplier', header: 'Supplier', cell: (p) => p.supplier?.name },
    { key: 'status', header: 'Status', csv: (p) => titleCase(p.status), cell: (p) => <StatusBadge status={p.status} /> },
    { key: 'expected', header: 'Expected', csv: (p) => p.expectedDate, cell: (p) => date(p.expectedDate) },
    { key: 'grandTotal', header: 'Value', align: 'right', cell: (p) => money(p.grandTotal) },
    { key: 'payment', header: 'Payment', csv: (p) => `${titleCase(p.paymentStatus)}${p.invoice?.dueDate ? ` (due ${date(p.invoice.dueDate)})` : ''}`, cell: (p) => {
      const overdue = !!p.invoice?.dueDate && new Date(p.invoice.dueDate) < new Date();
      return <VStack gap={0.5}><StatusBadge status={p.paymentStatus} />{p.invoice?.dueDate && p.paymentStatus !== 'PAID' && <Text size="xsm" type="supporting" color={overdue ? 'accent' : 'secondary'} weight={overdue ? 'semibold' : undefined}>{overdue ? 'overdue · ' : ''}due {date(p.invoice.dueDate)}</Text>}</VStack>;
    } },
    { key: 'by', header: 'Requested by', csv: (p) => p.requestedBy?.name, cell: (p) => <Text type="supporting" size="sm">{p.requestedBy?.name}</Text> },
  ];

  return (
    <>
      <PageHeader
        title="Purchases" description="Requisition → approval → order → goods receipt → invoice → payment"
        view={list.view} searchPlaceholder="Search PO number…" columns={columns}
        filters={[
          { name: 'supplier', label: 'Supplier', hasSearch: true, options: (suppliers.data ?? []).map((s) => ({ value: s._id, label: s.name })) },
          { name: 'paymentStatus', label: 'Payment', options: ['UNBILLED', 'UNPAID', 'PARTIAL', 'PAID'].map((s) => ({ value: s, label: titleCase(s) })) },
        ]}
        primary={{ label: 'New purchase order', onClick: () => setOpen(true), isHidden: !canCreate }}
        exportCsv={{ path: '/purchases', filename: 'purchase-orders', columns: csvColumns(columns) }}
      />
      <VStack gap={4}>
      <Grid columns={{ minWidth: 160, max: 4 }} gap={3}>
        <StatCard label="Awaiting approval" value={pending.count} icon={Clock} tone="warning" hint={money(pending.value, true)} loading={stats.isLoading} onClick={() => list.setFilter('status', 'PENDING_APPROVAL')} />
        <StatCard label="In progress" value={inTransit.count} icon={Truck} tone="info" hint={money(inTransit.value, true)} loading={stats.isLoading} onClick={() => list.setFilter('status', 'ORDERED')} />
        <StatCard label="Received / closed" value={received.count} icon={PackageCheck} tone="success" hint={money(received.value, true)} loading={stats.isLoading} />
        <StatCard label="All orders" value={(stats.data ?? []).reduce((a, s) => a + s.count, 0)} icon={ClipboardList} loading={stats.isLoading} />
      </Grid>
      <TabList value={status || 'ALL'} onChange={(k) => list.setFilter('status', k === 'ALL' ? undefined : k)} size="sm" hasDivider>
        {TABS.map(([k, l]) => <Tab key={k || 'ALL'} value={k || 'ALL'} label={l} />)}
      </TabList>
      <DataTable columns={columns} rows={list.items} loading={list.isLoading} error={list.error} meta={list.meta} onPage={list.setPage} hidden={list.view.hidden}
        onRowClick={(p) => router.push(`/purchases/${p._id}`)} />
      </VStack>
      <PurchaseOrderDialog open={open} onOpenChange={setOpen} />
    </>
  );
}
