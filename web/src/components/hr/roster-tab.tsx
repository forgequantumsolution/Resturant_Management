'use client';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Selector } from '@astryxdesign/core/Selector';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Table, TableBody, TableCell, TableHeader, TableHeaderCell, TableRow } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { addDays, format, startOfWeek } from 'date-fns';
import { CalendarClock, ChevronLeft, ChevronRight, Circle, Clock, Pencil, Plus, Save, Trash2, Undo2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { z } from 'zod';
import { confirm } from '@/components/common/confirm';
import { FormDialog, type FieldDef } from '@/components/common/form';
import { EmptyState, LoadingBlock, Panel } from '@/components/common/page';
import { useApi } from '@/hooks/use-list';
import { useMutate } from '@/hooks/use-mutate';
import { api } from '@/lib/api';
import { useCan } from '@/lib/auth-store';
import { ymd } from '@/lib/format';
import { clean, fullName, type EmployeeLite } from './utils';

interface Shift { _id: string; name: string; startTime: string; endTime: string; breakMinutes?: number; color?: string; isActive?: boolean }
interface RosterEntry { _id: string; employee: string; date: string; shift?: { _id: string; name: string; color?: string } | null; isOff?: boolean }

const shiftSchema = z.object({
  name: z.string().min(2, 'At least 2 characters'),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, 'Pick a time'),
  endTime: z.string().regex(/^\d{2}:\d{2}$/, 'Pick a time'),
  breakMinutes: z.coerce.number().min(0),
  color: z.string(),
});
type ShiftValues = z.infer<typeof shiftSchema>;

const shiftFields: FieldDef<ShiftValues>[] = [
  { name: 'name', label: 'Shift name', required: true, span: 2, placeholder: 'Morning' },
  { name: 'startTime', label: 'Starts', type: 'time', required: true },
  { name: 'endTime', label: 'Ends', type: 'time', required: true },
  { name: 'breakMinutes', label: 'Break (minutes)', type: 'number' },
  { name: 'color', label: 'Colour', type: 'color', hint: 'Hex, e.g. #3b82f6' },
];

type Hue = 'red' | 'orange' | 'yellow' | 'green' | 'teal' | 'cyan' | 'blue' | 'purple' | 'pink' | 'gray';
/** Nearest named Astryx colour for a shift's hex colour. */
function hueOf(hex = '#3b82f6'): Hue {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return 'blue';
  const n = parseInt(m[1], 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d < 0.08) return 'gray';
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  return h < 15 ? 'red' : h < 40 ? 'orange' : h < 65 ? 'yellow' : h < 150 ? 'green' : h < 175 ? 'teal' : h < 200 ? 'cyan' : h < 255 ? 'blue' : h < 290 ? 'purple' : h < 340 ? 'pink' : 'red';
}

/** Cell value: '' = follow default, 'OFF' = day off, otherwise a shift id. */
const cellKey = (emp: string, day: string) => `${emp}|${day}`;
const entryValue = (e?: RosterEntry) => (!e ? '' : e.isOff ? 'OFF' : e.shift?._id ?? '');
const DEFAULT = '__default';

export function RosterTab() {
  const canCreate = useCan('attendance', 'create');
  const canEdit = useCan('attendance', 'edit');
  const canDelete = useCan('attendance', 'delete');

  const shifts = useApi<Shift[]>(['/shifts'], '/shifts', { limit: 100 });
  const [editing, setEditing] = useState<Shift | null | undefined>(undefined);
  const saveShift = useMutate(
    (v: ShiftValues) => (editing ? api.patch(`/shifts/${editing._id}`, v) : api.post('/shifts', v)),
    { success: editing ? 'Shift updated' : 'Shift created', invalidate: ['/shifts'], silent: true },
  );
  const removeShift = useMutate((id: string) => api.del(`/shifts/${id}`), { success: 'Shift deleted', invalidate: ['/shifts'] });

  return (
    <VStack gap={4}>
      <Panel
        title="Shifts" description="Working hours used for late-arrival and overtime calculation"
        action={canCreate && <Button label="New shift" size="sm" icon={<Icon icon={Plus} />} onClick={() => setEditing(null)} />}
      >
        {shifts.isLoading ? (
          <Grid columns={{ minWidth: 200, max: 4 }} gap={3}>{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} height={80} index={i} />)}</Grid>
        ) : !shifts.data?.length ? (
          <EmptyState icon={Clock} title="No shifts yet" description="Create shifts to build the weekly schedule." isCompact />
        ) : (
          <Grid columns={{ minWidth: 200, max: 4 }} gap={3}>
            {shifts.data.map((s) => (
              <Card key={s._id} variant="muted" padding={3}>
                <HStack gap={2} align="start">
                  <StackItem size="fill">
                    <VStack gap={1}>
                      <HStack gap={2} align="center"><Icon icon={Circle} size="xsm" color={hueOf(s.color)} /><Text weight="medium">{s.name}</Text></HStack>
                      <Text hasTabularNumbers>{s.startTime} – {s.endTime}</Text>
                      <Text type="supporting" size="sm">{s.breakMinutes ?? 0} min break</Text>
                    </VStack>
                  </StackItem>
                  <HStack gap={0.5}>
                    {canEdit && <IconButton label={`Edit ${s.name} shift`} variant="ghost" size="sm" icon={<Icon icon={Pencil} />} onClick={() => setEditing(s)} />}
                    {canDelete && (
                      <IconButton label={`Delete ${s.name} shift`} variant="ghost" size="sm" icon={<Icon icon={Trash2} color="error" />} onClick={async () => {
                        if ((await confirm({ title: `Delete the ${s.name} shift?`, description: 'Employees using it as their default shift will need a new one.', danger: true, confirmLabel: 'Delete' })) !== false) removeShift.mutate(s._id);
                      }} />
                    )}
                  </HStack>
                </HStack>
              </Card>
            ))}
          </Grid>
        )}
      </Panel>

      <WeeklyRoster shifts={shifts.data ?? []} canEdit={canEdit} />

      <FormDialog<ShiftValues>
        key={editing?._id ?? 'new'}
        open={editing !== undefined} onOpenChange={(o) => !o && setEditing(undefined)}
        title={editing ? `Edit ${editing.name}` : 'New shift'} schema={shiftSchema} fields={shiftFields} size="sm"
        defaultValues={{ name: editing?.name ?? '', startTime: editing?.startTime ?? '09:00', endTime: editing?.endTime ?? '17:00', breakMinutes: editing?.breakMinutes ?? 30, color: editing?.color ?? '#3b82f6' }}
        onSubmit={(v) => saveShift.mutateAsync(v)}
      />
    </VStack>
  );
}

function WeeklyRoster({ shifts, canEdit }: { shifts: Shift[]; canEdit: boolean }) {
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date(), { weekStartsOn: 1 }));
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);
  const from = ymd(days[0]), to = ymd(days[6]);
  const today = ymd();

  const emps = useApi<EmployeeLite[]>(['/employees', 'roster'], '/employees', { limit: 200, status: 'ACTIVE' });
  const roster = useApi<RosterEntry[]>(['/shifts/roster', from, to], '/shifts/roster', { from, to });
  const [draft, setDraft] = useState<Record<string, string>>({});

  const saved = useMemo(() => {
    const m: Record<string, string> = {};
    for (const e of roster.data ?? []) m[cellKey(String(e.employee), e.date)] = entryValue(e);
    return m;
  }, [roster.data]);
  const dirty = Object.keys(draft).filter((k) => draft[k] !== (saved[k] ?? ''));

  const save = useMutate(
    () => api.put('/shifts/roster', {
      entries: dirty.map((k) => {
        const [employee, date] = k.split('|');
        const v = draft[k];
        return clean({ employee, date, shift: v && v !== 'OFF' ? v : undefined, isOff: v === 'OFF' });
      }),
    }),
    { success: 'Schedule saved', invalidate: ['/shifts/roster'], onSuccess: () => setDraft({}) },
  );

  const shiftById = useMemo(() => Object.fromEntries(shifts.map((s) => [s._id, s])), [shifts]);
  const shiftOptions = useMemo(() => shifts.map((s) => ({ value: s._id, label: `${s.name} · ${s.startTime}` })), [shifts]);
  const goWeek = (n: number) => { setDraft({}); setWeekStart((w) => addDays(w, 7 * n)); };

  return (
    <Panel
      title="Weekly schedule"
      description={`${format(days[0], 'dd MMM')} – ${format(days[6], 'dd MMM yyyy')} · default cells follow each employee's default shift`}
      action={
        <HStack gap={1.5} align="center" wrap="wrap" justify="end">
          <IconButton label="Previous week" size="sm" icon={<Icon icon={ChevronLeft} />} onClick={() => goWeek(-1)} />
          <Button label="This week" size="sm" onClick={() => { setDraft({}); setWeekStart(startOfWeek(new Date(), { weekStartsOn: 1 })); }} />
          <IconButton label="Next week" size="sm" icon={<Icon icon={ChevronRight} />} onClick={() => goWeek(1)} />
          {canEdit && dirty.length > 0 && <>
            <Button label="Discard" size="sm" variant="ghost" icon={<Icon icon={Undo2} />} onClick={() => setDraft({})} />
            <Button label={`Save ${dirty.length} change${dirty.length > 1 ? 's' : ''}`} size="sm" variant="primary" icon={<Icon icon={Save} />} isLoading={save.isPending} onClick={() => save.mutate(undefined)} />
          </>}
        </HStack>
      }
    >
      {emps.isLoading || roster.isLoading ? (
        <LoadingBlock rows={5} height={36} />
      ) : !emps.data?.length ? (
        <EmptyState icon={CalendarClock} title="No active employees" isCompact />
      ) : (
        <Table density="compact">
          <TableHeader>
            <TableRow isHeaderRow>
              <TableHeaderCell scope="col">Employee</TableHeaderCell>
              {days.map((d) => (
                <TableHeaderCell key={d.toISOString()} scope="col">
                  <VStack gap={0}>
                    <Text weight="medium" color={ymd(d) === today ? 'accent' : undefined}>{format(d, 'EEE')}</Text>
                    <Text type="supporting" size="xsm">{format(d, 'dd MMM')}</Text>
                  </VStack>
                </TableHeaderCell>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {emps.data.map((e) => {
              const def = typeof e.defaultShift === 'object' ? e.defaultShift : e.defaultShift ? shiftById[e.defaultShift] : undefined;
              return (
                <TableRow key={e._id}>
                  <TableCell scope="row">
                    <VStack gap={0} minHeight={0}>
                      <Text weight="medium" textWrap="nowrap">{fullName(e)}</Text>
                      <Text type="supporting" size="sm" textWrap="nowrap">{e.designation}</Text>
                    </VStack>
                  </TableCell>
                  {days.map((d) => {
                    const day = ymd(d), k = cellKey(e._id, day);
                    const value = draft[k] ?? saved[k] ?? '';
                    const isDefaultOff = d.getDay() === e.weeklyOff;
                    const changed = k in draft && draft[k] !== (saved[k] ?? '');
                    const placeholder = isDefaultOff ? 'Weekly off' : def ? def.name : '—';
                    return (
                      <TableCell key={day}>
                        <Selector
                          label={`${fullName(e)} on ${format(d, 'EEE dd MMM')}`}
                          isLabelHidden
                          size="sm"
                          width={112}
                          variant={value ? 'input' : 'secondary'}
                          isReadOnly={!canEdit}
                          status={changed ? { type: 'warning' } : undefined}
                          options={[{ value: DEFAULT, label: `Default · ${placeholder}` }, { value: 'OFF', label: 'Off' }, ...shiftOptions]}
                          value={value || DEFAULT}
                          renderValue={(o) => (o.value === DEFAULT ? <Text type="supporting" size="sm">{placeholder}</Text> : <Text size="sm" weight={o.value === 'OFF' ? 'medium' : undefined}>{o.value === 'OFF' ? 'Off' : shiftById[o.value as string]?.name ?? String(o.label)}</Text>)}
                          onChange={(v) => setDraft((p) => ({ ...p, [k]: !v || v === DEFAULT ? '' : v }))}
                        />
                      </TableCell>
                    );
                  })}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </Panel>
  );
}
