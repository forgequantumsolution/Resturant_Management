'use client';
import { Badge } from '@astryxdesign/core/Badge';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { Barcode, Pencil, Trash2 } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import { confirm } from '@/components/common/confirm';
import { DataTable, type Column } from '@/components/common/data-table';
import { FormDialog } from '@/components/common/form';
import { useApi, useList } from '@/hooks/use-list';
import { useMutate } from '@/hooks/use-mutate';
import { api } from '@/lib/api';
import { useCan } from '@/lib/auth-store';
import { money, number } from '@/lib/format';
import type { Ingredient } from '@/lib/types';
import { BarcodeDialog } from './barcode-dialog';
import { INV_VIEW, UNITS, useSuppliers } from './shared';

const opt = z.preprocess((v) => (v === '' || v === null ? undefined : v), z.coerce.number().min(0).optional());
const schema = z.object({
  name: z.string().min(2), sku: z.string().optional(), category: z.string().min(2, 'Category is required'), unit: z.enum(UNITS),
  costPerUnit: z.coerce.number().min(0), isPerishable: z.boolean(), shelfLifeDays: opt,
  defaultMinLevel: opt, defaultReorderLevel: opt, defaultMaxLevel: opt,
  preferredSupplier: z.preprocess((v) => (v === '' ? undefined : v), z.string().optional()), isActive: z.boolean(),
});
type Form = z.infer<typeof schema>;

export function IngredientsTab() {
  const list = useList<Ingredient>('/ingredients', {}, { limit: 25, view: INV_VIEW.ingredients });
  const cats = useApi<string[]>(['/ingredients/categories'], '/ingredients/categories');
  const suppliers = useSuppliers();
  const canCreate = useCan('inventory', 'create');
  const canEdit = useCan('inventory', 'edit');
  const canDelete = useCan('inventory', 'delete');
  const [dialog, setDialog] = useState<{ open: boolean; row?: Ingredient }>({ open: false });
  const remove = useMutate((id: string) => api.del(`/ingredients/${id}`), { success: 'Ingredient deleted', invalidate: ['/ingredients', '/inventory'] });
  const r = dialog.row;
  const params = useSearchParams();
  const router = useRouter();
  useEffect(() => { if (params.get('new') === '1' && canCreate) { setDialog({ open: true }); router.replace('/inventory?tab=ingredients'); } }, [params, canCreate, router]);
  const [codesFor, setCodesFor] = useState<Ingredient | null>(null);

  const columns: Column<Ingredient>[] = [
    { key: 'name', header: 'Ingredient', cell: (i) => <VStack gap={0.5}><Text weight="medium">{i.name}</Text>{i.sku && <Text type="supporting" size="sm">{i.sku}</Text>}</VStack> },
    { key: 'barcodes', header: 'Barcodes', cell: (i) => (i.barcodes?.length ? <Text type="code" size="sm">{i.barcodes[0].code}{i.barcodes.length > 1 ? ` +${i.barcodes.length - 1}` : ''}</Text> : <Text type="supporting">—</Text>) },
    { key: 'category', header: 'Category' },
    { key: 'unit', header: 'Unit' },
    { key: 'costPerUnit', header: 'Last cost', align: 'right', cell: (i) => `${money(i.costPerUnit)}/${i.unit}` },
    { key: 'reorder', header: 'Default reorder', align: 'right', cell: (i) => number(i.defaultReorderLevel) },
    { key: 'supplier', header: 'Preferred supplier', cell: (i) => (typeof i.preferredSupplier === 'object' ? i.preferredSupplier?.name : '—') },
    { key: 'flags', header: '', cell: (i) => <HStack gap={1}>{i.isPerishable && <Badge variant="warning" label="Perishable" />}{!i.isActive && <Badge label="Inactive" />}</HStack> },
    {
      key: 'a', header: '', align: 'right', width: 132, cell: (i) => (
        <HStack gap={1} justify="end">
          <IconButton label={`Barcodes for ${i.name}`} variant="ghost" size="sm" icon={<Icon icon={Barcode} />} onClick={() => setCodesFor(i)} />
          {canEdit && <IconButton label={`Edit ${i.name}`} variant="ghost" size="sm" icon={<Icon icon={Pencil} />} onClick={() => setDialog({ open: true, row: i })} />}
          {canDelete && <IconButton label={`Delete ${i.name}`} variant="ghost" size="sm" icon={<Icon icon={Trash2} />} onClick={async () => { if ((await confirm({ title: `Delete ${i.name}?`, description: 'Recipes using it will no longer deduct this ingredient.', danger: true, confirmLabel: 'Delete' })) !== false) remove.mutate(i._id); }} />}
        </HStack>
      ),
    },
  ];

  return (
    <>
      <DataTable columns={columns} rows={list.items} loading={list.isLoading} error={list.error} meta={list.meta} onPage={list.setPage} hidden={list.view.hidden} dense />
      {codesFor && <BarcodeDialog ingredient={codesFor} onClose={() => { setCodesFor(null); list.refetch(); }} />}
      <FormDialog<Form>
        open={dialog.open} onOpenChange={(o) => setDialog((d) => ({ ...d, open: o }))} title={r ? 'Edit ingredient' : 'New ingredient'} size="lg" schema={schema as never}
        defaultValues={{
          name: r?.name ?? '', sku: r?.sku ?? '', category: r?.category ?? '', unit: (r?.unit as Form['unit']) ?? 'kg', costPerUnit: r?.costPerUnit ?? 0,
          isPerishable: r?.isPerishable ?? false, shelfLifeDays: r?.shelfLifeDays, defaultMinLevel: r?.defaultMinLevel ?? 0, defaultReorderLevel: r?.defaultReorderLevel ?? 0, defaultMaxLevel: r?.defaultMaxLevel ?? 0,
          preferredSupplier: typeof r?.preferredSupplier === 'object' ? r.preferredSupplier?._id : (r?.preferredSupplier as string | undefined) ?? '', isActive: r?.isActive ?? true,
        }}
        fields={[
          { name: 'name', label: 'Name', required: true },
          { name: 'sku', label: 'SKU' },
          { name: 'category', label: 'Category', required: true, placeholder: 'e.g. Vegetables', hint: cats.data?.length ? `Existing: ${cats.data.slice(0, 6).join(', ')}` : undefined },
          { name: 'unit', label: 'Stock unit', type: 'select', options: UNITS.map((u) => ({ value: u, label: u })) },
          { name: 'costPerUnit', label: 'Cost per unit (₹)', type: 'number' },
          { name: 'preferredSupplier', label: 'Preferred supplier', type: 'select', options: (suppliers.data ?? []).map((s) => ({ value: s._id, label: s.name })), placeholder: 'None' },
          { name: 'defaultMinLevel', label: 'Default minimum', type: 'number' },
          { name: 'defaultReorderLevel', label: 'Default reorder level', type: 'number' },
          { name: 'defaultMaxLevel', label: 'Default maximum', type: 'number' },
          { name: 'shelfLifeDays', label: 'Shelf life (days)', type: 'number' },
          { name: 'isPerishable', label: 'Perishable', type: 'switch' },
          { name: 'isActive', label: 'Active', type: 'switch' },
        ]}
        onSubmit={async (v) => {
          if (r) await api.patch(`/ingredients/${r._id}`, v); else await api.post('/ingredients', v);
          await list.refetch();
        }}
      />
    </>
  );
}
