'use client';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { Printer } from 'lucide-react';
import { DataTable, type Column } from '@/components/common/data-table';
import { useApi } from '@/hooks/use-list';
import { useListView } from '@/hooks/use-list-view';
import { api, errorMessage } from '@/lib/api';
import { useCan } from '@/lib/auth-store';
import { printLabels } from '@/lib/barcode';
import { toast } from '@/lib/toast';
import { savedLayout } from './barcode-dialog';
import { INV_VIEW } from './shared';
import { date, money, number } from '@/lib/format';

interface Batch { _id: string; ingredient: { name: string; unit: string }; batchNo: string; barcode?: string; receivedQty: number; remainingQty: number; unitCost: number; expiryDate?: string; receivedAt: string }

export function BatchesTab() {
  const view = useListView(INV_VIEW.batches);
  const days = view.filters.expiringDays;
  const canPrint = useCan('inventory', 'print');
  const q = useApi<Batch[]>(['/inventory/batches'], '/inventory/batches', { expiringDays: days || undefined });
  // Batches load in one go (at most 500), so search runs here.
  const term = view.search.trim().toLowerCase();
  const rows = (q.data ?? []).filter((b) => !term || [b.ingredient?.name, b.batchNo, b.barcode].some((x) => x?.toLowerCase().includes(term)));
  const columns: Column<Batch>[] = [
    { key: 'ingredient', header: 'Ingredient', cell: (b) => <Text weight="medium">{b.ingredient?.name}</Text> },
    { key: 'batchNo', header: 'Batch / lot', cell: (b) => <VStack gap={0}><Text type="code" size="sm">{b.batchNo}</Text>{b.barcode && <Text type="supporting" size="sm">{b.barcode}</Text>}</VStack> },
    { key: 'receivedAt', header: 'Received', cell: (b) => date(b.receivedAt) },
    { key: 'remaining', header: 'Remaining', align: 'right', cell: (b) => <HStack gap={1} justify="end" align="center"><Text hasTabularNumbers>{number(b.remainingQty)}</Text><Text type="supporting" size="sm">/ {number(b.receivedQty)} {b.ingredient?.unit}</Text></HStack> },
    { key: 'unitCost', header: 'Unit cost', align: 'right', cell: (b) => money(b.unitCost) },
    {
      key: 'expiry', header: 'Expiry', cell: (b) => {
        if (!b.expiryDate) return <Text type="supporting">—</Text>;
        const d = Math.ceil((new Date(b.expiryDate).getTime() - Date.now()) / 86400000);
        return <HStack gap={2} align="center"><Text>{date(b.expiryDate)}</Text><Badge variant={d < 0 ? 'error' : d <= 3 ? 'warning' : 'neutral'} label={d < 0 ? 'Expired' : `${d}d`} /></HStack>;
      },
    },
    ...(canPrint ? [{ key: 'label', header: '', align: 'right' as const, width: 120, cell: (b: Batch) => <Button label="Label" size="sm" variant="ghost" icon={<Icon icon={Printer} />} onClick={() => printBatch(b)} /> }] : []),
  ];
  const printBatch = async (row: Batch) => {
    try {
      const b = (await api.post<Batch>(`/inventory/batches/${row._id}/label`)).data;
      printLabels([{ code: b.barcode!, title: row.ingredient.name, lines: [`Lot ${b.batchNo} · ${number(b.receivedQty)} ${row.ingredient.unit}`, `In ${date(b.receivedAt)}${b.expiryDate ? ` · Exp ${date(b.expiryDate)}` : ''}`] }], savedLayout());
      if (!row.barcode) q.refetch();
    } catch (e) { toast.error(errorMessage(e)); }
  };
  return (
    <DataTable columns={columns} rows={rows} loading={q.isLoading} error={q.error} hidden={view.hidden} dense />
  );
}
