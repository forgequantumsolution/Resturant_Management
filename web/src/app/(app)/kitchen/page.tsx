'use client';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { DropdownMenu, DropdownMenuItem } from '@astryxdesign/core/DropdownMenu';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Grid } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { List, ListItem } from '@astryxdesign/core/List';
import { NavIcon } from '@astryxdesign/core/NavIcon';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Heading, Text } from '@astryxdesign/core/Text';
import { AlarmClock, Bell, BellOff, CheckCheck, ChefHat, Flame, History, Maximize2, Play, Timer, TriangleAlert, UserRound, Zap } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { StatusBadge } from '@/components/common/status-badge';
import { useApi } from '@/hooks/use-list';
import { useMutate } from '@/hooks/use-mutate';
import { useRealtime } from '@/hooks/use-realtime';
import { api } from '@/lib/api';
import { useBranch, useCan } from '@/lib/auth-store';
import { minutesSince, time } from '@/lib/format';
import type { Kot } from '@/lib/types';

const COLUMNS = [
  { key: 'NEW', title: 'New', statuses: ['NEW'], dot: 'accent' },
  { key: 'COOKING', title: 'Accepted & preparing', statuses: ['ACCEPTED', 'PREPARING'], dot: 'warning' },
  { key: 'READY', title: 'Ready to serve', statuses: ['READY'], dot: 'success' },
] as const;
const NEXT: Record<string, { status: string; label: string; icon: typeof Play }> = {
  NEW: { status: 'ACCEPTED', label: 'Accept', icon: CheckCheck },
  ACCEPTED: { status: 'PREPARING', label: 'Start cooking', icon: Flame },
  PREPARING: { status: 'READY', label: 'Mark ready', icon: Bell },
  READY: { status: 'SERVED', label: 'Served', icon: CheckCheck },
};

/** Short chime for new tickets, synthesized so no audio asset is needed. */
function chime() {
  try {
    const ctx = new AudioContext();
    [880, 1320].forEach((f, i) => {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.frequency.value = f; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.15);
      g.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + i * 0.15 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.15 + 0.3);
      o.start(ctx.currentTime + i * 0.15); o.stop(ctx.currentTime + i * 0.15 + 0.32);
    });
  } catch { /* audio blocked until user gesture */ }
}

export default function KitchenPage() {
  const [history, setHistory] = useState(false);
  const [sound, setSound] = useState(true);
  const [, tick] = useState(0);
  const soundRef = useRef(sound);
  soundRef.current = sound;
  const branch = useBranch();
  const canEdit = useCan('kitchen', 'edit');
  const delay = Number(branch?.settings.kdsDelayMinutes ?? 20);
  const q = useApi<Kot[]>(['/kitchen/tickets'], '/kitchen/tickets', { status: history ? 'history' : undefined }, { refetchInterval: 30_000 });
  const stats = useApi<{ total: number; completed: number; avgPrepMinutes: number }>(['/kitchen/stats'], '/kitchen/stats', undefined, { refetchInterval: 60_000 });
  useRealtime(['kot:new', 'kot:updated'], ['/kitchen'], (e) => { if (e === 'kot:new' && soundRef.current) chime(); });
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);

  const update = useMutate((v: { id: string; status: string; itemId?: string; assignToMe?: boolean }) => api.post(`/kitchen/tickets/${v.id}/status`, v), { invalidate: ['/kitchen', '/orders'] });
  const priority = useMutate((v: { id: string; priority: string }) => api.post(`/kitchen/tickets/${v.id}/priority`, v), { invalidate: ['/kitchen'] });

  const tickets = q.data ?? [];
  const late = tickets.filter((t) => t.status !== 'READY' && minutesSince(t.createdAt) >= delay).length;

  return (
    <VStack gap={3} height="100%">
      <HStack gap={2} align="center" wrap="wrap">
        <StackItem size="fill">
          <HStack gap={2} align="center">
            <NavIcon icon={<Icon icon={ChefHat} size="sm" />} />
            <VStack gap={0}>
              <Heading level={1}>Kitchen Display</Heading>
              <Text type="supporting" size="sm">{branch?.name} · tickets update live</Text>
            </VStack>
          </HStack>
        </StackItem>
        <Stat icon={Timer} label="Avg prep" value={`${stats.data?.avgPrepMinutes ?? 0}m`} />
        <Stat icon={CheckCheck} label="Done today" value={`${stats.data?.completed ?? 0}/${stats.data?.total ?? 0}`} />
        <Stat icon={AlarmClock} label={`Over ${delay}m`} value={late} danger={late > 0} />
        <Button label={history ? 'Live board' : 'History'} size="sm" variant={history ? 'primary' : 'secondary'} icon={<Icon icon={History} />} onClick={() => setHistory(!history)} />
        <IconButton label={sound ? 'Mute new-ticket chime' : 'Turn on new-ticket chime'} tooltip={sound ? 'Sound on' : 'Sound off'} size="sm" icon={<Icon icon={sound ? Bell : BellOff} />} onClick={() => setSound(!sound)} />
        <IconButton label="Full screen" tooltip="Full screen" size="sm" icon={<Icon icon={Maximize2} />} onClick={() => document.documentElement.requestFullscreen?.()} />
      </HStack>

      <StackItem size="fill" isScrollable={history}>
        {history ? (
          <Card padding={3}>
            {!tickets.length ? (
              <EmptyState isCompact title="No completed tickets in the last 12 hours" icon={<Icon icon={History} size="lg" color="secondary" />} />
            ) : (
              <Grid columns={{ minWidth: 240, max: 4 }} gap={2}>
                {tickets.map((t) => (
                  <Card key={t._id} variant="muted" padding={3}>
                    <VStack gap={1.5}>
                      <HStack justify="between" align="center"><Text weight="semibold">{t.tableName}</Text><StatusBadge status={t.status} /></HStack>
                      <Text type="supporting" size="xsm">{t.number} · {t.orderNumber} · {time(t.createdAt)}{t.readyAt ? ` → ready ${time(t.readyAt)}` : ''}</Text>
                      <VStack gap={0.5}>
                        {t.items.map((i, k) => <Text key={k} size="sm" hasStrikethrough={i.status === 'CANCELLED'} color={i.status === 'CANCELLED' ? 'secondary' : undefined}>{i.quantity}× {i.name}</Text>)}
                      </VStack>
                    </VStack>
                  </Card>
                ))}
              </Grid>
            )}
          </Card>
        ) : (
          <Grid columns={{ minWidth: 300, max: 3 }} gap={3} height="100%">
            {COLUMNS.map((col) => {
              const list = tickets.filter((t) => (col.statuses as readonly string[]).includes(t.status));
              return (
                <Card key={col.key} variant="muted" padding={2} height="100%">
                  <VStack gap={2} height="100%">
                    <HStack gap={2} align="center" paddingInline={2} paddingBlockStart={1}>
                      <StatusDot variant={col.dot} label={col.title} />
                      <StackItem size="fill"><Text weight="semibold">{col.title}</Text></StackItem>
                      <Text type="supporting" weight="semibold" hasTabularNumbers>{list.length}</Text>
                    </HStack>
                    <StackItem size="fill" isScrollable>
                      <VStack gap={2} padding={1}>
                        {q.isLoading && Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} height={160} index={i} />)}
                        {list.map((t) => (
                          <Ticket key={t._id} t={t} delay={delay} canEdit={canEdit}
                            onAdvance={(status, itemId) => update.mutate({ id: t._id, status, itemId })}
                            onAssign={() => update.mutate({ id: t._id, status: t.status === 'NEW' ? 'ACCEPTED' : t.status, assignToMe: true })}
                            onPriority={(p) => priority.mutate({ id: t._id, priority: p })} />
                        ))}
                        {!q.isLoading && !list.length && <VStack paddingBlock={8} align="center"><Text type="supporting">No tickets</Text></VStack>}
                      </VStack>
                    </StackItem>
                  </VStack>
                </Card>
              );
            })}
          </Grid>
        )}
      </StackItem>
    </VStack>
  );
}

function Stat({ icon, label, value, danger }: { icon: typeof Timer; label: string; value: React.ReactNode; danger?: boolean }) {
  return (
    <Card padding={2} variant={danger ? 'red' : 'default'}>
      <HStack gap={2} align="center" paddingInline={1}>
        <Icon icon={icon} size="sm" color={danger ? 'error' : 'secondary'} />
        <Text type="supporting" size="sm">{label}</Text>
        <Text weight="semibold" hasTabularNumbers>{value}</Text>
      </HStack>
    </Card>
  );
}

function Ticket({ t, delay, canEdit, onAdvance, onAssign, onPriority }: { t: Kot; delay: number; canEdit: boolean; onAdvance: (s: string, itemId?: string) => void; onAssign: () => void; onPriority: (p: string) => void }) {
  const mins = minutesSince(t.createdAt);
  const overdue = t.status !== 'READY' && mins >= delay;
  const warn = t.status !== 'READY' && mins >= delay * 0.7;
  const next = NEXT[t.status];
  const live = t.items.filter((i) => i.status !== 'CANCELLED');
  const done = live.filter((i) => ['READY', 'SERVED'].includes(i.status)).length;
  return (
    <Card padding={0} variant={overdue ? 'red' : warn ? 'yellow' : 'default'} elevation={t.priority === 'RUSH' ? 'med' : 'low'}>
      <VStack gap={0}>
        <HStack gap={2} align="center" paddingInline={3} paddingBlock={2}>
          {overdue && <StatusDot variant="error" label="Overdue" isPulsing />}
          <StackItem size="fill">
            <VStack gap={0}>
              <Text size="lg" weight="bold">{t.tableName}</Text>
              <Text type="supporting" size="xsm">{t.number} · {t.orderType.replace('_', '-').toLowerCase()} · {time(t.createdAt)}</Text>
            </VStack>
          </StackItem>
          {t.priority !== 'NORMAL' && <Badge variant="error" label={t.priority} icon={<Icon icon={Zap} size="xsm" />} />}
          <Badge variant={overdue ? 'error' : warn ? 'warning' : 'neutral'} label={`${mins}m`} />
        </HStack>
        <Divider />
        <List hasDividers density="compact">
          {t.items.map((i) => {
            const cancelled = i.status === 'CANCELLED';
            const ready = ['READY', 'SERVED'].includes(i.status);
            const actionable = canEdit && !cancelled && !ready;
            return (
              <ListItem
                key={i.orderItem}
                align="start"
                startContent={<Text weight="bold" hasTabularNumbers>{i.quantity}×</Text>}
                label={<Text weight="medium" hasStrikethrough={cancelled} color={cancelled ? 'secondary' : undefined}>{i.name}{i.variant ? <Text type="supporting"> · {i.variant}</Text> : null}</Text>}
                description={(i.addons.length > 0 || i.notes) ? (
                  <VStack gap={0.5}>
                    {i.addons.length > 0 && <Text type="supporting" size="xsm">+ {i.addons.join(', ')}</Text>}
                    {i.notes && <HStack gap={1} align="center"><Icon icon={TriangleAlert} size="xsm" color="warning" /><Text size="xsm" weight="semibold">{i.notes}</Text></HStack>}
                  </VStack>
                ) : undefined}
                endContent={cancelled ? <Badge variant="error" label="Void" /> : i.status === 'PREPARING' ? <Icon icon={Flame} size="sm" color="warning" label="Preparing" /> : ready ? <Icon icon={CheckCheck} size="sm" color="success" label="Ready" /> : undefined}
                onClick={actionable ? () => onAdvance(i.status === 'PREPARING' ? 'READY' : 'PREPARING', i.orderItem) : undefined}
              />
            );
          })}
        </List>
        <Divider />
        <HStack gap={2} align="center" paddingInline={3} paddingBlock={2}>
          <StackItem size="fill">
            <HStack gap={1} align="center"><Icon icon={UserRound} size="xsm" color="secondary" /><Text type="supporting" size="xsm">{t.chefName ?? 'Unassigned'} · {done}/{live.length}</Text></HStack>
          </StackItem>
          {canEdit && (
            <>
              <DropdownMenu button={{ label: 'More', variant: 'ghost', size: 'sm' }} alignment="end">
                <DropdownMenuItem label="Assign to me" icon={UserRound} onClick={onAssign} />
                {['NORMAL', 'HIGH', 'RUSH'].filter((p) => p !== t.priority).map((p) => <DropdownMenuItem key={p} label={`Priority: ${p.toLowerCase()}`} icon={Zap} onClick={() => onPriority(p)} />)}
              </DropdownMenu>
              {next && <Button label={next.label} size="sm" variant="primary" icon={<Icon icon={next.icon} />} onClick={() => onAdvance(next.status)} />}
            </>
          )}
        </HStack>
      </VStack>
    </Card>
  );
}
