'use client';
import { Card } from '@astryxdesign/core/Card';
import { Link } from '@astryxdesign/core/Link';
import { Pagination } from '@astryxdesign/core/Pagination';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import * as React from 'react';
import type { Meta } from '@/lib/api';
import { EmptyState, ErrorState } from './page';

export interface Column<T> {
  key: string;
  header: React.ReactNode;
  cell?: (row: T) => React.ReactNode;
  align?: 'left' | 'right' | 'center';
  /** Fixed pixel width for narrow columns (actions, status). */
  width?: number;
  /** @deprecated kept for call-site compatibility; Astryx tables scroll sideways on narrow screens. */
  hideBelow?: 'sm' | 'md' | 'lg';
  className?: string;
  /** Cell text for the CSV download, when the field itself is not readable. */
  csv?: (row: T) => unknown;
}

interface Props<T> {
  columns: Column<T>[];
  rows: T[];
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  meta?: Meta;
  onPage?: (p: number) => void;
  /** Opens the row: the first column's content becomes a link that calls it. */
  onRowClick?: (row: T) => void;
  rowKey?: (row: T) => string;
  search?: string;
  onSearch?: (s: string) => void;
  searchPlaceholder?: string;
  toolbar?: React.ReactNode;
  /** Hides the columns the user turned off in the page header's column settings. */
  hidden?: string[];
  empty?: React.ReactNode;
  dense?: boolean;
  className?: string;
}

const ALIGN = { left: 'start', right: 'end', center: 'center' } as const;
type Row = Record<string, unknown>;

/** The standard list table: search, filters slot, loading skeletons, empty/error states and pagination. */
export function DataTable<T>({ columns, rows, loading, error, onRetry, meta, onPage, onRowClick, rowKey, search, onSearch, searchPlaceholder = 'Search…', toolbar, empty, dense, hidden }: Props<T>) {
  const skeleton = loading && !rows.length;
  const data = (skeleton ? Array.from({ length: 6 }, (_, i) => ({ __skeleton: i })) : rows) as unknown as Row[];
  const cols: TableColumn<Row>[] = columns.filter((c) => !hidden?.includes(c.key)).map((c, ci) => ({
    key: c.key,
    header: c.header,
    align: c.align ? ALIGN[c.align] : undefined,
    width: c.width ? pixel(c.width) : proportional(ci === 0 ? 2 : 1, { minWidth: ci === 0 ? 170 : 120 }),
    renderCell: (r: Row) => {
      if ('__skeleton' in r) return <Skeleton height={16} width="70%" index={r.__skeleton as number} />;
      const content = c.cell ? c.cell(r as T) : ((r[c.key] as React.ReactNode) ?? '—');
      if (ci === 0 && onRowClick) return <Link color="primary" weight="medium" onClick={() => onRowClick(r as T)}>{content}</Link>;
      return c.align === 'right' && typeof content !== 'object' ? <Text hasTabularNumbers>{content}</Text> : content;
    },
  }));
  const idKey = (r: Row) => ('__skeleton' in r ? `s${r.__skeleton}` : rowKey ? rowKey(r as T) : String(r._id ?? JSON.stringify(r).slice(0, 64)));
  return (
    <Card padding={0}>
      {(onSearch || toolbar) && (
        <HStack gap={2} padding={3} align="center" wrap="wrap" justify="between">
          {onSearch && <TextInput label="Search" isLabelHidden startIcon="search" value={search ?? ''} onChange={onSearch} placeholder={searchPlaceholder} hasClear width={288} size="sm" />}
          {toolbar && <HStack gap={2} align="center" wrap="wrap">{toolbar}</HStack>}
        </HStack>
      )}
      <Table
        data={data}
        columns={cols}
        idKey={idKey}
        hasHover={!!onRowClick}
        density={dense ? 'compact' : 'balanced'}
        emptyState={error ? <ErrorState error={error} onRetry={onRetry} /> : (empty ?? <EmptyState isCompact />)}
      />
      {meta && meta.pages > 1 && onPage && (
        <HStack gap={3} padding={3} justify="between" align="center" wrap="wrap">
          <Text type="supporting" hasTabularNumbers>{(meta.page - 1) * meta.limit + 1}–{Math.min(meta.page * meta.limit, meta.total)} of {meta.total}</Text>
          <Pagination page={meta.page} totalPages={meta.pages} totalItems={meta.total} pageSize={meta.limit} onChange={onPage} variant="compact" size="sm" />
        </HStack>
      )}
      {!!error && rows.length > 0 && <VStack padding={3}><ErrorState error={error} onRetry={onRetry} /></VStack>}
    </Card>
  );
}
