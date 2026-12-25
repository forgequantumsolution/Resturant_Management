'use client';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { DateInput } from '@astryxdesign/core/DateInput';
import { DateTimeInput } from '@astryxdesign/core/DateTimeInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { DropdownMenu, DropdownMenuDivider, DropdownMenuGroup, DropdownMenuItem } from '@astryxdesign/core/DropdownMenu';
import { Grid } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { CalendarOff, ChevronLeft, ChevronRight, Clock, LogIn, LogOut, MoreHorizontal, PencilLine, UserCheck, Users, UserX } from 'lucide-react';
import { useState } from 'react';
import { DataTable, type Column } from '@/components/common/data-table';
import { EmptyState, StatCard } from '@/components/common/page';
import { StatusBadge, statusLabel } from '@/components/common/status-badge';
import { useApi } from '@/hooks/use-list';
import { useMutate } from '@/hooks/use-mutate';
import { api } from '@/lib/api';
import { useCan } from '@/lib/auth-store';
import { time, ymd } from '@/lib/format';
import { fullName, hours } from './utils';

interface AttRecord { _id: string; date: string; checkIn?: string; checkOut?: string; status: string; workedMinutes?: number; lateMinutes?: number; earlyLeaveMinutes?: number; overtimeMinutes?: number; shift?: { name?: string; startTime?: string; endTime?: string }; correction?: { status?: string } }
interface Row { employee: { _id: string; employeeId: string; firstName: string; lastName?: string; designation: string; department?: { name: string } }; record: AttRecord | null; status: string }
interface Summary { total: number; present: number; late: number; halfDay: number; onLeave: number; absent: number }

const shiftDay = (d: string, n: number) => { const x = new Date(`${d}T00:00:00`); x.setDate(x.getDate() + n); return ymd(x); };
const toLocal = (iso?: string) => { if (!iso) return ''; const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const MARKS = ['PRESENT', 'LATE', 'HALF_DAY', 'ABSENT', 'LEAVE'];

export function AttendanceDaily() {
  const [day, setDay] = useState(ymd());
  const isToday = day === ymd();
  const rows = useApi<Row[]>(['/attendance/daily'], '/attendance/daily', { date: day });
  const summary = useApi<Summary>(['/attendance/summary'], '/attendance/summary', { date: day });
  const canCreate = useCan('attendance', 'create');
  const canEdit = useCan('attendance', 'edit');
  const [correcting, setCorrecting] = useState<{ row: Row; rec: AttRecord } | null>(null);
  const inv = ['/attendance', '/reports/dashboard'];

  const checkIn = useMutate((employee: string) => api.post('/attendance/check-in', { employee }), { success: 'Checked in', invalidate: inv });
  const checkOut = useMutate((employee: string) => api.post('/attendance/check-out', { employee }), { success: 'Checked out', invalidate: inv });
  const mark = useMutate((v: { employee: string; status: string }) => api.post('/attendance/mark', { ...v, date: day }), { success: 'Attendance updated', invalidate: inv });
  const s = summary.data;

  const columns: Column<Row>[] = [
    { key: 'employee', header: 'Employee', cell: (r) => <VStack gap={0}><Text weight="medium">{fullName(r.employee)}</Text><Text type="supporting" size="sm">{r.employee.employeeId} · {r.employee.designation}</Text></VStack> },
    { key: 'shift', header: 'Shift', cell: (r) => r.record?.shift?.name ? <VStack gap={0}><Text type="supporting">{r.record.shift.name}</Text><Text type="supporting" size="sm">{r.record.shift.startTime}–{r.record.shift.endTime}</Text></VStack> : '—' },
    { key: 'in', header: 'Check-in', cell: (r) => r.record?.checkIn ? <HStack gap={1.5} align="center"><Text hasTabularNumbers>{time(r.record.checkIn)}</Text>{!!r.record.lateMinutes && <Badge variant="warning" label={`+${r.record.lateMinutes}m`} />}</HStack> : '—' },
    { key: 'out', header: 'Check-out', cell: (r) => r.record?.checkOut ? <HStack gap={1.5} align="center"><Text hasTabularNumbers>{time(r.record.checkOut)}</Text>{!!r.record.earlyLeaveMinutes && <Badge variant="warning" label={`-${r.record.earlyLeaveMinutes}m`} />}</HStack> : r.record?.checkIn ? <Text size="sm" color="accent">On shift</Text> : '—' },
    { key: 'worked', header: 'Worked', align: 'right', cell: (r) => hours(r.record?.workedMinutes) },
    { key: 'ot', header: 'OT', align: 'right', cell: (r) => r.record?.overtimeMinutes ? <Text hasTabularNumbers color="accent">{hours(r.record.overtimeMinutes)}</Text> : '—' },
    { key: 'status', header: 'Status', cell: (r) => <HStack gap={1.5} align="center" wrap="wrap"><StatusBadge status={r.status} />{r.record?.correction?.status === 'PENDING' && <Badge variant="info" label="Correction pending" />}</HStack> },
    { key: 'actions', header: '', align: 'right', width: 200, cell: (r) => (
      <HStack gap={1.5} justify="end" align="center">
        {canCreate && isToday && !r.record && r.status !== 'LEAVE' && <Button label="Check in" size="sm" icon={<Icon icon={LogIn} />} isLoading={checkIn.isPending && checkIn.variables === r.employee._id} onClick={() => checkIn.mutate(r.employee._id)} />}
        {canCreate && r.record?.checkIn && !r.record.checkOut && <Button label="Check out" size="sm" icon={<Icon icon={LogOut} />} isLoading={checkOut.isPending && checkOut.variables === r.employee._id} onClick={() => checkOut.mutate(r.employee._id)} />}
        {(canEdit || (canCreate && r.record)) && (
          <DropdownMenu alignment="end" renderTrigger={(p) => <IconButton {...p} label={`More for ${fullName(r.employee)}`} variant="ghost" size="sm" icon={<Icon icon={MoreHorizontal} />} />}>
            {canEdit && (
              <DropdownMenuGroup title="Mark as">
                {MARKS.map((st) => <DropdownMenuItem key={st} label={statusLabel(st)} onClick={() => mark.mutate({ employee: r.employee._id, status: st })} />)}
              </DropdownMenuGroup>
            )}
            {canCreate && r.record?.checkIn && <DropdownMenuDivider />}
            {canCreate && r.record?.checkIn && <DropdownMenuItem label="Request correction" icon={PencilLine} onClick={() => setCorrecting({ row: r, rec: r.record! })} />}
          </DropdownMenu>
        )}
      </HStack>
    ) },
  ];

  return (
    <VStack gap={4}>
      <HStack gap={2} align="center" wrap="wrap">
        <IconButton label="Previous day" variant="ghost" icon={<Icon icon={ChevronLeft} />} onClick={() => setDay(shiftDay(day, -1))} />
        <DateInput label="Day" isLabelHidden size="sm" format="date" value={day as never} max={ymd() as never} onChange={(v) => v && setDay(v)} width={170} />
        <IconButton label="Next day" variant="ghost" icon={<Icon icon={ChevronRight} />} isDisabled={isToday} onClick={() => setDay(shiftDay(day, 1))} />
        {!isToday && <Button label="Today" size="sm" onClick={() => setDay(ymd())} />}
        <Text type="supporting">{new Date(`${day}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</Text>
      </HStack>
      <Grid columns={{ minWidth: 180, max: 5 }} gap={3}>
        <StatCard label="Active staff" icon={Users} loading={summary.isLoading} value={s?.total ?? 0} />
        <StatCard label="Present" icon={UserCheck} tone="success" loading={summary.isLoading} value={s?.present ?? 0} hint={s?.total ? `${Math.round((s.present / s.total) * 100)}% attendance` : undefined} />
        <StatCard label="Late" icon={Clock} tone="warning" loading={summary.isLoading} value={s?.late ?? 0} hint={`${s?.halfDay ?? 0} half day`} />
        <StatCard label="On leave" icon={CalendarOff} tone="info" loading={summary.isLoading} value={s?.onLeave ?? 0} />
        <StatCard label="Absent" icon={UserX} tone="danger" loading={summary.isLoading} value={s?.absent ?? 0} />
      </Grid>
      <DataTable columns={columns} rows={rows.data ?? []} loading={rows.isLoading} error={rows.error} onRetry={() => rows.refetch()} rowKey={(r) => r.employee._id}
        empty={<EmptyState icon={Users} title="No active employees in this branch" />} />
      <CorrectionDialog target={correcting} onClose={() => setCorrecting(null)} />
    </VStack>
  );
}

function CorrectionDialog({ target, onClose }: { target: { row: Row; rec: AttRecord } | null; onClose: () => void }) {
  const [checkIn, setIn] = useState('');
  const [checkOut, setOut] = useState('');
  const [reason, setReason] = useState('');
  const [key, setKey] = useState<string | null>(null);
  if (target && key !== target.rec._id) { setKey(target.rec._id); setIn(toLocal(target.rec.checkIn)); setOut(toLocal(target.rec.checkOut)); setReason(''); }
  const m = useMutate((t: { row: Row; rec: AttRecord }) => api.post(`/attendance/${t.rec._id}/correction`, { checkIn: new Date(checkIn).toISOString(), checkOut: checkOut ? new Date(checkOut).toISOString() : undefined, reason }), {
    success: 'Correction requested — awaiting approval', invalidate: ['/attendance'], onSuccess: () => { setKey(null); onClose(); },
  });
  const close = () => { setKey(null); onClose(); };
  return (
    <Dialog isOpen={!!target} onOpenChange={(o) => { if (!o) close(); }} width={420} purpose="form">
      <VStack gap={4}>
        <DialogHeader title="Request attendance correction" subtitle={target ? `${fullName(target.row.employee)} · ${target.rec.date}` : undefined} onOpenChange={(o) => { if (!o) close(); }} />
        <DateTimeInput label="Correct check-in" isRequired width="100%" value={(checkIn || undefined) as never} onChange={(v) => setIn(v ?? '')} />
        <DateTimeInput label="Correct check-out" width="100%" hasClear value={(checkOut || undefined) as never} onChange={(v) => setOut(v ?? '')} />
        <TextArea label="Reason" isRequired description="At least 5 characters" value={reason} onChange={setReason} placeholder="Biometric device was offline at shift start" />
        <HStack gap={2} justify="end">
          <Button label="Cancel" variant="ghost" onClick={close} />
          <Button label="Submit request" variant="primary" isLoading={m.isPending} isDisabled={!checkIn || reason.trim().length < 5 || (!!checkOut && checkOut <= checkIn)} onClick={() => target && m.mutate(target)} />
        </HStack>
      </VStack>
    </Dialog>
  );
}
