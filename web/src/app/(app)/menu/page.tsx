'use client';
import { Badge } from '@astryxdesign/core/Badge';
import { DropdownMenu, DropdownMenuItem } from '@astryxdesign/core/DropdownMenu';
import { Grid } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Switch } from '@astryxdesign/core/Switch';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { Circle, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { z } from 'zod';
import { confirm } from '@/components/common/confirm';
import { DataTable, type Column } from '@/components/common/data-table';
import { FormDialog } from '@/components/common/form';
import { EmptyState, PageHeader, StatCard } from '@/components/common/page';
import { FoodTypeMark } from '@/components/common/status-badge';
import { ItemEditor } from '@/components/menu/item-editor';
import { useApi, useList } from '@/hooks/use-list';
import { useListView } from '@/hooks/use-list-view';
import { useMutate } from '@/hooks/use-mutate';
import { api } from '@/lib/api';
import { useCan } from '@/lib/auth-store';
import { money } from '@/lib/format';
import type { CsvColumn } from '@/lib/csv';
import type { MenuItem } from '@/lib/types';

interface Category { _id: string; name: string; description?: string; color?: string; sortOrder?: number; isActive: boolean }

const ALL = 'all';

/** Category name with its configured colour (the colour is user data, so it cannot come from a token). */
function CategoryLabel({ name, color, weight }: { name?: string; color?: string; weight?: 'medium' }) {
  return (
    <HStack gap={1.5} align="center">
      {/* astryx-exception: category colour is a user-chosen hex stored on the record */}
      <Icon icon={Circle} size="xsm" style={{ color: color ?? 'currentColor', fill: color ?? 'none' }} />
      <Text weight={weight}>{name ?? '—'}</Text>
    </HStack>
  );
}

const ITEM_COLUMNS = [
  { key: 'name', header: 'Item' }, { key: 'category', header: 'Category' }, { key: 'price', header: 'Price' },
  { key: 'foodCost', header: 'Food cost' }, { key: 'margin', header: 'Margin' }, { key: 'active', header: 'Active' },
];
const ITEM_CSV: CsvColumn<MenuItem>[] = [
  { key: 'code', header: 'Code' }, { key: 'name', header: 'Item' }, { key: 'category', header: 'Category' }, { key: 'foodType', header: 'Type' },
  { key: 'price', header: 'Price' }, { key: 'foodCost', header: 'Food cost', value: (i) => i.costing?.foodCost ?? '' },
  { key: 'foodCostPercent', header: 'Food cost %', value: (i) => i.costing?.foodCostPercent ?? '' },
  { key: 'margin', header: 'Margin', value: (i) => i.costing?.margin ?? '' }, { key: 'isActive', header: 'Active', value: (i) => (i.isActive ? 'Yes' : 'No') },
];
const CATEGORY_COLUMNS = [{ key: 'name', header: 'Category' }, { key: 'description', header: 'Description' }, { key: 'sortOrder', header: 'Order' }, { key: 'isActive', header: 'Status' }];
const CATEGORY_CSV: CsvColumn<Category>[] = [
  { key: 'name', header: 'Category' }, { key: 'description', header: 'Description' }, { key: 'sortOrder', header: 'Order' }, { key: 'isActive', header: 'Status', value: (c) => (c.isActive ? 'Active' : 'Hidden') },
];

export default function MenuPage() {
  const categories = useApi<Category[]>(['/menu/categories', 'all'], '/menu/categories', { limit: 200 });
  const [tab, setTab] = useState('items');
  const canCreate = useCan('menu', 'create');
  const itemsView = useListView('menu.items');
  const catView = useListView('menu.categories');
  const [editor, setEditor] = useState<{ open: boolean; id?: string }>({ open: false });
  const [catDialog, setCatDialog] = useState<{ open: boolean; row?: Category }>({ open: false });
  const cats = categories.data ?? [];
  return (
    <>
      {tab === 'items' ? (
        <PageHeader
          title="Menu & Recipes" description="Menu items, recipes (BOM), food cost and margins"
          view={itemsView} searchPlaceholder="Search items, codes, tags…" columns={ITEM_COLUMNS}
          filters={[
            { name: 'category', label: 'Category', options: cats.map((c) => ({ value: c._id, label: c.name })) },
            { name: 'foodType', label: 'Food type', options: [{ value: 'VEG', label: 'Veg' }, { value: 'NON_VEG', label: 'Non-veg' }, { value: 'EGG', label: 'Egg' }] },
          ]}
          primary={{ label: 'New item', onClick: () => setEditor({ open: true }), isHidden: !canCreate }}
          exportCsv={{ path: '/menu/items', filename: 'menu-items', columns: ITEM_CSV }}
        />
      ) : (
        <PageHeader
          title="Menu & Recipes" description="Menu items, recipes (BOM), food cost and margins"
          view={catView} searchPlaceholder="Search categories…" columns={CATEGORY_COLUMNS}
          primary={{ label: 'New category', onClick: () => setCatDialog({ open: true }), isHidden: !canCreate }}
          exportCsv={{ path: '/menu/categories', filename: 'menu-categories', columns: CATEGORY_CSV }}
        />
      )}
      <VStack gap={4}>
        <TabList value={tab} onChange={setTab} hasDivider>
          <Tab value="items" label="Items" />
          <Tab value="categories" label="Categories" />
        </TabList>
        {tab === 'items' ? <ItemsTab categories={cats} editor={editor} setEditor={setEditor} /> : <CategoriesTab dialog={catDialog} setDialog={setCatDialog} />}
      </VStack>
    </>
  );
}

type EditorState = { open: boolean; id?: string };
function ItemsTab({ categories, editor, setEditor }: { categories: Category[]; editor: EditorState; setEditor: React.Dispatch<React.SetStateAction<EditorState>> }) {
  const list = useList<MenuItem>('/menu/items', {}, { limit: 25, view: 'menu.items' });
  const canEdit = useCan('menu', 'edit');
  const canDelete = useCan('menu', 'delete');
  const toggle = useMutate((v: { id: string; isActive: boolean }) => api.patch(`/menu/items/${v.id}`, { isActive: v.isActive }), { invalidate: ['/menu/items'], success: 'Availability updated' });
  const remove = useMutate((id: string) => api.del(`/menu/items/${id}`), { invalidate: ['/menu/items'], success: 'Menu item deleted' });

  const items = list.items;
  const withCost = items.filter((i) => i.costing && i.costing.foodCost > 0);
  const avgFc = withCost.length ? Math.round((withCost.reduce((a, i) => a + i.costing!.foodCostPercent, 0) / withCost.length) * 10) / 10 : 0;

  const columns: Column<MenuItem>[] = [
    {
      key: 'name', header: 'Item', width: 320, cell: (i) => (
        <HStack gap={2} align="center">
          <FoodTypeMark type={i.foodType} />
          <VStack gap={0.5}>
            <HStack gap={2} align="center"><Text weight="medium" maxLines={1}>{i.name}</Text>{i.isCombo && <Badge variant="orange" label="Combo" />}</HStack>
            <Text type="supporting" size="sm" maxLines={1}>{i.code}{i.variants.length ? ` · ${i.variants.length} variants` : ''}{i.recipe.length ? ` · ${i.recipe.length} ingredients` : ''}</Text>
          </VStack>
        </HStack>
      ),
    },
    { key: 'category', header: 'Category', cell: (i) => { const c = i.category as { name: string; color?: string }; return <CategoryLabel name={c?.name} color={c?.color} />; } },
    { key: 'price', header: 'Price', align: 'right', cell: (i) => money(i.price) },
    { key: 'foodCost', header: 'Food cost', align: 'right', cell: (i) => (i.costing?.foodCost ? money(i.costing.foodCost) : <Text type="supporting" size="sm">No recipe</Text>) },
    {
      key: 'margin', header: 'Margin', align: 'right', cell: (i) => {
        if (!i.costing?.foodCost) return '—';
        const fc = i.costing.foodCostPercent;
        return (
          <VStack gap={0.5} align="end">
            <Text hasTabularNumbers>{money(i.costing.margin)}</Text>
            <Badge variant={fc > 40 ? 'error' : fc > 32 ? 'warning' : 'success'} label={`${i.costing.marginPercent}% · FC ${fc}%`} />
          </VStack>
        );
      },
    },
    { key: 'active', header: 'Active', align: 'center', width: 88, cell: (i) => <Switch label={`${i.name} available`} isLabelHidden size="sm" value={i.isActive} isDisabled={!canEdit} onChange={(v) => toggle.mutate({ id: i._id, isActive: v })} /> },
    {
      key: 'actions', header: '', align: 'right', width: 64, cell: (i) => (canEdit || canDelete) && (
        <DropdownMenu alignment="end" renderTrigger={(p) => <IconButton {...p} label={`Actions for ${i.name}`} variant="ghost" size="sm" icon={<Icon icon={MoreHorizontal} />} />}>
          {canEdit && <DropdownMenuItem label="Edit" icon={Pencil} onClick={() => setEditor({ open: true, id: i._id })} />}
          {canDelete && <DropdownMenuItem label="Delete" icon={Trash2} variant="destructive" onClick={async () => { if ((await confirm({ title: `Delete ${i.name}?`, description: 'It will be removed from the menu. Past orders keep their snapshot.', danger: true, confirmLabel: 'Delete' })) !== false) remove.mutate(i._id); }} />}
        </DropdownMenu>
      ),
    },
  ];

  return (
    <VStack gap={4}>
      <Grid columns={{ minWidth: 150, max: 4 }} gap={3}>
        <StatCard label="Menu items" value={list.meta?.total ?? '—'} loading={list.isLoading} />
        <StatCard label="Categories" value={categories.length} />
        <StatCard label="Avg food cost (page)" value={`${avgFc}%`} tone={avgFc > 35 ? 'warning' : 'success'} loading={list.isLoading} />
        <StatCard label="Without recipe (page)" value={items.filter((i) => !i.isCombo && !i.recipe.length).length} tone="warning" loading={list.isLoading} />
      </Grid>
      <DataTable
        columns={columns} rows={items} loading={list.isLoading} error={list.error} onRetry={() => list.refetch()} meta={list.meta} onPage={list.setPage}
        hidden={list.view.hidden} onRowClick={canEdit ? (i) => setEditor({ open: true, id: i._id }) : undefined}
        empty={<EmptyState title="No menu items" description="Create your first dish and map its recipe to track food cost." />}
      />
      <ItemEditor open={editor.open} itemId={editor.id} categories={categories} onOpenChange={(o) => setEditor((e) => ({ ...e, open: o }))} />
    </VStack>
  );
}

const categorySchema = z.object({
  name: z.string().min(2, 'At least 2 characters'),
  description: z.string().optional(),
  color: z.string().optional(),
  sortOrder: z.coerce.number().int().min(0).optional(),
  isActive: z.boolean(),
});
type CategoryForm = z.infer<typeof categorySchema>;

type CatDialog = { open: boolean; row?: Category };
function CategoriesTab({ dialog, setDialog }: { dialog: CatDialog; setDialog: React.Dispatch<React.SetStateAction<CatDialog>> }) {
  const list = useList<Category>('/menu/categories', {}, { limit: 50, view: 'menu.categories' });
  const canEdit = useCan('menu', 'edit');
  const canDelete = useCan('menu', 'delete');
  const remove = useMutate((id: string) => api.del(`/menu/categories/${id}`), { invalidate: ['/menu'], success: 'Category deleted' });

  const columns: Column<Category>[] = [
    { key: 'name', header: 'Category', cell: (c) => <CategoryLabel name={c.name} color={c.color} weight="medium" /> },
    { key: 'description', header: 'Description', cell: (c) => <Text type="supporting">{c.description || '—'}</Text> },
    { key: 'sortOrder', header: 'Order', align: 'right' },
    { key: 'isActive', header: 'Status', cell: (c) => <HStack gap={1.5} align="center"><StatusDot variant={c.isActive ? 'success' : 'neutral'} label={c.isActive ? 'Active' : 'Hidden'} /><Text size="sm">{c.isActive ? 'Active' : 'Hidden'}</Text></HStack> },
    {
      key: 'actions', header: '', align: 'right', width: 96, cell: (c) => (
        <HStack gap={1} justify="end">
          {canEdit && <IconButton label={`Edit ${c.name}`} variant="ghost" size="sm" icon={<Icon icon={Pencil} />} onClick={() => setDialog({ open: true, row: c })} />}
          {canDelete && <IconButton label={`Delete ${c.name}`} variant="ghost" size="sm" icon={<Icon icon={Trash2} />} onClick={async () => { if ((await confirm({ title: `Delete ${c.name}?`, danger: true, confirmLabel: 'Delete' })) !== false) remove.mutate(c._id); }} />}
        </HStack>
      ),
    },
  ];

  return (
    <>
      <DataTable columns={columns} rows={list.items} loading={list.isLoading} error={list.error} meta={list.meta} onPage={list.setPage} hidden={list.view.hidden} />
      <FormDialog<CategoryForm>
        open={dialog.open} onOpenChange={(o) => setDialog((d) => ({ ...d, open: o }))} title={dialog.row ? 'Edit category' : 'New category'} schema={categorySchema as never}
        defaultValues={{ name: dialog.row?.name ?? '', description: dialog.row?.description ?? '', color: dialog.row?.color ?? '#64748b', sortOrder: dialog.row?.sortOrder ?? 0, isActive: dialog.row?.isActive ?? true }}
        fields={[
          { name: 'name', label: 'Name', required: true, span: 2 },
          { name: 'description', label: 'Description', type: 'textarea' },
          { name: 'color', label: 'Colour', type: 'color' },
          { name: 'sortOrder', label: 'Sort order', type: 'number' },
          { name: 'isActive', label: 'Visible on menu', type: 'switch', span: 2 },
        ]}
        onSubmit={async (v) => {
          if (dialog.row) await api.patch(`/menu/categories/${dialog.row._id}`, v); else await api.post('/menu/categories', v);
          await list.refetch();
        }}
      />
    </>
  );
}
