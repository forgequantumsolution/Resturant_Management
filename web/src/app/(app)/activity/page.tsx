'use client';
import { Badge } from '@astryxdesign/core/Badge';
import { Code } from '@astryxdesign/core/Code';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { VStack } from '@astryxdesign/core/Stack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { HStack } from '@astryxdesign/core/Stack';
import { Table, TableBody, TableCell, TableHeader, TableHeaderCell, TableRow } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { ScrollText } from 'lucide-react';
import { useState } from 'react';
import { DataTable, type Column } from '@/components/common/data-table';
import { EmptyState, KeyValue, PageHeader } from '@/components/common/page';
import { useApi, useList } from '@/hooks/use-list';
import { csvColumns } from '@/lib/csv';
import { dateTime } from '@/lib/format';
import { titleCase } from '@/lib/utils';

interface Log { _id: string; userName?: string; module: string; action: string; entityId?: string; summary?: string; before?: unknown; after?: unknown; ip?: string; createdAt: string }

const ACTION_TONE: Record<string, 'success' | 'error' | 'warning' | 'info' | 'neutral'> = { create: 'success', delete: 'error', deactivate: 'error', cancel: 'error', refund: 'warning', update: 'info', approve: 'success', reject: 'error' };

const COLUMNS: Column<Log>[] = [
  { key: 'at', header: 'Time', cell: (r) => <Text textWrap="nowrap">{dateTime(r.createdAt)}</Text>, csv: (r) => dateTime(r.createdAt) },
  { key: 'user', header: 'User', cell: (r) => <Text weight="medium">{r.userName ?? 'System'}</Text>, csv: (r) => r.userName ?? 'System' },
  { key: 'module', header: 'Module', cell: (r) => <Badge label={titleCase(r.module)} />, csv: (r) => titleCase(r.module) },
  { key: 'action', header: 'Action', cell: (r) => <Badge variant={ACTION_TONE[r.action] ?? 'neutral'} label={titleCase(r.action)} />, csv: (r) => titleCase(r.action) },
  { key: 'summary', header: 'Summary', cell: (r) => <Text maxLines={1}>{r.summary ?? '—'}</Text> },
  { key: 'ip', header: 'IP', cell: (r) => <Code color="secondary">{r.ip?.replace('::ffff:', '') ?? '—'}</Code>, csv: (r) => r.ip?.replace('::ffff:', '') ?? '' },
];

export default function ActivityPage() {
  const list = useList<Log>('/activity-logs', { range: 'week' }, { limit: 30, view: 'activity' });
  const modules = useApi<string[]>(['/activity-logs/modules'], '/activity-logs/modules');
  const [open, setOpen] = useState<Log | null>(null);

  return (
    <>
      <PageHeader
        title="Activity log" description="Audit trail of every important change: who, what, when, and from where."
        view={list.view} searchPlaceholder="Search summary, user, record id…" columns={COLUMNS}
        filters={[
          { name: 'range', label: 'Period', type: 'dateRange', presets: ['today', 'week', 'month'] },
          { name: 'module', label: 'Module', hasSearch: true, options: (modules.data ?? []).map((m) => ({ value: m, label: titleCase(m) })) },
        ]}
        exportCsv={{ path: '/activity-logs', filename: 'activity-log', columns: csvColumns(COLUMNS) }}
      />
      <DataTable
        dense rows={list.items} loading={list.isLoading} error={list.error} onRetry={list.refetch} meta={list.meta} onPage={list.setPage}
        onRowClick={setOpen} hidden={list.view.hidden} columns={COLUMNS}
        empty={<EmptyState icon={ScrollText} title="No activity in this period" />}
      />
      <Dialog isOpen={!!open} onOpenChange={(o) => !o && setOpen(null)} width={960} maxHeight="90dvh">
        {open && (
          <VStack gap={4}>
            <DialogHeader title={open.summary ?? titleCase(open.action)} subtitle={`${titleCase(open.module)} · ${dateTime(open.createdAt)}`} onOpenChange={(o) => !o && setOpen(null)} />
            <KeyValue cols={4} items={[['User', open.userName ?? 'System'], ['Action', titleCase(open.action)], ['Record', <Code key="e" color="secondary">{open.entityId ?? '—'}</Code>], ['IP address', open.ip?.replace('::ffff:', '') ?? '—']]} />
            <Diff before={open.before} after={open.after} />
          </VStack>
        )}
      </Dialog>
    </>
  );
}

const IGNORE = new Set(['_id', 'createdAt', 'updatedAt', '__v', 'restaurant', 'branch']);

function Diff({ before, after }: { before: unknown; after: unknown }) {
  if (!before && !after) return <EmptyState title="No field-level data recorded for this action" isCompact />;
  const b = (before ?? {}) as Record<string, unknown>;
  const a = (after ?? {}) as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => !IGNORE.has(k));
  const fmt = (v: unknown) => (v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v, null, 2) : String(v));
  const changed = keys.filter((k) => fmt(b[k]) !== fmt(a[k]));
  const rows = [...changed, ...keys.filter((k) => !changed.includes(k))];
  const value = (v: unknown, diff: boolean) => <Text size="sm" color={diff ? 'primary' : 'secondary'} wordBreak="break-all"><Code size="inherit" color="inherit">{fmt(v) || '—'}</Code></Text>;
  return (
    <VStack isScrollable height="55dvh">
      <Table density="compact" dividers="rows" verticalAlign="top">
        <TableHeader>
          <TableRow isHeaderRow><TableHeaderCell>Field</TableHeaderCell><TableHeaderCell>Previous value</TableHeaderCell><TableHeaderCell>Updated value</TableHeaderCell></TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((k) => {
            const diff = changed.includes(k);
            return (
              <TableRow key={k}>
                <TableCell>
                  <HStack gap={1.5} align="center">
                    <Text size="sm" weight={diff ? 'semibold' : 'normal'} color={diff ? 'primary' : 'secondary'}>{k}</Text>
                    {diff && <StatusDot variant="accent" label="Changed" />}
                  </HStack>
                </TableCell>
                <TableCell>{value(b[k], diff && before !== undefined)}</TableCell>
                <TableCell>{value(a[k], diff && after !== undefined)}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </VStack>
  );
}
