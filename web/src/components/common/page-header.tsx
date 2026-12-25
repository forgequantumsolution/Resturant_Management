'use client';
import { Button } from '@astryxdesign/core/Button';
import { CheckboxList, CheckboxListItem } from '@astryxdesign/core/CheckboxList';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Popover } from '@astryxdesign/core/Popover';
import { Selector } from '@astryxdesign/core/Selector';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Token } from '@astryxdesign/core/Token';
import { Download, Filter, Plus, Settings2, type LucideIcon } from 'lucide-react';
import * as React from 'react';
import { useState } from 'react';
import type { ListViewApi } from '@/hooks/use-list-view';
import { api, errorMessage, type Query } from '@/lib/api';
import { downloadCsv, type CsvColumn } from '@/lib/csv';
import { toast } from '@/lib/toast';
import { DateRangeFilter, rangeLabel } from './date-range';

export type FilterDef =
  | { name: string; label: string; type?: 'select'; options: { value: string; label: string }[]; hasSearch?: boolean }
  | { name: 'range'; label: string; type: 'dateRange'; presets?: string[] };

export interface HeaderAction { label: string; icon?: LucideIcon; onClick?: () => void; href?: string; isHidden?: boolean; isLoading?: boolean }

interface Props {
  title: React.ReactNode;
  description?: React.ReactNode;
  /** The list view (from useList(..., { view }) or useListView) the search box, filters and column settings drive. */
  view?: ListViewApi;
  searchPlaceholder?: string;
  filters?: FilterDef[];
  /** Columns the settings button can show or hide. */
  columns?: { key: string; header: React.ReactNode }[];
  /** The main "add" button. */
  primary?: HeaderAction;
  /** A custom main control (e.g. a dropdown of ways to add), shown where the primary button goes. */
  primaryControl?: React.ReactNode;
  /** Download the list as CSV: every row matching the current search and filters (up to 2,000). */
  exportCsv?: { path: string; filename: string; columns: CsvColumn<any>[]; query?: Query };
  /** Anything else for the right side, shown before the standard buttons (e.g. a secondary action). */
  actions?: React.ReactNode;
  children?: React.ReactNode;
}

/**
 * The standard page header: title on the left; search, the main action, column settings, Filters and download on the right.
 * Active filters show as removable chips under it. State lives in the Redux list-view store, so it survives navigation.
 */
export function PageHeader({ title, description, view, searchPlaceholder = 'Search…', filters, columns, primary, primaryControl, exportCsv, actions, children }: Props) {
  const active = filters && view ? activeFilters(filters, view) : [];
  const hasTools = !!(view || primary || primaryControl || exportCsv || actions);
  return (
    <VStack gap={3} paddingBlockEnd={5}>
      <HStack gap={3} justify="between" align="center" wrap="wrap">
        <VStack gap={1}>
          <Heading level={1}>{title}</Heading>
          {description && <Text type="supporting">{description}</Text>}
          {children}
        </VStack>
        {hasTools && (
          <HStack gap={2} align="center" wrap="wrap" justify="end">
            {actions}
            {view && <TextInput label="Search" isLabelHidden startIcon="search" width={280} placeholder={searchPlaceholder} value={view.search} onChange={view.setSearch} hasClear />}
            {primary && !primary.isHidden && <Button label={primary.label} variant="primary" icon={<Icon icon={primary.icon ?? Plus} />} onClick={primary.onClick} href={primary.href} isLoading={primary.isLoading} />}
            {primaryControl}
            {view && columns && columns.length > 1 && <ColumnSettings view={view} columns={columns} />}
            {view && filters && filters.length > 0 && <FiltersButton view={view} filters={filters} count={active.length} />}
            {exportCsv && <ExportButton view={view} {...exportCsv} />}
          </HStack>
        )}
      </HStack>
      {view && active.length > 0 && (
        <HStack gap={2} align="center" wrap="wrap">
          <Text type="supporting" size="sm">Filtered by</Text>
          {active.map((f) => <Token key={f.name} size="sm" label={`${f.label}: ${f.value}`} onRemove={() => f.clear()} />)}
          <Button label="Clear all" variant="ghost" size="sm" onClick={view.reset} />
        </HStack>
      )}
    </VStack>
  );
}

/** Filters that differ from the page's defaults, as readable chips. */
function activeFilters(filters: FilterDef[], view: ListViewApi) {
  const out: { name: string; label: string; value: string; clear: () => void }[] = [];
  for (const f of filters) {
    if (f.type === 'dateRange') {
      const v = { range: view.filters.range, from: view.filters.from, to: view.filters.to };
      const d = view.defaults;
      if (v.range === d.range && v.from === d.from && v.to === d.to) continue;
      if (!v.range && !v.from) continue;
      out.push({ name: 'range', label: f.label, value: rangeLabel(v), clear: () => view.setFilters({ range: d.range, from: d.from, to: d.to }) });
      continue;
    }
    const v = view.filters[f.name];
    if (v === undefined || v === view.defaults[f.name]) continue;
    out.push({ name: f.name, label: f.label, value: f.options.find((o) => o.value === v)?.label ?? v, clear: () => view.setFilter(f.name, view.defaults[f.name]) });
  }
  return out;
}

const ANY = '__any';

function FiltersButton({ view, filters, count }: { view: ListViewApi; filters: FilterDef[]; count: number }) {
  return (
    <Popover
      label="Filters" placement="below" alignment="end" width={340}
      content={
        <VStack gap={3} padding={1}>
          <HStack justify="between" align="center">
            <Text weight="semibold">Filters</Text>
            <Button label="Reset" variant="ghost" size="sm" onClick={view.reset} isDisabled={count === 0} />
          </HStack>
          {filters.map((f) => f.type === 'dateRange' ? (
            <VStack key={f.name} gap={1}>
              <Text size="sm" weight="medium">{f.label}</Text>
              <DateRangeFilter isCompact presets={f.presets} value={{ range: view.filters.range, from: view.filters.from, to: view.filters.to }} onChange={(v) => view.setFilters({ range: v.range, from: v.from, to: v.to })} />
            </VStack>
          ) : (
            <Selector
              key={f.name} label={f.label} width="100%" hasSearch={f.hasSearch ?? f.options.length > 8}
              options={[{ value: ANY, label: 'Any' }, ...f.options]}
              value={view.filters[f.name] ?? ANY} onChange={(v) => view.setFilter(f.name, !v || v === ANY ? undefined : v)}
            />
          ))}
        </VStack>
      }
    >
      {(p) => <Button {...p} label={count ? `Filters (${count})` : 'Filters'} icon={<Icon icon={Filter} />} />}
    </Popover>
  );
}

function ColumnSettings({ view, columns }: { view: ListViewApi; columns: { key: string; header: React.ReactNode }[] }) {
  const named = columns.filter((c) => typeof c.header === 'string' && c.header);
  const shown = named.map((c) => c.key).filter((k) => !view.hidden.includes(k));
  return (
    <Popover
      label="Columns" placement="below" alignment="end" width={260}
      content={
        <VStack gap={2} padding={1}>
          <HStack justify="between" align="center">
            <Text weight="semibold">Columns</Text>
            <Button label="Show all" variant="ghost" size="sm" onClick={() => view.setHidden([])} isDisabled={!view.hidden.length} />
          </HStack>
          <CheckboxList label="Visible columns" isLabelHidden value={shown} onChange={(vals) => vals.length && view.setHidden(named.map((c) => c.key).filter((k) => !vals.includes(k)))}>
            {named.map((c) => <CheckboxListItem key={c.key} value={c.key} label={c.header as string} />)}
          </CheckboxList>
        </VStack>
      }
    >
      {(p) => <IconButton {...p} label="Column settings" tooltip="Columns" variant="primary" icon={<Icon icon={Settings2} />} />}
    </Popover>
  );
}

function ExportButton({ view, path, filename, columns, query }: { view?: ListViewApi; path: string; filename: string; columns: CsvColumn<any>[]; query?: Query }) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const r = await api.get<never[]>(path, { ...query, ...(view?.filters ?? {}), search: view?.search || undefined, page: 1, limit: 2000 });
      const visible = view ? columns.filter((c) => !view.hidden.includes(c.key)) : columns;
      downloadCsv(filename, r.data, visible);
      toast.success(`Downloaded ${r.data.length} row${r.data.length === 1 ? '' : 's'}`);
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };
  return <IconButton label="Download CSV" tooltip="Download CSV" variant="primary" icon={<Icon icon={Download} />} isLoading={busy} onClick={run} />;
}

