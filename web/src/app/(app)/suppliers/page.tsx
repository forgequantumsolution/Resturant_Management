'use client';
import { Button } from '@astryxdesign/core/Button';
import { Grid } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { z } from 'zod';
import { confirm } from '@/components/common/confirm';
import { DataTable, type Column } from '@/components/common/data-table';
import { FormDialog } from '@/components/common/form';
import { PageHeader, StatCard } from '@/components/common/page';
import { SupplierDrawer } from '@/components/purchases/supplier-drawer';
import { useList } from '@/hooks/use-list';
import { useMutate } from '@/hooks/use-mutate';
import { api } from '@/lib/api';
import { useCan } from '@/lib/auth-store';
import { csvColumns } from '@/lib/csv';
import { money } from '@/lib/format';
import type { Supplier } from '@/lib/types';

const schema = z.object({
  name: z.string().min(2), code: z.string().optional(), contactPerson: z.string().optional(), phone: z.string().min(6, 'Enter a valid phone'),
  email: z.string().optional(), gstin: z.string().optional(), address: z.string().optional(), bankDetails: z.string().optional(),
  paymentTermsDays: z.coerce.number().int().min(0).max(180), rating: z.coerce.number().min(0).max(5), isActive: z.boolean(),
});
type Form = z.infer<typeof schema>;

export default function SuppliersPage() {
  return <Suspense><SuppliersInner /></Suspense>;
}

function SuppliersInner() {
  const params = useSearchParams();
  const list = useList<Supplier>('/suppliers', {}, { limit: 25, view: 'suppliers' });
  const canCreate = useCan('suppliers', 'create');
  const canEdit = useCan('suppliers', 'edit');
  const canDelete = useCan('suppliers', 'delete');
  const [dialog, setDialog] = useState<{ open: boolean; row?: Supplier }>({ open: false });
  const [view, setView] = useState<string | null>(params.get('open'));
  const remove = useMutate((id: string) => api.del(`/suppliers/${id}`), { success: 'Supplier deleted', invalidate: ['/suppliers'] });
  const r = dialog.row;
  const totalOutstanding = list.items.reduce((a, s) => a + s.outstanding, 0);

  const columns: Column<Supplier>[] = [
    { key: 'name', header: 'Supplier', cell: (s) => <VStack gap={0.5}><Text weight="medium">{s.name}</Text><Text type="supporting" size="sm">{s.contactPerson}{s.gstin ? ` · ${s.gstin}` : ''}</Text></VStack> },
    { key: 'phone', header: 'Phone' },
    { key: 'products', header: 'Products', align: 'right', cell: (s) => s.products?.length ?? 0, csv: (s) => s.products?.length ?? 0 },
    { key: 'paymentTermsDays', header: 'Terms', align: 'right', cell: (s) => `${s.paymentTermsDays}d` },
    { key: 'rating', header: 'Rating', cell: (s) => <HStack gap={1} align="center"><Icon icon={Star} size="sm" color="warning" /><Text hasTabularNumbers>{s.rating}</Text></HStack> },
    { key: 'outstanding', header: 'Outstanding', align: 'right', cell: (s) => <Text hasTabularNumbers weight={s.outstanding > 0 ? 'semibold' : undefined} color={s.outstanding > 0 ? 'accent' : 'secondary'}>{money(s.outstanding)}</Text> },
    { key: 'isActive', header: 'Status', csv: (s) => (s.isActive ? 'Active' : 'Inactive'), cell: (s) => <HStack gap={1.5} align="center"><StatusDot variant={s.isActive ? 'success' : 'neutral'} label={s.isActive ? 'Active' : 'Inactive'} /><Text size="sm">{s.isActive ? 'Active' : 'Inactive'}</Text></HStack> },
    {
      key: 'a', header: '', align: 'right', width: 96, cell: (s) => (
        <HStack gap={1} justify="end">
          {canEdit && <IconButton label={`Edit ${s.name}`} variant="ghost" size="sm" icon={<Icon icon={Pencil} />} onClick={() => setDialog({ open: true, row: s })} />}
          {canDelete && <IconButton label={`Delete ${s.name}`} variant="ghost" size="sm" icon={<Icon icon={Trash2} />} onClick={async () => { if ((await confirm({ title: `Delete ${s.name}?`, danger: true, confirmLabel: 'Delete' })) !== false) remove.mutate(s._id); }} />}
        </HStack>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Suppliers" description="Vendors, payment terms, dues and performance"
        view={list.view} searchPlaceholder="Search name, phone, GSTIN…" columns={columns}
        filters={[{ name: 'isActive', label: 'Status', options: [{ value: 'true', label: 'Active' }, { value: 'false', label: 'Inactive' }] }]}
        primary={{ label: 'New supplier', onClick: () => setDialog({ open: true }), isHidden: !canCreate }}
        exportCsv={{ path: '/suppliers', filename: 'suppliers', columns: csvColumns(columns) }}
      />
      <VStack gap={4}>
      <Grid columns={{ minWidth: 160, max: 3 }} gap={3}>
        <StatCard label="Suppliers" value={list.meta?.total ?? '—'} loading={list.isLoading} />
        <StatCard label="Outstanding (listed)" value={money(totalOutstanding, true)} tone="warning" loading={list.isLoading} />
        <StatCard label="With dues" value={list.items.filter((s) => s.outstanding > 0).length} loading={list.isLoading} />
      </Grid>
      <DataTable columns={columns} rows={list.items} loading={list.isLoading} error={list.error} meta={list.meta} onPage={list.setPage} hidden={list.view.hidden} onRowClick={(s) => setView(s._id)} />
      </VStack>
      {view && <SupplierDrawer id={view} onClose={() => setView(null)} />}
      <FormDialog<Form>
        open={dialog.open} onOpenChange={(o) => setDialog((d) => ({ ...d, open: o }))} title={r ? 'Edit supplier' : 'New supplier'} size="lg" schema={schema as never}
        defaultValues={{ name: r?.name ?? '', code: r?.code ?? '', contactPerson: r?.contactPerson ?? '', phone: r?.phone ?? '', email: r?.email ?? '', gstin: r?.gstin ?? '', address: r?.address ?? '', bankDetails: (r as { bankDetails?: string })?.bankDetails ?? '', paymentTermsDays: r?.paymentTermsDays ?? 30, rating: r?.rating ?? 4, isActive: r?.isActive ?? true }}
        fields={[
          { name: 'name', label: 'Supplier name', required: true }, { name: 'code', label: 'Code' },
          { name: 'contactPerson', label: 'Contact person' }, { name: 'phone', label: 'Phone', type: 'tel', required: true },
          { name: 'email', label: 'Email', type: 'email' }, { name: 'gstin', label: 'GSTIN' },
          { name: 'paymentTermsDays', label: 'Payment terms (days)', type: 'number' }, { name: 'rating', label: 'Rating (0–5)', type: 'number', step: '0.1' },
          { name: 'address', label: 'Address', type: 'textarea' }, { name: 'bankDetails', label: 'Bank details', span: 2 },
          { name: 'isActive', label: 'Active', type: 'switch', span: 2 },
        ]}
        onSubmit={async (v) => { if (r) await api.patch(`/suppliers/${r._id}`, v); else await api.post('/suppliers', v); await list.refetch(); }}
      />
    </>
  );
}
