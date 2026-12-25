'use client';
import { Badge } from '@astryxdesign/core/Badge';
import { VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { DataTable, type Column } from '@/components/common/data-table';
import { BADGE_TONE, type Tone } from '@/components/common/page';
import { useList } from '@/hooks/use-list';
import { dateTime, money, number } from '@/lib/format';
import { titleCase } from '@/lib/utils';
import { INV_VIEW } from './shared';
import { Signed } from './signed';

interface Movement { _id: string; ingredient: { name: string; unit: string }; type: string; quantity: number; unitCost: number; value: number; balanceAfter: number; refType?: string; refNumber?: string; reason?: string; batchNo?: string; user?: { name: string }; createdAt: string }
const TONE: Record<string, Tone> = { PURCHASE: 'success', OPENING: 'info', SALE: 'primary', REVERSAL: 'info', WASTAGE: 'danger', DAMAGE: 'danger', EXPIRED: 'danger', TRANSFER_IN: 'info', TRANSFER_OUT: 'warning', PURCHASE_RETURN: 'warning', ADJUSTMENT: 'neutral', AUDIT: 'neutral' };

export function LedgerTab() {
  const list = useList<Movement>('/inventory/movements', {}, { limit: 30, view: INV_VIEW.ledger });
  // The ledger API has no text search: the header's search narrows the loaded page.
  const term = list.search.trim().toLowerCase();
  const rows = term ? list.items.filter((m) => [m.ingredient?.name, m.refNumber, m.batchNo, m.reason, m.user?.name].some((x) => x?.toLowerCase().includes(term))) : list.items;
  const columns: Column<Movement>[] = [
    { key: 'createdAt', header: 'Date', width: 176, cell: (m) => <Text size="sm" textWrap="nowrap">{dateTime(m.createdAt)}</Text> },
    { key: 'ingredient', header: 'Ingredient', cell: (m) => <Text weight="medium">{m.ingredient?.name}</Text> },
    { key: 'type', header: 'Type', cell: (m) => <Badge variant={BADGE_TONE[TONE[m.type] ?? 'neutral']} label={titleCase(m.type)} /> },
    { key: 'quantity', header: 'Qty', align: 'right', cell: (m) => <Signed value={m.quantity}>{m.quantity > 0 ? '+' : ''}{number(m.quantity)} {m.ingredient?.unit}</Signed> },
    { key: 'value', header: 'Value', align: 'right', cell: (m) => money(m.value) },
    { key: 'balanceAfter', header: 'Balance', align: 'right', cell: (m) => number(m.balanceAfter) },
    {
      key: 'ref', header: 'Reference', cell: (m) => (
        <VStack gap={0.5} maxWidth={224}>
          <Text size="sm" weight="medium">{m.refNumber ?? '—'}{m.batchNo ? ` · ${m.batchNo}` : ''}</Text>
          {m.reason && <Text type="supporting" size="sm" maxLines={1}>{m.reason}</Text>}
        </VStack>
      ),
    },
    { key: 'user', header: 'By', cell: (m) => <Text type="supporting" size="sm">{m.user?.name ?? 'System'}</Text> },
  ];
  return (
    <DataTable columns={columns} rows={rows} loading={list.isLoading} error={list.error} meta={list.meta} onPage={list.setPage} hidden={list.view.hidden} dense />
  );
}
