'use client';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Icon } from '@astryxdesign/core/Icon';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Table, pixel, type TableColumn } from '@astryxdesign/core/Table';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { ClipboardCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import { confirm } from '@/components/common/confirm';
import { DataTable, type Column } from '@/components/common/data-table';
import { Panel } from '@/components/common/page';
import { useApi, useList } from '@/hooks/use-list';
import { useMutate } from '@/hooks/use-mutate';
import { api } from '@/lib/api';
import { useCan } from '@/lib/auth-store';
import { dateTime, money, number } from '@/lib/format';
import type { StockRow } from '@/lib/types';
import { Signed } from './signed';

interface Audit { _id: string; number: string; notes?: string; lines: { name: string; unit: string; systemQty: number; countedQty: number; variance: number; varianceValue: number }[]; totalVarianceValue: number; user?: { name: string }; createdAt: string }

export function AuditTab() {
  const canApprove = useCan('inventory', 'approve');
  const stock = useApi<StockRow[]>(['/inventory/stock'], '/inventory/stock');
  const history = useList<Audit>('/inventory/audits', {}, { limit: 10 });
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState('');
  const [filter, setFilter] = useState('');
  const rows = (stock.data ?? []).filter((r) => !filter || r.name.toLowerCase().includes(filter.toLowerCase()) || r.category.toLowerCase().includes(filter.toLowerCase()));
  const counted = useMemo(() => Object.entries(counts).filter(([, v]) => v !== ''), [counts]);
  const totalVariance = counted.reduce((a, [id, v]) => { const r = stock.data?.find((x) => x._id === id); return a + (r ? (Number(v) - r.quantity) * r.avgCost : 0); }, 0);
  const m = useMutate(() => api.post('/inventory/audits', { notes: notes || undefined, counts: counted.map(([ingredient, v]) => ({ ingredient, countedQty: Number(v) })) }), {
    success: 'Stock audit posted; system stock reconciled', invalidate: ['/inventory'], onSuccess: () => { setCounts({}); setNotes(''); },
  });

  const varianceOf = (r: StockRow) => { const v = counts[r._id]; return v !== undefined && v !== '' ? Number(v) - r.quantity : null; };
  const countCols: TableColumn<StockRow & Record<string, unknown>>[] = [
    { key: 'name', header: 'Ingredient', renderCell: (r) => <HStack gap={1.5} align="center" wrap="wrap"><Text weight="medium">{r.name}</Text><Text type="supporting" size="sm">{r.category}</Text></HStack> },
    { key: 'system', header: 'System qty', align: 'end', renderCell: (r) => <Text hasTabularNumbers>{number(r.quantity)} {r.unit}</Text> },
    { key: 'counted', header: 'Counted', align: 'end', width: pixel(152), renderCell: (r) => <TextInput label={`Counted ${r.name}`} isLabelHidden size="sm" inputMode="decimal" width={128} value={counts[r._id] ?? ''} onChange={(v) => setCounts({ ...counts, [r._id]: v })} /> },
    { key: 'variance', header: 'Variance', align: 'end', renderCell: (r) => { const v = varianceOf(r); return <Signed value={v}>{v === null ? '—' : `${v > 0 ? '+' : ''}${number(Math.round(v * 1000) / 1000)}`}</Signed>; } },
    { key: 'value', header: 'Value', align: 'end', renderCell: (r) => { const v = varianceOf(r); return <Text type="supporting" hasTabularNumbers>{v === null ? '—' : money(v * r.avgCost)}</Text>; } },
  ];

  const historyCols: Column<Audit>[] = [
    { key: 'number', header: 'Audit', cell: (a) => <Text weight="medium">{a.number}</Text> },
    { key: 'createdAt', header: 'Date', cell: (a) => dateTime(a.createdAt) },
    { key: 'lines', header: 'Items counted', align: 'right', cell: (a) => a.lines.length },
    { key: 'var', header: 'Items with variance', align: 'right', cell: (a) => a.lines.filter((l) => l.variance !== 0).length },
    { key: 'total', header: 'Variance value', align: 'right', cell: (a) => <Signed value={a.totalVarianceValue}>{money(a.totalVarianceValue)}</Signed> },
    { key: 'user', header: 'By', cell: (a) => a.user?.name ?? '—' },
  ];

  return (
    <VStack gap={4}>
      {canApprove && (
        <Panel
          title="Physical stock count"
          description="Enter counted quantities; only items you count are reconciled. Variances post as AUDIT movements."
          action={<TextInput label="Filter items" isLabelHidden startIcon="search" size="sm" width={224} placeholder="Filter items…" value={filter} onChange={setFilter} hasClear />}
          gap={4}
        >
          {stock.isLoading ? <Skeleton height={256} /> : (
            <Card padding={0}>
              <VStack isScrollable height={448}>
                <Table data={rows as (StockRow & Record<string, unknown>)[]} columns={countCols} idKey="_id" density="compact" />
              </VStack>
            </Card>
          )}
          <HStack gap={3} align="center" wrap="wrap">
            <TextInput label="Notes" isLabelHidden width={448} placeholder="Notes (e.g. Month-end count, walk-in & dry store)" value={notes} onChange={setNotes} />
            <StackItem size="fill">
              <HStack gap={1} justify="end" align="center">
                <Text>{counted.length} counted · variance</Text>
                <Signed value={counted.length ? totalVariance : null}><Text weight="bold" hasTabularNumbers>{money(totalVariance)}</Text></Signed>
              </HStack>
            </StackItem>
            <Button
              label="Post audit" variant="primary" icon={<Icon icon={ClipboardCheck} />} isDisabled={!counted.length} isLoading={m.isPending}
              onClick={async () => { if ((await confirm({ title: 'Post stock audit?', description: `${counted.length} items will be reconciled to counted quantities. This cannot be undone.`, confirmLabel: 'Post audit' })) !== false) m.mutate(undefined); }}
            />
          </HStack>
        </Panel>
      )}
      <VStack gap={2}>
        <Heading level={3}>Audit history</Heading>
        <DataTable columns={historyCols} rows={history.items} loading={history.isLoading} error={history.error} meta={history.meta} onPage={history.setPage} dense />
      </VStack>
    </VStack>
  );
}
