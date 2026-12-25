'use client';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { ClickableCard } from '@astryxdesign/core/ClickableCard';
import { EmptyState as AxEmptyState } from '@astryxdesign/core/EmptyState';
import { Icon } from '@astryxdesign/core/Icon';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';
import { AlertTriangle, Inbox, type LucideIcon } from 'lucide-react';
import * as React from 'react';

export type Tone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger' | 'info';
/** Maps our semantic tones onto Astryx icon colours. */
export const ICON_TONE = { neutral: 'secondary', primary: 'accent', success: 'success', warning: 'warning', danger: 'error', info: 'info' } as const;
/** Maps our semantic tones onto Astryx Badge variants. */
export const BADGE_TONE = { neutral: 'neutral', primary: 'orange', success: 'success', warning: 'warning', danger: 'error', info: 'info' } as const;
/** Maps our semantic tones onto Astryx StatusDot variants. */
export const DOT_TONE = { neutral: 'neutral', primary: 'accent', success: 'success', warning: 'warning', danger: 'error', info: 'accent' } as const;

export { PageHeader } from './page-header';

/** A titled surface: heading, optional supporting line and end action, then content. Replaces Card + CardHeader + CardBody. */
export function Panel({ title, description, action, children, padding = 5, gap = 3, height, isScrollable }: { title?: React.ReactNode; description?: React.ReactNode; action?: React.ReactNode; children?: React.ReactNode; padding?: 0 | 2 | 3 | 4 | 5 | 6; gap?: 0 | 1 | 2 | 3 | 4 | 5 | 6; height?: number | string; isScrollable?: boolean }) {
  return (
    <Card padding={0} height={height}>
      <VStack gap={gap} padding={padding} height={height} isScrollable={isScrollable}>
        {(title || action) && (
          <HStack gap={3} justify="between" align="start" wrap="wrap" paddingInline={padding === 0 ? 5 : 0} paddingBlockStart={padding === 0 ? 4 : 0}>
            <VStack gap={0.5}>
              {title && <Heading level={4}>{title}</Heading>}
              {description && <Text type="supporting">{description}</Text>}
            </VStack>
            {action}
          </HStack>
        )}
        {children}
      </VStack>
    </Card>
  );
}

/** KPI tile: label, big tabular value, hint and a tone-coloured icon. Clickable when onClick is set. */
export function StatCard({ label, value, hint, icon, tone = 'neutral', loading, onClick }: { label: string; value: React.ReactNode; hint?: React.ReactNode; icon?: LucideIcon; tone?: Tone; loading?: boolean; onClick?: () => void }) {
  const body = (
    <HStack gap={3} justify="between" align="start">
      <VStack gap={1}>
        <Text type="supporting" weight="medium">{label}</Text>
        {loading ? <Skeleton width={96} height={28} /> : <Text size="2xl" weight="semibold" hasTabularNumbers maxLines={1}>{value}</Text>}
        {hint && !loading && <Text type="supporting" size="sm">{hint}</Text>}
      </VStack>
      {icon && <Icon icon={icon} color={ICON_TONE[tone]} />}
    </HStack>
  );
  return onClick ? <ClickableCard label={label} onClick={onClick}>{body}</ClickableCard> : <Card>{body}</Card>;
}

export function EmptyState({ icon = Inbox, title = 'Nothing here yet', description, action, isCompact }: { icon?: LucideIcon; title?: string; description?: string; action?: React.ReactNode; isCompact?: boolean; className?: string }) {
  return <VStack paddingBlock={isCompact ? 4 : 8}><AxEmptyState icon={<Icon icon={icon} size="lg" color="secondary" />} title={title} description={description} actions={action} isCompact={isCompact} /></VStack>;
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <VStack paddingBlock={8}>
      <AxEmptyState
        icon={<Icon icon={AlertTriangle} size="lg" color="error" />}
        title="Couldn't load this data"
        description={(error as Error)?.message}
        actions={onRetry && <Button label="Try again" onClick={onRetry} />}
      />
    </VStack>
  );
}

/** Label/value pairs. */
export function KeyValue({ items, cols = 2 }: { items: [string, React.ReactNode][]; cols?: number }) {
  return (
    <MetadataList columns={cols}>
      {items.map(([k, v]) => <MetadataListItem key={k} label={k}>{v ?? '—'}</MetadataListItem>)}
    </MetadataList>
  );
}

/** One row of a totals block: label left, tabular value right. */
export function TotalRow({ label, value, strong, tone }: { label: React.ReactNode; value: React.ReactNode; strong?: boolean; tone?: 'accent' | 'secondary' }) {
  return (
    <HStack justify="between" gap={3} align="center">
      <Text type={strong ? 'body' : 'supporting'} weight={strong ? 'semibold' : undefined} color={tone}>{label}</Text>
      <Text weight={strong ? 'semibold' : 'medium'} size={strong ? 'lg' : undefined} hasTabularNumbers color={tone}>{value}</Text>
    </HStack>
  );
}

/** Skeleton stack for loading lists/cards. */
export function LoadingBlock({ rows = 4, height = 20 }: { rows?: number; height?: number }) {
  return <VStack gap={2}>{Array.from({ length: rows }).map((_, i) => <Skeleton key={i} height={height} index={i} />)}</VStack>;
}

export { StackItem };

/** Label + any custom control (chip groups, pickers) + hint or error. Astryx inputs carry their own label; use this only around custom controls. */
export function Field({ label, error, hint, children, required }: { label?: string; error?: string; hint?: string; children: React.ReactNode; className?: string; required?: boolean }) {
  return (
    <VStack gap={1.5}>
      {label && <Text type="label" weight="medium">{label}{required ? ' *' : ''}</Text>}
      {children}
      {error ? <Text type="supporting" size="sm" color="accent">{error}</Text> : hint ? <Text type="supporting" size="sm">{hint}</Text> : null}
    </VStack>
  );
}
