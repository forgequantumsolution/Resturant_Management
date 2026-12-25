'use client';
import { Card } from '@astryxdesign/core/Card';
import { Icon } from '@astryxdesign/core/Icon';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { Circle } from 'lucide-react';
import type { SVGProps } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { money, moneyCompact } from '@/lib/format';

/** Series colours: Astryx categorical data tokens, paired with the Icon colour of the same hue for legends. */
const SERIES = [
  ['orange', 'var(--color-data-categorical-orange)'],
  ['teal', 'var(--color-data-categorical-teal)'],
  ['green', 'var(--color-data-categorical-green)'],
  ['purple', 'var(--color-data-categorical-purple)'],
  ['blue', 'var(--color-data-categorical-blue)'],
  ['pink', 'var(--color-data-categorical-pink)'],
] as const;
export const CHART_COLORS = SERIES.map((s) => s[1]);
const CHROME = { text: 'var(--color-text-secondary)', grid: 'var(--color-border)', muted: 'var(--color-background-muted)' };

/** Filled legend dots, one per series colour, rendered through Astryx Icon. */
const DOTS = SERIES.map(([, fill]) => function SeriesDot(p: SVGProps<SVGSVGElement>) { return <Circle {...p} fill={fill} strokeWidth={0} />; });

function ChartTooltip({ active, payload, label, valueFormat = money }: { active?: boolean; payload?: { name: string; value: number }[]; label?: string; valueFormat?: (n: number) => string }) {
  if (!active || !payload?.length) return null;
  return (
    <Card padding={2} elevation="med">
      <VStack gap={0.5}>
        {label && <Text size="sm" weight="medium">{label}</Text>}
        {payload.map((p) => <Text key={p.name} size="sm" hasTabularNumbers>{p.name}: <Text size="sm" weight="semibold">{valueFormat(p.value)}</Text></Text>)}
      </VStack>
    </Card>
  );
}

const axis = { tick: { fontSize: 11, fill: CHROME.text }, axisLine: false, tickLine: false } as const;

export function TrendChart({ data, height = 260 }: { data: { label: string; sales: number; orders: number }[]; height?: number }) {
  const c = CHART_COLORS[0];
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ left: -8, right: 8, top: 8 }}>
        <defs><linearGradient id="g-sales" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={c} stopOpacity={0.25} /><stop offset="100%" stopColor={c} stopOpacity={0} /></linearGradient></defs>
        <CartesianGrid vertical={false} stroke={CHROME.grid} strokeDasharray="3 3" />
        <XAxis dataKey="label" {...axis} tickFormatter={(v: string) => (v.length === 10 ? v.slice(8) + '/' + v.slice(5, 7) : v)} minTickGap={16} />
        <YAxis {...axis} tickFormatter={(v: number) => moneyCompact(v)} width={56} />
        <Tooltip content={<ChartTooltip />} cursor={{ stroke: CHROME.grid }} />
        <Area type="monotone" dataKey="sales" name="Sales" stroke={c} strokeWidth={2} fill="url(#g-sales)" />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function BarsChart({ data, x, y, name, height = 240, color = CHART_COLORS[1], format = money }: { data: Record<string, unknown>[]; x: string; y: string; name: string; height?: number; color?: string; format?: (n: number) => string }) {
  const fill = color === 'var(--chart-1)' ? CHART_COLORS[0] : color === 'var(--chart-2)' ? CHART_COLORS[1] : color;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ left: -8, right: 8, top: 8 }}>
        <CartesianGrid vertical={false} stroke={CHROME.grid} strokeDasharray="3 3" />
        <XAxis dataKey={x} {...axis} />
        <YAxis {...axis} tickFormatter={(v: number) => (format === money ? moneyCompact(v) : String(v))} width={56} />
        <Tooltip content={<ChartTooltip valueFormat={format} />} cursor={{ fill: CHROME.muted }} />
        <Bar dataKey={y} name={name} fill={fill} radius={[4, 4, 0, 0]} maxBarSize={36} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function DonutChart({ data, height = 200 }: { data: { name: string; value: number }[]; height?: number }) {
  const total = data.reduce((a, d) => a + d.value, 0);
  return (
    <HStack gap={4} align="center" wrap="wrap">
      <VStack width={height} height={height}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name" innerRadius="64%" outerRadius="92%" paddingAngle={2} stroke="none">
              {data.map((_, i) => <Cell key={i} fill={SERIES[i % SERIES.length][1]} />)}
            </Pie>
            <Tooltip content={<ChartTooltip />} />
          </PieChart>
        </ResponsiveContainer>
      </VStack>
      <StackItem size="fill">
        <VStack gap={1.5}>
          <HStack justify="between" gap={2}><Text type="supporting" size="sm">Total</Text><Text weight="semibold" hasTabularNumbers>{moneyCompact(total)}</Text></HStack>
          {data.map((d, i) => (
            <HStack key={d.name} gap={2} align="center">
              <Icon icon={DOTS[i % DOTS.length]} size="xsm" />
              <StackItem size="fill"><Text size="sm" maxLines={1}>{d.name}</Text></StackItem>
              <Text size="sm" type="supporting" hasTabularNumbers>{total ? Math.round((d.value / total) * 100) : 0}%</Text>
            </HStack>
          ))}
        </VStack>
      </StackItem>
    </HStack>
  );
}
