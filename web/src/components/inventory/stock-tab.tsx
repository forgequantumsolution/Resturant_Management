'use client';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { DateInput } from '@astryxdesign/core/DateInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { DropdownMenu, DropdownMenuItem } from '@astryxdesign/core/DropdownMenu';
import { Grid, GridSpan } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { AlertTriangle, Boxes, CalendarX, ClipboardList, MoreHorizontal, PackagePlus, PackageX, Plus, ScanBarcode, SlidersHorizontal, Trash } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DataTable, type Column } from '@/components/common/data-table';
import { StatCard } from '@/components/common/page';
import { StatusBadge } from '@/components/common/status-badge';
import { useApi, useDebounced } from '@/hooks/use-list';
import { useListView } from '@/hooks/use-list-view';
import { useMutate } from '@/hooks/use-mutate';
import { api } from '@/lib/api';
import { useCan } from '@/lib/auth-store';
import { ago, money, number } from '@/lib/format';
import type { StockRow } from '@/lib/types';
import { INV_VIEW } from './shared';

interface Summary { value: number; low: number; out: number; items: number; expiringSoon: number; wastage30d: number }
type MoveType = 'OPENING' | 'ADJUSTMENT' | 'WASTAGE' | 'DAMAGE' | 'EXPIRED';

export function StockTab({ initialStatus }: { initialStatus?: string }) {
  const view = useListView(INV_VIEW.stock);
  const { status, category } = view.filters;
  const setStatus = (v: string) => view.setFilter('status', v);
  // Links such as the dashboard's "Low stock" card open the tab pre-filtered.
  const setFilter = view.setFilter;
  useEffect(() => { if (initialStatus) setFilter('status', initialStatus); }, [initialStatus, setFilter]);
  const q = useDebounced(view.search);
  const rows = useApi<StockRow[]>(['/inventory/stock'], '/inventory/stock', { status: status || undefined, category: category || undefined, search: q || undefined });
  const summary = useApi<Summary>(['/inventory/summary'], '/inventory/summary');
  const canCreate = useCan('inventory', 'create');
  const canEdit = useCan('inventory', 'edit');
  const [move, setMove] = useState<{ row: StockRow; type: MoveType } | null>(null);
  const [levels, setLevels] = useState<StockRow | null>(null);
  const s = summary.data;

  const columns: Column<StockRow>[] = [
    { key: 'name', header: 'Ingredient', cell: (r) => <VStack gap={0.5}><Text weight="medium">{r.name}</Text><Text type="supporting" size="sm">{r.category}{r.sku ? ` · ${r.sku}` : ''}</Text></VStack> },
    {
      key: 'quantity', header: 'Available', align: 'right', cell: (r) => (
        <HStack gap={1} justify="end" align="center">
          {(r.status === 'OUT' || r.status === 'LOW') && <Icon icon={AlertTriangle} size="xsm" color={r.status === 'OUT' ? 'error' : 'warning'} label={r.status === 'OUT' ? 'Out of stock' : 'Low stock'} />}
          <Text hasTabularNumbers weight={r.status === 'OUT' || r.status === 'LOW' ? 'semibold' : undefined}>{number(r.quantity)}</Text>
          <Text type="supporting" size="sm">{r.unit}</Text>
        </HStack>
      ),
    },
    { key: 'levels', header: 'Min / Reorder / Max', align: 'right', cell: (r) => <Text type="supporting" size="sm" hasTabularNumbers>{number(r.minLevel)} / {number(r.reorderLevel)} / {number(r.maxLevel)}</Text> },
    { key: 'avgCost', header: 'Avg cost', align: 'right', cell: (r) => `${money(r.avgCost)}/${r.unit}` },
    { key: 'value', header: 'Value', align: 'right', cell: (r) => money(r.value) },
    { key: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
    { key: 'last', header: 'Last movement', cell: (r) => <Text type="supporting" size="sm">{ago(r.lastMovementAt)}</Text> },
    {
      key: 'a', header: '', align: 'right', width: 64, cell: (r) => (canCreate || canEdit) && (
        <DropdownMenu alignment="end" renderTrigger={(p) => <IconButton {...p} label={`Stock actions for ${r.name}`} variant="ghost" size="sm" icon={<Icon icon={MoreHorizontal} />} />}>
          {canCreate && <DropdownMenuItem label="Adjust stock" icon={SlidersHorizontal} onClick={() => setMove({ row: r, type: 'ADJUSTMENT' })} />}
          {canCreate && <DropdownMenuItem label="Record wastage" icon={Trash} onClick={() => setMove({ row: r, type: 'WASTAGE' })} />}
          {canCreate && <DropdownMenuItem label="Record damage" icon={PackageX} onClick={() => setMove({ row: r, type: 'DAMAGE' })} />}
          {canCreate && <DropdownMenuItem label="Record expired" icon={CalendarX} onClick={() => setMove({ row: r, type: 'EXPIRED' })} />}
          {canCreate && <DropdownMenuItem label="Opening stock" icon={Boxes} onClick={() => setMove({ row: r, type: 'OPENING' })} />}
          {canEdit && <DropdownMenuItem label="Set stock levels" icon={AlertTriangle} onClick={() => setLevels(r)} />}
        </DropdownMenu>
      ),
    },
  ];

  return (
    <VStack gap={4}>
      <Grid columns={{ minWidth: 150, max: 5 }} gap={3}>
        <StatCard label="Inventory value" value={money(s?.value, true)} icon={Boxes} tone="primary" loading={summary.isLoading} hint={`${s?.items ?? 0} stocked items`} />
        <StatCard label="Low stock" value={s?.low ?? 0} icon={AlertTriangle} tone="warning" loading={summary.isLoading} onClick={() => setStatus('LOW')} />
        <StatCard label="Out of stock" value={s?.out ?? 0} icon={PackageX} tone="danger" loading={summary.isLoading} onClick={() => setStatus('OUT')} />
        <StatCard label="Expiring in 7 days" value={s?.expiringSoon ?? 0} icon={CalendarX} tone="warning" loading={summary.isLoading} hint="Batches" />
        <StatCard label="Wastage (30 days)" value={money(s?.wastage30d, true)} icon={Trash} tone="danger" loading={summary.isLoading} />
      </Grid>
      <DataTable
        columns={columns} rows={rows.data ?? []} loading={rows.isLoading} error={rows.error} onRetry={() => rows.refetch()} hidden={view.hidden} dense
      />
      {move && <MovementDialog row={move.row} type={move.type} onClose={() => setMove(null)} />}
      {levels && <LevelsDialog row={levels} onClose={() => setLevels(null)} />}
    </VStack>
  );
}

/** The way in for new stock: a scanned delivery, a purchase order, opening stock or a brand-new ingredient. */
export function AddStockMenu() {
  const canReceive = useCan('purchases', 'create') && useCan('purchases', 'approve');
  const canPurchase = useCan('purchases', 'create');
  const canCreate = useCan('inventory', 'create');
  if (!canReceive && !canPurchase && !canCreate) return null;
  return (
    <DropdownMenu alignment="end" renderTrigger={(p) => <Button {...p} label="Add stock" variant="primary" icon={<Icon icon={PackagePlus} />} />}>
      {canReceive && <DropdownMenuItem label="Receive a delivery (scan)" description="Scan packs, pick the supplier, stock goes in" icon={ScanBarcode} href="/inventory?tab=scan&mode=receive" />}
      {canPurchase && <DropdownMenuItem label="Receive against a purchase order" description="For orders already raised and approved" icon={ClipboardList} href="/purchases" />}
      {canCreate && <DropdownMenuItem label="New ingredient" description="Add an item you don't stock yet" icon={Plus} href="/inventory?tab=ingredients&new=1" />}
    </DropdownMenu>
  );
}

const TITLES: Record<MoveType, string> = { ADJUSTMENT: 'Adjust stock', WASTAGE: 'Record wastage', DAMAGE: 'Record damaged stock', EXPIRED: 'Record expired stock', OPENING: 'Opening stock' };

function MovementDialog({ row, type, onClose }: { row: StockRow; type: MoveType; onClose: () => void }) {
  const [qty, setQty] = useState('');
  const [mode, setMode] = useState<'add' | 'remove'>('add');
  const [reason, setReason] = useState('');
  const [unitCost, setUnitCost] = useState(String(row.avgCost || ''));
  const [batchNo, setBatchNo] = useState('');
  const [expiry, setExpiry] = useState('');
  const outbound = ['WASTAGE', 'DAMAGE', 'EXPIRED'].includes(type);
  const signed = type === 'ADJUSTMENT' && mode === 'remove' ? -Number(qty) : Number(qty);
  const after = outbound ? row.quantity - Number(qty || 0) : row.quantity + (signed || 0);
  const m = useMutate(() => api.post('/inventory/movements', {
    ingredient: row._id, type, quantity: signed, reason,
    ...(type === 'OPENING' ? { unitCost: Number(unitCost || 0), batchNo: batchNo || undefined, expiryDate: expiry || undefined } : {}),
  }), { success: 'Stock updated', invalidate: ['/inventory'], onSuccess: onClose });
  const close = (o: boolean) => !o && onClose();
  return (
    <Dialog isOpen onOpenChange={close} width={420} purpose="form">
      <VStack gap={4}>
        <DialogHeader title={TITLES[type]} subtitle={`${row.name} · available ${number(row.quantity)} ${row.unit}`} onOpenChange={close} />
        {type === 'ADJUSTMENT' && (
          <SegmentedControl label="Direction" layout="fill" value={mode} onChange={(v) => setMode(v as 'add' | 'remove')}>
            <SegmentedControlItem value="add" label="Increase" />
            <SegmentedControlItem value="remove" label="Decrease" />
          </SegmentedControl>
        )}
        <TextInput label={`Quantity (${row.unit})`} isRequired hasAutoFocus inputMode="decimal" width="100%" value={qty} onChange={setQty} />
        {type === 'OPENING' && (
          <Grid columns={2} gap={3}>
            <TextInput label="Unit cost (₹)" inputMode="decimal" width="100%" value={unitCost} onChange={setUnitCost} />
            <TextInput label="Batch no." width="100%" value={batchNo} onChange={setBatchNo} />
            <GridSpan columns="full"><DateInput label="Expiry date" width="100%" hasClear format="date" value={(expiry || undefined) as never} onChange={(v) => setExpiry(v ?? '')} /></GridSpan>
          </Grid>
        )}
        <TextArea label="Reason" isRequired description="Recorded in the stock ledger and audit trail" width="100%" value={reason} onChange={setReason} placeholder={outbound ? 'e.g. Spoiled overnight in walk-in chiller' : 'e.g. Recount after delivery'} />
        {qty && (
          <Banner
            status={after < 0 ? 'error' : 'info'}
            title={`Balance after: ${number(after)} ${row.unit}`}
            description={outbound && row.avgCost ? `Loss ≈ ${money(Number(qty) * row.avgCost)}` : undefined}
          />
        )}
        <HStack gap={2} justify="end">
          <Button label="Cancel" variant="ghost" onClick={onClose} />
          <Button label="Save" variant={outbound ? 'destructive' : 'primary'} isDisabled={!Number(qty) || reason.trim().length < 3} isLoading={m.isPending} onClick={() => m.mutate(undefined)} />
        </HStack>
      </VStack>
    </Dialog>
  );
}

function LevelsDialog({ row, onClose }: { row: StockRow; onClose: () => void }) {
  const [v, setV] = useState({ minLevel: String(row.minLevel), reorderLevel: String(row.reorderLevel), maxLevel: String(row.maxLevel) });
  const m = useMutate(() => api.patch(`/inventory/stock/${row._id}/levels`, { minLevel: Number(v.minLevel), reorderLevel: Number(v.reorderLevel), maxLevel: Number(v.maxLevel) }), { success: 'Stock levels saved', invalidate: ['/inventory'], onSuccess: onClose });
  const invalid = Number(v.minLevel) > Number(v.reorderLevel) || (Number(v.maxLevel) > 0 && Number(v.reorderLevel) > Number(v.maxLevel));
  const close = (o: boolean) => !o && onClose();
  return (
    <Dialog isOpen onOpenChange={close} width={420} purpose="form">
      <VStack gap={4}>
        <DialogHeader title="Stock levels" subtitle={`${row.name} (${row.unit}) · this branch only`} onOpenChange={close} />
        <Grid columns={3} gap={3}>
          {(['minLevel', 'reorderLevel', 'maxLevel'] as const).map((k) => (
            <TextInput key={k} label={k === 'minLevel' ? 'Minimum' : k === 'reorderLevel' ? 'Reorder at' : 'Maximum'} inputMode="decimal" width="100%" value={v[k]} onChange={(x) => setV({ ...v, [k]: x })} />
          ))}
        </Grid>
        {invalid && <Banner status="error" title="Expected minimum ≤ reorder ≤ maximum." />}
        <Text type="supporting" size="sm">Low-stock alerts fire when available quantity reaches the reorder level.</Text>
        <HStack gap={2} justify="end">
          <Button label="Cancel" variant="ghost" onClick={onClose} />
          <Button label="Save" variant="primary" isDisabled={invalid} isLoading={m.isPending} onClick={() => m.mutate(undefined)} />
        </HStack>
      </VStack>
    </Dialog>
  );
}
