'use client';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { DropdownMenu, DropdownMenuItem } from '@astryxdesign/core/DropdownMenu';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Grid } from '@astryxdesign/core/Grid';
import { Selector } from '@astryxdesign/core/Selector';
import { Icon } from '@astryxdesign/core/Icon';
import { List, ListItem } from '@astryxdesign/core/List';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Table, TableBody, TableCell, TableFooter, TableHeader, TableHeaderCell, TableRow } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { BarChart3, Download, FileDown, FileSpreadsheet, FileText, Printer } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { toast } from '@/lib/toast';
import { BarsChart, TrendChart } from '@/components/charts/charts';
import { DateRangeFilter, rangeLabel, type RangeValue } from '@/components/common/date-range';
import { EmptyState, ErrorState, LoadingBlock, PageHeader, Panel, StatCard } from '@/components/common/page';
import { useApi } from '@/hooks/use-list';
import { download, errorMessage } from '@/lib/api';
import { useAuth, useBranch, useCan } from '@/lib/auth-store';
import { date, money, number } from '@/lib/format';

interface Column { key: string; label: string; type?: 'text' | 'number' | 'money' | 'date' | 'percent' }
interface Report { title: string; columns: Column[]; rows: Record<string, unknown>[]; totals?: Record<string, unknown>; summary?: { label: string; value: number | string; type?: string }[] }

const GROUPS: { label: string; keys: string[] }[] = [
  { label: 'Sales', keys: ['sales', 'items', 'categories', 'branches', 'payments', 'tax'] },
  { label: 'Inventory', keys: ['inventory-valuation', 'stock-movement', 'wastage', 'food-cost'] },
  { label: 'Purchasing', keys: ['purchases', 'suppliers'] },
  { label: 'People', keys: ['attendance', 'payroll', 'customers'] },
  { label: 'Finance', keys: ['pnl', 'expenses'] },
];

function formatCell(v: unknown, type?: Column['type']) {
  if (v === null || v === undefined || v === '') return '—';
  if (type === 'money') return money(Number(v));
  if (type === 'percent') return `${Number(v).toFixed(1)}%`;
  if (type === 'number') return number(Number(v));
  if (type === 'date') return date(v as string);
  return String(v);
}

/** True when the viewport is at least `px` wide (side list vs. dropdown report picker). */
function useWide(px: number) {
  const [wide, setWide] = useState(true);
  useEffect(() => {
    const m = window.matchMedia(`(min-width: ${px}px)`);
    const on = () => setWide(m.matches);
    on(); m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [px]);
  return wide;
}

function ReportsView() {
  const params = useSearchParams();
  const router = useRouter();
  const key = params.get('r') ?? 'sales';
  const [range, setRange] = useState<RangeValue>({ range: 'month' });
  const [groupBy, setGroupBy] = useState(params.get('groupBy') ?? 'day');
  const [scope, setScope] = useState<'branch' | 'all'>('branch');
  const [busy, setBusy] = useState<string | null>(null);
  const profile = useAuth((s) => s.profile);
  const branch = useBranch();
  const canExport = useCan('reports', 'export');
  const canPrint = useCan('reports', 'print') || canExport;

  const catalog = useApi<{ key: string; title: string }[]>(['/reports/catalog'], '/reports/catalog');
  const filters = { ...range, branch: scope === 'all' ? 'all' : undefined, groupBy: key === 'sales' ? groupBy : undefined };
  const q = useApi<Report>([`/reports/${key}`], `/reports/${key}`, filters);
  const r = q.data;
  const titleOf = (k: string) => catalog.data?.find((c) => c.key === k)?.title ?? k;
  const wide = useWide(1100);
  const available = (keys: string[]) => keys.filter((k) => !catalog.data || catalog.data.some((c) => c.key === k));
  const select = (k: string) => router.replace(`/reports?r=${k}${k === 'sales' ? `&groupBy=${groupBy}` : ''}`);

  const exportAs = async (format: 'pdf' | 'xlsx' | 'csv') => {
    setBusy(format);
    try { await download(`/reports/${key}`, { ...filters, format }); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(null); }
  };

  const context = `${profile?.restaurant.name ?? ''} · ${scope === 'all' ? 'All branches' : branch?.name ?? ''} · ${rangeLabel(range)}`;
  return (
    <VStack gap={4}>
      <PageHeader
        title="Reports & analytics" description="Every figure is computed live from orders, stock movements, purchases, payroll and expenses."
        actions={<>
          {canPrint && <Button label="Print" icon={<Icon icon={Printer} />} onClick={() => window.print()} isDisabled={!r} />}
          {canExport && (
            <DropdownMenu alignment="end" renderTrigger={(p) => <IconButton {...p} label="Download report" tooltip="Download" variant="primary" icon={<Icon icon={Download} />} isLoading={!!busy} isDisabled={!r} />}>
              <DropdownMenuItem label="PDF" icon={FileText} onClick={() => exportAs('pdf')} />
              <DropdownMenuItem label="Excel" icon={FileSpreadsheet} onClick={() => exportAs('xlsx')} />
              <DropdownMenuItem label="CSV" icon={FileDown} onClick={() => exportAs('csv')} />
            </DropdownMenu>
          )}
        </>}
      />
      <HStack gap={4} align="start">
        {wide && (
        <Card padding={2} width={240}>
          <VStack gap={2}>
            {GROUPS.map((g) => (
              <List key={g.label} density="compact" header={<Text type="supporting" size="sm" weight="semibold">{g.label}</Text>}>
                {available(g.keys).map((k) => (
                  <ListItem key={k} isSelected={k === key} onClick={() => select(k)} startContent={<Icon icon={BarChart3} size="sm" color={k === key ? 'accent' : 'secondary'} />}
                    label={catalog.isLoading ? <Skeleton width={112} height={16} /> : titleOf(k)} />
                ))}
              </List>
            ))}
          </VStack>
        </Card>
        )}

        <StackItem size="fill">
          <VStack gap={4}>
            <Card padding={3}>
              <HStack gap={2} align="center" wrap="wrap" justify="between">
                <HStack gap={2} align="center" wrap="wrap">
                  {!wide && (
                    <Selector label="Report" isLabelHidden size="sm" width={240} value={key} onChange={(v) => v && select(v)} hasSearch
                      options={GROUPS.map((g) => ({ type: 'section' as const, title: g.label, options: available(g.keys).map((k) => ({ value: k, label: titleOf(k) })) }))} />
                  )}
                  <DateRangeFilter value={range} onChange={setRange} presets={['today', 'week', 'month', 'year']} />
                  {key === 'sales' && (
                    <SegmentedControl label="Group by" size="sm" value={groupBy} onChange={setGroupBy}>
                      {['day', 'week', 'month', 'year'].map((g) => <SegmentedControlItem key={g} value={g} label={g[0].toUpperCase() + g.slice(1)} />)}
                    </SegmentedControl>
                  )}
                  {(profile?.branches.length ?? 0) > 1 && (
                    <SegmentedControl label="Branch scope" size="sm" value={scope} onChange={(v) => setScope(v as 'branch' | 'all')}>
                      <SegmentedControlItem value="branch" label={branch?.name ?? 'This branch'} />
                      <SegmentedControlItem value="all" label="All branches" />
                    </SegmentedControl>
                  )}
                </HStack>
              </HStack>
            </Card>

            {q.error ? <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card> : (
              // astryx-exception: print-area is the hook for the @media print rule in globals.css that prints only the report
              <VStack gap={4} className="print-area">
                {r?.summary && (
                  <Grid columns={{ minWidth: 200, max: 4 }} gap={3}>
                    {r.summary.map((s) => <StatCard key={s.label} label={s.label} value={s.type === 'money' ? money(Number(s.value), true) : s.type === 'percent' ? `${s.value}%` : s.value} tone={s.label.toLowerCase().includes('profit') ? (Number(s.value) >= 0 ? 'success' : 'danger') : 'neutral'} />)}
                  </Grid>
                )}
                {r && <ReportChart reportKey={key} report={r} />}
                <ReportTable report={r} context={context} loading={q.isLoading || q.isFetching && !r} />
              </VStack>
            )}
          </VStack>
        </StackItem>
      </HStack>
    </VStack>
  );
}

function ReportChart({ reportKey, report }: { reportKey: string; report: Report }) {
  if (!report.rows.length) return null;
  let chart: React.ReactNode = null;
  if (reportKey === 'sales') chart = <TrendChart data={report.rows.map((x) => ({ label: String(x.period), sales: Number(x.total), orders: Number(x.orders) }))} height={240} />;
  else if (reportKey === 'items') chart = <BarsChart data={report.rows.slice(0, 12).map((x) => ({ name: String(x.item).slice(0, 14), revenue: x.revenue }))} x="name" y="revenue" name="Revenue" height={240} />;
  else if (reportKey === 'categories') chart = <BarsChart data={report.rows.map((x) => ({ name: String(x.category).replace('Main Course · ', ''), revenue: x.revenue }))} x="name" y="revenue" name="Revenue" height={240} color="var(--chart-1)" />;
  else if (reportKey === 'branches') chart = <BarsChart data={report.rows} x="branch" y="total" name="Sales" height={220} />;
  else if (reportKey === 'pnl') chart = <BarsChart data={report.rows.filter((x) => x.group !== 'Subtotal' && x.group !== 'Result').map((x) => ({ name: String(x.line).replace('Expense · ', '').slice(0, 16), amount: Math.abs(Number(x.amount)) }))} x="name" y="amount" name="Amount" height={240} color="var(--chart-4)" />;
  else if (reportKey === 'expenses') {
    const by = new Map<string, number>();
    report.rows.forEach((x) => by.set(String(x.category), (by.get(String(x.category)) ?? 0) + Number(x.amount)));
    chart = <BarsChart data={[...by.entries()].map(([name, amount]) => ({ name: name.replace('_', ' ').toLowerCase(), amount }))} x="name" y="amount" name="Spend" height={220} color="var(--chart-4)" />;
  }
  if (!chart) return null;
  return <Panel title="Visual summary">{chart}</Panel>;
}

function ReportTable({ report, loading, context }: { report?: Report; loading: boolean; context: string }) {
  if (loading || !report) return <Card><LoadingBlock rows={8} /></Card>;
  const numeric = (c: Column) => ['money', 'number', 'percent'].includes(c.type ?? '');
  const cell = (c: Column, content: React.ReactNode, strong?: boolean) => (
    <TableCell key={c.key}>
      <Text weight={strong ? 'semibold' : undefined} hasTabularNumbers={numeric(c)} textWrap="nowrap" justify={numeric(c) ? 'end' : 'start'} display="block">{content}</Text>
    </TableCell>
  );
  return (
    <Panel title={report.title} description={`${context} · ${report.rows.length} rows`} padding={0}>
      {!report.rows.length ? <EmptyState title="No data for this period" description="Try a wider date range or another branch." /> : (
        <Table density="compact" isStriped>
          <TableHeader>
            <TableRow isHeaderRow>{report.columns.map((c) => <TableHeaderCell key={c.key}><Text justify={numeric(c) ? 'end' : 'start'} display="block" textWrap="nowrap">{c.label}</Text></TableHeaderCell>)}</TableRow>
          </TableHeader>
          <TableBody>
            {report.rows.map((row, i) => {
              const strong = row.group === 'Subtotal' || row.group === 'Result';
              return <TableRow key={i}>{report.columns.map((c) => cell(c, formatCell(row[c.key], c.type), strong))}</TableRow>;
            })}
          </TableBody>
          {report.totals && (
            <TableFooter>
              <TableRow>{report.columns.map((c) => cell(c, report.totals![c.key] === undefined ? '' : typeof report.totals![c.key] === 'string' ? String(report.totals![c.key]) : formatCell(report.totals![c.key], c.type), true))}</TableRow>
            </TableFooter>
          )}
        </Table>
      )}
    </Panel>
  );
}

export default function ReportsPage() { return <Suspense><ReportsView /></Suspense>; }
