'use client';
import { Button } from '@astryxdesign/core/Button';
import { DateInput } from '@astryxdesign/core/DateInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { DropdownMenu, DropdownMenuItem } from '@astryxdesign/core/DropdownMenu';
import { Grid, GridSpan } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { List, ListItem } from '@astryxdesign/core/List';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Selector } from '@astryxdesign/core/Selector';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { TimeInput } from '@astryxdesign/core/TimeInput';
import { addDays, format } from 'date-fns';
import { Armchair, CalendarPlus, ChevronLeft, ChevronRight, Clock, Hourglass, MoreHorizontal, Sparkles, UserCheck, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { confirm } from '@/components/common/confirm';
import { EmptyState, PageHeader, Panel, StatCard } from '@/components/common/page';
import { StatusBadge } from '@/components/common/status-badge';
import { useApi } from '@/hooks/use-list';
import { useMutate } from '@/hooks/use-mutate';
import { useListView } from '@/hooks/use-list-view';
import { useRealtime } from '@/hooks/use-realtime';
import { api } from '@/lib/api';
import { useCan } from '@/lib/auth-store';
import { minutesSince, time, ymd } from '@/lib/format';
import type { CsvColumn } from '@/lib/csv';
import type { Table } from '@/lib/types';

interface Reservation { _id: string; number: string; name: string; phone: string; guests: number; reservedAt: string; durationMinutes: number; table?: { _id: string; name: string; capacity: number; area: string }; status: string; source: string; occasion?: string; notes?: string; quotedWaitMinutes?: number; createdAt: string }

const RES_CSV: CsvColumn<Reservation>[] = [
  { key: 'number', header: 'Booking' }, { key: 'reservedAt', header: 'Date', value: (r) => r.reservedAt }, { key: 'time', header: 'Time', value: (r) => time(r.reservedAt) },
  { key: 'name', header: 'Guest' }, { key: 'phone', header: 'Phone' }, { key: 'guests', header: 'Guests' },
  { key: 'table', header: 'Table', value: (r) => r.table?.name }, { key: 'status', header: 'Status' }, { key: 'source', header: 'Source' },
  { key: 'occasion', header: 'Occasion' }, { key: 'notes', header: 'Notes' },
];

export default function ReservationsPage() {
  const [day, setDay] = useState(new Date());
  const [open, setOpen] = useState(false);
  const [walkIn, setWalkIn] = useState(false);
  const canCreate = useCan('reservations', 'create');
  const canEdit = useCan('reservations', 'edit');
  const q = useApi<Reservation[]>(['/reservations'], '/reservations', { from: ymd(day), to: ymd(day), limit: 200, sort: 'reservedAt' });
  const tables = useApi<Table[]>(['/tables/floor'], '/tables/floor');
  useRealtime(['reservation:updated'], ['/reservations']);
  const view = useListView('reservations');
  const needle = view.search.trim().toLowerCase();
  const all = (q.data ?? []).filter((r) =>
    (!needle || [r.name, r.phone, r.number, r.table?.name, r.occasion].some((x) => x?.toLowerCase().includes(needle)))
    && (!view.filters.status || r.status === view.filters.status)
    && (!view.filters.source || r.source === view.filters.source));
  const waitlist = all.filter((r) => r.status === 'WAITLIST');
  const booked = all.filter((r) => r.status !== 'WAITLIST');
  const guests = booked.filter((r) => !['CANCELLED', 'NO_SHOW'].includes(r.status)).reduce((a, r) => a + r.guests, 0);

  const status = useMutate((v: { id: string; status: string; table?: string; reason?: string }) => api.post(`/reservations/${v.id}/status`, v), { invalidate: ['/reservations', '/tables'], success: 'Reservation updated' });
  const act = async (r: Reservation, s: string) => {
    if (s === 'CANCELLED') { const reason = await confirm({ title: `Cancel ${r.name}'s reservation?`, danger: true, confirmLabel: 'Cancel reservation', reason: 'Reason' }); if (reason === false) return; return status.mutate({ id: r._id, status: s, reason }); }
    if (s === 'SEATED' && !r.table) return toast.error('Assign a table first (use Seat at…)');
    status.mutate({ id: r._id, status: s });
  };
  const seatAt = (r: Reservation, table: string) => status.mutate({ id: r._id, status: 'SEATED', table });
  const week = Array.from({ length: 7 }, (_, i) => addDays(new Date(), i - 1));
  const dayKey = ymd(day);

  return (
    <VStack gap={4}>
      <PageHeader
        title="Reservations" description="Bookings, walk-ins and the waitlist"
        view={view} searchPlaceholder="Name, phone, booking no, table…"
        filters={[
          { name: 'status', label: 'Status', options: ['PENDING', 'CONFIRMED', 'WAITLIST', 'SEATED', 'COMPLETED', 'CANCELLED', 'NO_SHOW'].map((v) => ({ value: v, label: v.replace('_', ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase()) })) },
          { name: 'source', label: 'Source', options: [{ value: 'PHONE', label: 'Phone' }, { value: 'WALK_IN', label: 'Walk-in' }, { value: 'ONLINE', label: 'Online' }, { value: 'APP', label: 'App' }] },
        ]}
        actions={canCreate && <Button label="Add to waitlist" icon={<Icon icon={Hourglass} />} onClick={() => { setWalkIn(true); setOpen(true); }} />}
        primary={{ label: 'New reservation', icon: CalendarPlus, onClick: () => { setWalkIn(false); setOpen(true); }, isHidden: !canCreate }}
        exportCsv={{ path: '/reservations', filename: `reservations-${ymd(day)}`, query: { from: ymd(day), to: ymd(day), sort: 'reservedAt' }, columns: RES_CSV }}
      />

      <HStack gap={2} align="center" wrap="wrap">
        <HStack gap={2} align="center" maxWidth="100%">
          <IconButton label="Previous day" size="sm" icon={<Icon icon={ChevronLeft} />} onClick={() => setDay(addDays(day, -1))} />
          <StackItem size="fill" isScrollable>
            <SegmentedControl label="Day" size="sm" value={week.some((d) => ymd(d) === dayKey) ? dayKey : ''} onChange={(v) => setDay(new Date(`${v}T00:00`))}>
              {week.map((d) => <SegmentedControlItem key={ymd(d)} value={ymd(d)} label={format(d, 'EEE d')} />)}
            </SegmentedControl>
          </StackItem>
          <IconButton label="Next day" size="sm" icon={<Icon icon={ChevronRight} />} onClick={() => setDay(addDays(day, 1))} />
        </HStack>
        <DateInput label="Go to date" isLabelHidden size="sm" width={180} format="date" value={dayKey as never} onChange={(v) => v && setDay(new Date(`${v}T00:00`))} />
      </HStack>

      <Grid columns={{ minWidth: 200, max: 4 }} gap={3}>
        <StatCard label="Bookings" value={booked.length} icon={CalendarPlus} tone="info" loading={q.isLoading} />
        <StatCard label="Expected guests" value={guests} icon={Users} tone="primary" loading={q.isLoading} />
        <StatCard label="Seated" value={booked.filter((r) => r.status === 'SEATED').length} icon={UserCheck} tone="success" loading={q.isLoading} />
        <StatCard label="Waitlist" value={waitlist.length} icon={Hourglass} tone="warning" loading={q.isLoading} />
      </Grid>

      <HStack gap={4} align="start" wrap="wrap">
        <StackItem size="fill">
          <Panel title={format(day, 'EEEE, d MMMM')} description="Timeline of bookings" padding={0}>
            {q.isLoading && <VStack padding={4}><Skeleton height={160} /></VStack>}
            {!q.isLoading && !booked.length && <EmptyState title="No reservations for this day" />}
            {booked.length > 0 && (
              <List hasDividers edge="padded">
                {booked.map((r) => (
                  <ListItem
                    key={r._id}
                    startContent={<VStack gap={0} align="center" width={56}><Text weight="semibold" hasTabularNumbers>{time(r.reservedAt)}</Text><Text type="supporting" size="xsm">{r.durationMinutes}m</Text></VStack>}
                    label={
                      <HStack gap={2} align="center" wrap="wrap">
                        <Text weight="medium">{r.name}</Text><Text type="supporting">· {r.guests} guests</Text>
                        {r.occasion && <HStack gap={0.5} align="center"><Icon icon={Sparkles} size="xsm" color="accent" /><Text size="sm" color="accent">{r.occasion}</Text></HStack>}
                      </HStack>
                    }
                    description={`${r.phone} · ${r.number} · ${r.source.toLowerCase()}${r.notes ? ` · ${r.notes}` : ''}`}
                    endContent={
                      <HStack gap={3} align="center" wrap="wrap" justify="end">
                        <HStack gap={1} align="center"><Icon icon={Armchair} size="sm" color="secondary" /><Text type="supporting" size="sm">{r.table ? `${r.table.name} (${r.table.capacity})` : 'No table'}</Text></HStack>
                        <StatusBadge status={r.status} />
                        {canEdit && !['COMPLETED', 'CANCELLED', 'NO_SHOW'].includes(r.status) && <Actions r={r} tables={tables.data ?? []} onAct={act} onSeat={seatAt} />}
                      </HStack>
                    }
                  />
                ))}
              </List>
            )}
          </Panel>
        </StackItem>

        <VStack width={340} maxWidth="100%">
          <Panel title="Waitlist" description="Walk-ins waiting for a table" padding={0}>
            {!waitlist.length && <EmptyState icon={Hourglass} title="Nobody waiting" isCompact />}
            {waitlist.length > 0 && (
              <List hasDividers>
                {waitlist.map((r) => {
                  const waited = minutesSince(r.createdAt);
                  const over = !!r.quotedWaitMinutes && waited > r.quotedWaitMinutes;
                  return (
                    <ListItem
                      key={r._id}
                      align="start"
                      label={`${r.name} · ${r.guests}`}
                      description={
                        <VStack gap={2}>
                          <Text type="supporting">{r.phone}</Text>
                          {canEdit && <HStack gap={2}><SeatPicker tables={tables.data ?? []} guests={r.guests} onPick={(t) => seatAt(r, t)} /><Button label="Remove" size="sm" variant="ghost" onClick={() => act(r, 'CANCELLED')} /></HStack>}
                        </VStack>
                      }
                      endContent={<HStack gap={1} align="center"><Icon icon={Clock} size="xsm" color={over ? 'error' : 'secondary'} /><Text size="sm" hasTabularNumbers color={over ? 'accent' : 'secondary'}>{waited}m{r.quotedWaitMinutes ? ` / ${r.quotedWaitMinutes}m` : ''}</Text></HStack>}
                    />
                  );
                })}
              </List>
            )}
          </Panel>
        </VStack>
      </HStack>

      <ReservationDialog open={open} onOpenChange={setOpen} waitlist={walkIn} defaultDay={day} tables={tables.data ?? []} />
    </VStack>
  );
}

function Actions({ r, tables, onAct, onSeat }: { r: Reservation; tables: Table[]; onAct: (r: Reservation, s: string) => void; onSeat: (r: Reservation, t: string) => void }) {
  return (
    <HStack gap={1.5} align="center">
      {r.status === 'PENDING' && <Button label="Confirm" size="sm" onClick={() => onAct(r, 'CONFIRMED')} />}
      {['PENDING', 'CONFIRMED'].includes(r.status) && (r.table ? <Button label="Seat" size="sm" variant="primary" onClick={() => onAct(r, 'SEATED')} /> : <SeatPicker tables={tables} guests={r.guests} onPick={(t) => onSeat(r, t)} />)}
      {r.status === 'SEATED' && <Button label="Complete" size="sm" onClick={() => onAct(r, 'COMPLETED')} />}
      <DropdownMenu alignment="end" renderTrigger={(p) => <IconButton {...p} label={`More actions for ${r.name}`} size="sm" variant="ghost" icon={<Icon icon={MoreHorizontal} />} />}>
        {r.status !== 'SEATED' && <DropdownMenuItem label="Mark no-show" onClick={() => onAct(r, 'NO_SHOW')} />}
        <DropdownMenuItem label="Cancel reservation" variant="destructive" onClick={() => onAct(r, 'CANCELLED')} />
      </DropdownMenu>
    </HStack>
  );
}

function SeatPicker({ tables, guests, onPick }: { tables: Table[]; guests: number; onPick: (id: string) => void }) {
  const free = tables.filter((t) => !t.currentOrder && t.status !== 'OUT_OF_SERVICE' && t.capacity >= guests).sort((a, b) => a.capacity - b.capacity);
  return (
    <DropdownMenu button={{ label: 'Seat at…', size: 'sm', variant: 'primary' }} alignment="end" menuMaxHeight={288}>
      {free.map((t) => <DropdownMenuItem key={t._id} label={t.name} icon={Armchair} endContent={<Text type="supporting" size="sm">{t.area} · {t.capacity}</Text>} onClick={() => onPick(t._id)} />)}
      {!free.length && <DropdownMenuItem label={`No free table fits ${guests}`} isDisabled />}
    </DropdownMenu>
  );
}

function ReservationDialog({ open, onOpenChange, waitlist, defaultDay, tables }: { open: boolean; onOpenChange: (o: boolean) => void; waitlist: boolean; defaultDay: Date; tables: Table[] }) {
  const init = () => ({ name: '', phone: '', guests: 2, date: ymd(defaultDay), time: '20:00', table: '', occasion: '', notes: '', source: waitlist ? 'WALK_IN' : 'PHONE', wait: 20 });
  const [f, setF] = useState(init);
  useEffect(() => { if (open) setF(init()); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const at = waitlist ? new Date() : new Date(`${f.date}T${f.time}`);
  const suggest = useApi<Table | null>(['/reservations/suggest-table'], '/reservations/suggest-table', { guests: Number(f.guests), at: at.toISOString() }, { enabled: open && !waitlist && !!f.guests });
  const save = useMutate(() => api.post('/reservations', {
    name: f.name, phone: f.phone, guests: Number(f.guests), reservedAt: at.toISOString(), table: f.table || undefined, occasion: f.occasion || undefined, notes: f.notes || undefined,
    source: f.source, status: waitlist ? 'WAITLIST' : 'CONFIRMED', quotedWaitMinutes: waitlist ? Number(f.wait) : undefined,
  }), { invalidate: ['/reservations', '/tables'], success: waitlist ? 'Added to waitlist' : 'Reservation booked', onSuccess: () => onOpenChange(false) });
  const set = <K extends keyof ReturnType<typeof init>>(k: K) => (v: ReturnType<typeof init>[K]) => setF((s) => ({ ...s, [k]: v }));
  const valid = f.name.length >= 2 && f.phone.length >= 10 && Number(f.guests) > 0;
  return (
    <Dialog isOpen={open} onOpenChange={onOpenChange} width={560} purpose="form" maxHeight="90dvh">
      <VStack gap={4}>
        <DialogHeader title={waitlist ? 'Add to waitlist' : 'New reservation'} onOpenChange={onOpenChange} />
        <Grid columns={{ minWidth: 220, max: 2 }} gap={4}>
          <TextInput label="Guest name" isRequired hasAutoFocus width="100%" value={f.name} onChange={set('name')} />
          <TextInput label="Phone" isRequired type="tel" inputMode="tel" width="100%" value={f.phone} onChange={(v) => set('phone')(v.replace(/\D/g, '').slice(0, 10))} />
          <NumberInput label="Guests" isRequired min={1} isIntegerOnly width="100%" value={f.guests} onChange={set('guests')} />
          {waitlist ? <NumberInput label="Quoted wait" units="min" min={0} isIntegerOnly width="100%" value={f.wait} onChange={set('wait')} /> : (
            <Grid columns={2} gap={2}>
              <DateInput label="Date" format="date" width="100%" value={f.date as never} onChange={(v) => v && set('date')(v)} />
              <TimeInput label="Time" value={f.time as never} onChange={(v) => v && set('time')(v)} />
            </Grid>
          )}
          {!waitlist && (
            <GridSpan columns="full">
              <HStack gap={2} align="end">
                <StackItem size="fill">
                  <Selector
                    label="Table"
                    width="100%"
                    description={suggest.data ? `Suggested: ${suggest.data.name} (${suggest.data.capacity} seats)` : 'No free table found for this slot'}
                    value={f.table}
                    onChange={(v) => set('table')(v ?? '')}
                    options={[{ value: '', label: 'Assign later' }, ...tables.filter((t) => t.capacity >= Number(f.guests || 1)).map((t) => ({ value: t._id, label: `${t.name} · ${t.area} · ${t.capacity} seats` }))]}
                  />
                </StackItem>
                {suggest.data && <Button label="Use" icon={<Icon icon={Sparkles} />} onClick={() => set('table')(suggest.data!._id)} />}
              </HStack>
            </GridSpan>
          )}
          {!waitlist && <Selector label="Source" width="100%" value={f.source} onChange={(v) => set('source')(v ?? 'PHONE')} options={['PHONE', 'ONLINE', 'APP', 'WALK_IN'].map((s) => ({ value: s, label: s.replace('_', '-').toLowerCase() }))} />}
          {!waitlist && <TextInput label="Occasion" width="100%" value={f.occasion} onChange={set('occasion')} placeholder="Birthday, anniversary…" />}
          <GridSpan columns="full"><TextArea label="Notes" width="100%" value={f.notes} onChange={set('notes')} placeholder="Seating preference, allergies…" /></GridSpan>
        </Grid>
        <HStack gap={2} justify="end">
          <Button label="Cancel" variant="ghost" onClick={() => onOpenChange(false)} />
          <Button label={waitlist ? 'Add to waitlist' : 'Book table'} variant="primary" isDisabled={!valid} isLoading={save.isPending} onClick={() => save.mutate(undefined)} />
        </HStack>
      </VStack>
    </Dialog>
  );
}
