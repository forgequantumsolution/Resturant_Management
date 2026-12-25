'use client';
import { Avatar } from '@astryxdesign/core/Avatar';
import { DropdownMenu, DropdownMenuDivider, DropdownMenuItem } from '@astryxdesign/core/DropdownMenu';
import { Grid } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { Bike, MoreHorizontal, Pencil, Trash2, UserCheck, Users, UserX } from 'lucide-react';
import { useState } from 'react';
import { confirm } from '@/components/common/confirm';
import { DataTable, type Column } from '@/components/common/data-table';
import { EmptyState, PageHeader, StatCard } from '@/components/common/page';
import { StatusBadge } from '@/components/common/status-badge';
import { EmployeeSheet } from '@/components/hr/employee-sheet';
import { fullName } from '@/components/hr/utils';
import { useApi, useList } from '@/hooks/use-list';
import { useMutate } from '@/hooks/use-mutate';
import { api } from '@/lib/api';
import { useCan } from '@/lib/auth-store';
import { csvColumns } from '@/lib/csv';
import { date, money } from '@/lib/format';
import type { Employee } from '@/lib/types';
import { titleCase } from '@/lib/utils';

const STATUSES = ['ACTIVE', 'ON_LEAVE', 'RESIGNED', 'TERMINATED'];

export default function StaffPage() {
  const list = useList<Employee>('/employees', { status: 'ACTIVE' }, { view: 'staff' });
  const all = useApi<Employee[]>(['/employees', 'all'], '/employees', { limit: 200 });
  const depts = useApi<{ _id: string; name: string }[]>(['/departments'], '/departments', { limit: 100 });
  const [editing, setEditing] = useState<Employee | null | undefined>(undefined);
  const canCreate = useCan('employees', 'create');
  const canEdit = useCan('employees', 'edit');
  const canDelete = useCan('employees', 'delete');

  const setStatus = useMutate(({ id, status }: { id: string; status: string }) => api.patch(`/employees/${id}`, { status }), { success: 'Status updated', invalidate: ['/employees'] });
  const remove = useMutate((id: string) => api.del(`/employees/${id}`), { success: 'Employee removed', invalidate: ['/employees'] });

  const staff = all.data ?? [];
  const active = staff.filter((e) => e.status === 'ACTIVE');
  const payroll = active.reduce((s, e) => s + (e.salary?.basic ?? 0) + (e.salary?.hra ?? 0) + (e.salary?.allowances ?? 0), 0);

  const columns: Column<Employee>[] = [
    { key: 'name', header: 'Employee', csv: (e) => `${fullName(e)} (${e.employeeId})`, cell: (e) => (
      <HStack gap={2} align="center">
        <Avatar name={fullName(e)} size="sm" tooltip={false} />
        <VStack gap={0}>
          <HStack gap={1} align="center"><Text weight="medium">{fullName(e)}</Text>{e.isDeliveryPartner && <Icon icon={Bike} size="sm" color="info" label="Delivery partner" />}</HStack>
          <Text type="supporting" size="sm">{e.employeeId}</Text>
        </VStack>
      </HStack>
    ) },
    { key: 'designation', header: 'Designation' },
    { key: 'department', header: 'Department', cell: (e) => typeof e.department === 'object' ? e.department.name : '—' },
    { key: 'employmentType', header: 'Type', csv: (e) => titleCase(e.employmentType), cell: (e) => <Text type="supporting">{titleCase(e.employmentType)}</Text> },
    { key: 'phone', header: 'Phone' },
    { key: 'joiningDate', header: 'Joined', cell: (e) => <Text type="supporting">{date(e.joiningDate)}</Text> },
    { key: 'status', header: 'Status', csv: (e) => titleCase(e.status), cell: (e) => <StatusBadge status={e.status} /> },
    { key: 'actions', header: '', align: 'right', width: 64, cell: (e) => (canEdit || canDelete) ? (
      <DropdownMenu alignment="end" renderTrigger={(p) => <IconButton {...p} label={`Actions for ${fullName(e)}`} variant="ghost" size="sm" icon={<Icon icon={MoreHorizontal} />} />}>
        {canEdit && <DropdownMenuItem label="Edit" icon={Pencil} onClick={() => setEditing(e)} />}
        {canEdit && e.status !== 'ACTIVE' && <DropdownMenuItem label="Mark active" icon={UserCheck} onClick={() => setStatus.mutate({ id: e._id, status: 'ACTIVE' })} />}
        {canEdit && e.status === 'ACTIVE' && <DropdownMenuItem label="Mark resigned" icon={UserX} onClick={async () => { if ((await confirm({ title: `Mark ${e.firstName} as resigned?`, description: 'They will be excluded from attendance and payroll.', confirmLabel: 'Mark resigned' })) !== false) setStatus.mutate({ id: e._id, status: 'RESIGNED' }); }} />}
        {canDelete && <DropdownMenuDivider />}
        {canDelete && <DropdownMenuItem label="Delete" icon={Trash2} variant="destructive" onClick={async () => { if ((await confirm({ title: `Delete ${fullName(e)}?`, description: 'This permanently removes the employee record. Prefer “Mark resigned” to keep history.', danger: true, confirmLabel: 'Delete' })) !== false) remove.mutate(e._id); }} />}
      </DropdownMenu>
    ) : null },
  ];

  return (
    <VStack gap={0}>
      <PageHeader
        title="Staff" description="Employee records, employment and salary structure for this branch"
        view={list.view} searchPlaceholder="Search name, ID, phone, designation…" columns={columns}
        filters={[
          { name: 'department', label: 'Department', options: (depts.data ?? []).map((d) => ({ value: d._id, label: d.name })) },
          { name: 'status', label: 'Status', options: STATUSES.map((s) => ({ value: s, label: titleCase(s) })) },
        ]}
        primary={{ label: 'Add employee', onClick: () => setEditing(null), isHidden: !canCreate }}
        exportCsv={{ path: '/employees', filename: 'staff', columns: csvColumns(columns) }}
      />
      <VStack gap={4}>
        <Grid columns={{ minWidth: 220, max: 4 }} gap={3}>
          <StatCard label="Active staff" icon={Users} tone="primary" loading={all.isLoading} value={active.length} hint={`${staff.length} on record`} />
          <StatCard label="On leave" icon={UserX} tone="warning" loading={all.isLoading} value={staff.filter((e) => e.status === 'ON_LEAVE').length} />
          <StatCard label="Delivery partners" icon={Bike} tone="info" loading={all.isLoading} value={active.filter((e) => e.isDeliveryPartner).length} />
          <StatCard label="Monthly salary bill" icon={UserCheck} tone="success" loading={all.isLoading} value={money(payroll, true)} hint="Fixed pay, active staff" />
        </Grid>
        <DataTable
          columns={columns} rows={list.items} loading={list.isLoading} error={list.error} onRetry={() => list.refetch()}
          meta={list.meta} onPage={list.setPage} hidden={list.view.hidden} onRowClick={canEdit ? (e) => setEditing(e) : undefined}
          empty={<EmptyState icon={Users} title="No employees match" description="Adjust the filters or add a new employee." />}
        />
      </VStack>
      <EmployeeSheet employee={editing} onClose={() => setEditing(undefined)} />
    </VStack>
  );
}
