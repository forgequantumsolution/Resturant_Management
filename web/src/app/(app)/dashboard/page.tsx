'use client';
import {
  AlertTriangle, Armchair, CalendarClock, CheckCircle2, ChefHat, Clock, IndianRupee, Package, ReceiptText, ShoppingBag, TrendingUp, Users, Wallet, XCircle,
} from 'lucide-react';
import { Card } from '@astryxdesign/core/Card';
import { ClickableCard } from '@astryxdesign/core/ClickableCard';
import { Grid } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
import { Link } from '@astryxdesign/core/Link';
import { List, ListItem } from '@astryxdesign/core/List';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import type { LucideIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { BarsChart, DonutChart, TrendChart } from '@/components/charts/charts';
import { DateRangeFilter, rangeLabel, type RangeValue } from '@/components/common/date-range';
import { EmptyState, ErrorState, ICON_TONE, PageHeader, Panel, StatCard, type Tone } from '@/components/common/page';
import { useApi } from '@/hooks/use-list';
import { useRealtime } from '@/hooks/use-realtime';
import { useAuth } from '@/lib/auth-store';
import { money, moneyCompact, number } from '@/lib/format';
import { titleCase } from '@/lib/utils';

interface Dashboard {
  sales: { gross: number; net: number; tax: number; discount: number; service: number; orders: number; guests: number; avgOrderValue: number };
  orders: { total: number; pending: number; completed: number; cancelled: number; inKitchen: number };
  expenses: number; cogs: number; wastage: number; profit: number; foodCostPercent: number;
  inventory: { value: number; low: number; out: number };
  tables: { total: number; occupied: number; reserved: number; available: number; cleaning: number; occupancy: number };
  reservations: { total: number; guests: number };
  staff: { total: number; present: number; late: number; absent: number };
  topItems: { name: string; qty: number; revenue: number }[];
  topCategories: { name: string; revenue: number; qty: number }[];
  trend: { label: string; sales: number; orders: number }[];
  monthly: { month: string; revenue: number; orders: number }[];
  paymentMethods: { method: string; amount: number; count: number }[];
}

export default function DashboardPage() {
  const [range, setRange] = useState<RangeValue>({ range: 'today' });
  const [scope, setScope] = useState<'branch' | 'all'>('branch');
  const profile = useAuth((s) => s.profile);
  const router = useRouter();
  const q = useApi<Dashboard>(['/reports/dashboard'], '/reports/dashboard', { ...range, branch: scope === 'all' ? 'all' : undefined }, { refetchInterval: 60_000 });
  // Live: any order, payment or table change refreshes the dashboard.
  useRealtime(['dashboard:refresh', 'table:updated', 'reservation:updated'], ['/reports/dashboard']);
  const d = q.data;
  const loading = q.isLoading;
  const hour = new Date().getHours();

  return (
    <VStack gap={4}>
      <PageHeader
        title={`Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}, ${profile?.user.name.split(' ')[0]}`}
        description={`Business overview · ${rangeLabel(range)}${scope === 'all' ? ' · all branches' : ''}`}
        actions={
          <>
            {(profile?.branches.length ?? 0) > 1 && (
              <SegmentedControl label="Scope" size="sm" value={scope} onChange={(v) => setScope(v as 'branch' | 'all')}>
                <SegmentedControlItem value="branch" label="This branch" />
                <SegmentedControlItem value="all" label="All branches" />
              </SegmentedControl>
            )}
            <DateRangeFilter value={range} onChange={setRange} />
          </>
        }
      />
      {q.error ? <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card> : (
        <VStack gap={4}>
          <Grid columns={{ minWidth: 160, max: 4 }} gap={3}>
            <StatCard label="Sales" icon={IndianRupee} tone="primary" loading={loading} value={money(d?.sales.gross, true)} hint={`Net ${money(d?.sales.net, true)} · tax ${moneyCompact(d?.sales.tax)}`} />
            <StatCard label="Orders" icon={ShoppingBag} tone="info" loading={loading} value={number(d?.orders.total)} hint={`Avg bill ${money(d?.sales.avgOrderValue, true)} · ${number(d?.sales.guests)} guests`} onClick={() => router.push('/orders')} />
            <StatCard label="Expenses" icon={Wallet} tone="warning" loading={loading} value={money(d?.expenses, true)} hint={`COGS ${moneyCompact(d?.cogs)} · wastage ${moneyCompact(d?.wastage)}`} onClick={() => router.push('/expenses')} />
            <StatCard label="Profit estimate" icon={TrendingUp} tone={(d?.profit ?? 0) >= 0 ? 'success' : 'danger'} loading={loading} value={money(d?.profit, true)} hint={`Food cost ${d?.foodCostPercent ?? 0}% of net sales`} />
          </Grid>

          <Grid columns={{ minWidth: 140, max: 6 }} gap={3}>
            <MiniStat icon={Clock} label="Pending" value={d?.orders.pending} tone="warning" loading={loading} href="/orders?status=OPEN" />
            <MiniStat icon={ChefHat} label="In kitchen" value={d?.orders.inKitchen} tone="info" loading={loading} href="/kitchen" />
            <MiniStat icon={CheckCircle2} label="Completed" value={d?.orders.completed} tone="success" loading={loading} />
            <MiniStat icon={XCircle} label="Cancelled" value={d?.orders.cancelled} tone="danger" loading={loading} />
            <MiniStat icon={Armchair} label="Tables occupied" value={d ? `${d.tables.occupied}/${d.tables.total}` : undefined} tone="primary" loading={loading} href="/tables" />
            <MiniStat icon={CalendarClock} label="Reservations today" value={d?.reservations.total} tone="info" loading={loading} href="/reservations" />
          </Grid>

          <Grid columns={{ minWidth: 420, max: 2 }} gap={4}>
            <Panel title="Sales trend" description={range.range === 'today' || range.range === 'yesterday' ? 'Hourly, completed orders' : 'Daily, completed orders'}>
              {loading ? <Skeleton height={260} /> : d?.trend.some((t) => t.sales) ? <TrendChart data={d.trend} /> : <EmptyState title="No completed sales in this period" />}
            </Panel>
            <Panel title="Payment methods" description="Collected in period">
              {loading ? <Skeleton height={200} /> : d?.paymentMethods.length ? <DonutChart data={d.paymentMethods.filter((p) => p.amount > 0).map((p) => ({ name: titleCase(p.method), value: p.amount }))} /> : <EmptyState title="No payments yet" />}
            </Panel>
          </Grid>

          <Grid columns={{ minWidth: 320, max: 3 }} gap={4}>
            <Panel title="Top-selling items" description="By quantity" action={<Link href="/reports?r=items" type="supporting">Full report</Link>}>
              {loading ? <Skeleton height={192} /> : !d?.topItems.length ? <EmptyState title="No sales yet" isCompact /> : (
                <VStack gap={3}>
                  {d.topItems.map((t, i) => (
                    <VStack key={t.name} gap={1}>
                      <HStack justify="between" gap={2} align="center">
                        <Text maxLines={1}><Text type="supporting" hasTabularNumbers>{i + 1}</Text>{'  '}{t.name}</Text>
                        <Text type="supporting" size="sm" hasTabularNumbers textWrap="nowrap">{t.qty} · {moneyCompact(t.revenue)}</Text>
                      </HStack>
                      <ProgressBar label={`${t.name} share`} isLabelHidden value={t.qty} max={d.topItems[0].qty} />
                    </VStack>
                  ))}
                </VStack>
              )}
            </Panel>
            <Panel title="Best-performing categories" description="By revenue">
              {loading ? <Skeleton height={192} /> : d?.topCategories.length ? <BarsChart data={d.topCategories.map((c) => ({ ...c, name: c.name.replace('Main Course · ', '') }))} x="name" y="revenue" name="Revenue" height={220} /> : <EmptyState title="No sales yet" isCompact />}
            </Panel>
            <Panel title="Operations now" description="Live inventory, floor and staff" gap={1}>
              <List density="compact" edge="outset">
                <OpsRow icon={Package} label="Inventory value" value={money(d?.inventory.value, true)} loading={loading} href="/inventory" />
                <OpsRow icon={AlertTriangle} label="Low-stock ingredients" value={d?.inventory.low} warn={(d?.inventory.low ?? 0) > 0} loading={loading} href="/inventory?status=LOW" />
                <OpsRow icon={XCircle} label="Out of stock" value={d?.inventory.out} warn={(d?.inventory.out ?? 0) > 0} loading={loading} href="/inventory?status=OUT" />
                <OpsRow icon={Armchair} label="Table occupancy" value={d ? `${d.tables.occupancy}% · ${d.tables.reserved} reserved · ${d.tables.cleaning} cleaning` : undefined} loading={loading} href="/tables" />
                <OpsRow icon={Users} label="Staff present today" value={d ? `${d.staff.present}/${d.staff.total} · ${d.staff.late} late` : undefined} warn={(d?.staff.absent ?? 0) > 2} loading={loading} href="/attendance" />
                <OpsRow icon={ReceiptText} label="Discounts given" value={money(d?.sales.discount, true)} loading={loading} />
              </List>
            </Panel>
          </Grid>

          <Panel title="Monthly revenue" description="Last 12 months, completed orders" action={<Link href="/reports?r=sales&groupBy=month" type="supporting">Sales report</Link>}>
            {loading ? <Skeleton height={240} /> : d?.monthly.length ? <BarsChart data={d.monthly} x="month" y="revenue" name="Revenue" color="var(--chart-1)" /> : <EmptyState isCompact />}
          </Panel>
        </VStack>
      )}
    </VStack>
  );
}

function MiniStat({ icon, label, value, tone, loading, href }: { icon: LucideIcon; label: string; value?: React.ReactNode; tone: Tone; loading?: boolean; href?: string }) {
  const body = (
    <HStack gap={3} align="center">
      <Icon icon={icon} color={ICON_TONE[tone]} />
      <VStack gap={0.5}>
        <Text type="supporting" size="sm" maxLines={1}>{label}</Text>
        {loading ? <Skeleton width={40} height={20} /> : <Text weight="semibold" size="lg" hasTabularNumbers>{value ?? 0}</Text>}
      </VStack>
    </HStack>
  );
  return href ? <ClickableCard label={label} href={href} padding={3}>{body}</ClickableCard> : <Card padding={3}>{body}</Card>;
}

function OpsRow({ icon, label, value, warn, loading, href }: { icon: LucideIcon; label: string; value?: React.ReactNode; warn?: boolean; loading?: boolean; href?: string }) {
  return (
    <ListItem
      href={href}
      startContent={<Icon icon={icon} size="sm" color={warn ? 'error' : 'secondary'} />}
      label={label}
      endContent={loading ? <Skeleton width={64} height={16} /> : <Text weight="medium" hasTabularNumbers color={warn ? 'accent' : undefined}>{value ?? 0}</Text>}
    />
  );
}
