'use client';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { ClickableCard } from '@astryxdesign/core/ClickableCard';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Grid } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { CalendarClock, Clock, Move, Plus, Save, Sparkles, Users, Wrench } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { DOT_TONE, PageHeader } from '@/components/common/page';
import { StatusBadge, statusLabel, statusTone } from '@/components/common/status-badge';
import { useApi } from '@/hooks/use-list';
import { useMutate } from '@/hooks/use-mutate';
import { useListView } from '@/hooks/use-list-view';
import { useRealtime } from '@/hooks/use-realtime';
import { api } from '@/lib/api';
import { useCan } from '@/lib/auth-store';
import { ago, money, time } from '@/lib/format';
import type { CsvColumn } from '@/lib/csv';
import type { Table } from '@/lib/types';

/** Floor tile colour per table status (Astryx card colour variants). */
const VARIANT = { AVAILABLE: 'green', RESERVED: 'blue', OCCUPIED: 'orange', CLEANING: 'yellow', OUT_OF_SERVICE: 'gray' } as const;

const TABLE_CSV: CsvColumn<Table>[] = [
  { key: 'name', header: 'Table' }, { key: 'area', header: 'Area' }, { key: 'capacity', header: 'Seats' }, { key: 'status', header: 'Status' },
];

export default function TablesPage() {
  const router = useRouter();
  const canEdit = useCan('tables', 'edit');
  const canOrder = useCan('pos', 'create');
  const view = useListView('tables');
  const q = useApi<Table[]>(['/tables/floor'], '/tables/floor', undefined, { refetchInterval: 60_000 });
  useRealtime(['table:updated', 'order:updated', 'order:new', 'reservation:updated'], ['/tables']);
  const [area, setArea] = useState<string>('');
  const [selected, setSelected] = useState<Table | null>(null);
  const [editing, setEditing] = useState(false);
  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>({});
  const tables = q.data ?? [];
  const areas = [...new Set(tables.map((t) => t.area))];
  useEffect(() => { if (!area && areas.length) setArea(areas[0]); }, [areas.join()]); // eslint-disable-line react-hooks/exhaustive-deps

  const setStatus = useMutate((v: { id: string; status: string }) => api.post(`/tables/${v.id}/status`, { status: v.status }), { invalidate: ['/tables'], success: 'Table updated', onSuccess: () => setSelected(null) });
  const saveLayout = useMutate(() => api.patch('/tables/layout', { positions: Object.entries(positions).map(([id, p]) => ({ id, ...p })) }), { invalidate: ['/tables'], success: 'Layout saved', onSuccess: () => { setEditing(false); setPositions({}); } });

  const counts = Object.fromEntries(['AVAILABLE', 'OCCUPIED', 'RESERVED', 'CLEANING', 'OUT_OF_SERVICE'].map((s) => [s, tables.filter((t) => t.status === s).length]));
  const needle = view.search.trim().toLowerCase();
  const visible = tables.filter((t) => t.area === area
    && (!needle || t.name.toLowerCase().includes(needle) || t.order?.number?.toLowerCase().includes(needle))
    && (!view.filters.status || t.status === view.filters.status)
    && (!view.filters.seats || t.capacity >= Number(view.filters.seats)));
  const close = (o: boolean) => { if (!o) setSelected(null); };

  return (
    <VStack gap={4}>
      <PageHeader title="Tables & floor" description="Live floor plan. Tap a table to start or open its order."
        view={view} searchPlaceholder="Table or order no…"
        filters={[
          { name: 'status', label: 'Status', options: ['AVAILABLE', 'OCCUPIED', 'RESERVED', 'CLEANING', 'OUT_OF_SERVICE'].map((v) => ({ value: v, label: statusLabel(v) })) },
          { name: 'seats', label: 'Seats at least', options: ['2', '4', '6', '8'].map((v) => ({ value: v, label: `${v}+ seats` })) },
        ]}
        primary={{ label: 'New order', href: '/pos', isHidden: !canOrder || editing }}
        exportCsv={{ path: '/tables', filename: 'tables', columns: TABLE_CSV }}
        actions={canEdit && (editing
          ? <><Button label="Cancel" variant="ghost" onClick={() => { setEditing(false); setPositions({}); }} /><Button label="Save layout" variant="primary" icon={<Icon icon={Save} />} onClick={() => saveLayout.mutate(undefined)} isLoading={saveLayout.isPending} isDisabled={!Object.keys(positions).length} /></>
          : <><Button label="Arrange" icon={<Icon icon={Move} />} onClick={() => setEditing(true)} /><Button label="Manage tables" icon={<Icon icon={Plus} />} href="/settings?tab=tables" /></>)} />

      <HStack gap={4} align="center" justify="between" wrap="wrap">
        <HStack gap={4} align="center" wrap="wrap">
          {Object.entries(counts).map(([s, n]) => (
            <HStack key={s} gap={1.5} align="center">
              <StatusDot variant={DOT_TONE[statusTone(s)]} label={statusLabel(s)} />
              <Text size="sm">{statusLabel(s)}</Text>
              <Text size="sm" weight="semibold" hasTabularNumbers>{n}</Text>
            </HStack>
          ))}
        </HStack>
        {areas.length > 1 && <TabList value={area} onChange={setArea} size="sm">{areas.map((a) => <Tab key={a} value={a} label={a} />)}</TabList>}
      </HStack>

      <Card padding={0}>
        {q.isLoading ? <VStack padding={4}><Skeleton height={420} /></VStack> : (
          <FloorCanvas tables={visible} editing={editing} positions={positions} onMove={(id, p) => setPositions((s) => ({ ...s, [id]: p }))} onSelect={(t) => (t.order ? router.push(`/pos?order=${t.order._id}`) : setSelected(t))} onInfo={setSelected} />
        )}
      </Card>
      {editing && <Text type="supporting" size="sm">Drag tables to match your floor. Positions save per branch.</Text>}

      <Dialog isOpen={!!selected} onOpenChange={close} width={420}>
        {selected && (
          <VStack gap={4}>
            <DialogHeader title={`Table ${selected.name}`} subtitle={`${selected.area} · seats ${selected.capacity}`} onOpenChange={close} />
            <HStack justify="between" align="center"><Text type="supporting">Status</Text><StatusBadge status={selected.status} /></HStack>
            {selected.order && (
              <Card variant="muted" padding={3}>
                <VStack gap={0.5}>
                  <Text weight="medium">{selected.order.number} · {money(selected.order.grandTotal)}</Text>
                  <Text type="supporting" size="sm">Seated {ago(selected.order.since)} · {selected.order.paymentStatus.toLowerCase()}</Text>
                </VStack>
              </Card>
            )}
            {selected.upcoming && (
              <Card variant="blue" padding={3}>
                <VStack gap={0.5}>
                  <Text weight="medium">Reserved for {selected.upcoming.name}</Text>
                  <Text type="supporting" size="sm">{selected.upcoming.guests} guests at {time(selected.upcoming.reservedAt)}</Text>
                </VStack>
              </Card>
            )}
            {canEdit && !selected.order && (
              <Grid columns={2} gap={2}>
                {selected.status !== 'AVAILABLE' && <Button label="Mark available" width="100%" icon={<Icon icon={Sparkles} />} onClick={() => setStatus.mutate({ id: selected._id, status: 'AVAILABLE' })} />}
                {selected.status !== 'CLEANING' && <Button label="Cleaning" width="100%" icon={<Icon icon={Clock} />} onClick={() => setStatus.mutate({ id: selected._id, status: 'CLEANING' })} />}
                {selected.status !== 'RESERVED' && <Button label="Hold / reserve" width="100%" icon={<Icon icon={CalendarClock} />} onClick={() => setStatus.mutate({ id: selected._id, status: 'RESERVED' })} />}
                {selected.status !== 'OUT_OF_SERVICE' && <Button label="Out of service" width="100%" icon={<Icon icon={Wrench} />} onClick={() => setStatus.mutate({ id: selected._id, status: 'OUT_OF_SERVICE' })} />}
              </Grid>
            )}
            <HStack justify="end" gap={2}>
              {selected.order ? <Button label="Open order" variant="primary" href={`/pos?order=${selected.order._id}`} />
                : selected.status !== 'OUT_OF_SERVICE' && <Button label="Start order" variant="primary" icon={<Icon icon={Plus} />} onClick={() => { if (selected.status === 'CLEANING') toast.info('Table is marked for cleaning'); router.push(`/pos?table=${selected._id}`); }} />}
            </HStack>
          </VStack>
        )}
      </Dialog>
    </VStack>
  );
}

function FloorCanvas({ tables, editing, positions, onMove, onSelect, onInfo }: { tables: Table[]; editing: boolean; positions: Record<string, { x: number; y: number }>; onMove: (id: string, p: { x: number; y: number }) => void; onSelect: (t: Table) => void; onInfo: (t: Table) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const pos = (t: Table) => positions[t._id] ?? t.position;
  const size = (t: Table) => (t.shape === 'rect' ? { w: 200, h: 100 } : t.capacity > 4 ? { w: 120, h: 120 } : { w: 104, h: 104 });
  const height = Math.max(420, ...tables.map((t) => pos(t).y + size(t).h + 40));
  const width = Math.max(720, ...tables.map((t) => pos(t).x + size(t).w + 40));

  return (
    <VStack isScrollable>
      {/* astryx-exception: free-form floor plan; tables sit at saved x/y positions and are dragged with the pointer, which no Astryx layout primitive provides */}
      <div ref={ref} className={editing ? 'relative bg-[radial-gradient(var(--color-border)_1px,transparent_1px)] [background-size:20px_20px]' : 'relative'} style={{ height, minWidth: width }}
        onPointerMove={(e) => {
          if (!drag.current || !ref.current) return;
          const r = ref.current.getBoundingClientRect();
          const snap = (n: number) => Math.max(0, Math.round(n / 20) * 20);
          onMove(drag.current.id, { x: snap(e.clientX - r.left - drag.current.dx), y: snap(e.clientY - r.top - drag.current.dy) });
        }}
        onPointerUp={() => { drag.current = null; }}>
        {tables.map((t) => {
          const p = pos(t); const s = size(t);
          return (
            /* astryx-exception: absolutely positioned, draggable tile wrapper (x/y come from the saved layout); round tables clip the card to a circle */
            <div key={t._id} style={{ left: p.x, top: p.y, width: s.w, height: s.h }} className={`absolute select-none ${t.shape === 'round' ? 'overflow-hidden rounded-full' : ''} ${editing ? 'cursor-move' : ''} ${t.status === 'OUT_OF_SERVICE' ? 'opacity-60' : ''}`}
              onPointerDown={(e) => { if (!editing) return; const b = (e.currentTarget as HTMLElement).getBoundingClientRect(); drag.current = { id: t._id, dx: e.clientX - b.left, dy: e.clientY - b.top }; }}
              onContextMenu={(e) => { e.preventDefault(); onInfo(t); }}>
              <ClickableCard label={`Table ${t.name}, ${statusLabel(t.status)}`} variant={VARIANT[t.status as keyof typeof VARIANT] ?? 'default'} width="100%" height="100%" padding={1} elevation="low" onClick={() => !editing && onSelect(t)}>
                <Center height="100%">
                  <VStack gap={0.5} align="center">
                    <Text weight="bold" size="lg">{t.name}</Text>
                    <HStack gap={0.5} align="center"><Icon icon={Users} size="xsm" color="secondary" /><Text type="supporting" size="xsm">{t.order?.guests ?? t.capacity}</Text></HStack>
                    {t.order ? <Text size="xsm" weight="semibold" hasTabularNumbers>{money(t.order.grandTotal, true)}</Text> : t.upcoming ? <Text size="xsm" color="accent">{time(t.upcoming.reservedAt)}</Text> : null}
                    {t.order && t.order.ready > 0 && <Badge variant="success" label={`${t.order.ready} ready`} />}
                    {t.order?.paymentStatus === 'PAID' && <Badge variant="success" label="Paid" />}
                  </VStack>
                </Center>
              </ClickableCard>
            </div>
          );
        })}
        {!tables.length && <StackItem><Center height={420}><Text type="supporting">No tables in this area</Text></Center></StackItem>}
      </div>
    </VStack>
  );
}
