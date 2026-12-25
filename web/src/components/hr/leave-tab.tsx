'use client';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';
import { Check, ClipboardCheck, Plane, X } from 'lucide-react';
import { z } from 'zod';
import { confirm } from '@/components/common/confirm';
import { DataTable, type Column } from '@/components/common/data-table';
import { FormDialog, type FieldDef } from '@/components/common/form';
import { EmptyState } from '@/components/common/page';
import { StatusBadge } from '@/components/common/status-badge';
import { useApi, useList } from '@/hooks/use-list';
import { useMutate } from '@/hooks/use-mutate';
import { api } from '@/lib/api';
import { useCan } from '@/lib/auth-store';
import { ago, date, time } from '@/lib/format';
import { titleCase } from '@/lib/utils';
import { fullName, type EmployeeLite } from './utils';

interface LeaveRow { _id: string; employee: { _id: string; firstName: string; lastName?: string; employeeId: string }; type: string; from: string; to: string; days: number; halfDay?: boolean; reason?: string; status: string; reviewedBy?: { name: string }; reviewNote?: string; createdAt: string }

const schema = z.object({
  employee: z.string().min(1, 'Select an employee'),
  type: z.enum(['CASUAL', 'SICK', 'EARNED', 'UNPAID']),
  from: z.string().min(1, 'Required'),
  to: z.string().min(1, 'Required'),
  halfDay: z.boolean(),
  reason: z.string().min(3, 'Give a reason'),
}).refine((v) => v.to >= v.from, { path: ['to'], message: 'End date is before start date' });
type Values = z.infer<typeof schema>;


export const LEAVE_VIEW = 'attendance.leave';
export const LEAVE_DEFAULTS = { status: 'PENDING' };
export const LEAVE_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'].map((s) => ({ value: s, label: titleCase(s) }));

/** Leave requests. The page header owns search / filters (Redux view LEAVE_VIEW) and the "Apply leave" button. */
export function LeaveTab({ applying, setApplying }: { applying: boolean; setApplying: (o: boolean) => void }) {
  const list = useList<LeaveRow>('/leaves', LEAVE_DEFAULTS, { view: LEAVE_VIEW });
  // The leave API has no text search: the header's search narrows the loaded page.
  const term = list.search.trim().toLowerCase();
  const rows = term ? list.items.filter((l) => [fullName(l.employee), l.employee?.employeeId, l.reason, l.type].some((x) => x?.toLowerCase().includes(term))) : list.items;
  const emps = useApi<EmployeeLite[]>(['/employees', 'lite'], '/employees', { limit: 200, status: 'ACTIVE' });
  const canApprove = useCan('attendance', 'approve');

  const apply = useMutate((v: Values) => api.post('/leaves', v), { success: 'Leave request submitted', invalidate: ['/leaves', '/attendance'], silent: true });
  const review = useMutate(({ id, approve, note }: { id: string; approve: boolean; note?: string }) => api.post(`/leaves/${id}/review`, { approve, note }), {
    success: 'Leave reviewed', invalidate: ['/leaves', '/attendance'],
  });

  const fields: FieldDef<Values>[] = [
    { name: 'employee', label: 'Employee', type: 'select', required: true, span: 2, options: (emps.data ?? []).map((e) => ({ value: e._id, label: `${fullName(e)} · ${e.employeeId}` })) },
    { name: 'type', label: 'Leave type', type: 'select', required: true, options: ['CASUAL', 'SICK', 'EARNED', 'UNPAID'].map((t) => ({ value: t, label: titleCase(t) })) },
    { name: 'halfDay', label: 'Half day', type: 'switch' },
    { name: 'from', label: 'From', type: 'date', required: true },
    { name: 'to', label: 'To', type: 'date', required: true },
    { name: 'reason', label: 'Reason', type: 'textarea', required: true },
  ];

  const columns: Column<LeaveRow>[] = [
    { key: 'employee', header: 'Employee', cell: (l) => <VStack gap={0}><Text weight="medium">{fullName(l.employee)}</Text><Text type="supporting" size="sm">{l.employee?.employeeId}</Text></VStack> },
    { key: 'type', header: 'Type', csv: (l) => titleCase(l.type), cell: (l) => <Badge variant={l.type === 'UNPAID' ? 'neutral' : l.type === 'SICK' ? 'error' : 'info'} label={titleCase(l.type)} /> },
    { key: 'dates', header: 'Dates', csv: (l) => `${date(l.from)} – ${date(l.to)}`, cell: (l) => <Text textWrap="nowrap">{date(l.from)}{l.to !== l.from && <> → {date(l.to)}</>}</Text> },
    { key: 'days', header: 'Days', align: 'right', cell: (l) => l.days },
    { key: 'reason', header: 'Reason', cell: (l) => <Text type="supporting" maxLines={2}>{l.reason ?? '—'}</Text> },
    { key: 'status', header: 'Status', csv: (l) => titleCase(l.status), cell: (l) => <VStack gap={0.5}><StatusBadge status={l.status} />{l.reviewedBy && <Text type="supporting" size="xsm">by {l.reviewedBy.name}</Text>}</VStack> },
    { key: 'actions', header: '', align: 'right', width: 210, cell: (l) => canApprove && l.status === 'PENDING' ? (
      <HStack gap={1.5} justify="end">
        <Button label="Approve" size="sm" icon={<Icon icon={Check} color="success" />} onClick={async () => { if ((await confirm({ title: `Approve ${l.days} day(s) of ${titleCase(l.type)} leave?`, description: `${fullName(l.employee)} · ${date(l.from)} → ${date(l.to)}`, confirmLabel: 'Approve' })) !== false) review.mutate({ id: l._id, approve: true }); }} />
        <Button label="Reject" size="sm" variant="ghost" icon={<Icon icon={X} color="error" />} onClick={async () => { const note = await confirm({ title: 'Reject leave request?', reason: 'Reason for rejection', danger: true, confirmLabel: 'Reject' }); if (note !== false) review.mutate({ id: l._id, approve: false, note }); }} />
      </HStack>
    ) : null },
  ];

  return (
    <VStack gap={4}>
      <DataTable
        columns={columns} rows={rows} loading={list.isLoading} error={list.error} meta={list.meta} onPage={list.setPage} hidden={list.view.hidden}
        empty={<EmptyState icon={Plane} title={list.filters.status === 'PENDING' ? 'No pending leave requests' : 'No leave requests'} />}
      />
      <FormDialog<Values>
        open={applying} onOpenChange={setApplying} title="Apply for leave" schema={schema} fields={fields}
        defaultValues={{ employee: '', type: 'CASUAL', from: '', to: '', halfDay: false, reason: '' }}
        onSubmit={(v) => apply.mutateAsync(v)} submitLabel="Submit request"
      />
    </VStack>
  );
}

interface CorrectionRow { _id: string; date: string; employee: { firstName: string; lastName?: string; employeeId: string }; checkIn?: string; checkOut?: string; correction: { checkIn?: string; checkOut?: string; reason?: string; status: string }; updatedAt: string }

export function CorrectionsTab() {
  const q = useApi<CorrectionRow[]>(['/attendance/corrections'], '/attendance/corrections');
  const review = useMutate(({ id, approve }: { id: string; approve: boolean }) => api.post(`/attendance/${id}/correction/review`, { approve }), { success: 'Correction reviewed', invalidate: ['/attendance'] });
  return (
    <VStack gap={3}>
      <VStack gap={0.5}><Heading level={3}>Attendance corrections</Heading><Text type="supporting">Requests to fix check-in / check-out times</Text></VStack>
      <DataTable
        columns={[
          { key: 'employee', header: 'Employee', cell: (c) => <VStack gap={0}><Text weight="medium">{fullName(c.employee)}</Text><Text type="supporting" size="sm">{date(c.date)}</Text></VStack> },
          { key: 'recorded', header: 'Recorded', cell: (c) => <Text type="supporting" hasTabularNumbers>{c.checkIn ? time(c.checkIn) : '—'} → {c.checkOut ? time(c.checkOut) : '—'}</Text> },
          { key: 'requested', header: 'Requested', cell: (c) => <Text weight="medium" hasTabularNumbers>{c.correction.checkIn ? time(c.correction.checkIn) : '—'} → {c.correction.checkOut ? time(c.correction.checkOut) : '—'}</Text> },
          { key: 'reason', header: 'Reason', cell: (c) => <Text type="supporting" maxLines={2}>{c.correction.reason ?? '—'}</Text> },
          { key: 'when', header: 'Requested', cell: (c) => <Text type="supporting">{ago(c.updatedAt)}</Text> },
          { key: 'actions', header: '', align: 'right', width: 210, cell: (c) => (
            <HStack gap={1.5} justify="end">
              <Button label="Approve" size="sm" icon={<Icon icon={Check} color="success" />} isLoading={review.isPending && review.variables?.id === c._id && review.variables.approve} onClick={() => review.mutate({ id: c._id, approve: true })} />
              <Button label="Reject" size="sm" variant="ghost" icon={<Icon icon={X} color="error" />} onClick={() => review.mutate({ id: c._id, approve: false })} />
            </HStack>
          ) },
        ]}
        rows={q.data ?? []} loading={q.isLoading} error={q.error}
        empty={<EmptyState icon={ClipboardCheck} title="No pending corrections" />}
      />
    </VStack>
  );
}
