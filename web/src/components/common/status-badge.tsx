import { Badge } from '@astryxdesign/core/Badge';
import { Icon } from '@astryxdesign/core/Icon';
import { HStack } from '@astryxdesign/core/Stack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { SquareDot } from 'lucide-react';
import { titleCase } from '@/lib/utils';
import { BADGE_TONE, DOT_TONE, type Tone } from './page';

const MAP: Record<string, Tone> = {
  // orders / kitchen
  NEW: 'info', ACCEPTED: 'info', PREPARING: 'warning', READY: 'success', SERVED: 'primary', COMPLETED: 'success', CANCELLED: 'danger', PENDING: 'warning',
  // payments
  UNPAID: 'danger', PARTIAL: 'warning', PAID: 'success', REFUNDED: 'neutral', PARTIALLY_REFUNDED: 'warning', VOID: 'neutral', UNBILLED: 'neutral',
  // tables
  AVAILABLE: 'success', RESERVED: 'info', OCCUPIED: 'primary', CLEANING: 'warning', OUT_OF_SERVICE: 'neutral',
  // reservations
  WAITLIST: 'warning', CONFIRMED: 'info', SEATED: 'primary', NO_SHOW: 'danger',
  // purchasing
  DRAFT: 'neutral', PENDING_APPROVAL: 'warning', APPROVED: 'info', REJECTED: 'danger', ORDERED: 'primary', PARTIALLY_RECEIVED: 'warning', RECEIVED: 'success', CLOSED: 'neutral',
  // stock
  OK: 'success', LOW: 'warning', OUT: 'danger', OVER: 'info',
  // hr
  ACTIVE: 'success', ON_LEAVE: 'warning', RESIGNED: 'neutral', TERMINATED: 'danger', PRESENT: 'success', LATE: 'warning', HALF_DAY: 'warning', ABSENT: 'danger', LEAVE: 'info',
  // delivery
  ASSIGNED: 'info', PICKED_UP: 'primary', OUT_FOR_DELIVERY: 'primary', DELIVERED: 'success', FAILED: 'danger',
  // tiers
  BRONZE: 'neutral', SILVER: 'info', GOLD: 'warning', PLATINUM: 'primary',
  PASSED: 'success', FAILED_QC: 'danger',
};

const LABELS: Record<string, string> = { DINE_IN: 'Dine-in', OUT: 'Out of stock', LOW: 'Low stock', OK: 'In stock', OVER: 'Overstock' };

export const statusTone = (status?: string | null): Tone => MAP[status ?? ''] ?? 'neutral';
export const statusLabel = (status?: string | null) => (status ? LABELS[status] ?? titleCase(status) : '');

/** A repeated status: coloured dot + label (Astryx guidance for per-row status). */
export function StatusBadge({ status }: { status?: string | null; className?: string }) {
  if (!status) return null;
  const label = statusLabel(status);
  return (
    <HStack gap={1.5} align="center">
      <StatusDot variant={DOT_TONE[statusTone(status)]} label={label} />
      <Text size="sm" textWrap="nowrap">{label}</Text>
    </HStack>
  );
}

/** A status that needs attention on its own (headers, single records). */
export function StatusPill({ status }: { status?: string | null }) {
  if (!status) return null;
  return <Badge variant={BADGE_TONE[statusTone(status)]} label={statusLabel(status)} />;
}

/** The Indian veg / non-veg / egg mark. */
export function FoodTypeMark({ type }: { type?: string }) {
  return <Icon icon={SquareDot} size="sm" label={titleCase(type) || 'Veg'} color={type === 'NON_VEG' ? 'error' : type === 'EGG' ? 'warning' : 'success'} />;
}
