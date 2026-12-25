'use client';
import { Icon } from '@astryxdesign/core/Icon';
import { VStack } from '@astryxdesign/core/Stack';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { CalendarCheck, CalendarDays, ClipboardCheck, Plane, Timer, Users } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { DataTable, type Column } from '@/components/common/data-table';
import { EmptyState, PageHeader } from '@/components/common/page';
import { AttendanceDaily } from '@/components/hr/attendance-daily';
import { CorrectionsTab, LEAVE_DEFAULTS, LEAVE_STATUSES, LEAVE_VIEW, LeaveTab } from '@/components/hr/leave-tab';
import { RosterTab } from '@/components/hr/roster-tab';
import { fullName, monthLabel, monthOffset } from '@/components/hr/utils';
import { useApi } from '@/hooks/use-list';
import { useListView } from '@/hooks/use-list-view';
import type { CsvColumn } from '@/lib/csv';
import { useCan } from '@/lib/auth-store';

const TABS = ['daily', 'monthly', 'leave', 'corrections', 'roster'] as const;
const MONTHLY_VIEW = 'attendance.monthly';

type MonthlyCsv = MonthlyRow;
// Header column settings / CSV for the monthly report. Keys match MonthlyReport's table columns.
const MONTHLY_COLS: CsvColumn<MonthlyCsv>[] = [
  { key: 'employee', header: 'Employee', value: (r) => `${fullName(r.employee)} (${r.employee.employeeId})` },
  { key: 'present', header: 'Present', value: (r) => r.present + r.late }, { key: 'late', header: 'Late' }, { key: 'half', header: 'Half day', value: (r) => r.halfDay },
  { key: 'absent', header: 'Absent' }, { key: 'worked', header: 'Worked', value: (r) => r.workedHours }, { key: 'ot', header: 'Overtime', value: (r) => r.overtimeHours },
  { key: 'lateMin', header: 'Late by', value: (r) => r.lateMinutes },
];
const LEAVE_COLS: CsvColumn<{ employee?: { firstName: string; lastName?: string; employeeId: string }; type: string; from: string; to: string; days: number; reason?: string; status: string }>[] = [
  { key: 'employee', header: 'Employee', value: (l) => (l.employee ? `${fullName(l.employee)} (${l.employee.employeeId})` : '') }, { key: 'type', header: 'Type' },
  { key: 'dates', header: 'Dates', value: (l) => `${l.from.slice(0, 10)} – ${l.to.slice(0, 10)}` }, { key: 'days', header: 'Days' }, { key: 'reason', header: 'Reason' }, { key: 'status', header: 'Status' },
];

export default function AttendancePage() {
  return (
    <Suspense>
      <AttendanceInner />
    </Suspense>
  );
}

function AttendanceInner() {
  const params = useSearchParams();
  const router = useRouter();
  const canApprove = useCan('attendance', 'approve');
  const initial = params.get('tab');
  const [tab, setTab] = useState<string>(TABS.includes(initial as never) ? initial! : 'daily');

  const canCreate = useCan('attendance', 'create');
  const canExport = useCan('attendance', 'export');
  const [applying, setApplying] = useState(false);
  const monthly = useListView(MONTHLY_VIEW, { month: monthOffset(0) });
  const leave = useListView(LEAVE_VIEW, LEAVE_DEFAULTS);
  const header = tab === 'monthly' ? {
    view: monthly, searchPlaceholder: 'Search employee…', columns: MONTHLY_COLS,
    filters: [{ name: 'month', label: 'Month', options: MONTHS }],
    exportCsv: canExport ? { path: '/attendance/monthly', filename: `attendance-${monthly.filters.month ?? monthOffset(0)}`, columns: MONTHLY_COLS } : undefined,
  } : tab === 'leave' ? {
    view: leave, searchPlaceholder: 'Search employee, reason…', columns: LEAVE_COLS,
    filters: [{ name: 'status', label: 'Status', options: LEAVE_STATUSES }],
    primary: { label: 'Apply leave', onClick: () => setApplying(true), isHidden: !canCreate },
    exportCsv: { path: '/leaves', filename: 'leave-requests', columns: LEAVE_COLS },
  } : {};

  const change = (t: string) => {
    setTab(t);
    router.replace(t === 'daily' ? '/attendance' : `/attendance?tab=${t}`, { scroll: false });
  };

  return (
    <VStack gap={0}>
      <PageHeader title="Attendance" description="Daily register, leave, corrections and weekly shift schedules" {...header} />
      <VStack gap={4}>
        <TabList value={tab} onChange={change} hasDivider>
          <Tab value="daily" label="Daily register" icon={<Icon icon={CalendarCheck} size="sm" />} />
          <Tab value="monthly" label="Monthly report" icon={<Icon icon={CalendarDays} size="sm" />} />
          <Tab value="leave" label="Leave" icon={<Icon icon={Plane} size="sm" />} />
          {canApprove && <Tab value="corrections" label="Corrections" icon={<Icon icon={ClipboardCheck} size="sm" />} />}
          <Tab value="roster" label="Shifts & roster" icon={<Icon icon={Timer} size="sm" />} />
        </TabList>
        {tab === 'daily' && <AttendanceDaily />}
        {tab === 'monthly' && <MonthlyReport />}
        {tab === 'leave' && <LeaveTab applying={applying} setApplying={setApplying} />}
        {tab === 'corrections' && canApprove && <CorrectionsTab />}
        {tab === 'roster' && <RosterTab />}
      </VStack>
    </VStack>
  );
}

interface MonthlyRow { _id: string; employee: { firstName: string; lastName?: string; employeeId: string; designation: string }; present: number; late: number; halfDay: number; absent: number; workedHours: number; overtimeHours: number; lateMinutes: number }

const MONTHS = Array.from({ length: 24 }, (_, i) => monthOffset(-i)).map((m) => ({ value: m, label: monthLabel(m) }));

function MonthlyReport() {
  const view = useListView(MONTHLY_VIEW, { month: monthOffset(0) });
  const month = view.filters.month ?? monthOffset(0);
  const q = useApi<MonthlyRow[]>(['/attendance/monthly', month], '/attendance/monthly', { month });
  // One row per employee for the month, so search runs here.
  const term = view.search.trim().toLowerCase();
  const rows = (q.data ?? []).filter((r) => !term || [fullName(r.employee), r.employee.employeeId, r.employee.designation].some((x) => x.toLowerCase().includes(term)));
  const num = (n: number | string, color?: 'secondary' | 'accent') => <Text hasTabularNumbers color={color}>{n}</Text>;

  const columns: Column<MonthlyRow>[] = [
    { key: 'employee', header: 'Employee', cell: (r) => <VStack gap={0}><Text weight="medium">{fullName(r.employee)}</Text><Text type="supporting" size="sm">{r.employee.employeeId} · {r.employee.designation}</Text></VStack> },
    { key: 'present', header: 'Present', align: 'right', cell: (r) => <Text hasTabularNumbers weight="medium">{r.present + r.late}</Text> },
    { key: 'late', header: 'Late', align: 'right', cell: (r) => num(r.late, r.late ? 'accent' : 'secondary') },
    { key: 'half', header: 'Half day', align: 'right', cell: (r) => num(r.halfDay) },
    { key: 'absent', header: 'Absent', align: 'right', cell: (r) => num(r.absent, r.absent ? 'accent' : 'secondary') },
    { key: 'worked', header: 'Worked', align: 'right', cell: (r) => num(`${r.workedHours}h`) },
    { key: 'ot', header: 'Overtime', align: 'right', cell: (r) => num(r.overtimeHours ? `${r.overtimeHours}h` : '—') },
    { key: 'lateMin', header: 'Late by', align: 'right', cell: (r) => num(r.lateMinutes ? `${r.lateMinutes} min` : '—', 'secondary') },
  ];

  return (
    <DataTable
      columns={columns} rows={rows} loading={q.isLoading} error={q.error} onRetry={() => q.refetch()} rowKey={(r) => r._id} hidden={view.hidden}
      toolbar={<Text type="supporting">{monthLabel(month)} · {rows.length} employees</Text>}
      empty={<EmptyState icon={Users} title={`No attendance recorded for ${monthLabel(month)}`} />}
    />
  );
}
