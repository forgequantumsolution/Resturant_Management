'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Code } from '@astryxdesign/core/Code';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { DropdownMenu, DropdownMenuItem } from '@astryxdesign/core/DropdownMenu';
import { Grid, GridSpan } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Selector } from '@astryxdesign/core/Selector';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Switch } from '@astryxdesign/core/Switch';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { CheckCircle2, MoreHorizontal, Pencil, UserCog, UserX, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { toast } from '@/lib/toast';
import { z } from 'zod';
import { confirm } from '@/components/common/confirm';
import { DataTable, type Column } from '@/components/common/data-table';
import { EmptyState, Field, PageHeader } from '@/components/common/page';
import { StatusBadge } from '@/components/common/status-badge';
import { useApi, useList } from '@/hooks/use-list';
import { useListView } from '@/hooks/use-list-view';
import { useMutate } from '@/hooks/use-mutate';
import { ApiError, api, errorMessage } from '@/lib/api';
import { useAuth, useCan } from '@/lib/auth-store';
import { type CsvColumn } from '@/lib/csv';
import { ago, dateTime } from '@/lib/format';

interface Role { _id: string; key: string; name: string; allBranches?: boolean }
interface User {
  _id: string; name: string; email: string; phone?: string; isActive: boolean; lastLoginAt?: string;
  role?: Role; branches: { _id: string; name: string; code: string }[]; department?: { _id: string; name: string };
}

const VIEW = 'users.list';
const USER_COLUMNS: (CsvColumn<User> & { header: string })[] = [
  { key: 'name', header: 'User', value: (u) => u.name },
  { key: 'email', header: 'Email' },
  { key: 'phone', header: 'Phone' },
  { key: 'role', header: 'Role', value: (u) => u.role?.name ?? '' },
  { key: 'branches', header: 'Branches', value: (u) => (u.role?.allBranches ? 'All branches' : u.branches.map((b) => b.name).join('; ')) },
  { key: 'department', header: 'Department', value: (u) => u.department?.name ?? '' },
  { key: 'status', header: 'Status', value: (u) => (u.isActive ? 'Active' : 'Inactive') },
  { key: 'lastLogin', header: 'Last sign-in', value: (u) => (u.lastLoginAt ? dateTime(u.lastLoginAt) : 'Never') },
];
const LOGIN_COLUMNS: CsvColumn<Login>[] = [
  { key: 'at', header: 'Time', value: (r) => dateTime(r.createdAt) },
  { key: 'user', header: 'User', value: (r) => r.user?.name ?? '' },
  { key: 'email', header: 'Email' },
  { key: 'result', header: 'Result', value: (r) => (r.success ? 'Success' : r.reason ?? 'Failed') },
  { key: 'ip', header: 'IP address' },
  { key: 'userAgent', header: 'Device' },
];

export default function UsersPage() {
  const [tab, setTab] = useState('users');
  const [newRequest, setNewRequest] = useState(0);
  const canCreate = useCan('users', 'create');
  const view = useListView(VIEW);
  const roles = useApi<Role[]>(['/roles'], '/roles');
  return (
    <VStack gap={4}>
      <PageHeader
        title="Users" description="Staff accounts, their roles and branch access"
        {...(tab === 'users' ? {
          view, searchPlaceholder: 'Search name, email, phone…',
          columns: USER_COLUMNS.filter((c) => !['email', 'phone'].includes(c.key)),
          filters: [{ name: 'role', label: 'Role', options: (roles.data ?? []).map((r) => ({ value: r._id, label: r.name })) }],
          primary: { label: 'Add user', onClick: () => setNewRequest((n) => n + 1), isHidden: !canCreate },
          exportCsv: { path: '/users', filename: 'users', columns: USER_COLUMNS },
        } : { exportCsv: { path: '/auth/login-activity', filename: 'login-activity', columns: LOGIN_COLUMNS } })}
      />
      <TabList value={tab} onChange={setTab} hasDivider>
        <Tab value="users" label="Users" />
        <Tab value="activity" label="Login activity" />
      </TabList>
      {tab === 'users' ? <UserList newRequest={newRequest} /> : <LoginActivity />}
    </VStack>
  );
}

function UserList({ newRequest }: { newRequest: number }) {
  const list = useList<User>('/users', {}, { view: VIEW });
  const roles = useApi<Role[]>(['/roles'], '/roles');
  const canEdit = useCan('users', 'edit');
  const canDelete = useCan('users', 'delete');
  const me = useAuth((s) => s.profile?.user._id);
  const [editing, setEditing] = useState<User | 'new' | null>(null);
  const deactivate = useMutate((id: string) => api.del(`/users/${id}`), { success: 'User deactivated', invalidate: ['/users'] });
  const activate = useMutate((id: string) => api.patch(`/users/${id}`, { isActive: true }), { success: 'User re-activated', invalidate: ['/users'] });
  // "Add user" sits in the page header; it bumps newRequest to open the form here.
  useEffect(() => { if (newRequest) setEditing('new'); }, [newRequest]);

  const columns: Column<User>[] = [
    { key: 'name', header: 'User', cell: (u) => (
      <HStack gap={3} align="center">
        <Avatar name={u.name} size="sm" tooltip={false} />
        <VStack gap={0}>
          <Text weight="medium" maxLines={1}>{u.name}{u._id === me ? ' (you)' : ''}</Text>
          <Text type="supporting" size="sm" maxLines={1}>{u.email}</Text>
        </VStack>
      </HStack>
    ) },
    { key: 'role', header: 'Role', cell: (u) => <Badge variant={u.role?.key === 'super_admin' || u.role?.key === 'owner' ? 'orange' : 'neutral'} label={u.role?.name ?? '—'} /> },
    { key: 'branches', header: 'Branches', cell: (u) => u.role?.allBranches ? <Text type="supporting" size="sm">All branches</Text> : u.branches.length ? <HStack gap={1} wrap="wrap">{u.branches.map((b) => <Badge key={b._id} label={b.name} />)}</HStack> : <Badge variant="error" label="None assigned" /> },
    { key: 'department', header: 'Department', cell: (u) => u.department?.name ?? '—' },
    { key: 'status', header: 'Status', cell: (u) => <StatusBadge status={u.isActive ? 'ACTIVE' : 'INACTIVE'} /> },
    { key: 'lastLogin', header: 'Last sign-in', cell: (u) => <Text type="supporting" size="sm">{u.lastLoginAt ? ago(u.lastLoginAt) : 'Never'}</Text> },
    { key: 'actions', header: '', align: 'right', width: 64, cell: (u) => (canEdit || canDelete) && (
      <DropdownMenu alignment="end" renderTrigger={(p) => <IconButton {...p} label={`Actions for ${u.name}`} variant="ghost" size="sm" icon={<Icon icon={MoreHorizontal} />} />}>
        {canEdit && <DropdownMenuItem label="Edit" icon={Pencil} onClick={() => setEditing(u)} />}
        {canEdit && !u.isActive && <DropdownMenuItem label="Re-activate" icon={CheckCircle2} onClick={() => activate.mutate(u._id)} />}
        {canDelete && u.isActive && u._id !== me && <DropdownMenuItem label="Deactivate" icon={UserX} variant="destructive" onClick={async () => { if ((await confirm({ title: `Deactivate ${u.name}?`, description: 'They will be signed out of all devices and cannot sign in until re-activated.', danger: true, confirmLabel: 'Deactivate' })) !== false) deactivate.mutate(u._id); }} />}
      </DropdownMenu>
    ) },
  ];

  return (
    <>
      <DataTable
        columns={columns} rows={list.items} loading={list.isLoading} error={list.error} onRetry={list.refetch} meta={list.meta} onPage={list.setPage}
        hidden={list.view.hidden}
        empty={<EmptyState icon={UserCog} title="No users match" />}
      />
      <UserDialog user={editing} roles={roles.data ?? []} onClose={() => setEditing(null)} onSaved={() => list.refetch()} />
    </>
  );
}

const schema = z.object({
  name: z.string().min(2, 'Enter a name'),
  email: z.email('Enter a valid email'),
  phone: z.string().optional(),
  role: z.string().min(1, 'Choose a role'),
  department: z.string().optional(),
  branches: z.array(z.string()),
  password: z.string().optional(),
  isActive: z.boolean(),
});
type Form = z.infer<typeof schema>;

function UserDialog({ user, roles, onClose, onSaved }: { user: User | 'new' | null; roles: Role[]; onClose: () => void; onSaved: () => void }) {
  const branches = useAuth((s) => s.profile?.branches ?? []);
  const depts = useApi<{ _id: string; name: string }[]>(['/departments'], '/departments', { limit: 100 });
  const current = user && user !== 'new' ? user : null;
  const { handleSubmit, control, watch, reset, setError, formState: { errors, isSubmitting } } = useForm<Form>({ resolver: zodResolver(schema) });
  useEffect(() => {
    if (!user) return;
    reset(current
      ? { name: current.name, email: current.email, phone: current.phone ?? '', role: current.role?._id ?? '', department: current.department?._id ?? '', branches: current.branches.map((b) => b._id), password: '', isActive: current.isActive }
      : { name: '', email: '', phone: '', role: '', department: '', branches: [], password: '', isActive: true });
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps
  const role = roles.find((r) => r._id === watch('role'));
  const err = (m?: string) => (m ? { type: 'error' as const, message: m } : undefined);

  const submit = handleSubmit(async (v) => {
    if (!current && (!v.password || v.password.length < 8)) { setError('password', { message: 'At least 8 characters' }); return; }
    if (v.password && v.password.length < 8) { setError('password', { message: 'At least 8 characters' }); return; }
    const body = { ...v, phone: v.phone || undefined, department: v.department || undefined, password: v.password || undefined };
    try {
      if (current) await api.patch(`/users/${current._id}`, body); else await api.post('/users', body);
      toast.success(current ? 'User updated' : 'User created');
      onSaved(); onClose();
    } catch (e) {
      if (e instanceof ApiError && Array.isArray(e.details)) for (const d of e.details as { path: keyof Form; message: string }[]) setError(d.path, { message: d.message });
      toast.error(errorMessage(e));
    }
  });

  return (
    <Dialog isOpen={!!user} onOpenChange={(o) => !o && onClose()} width={720} purpose="form" maxHeight="90dvh">
      <VStack as="form" gap={4} {...{ onSubmit: submit, noValidate: true }}>
        <DialogHeader title={current ? `Edit ${current.name}` : 'New user'} subtitle="Access is the combination of role permissions and branch assignment." onOpenChange={(o) => !o && onClose()} />
        <Grid columns={{ minWidth: 240, max: 2 }} gap={4}>
          <Controller control={control} name="name" render={({ field }) => <TextInput label="Full name" isRequired value={field.value ?? ''} onChange={field.onChange} status={err(errors.name?.message)} width="100%" />} />
          <Controller control={control} name="email" render={({ field }) => <TextInput label="Email" type="email" isRequired value={field.value ?? ''} onChange={field.onChange} status={err(errors.email?.message)} width="100%" />} />
          <Controller control={control} name="phone" render={({ field }) => <TextInput label="Phone" type="tel" value={field.value ?? ''} onChange={field.onChange} width="100%" />} />
          <Controller control={control} name="department" render={({ field }) => (
            <Selector label="Department" value={field.value ?? ''} onChange={(v) => field.onChange(v ?? '')} width="100%"
              options={[{ value: '', label: '—' }, ...(depts.data ?? []).map((d) => ({ value: d._id, label: d.name }))]} />
          )} />
          <Controller control={control} name="role" render={({ field }) => (
            <Selector label="Role" isRequired placeholder="Select role…" value={field.value || undefined} onChange={(v) => field.onChange(v ?? '')} width="100%"
              description={role?.allBranches ? 'This role can access every branch.' : undefined} status={err(errors.role?.message)}
              options={roles.map((r) => ({ value: r._id, label: r.name }))} />
          )} />
          <Controller control={control} name="password" render={({ field }) => (
            <TextInput label={current ? 'Reset password' : 'Password'} type="password" autoComplete="new-password" isRequired={!current} value={field.value ?? ''} onChange={field.onChange} width="100%"
              status={err(errors.password?.message)} description={current ? 'Leave blank to keep the current password. Resetting signs the user out everywhere.' : 'At least 8 characters with a letter and a number.'} />
          )} />
          <GridSpan columns="full">
            <Field label="Branch access">
              <Controller control={control} name="branches" render={({ field }) => (
                <Grid columns={{ minWidth: 220, max: 2 }} gap={2}>
                  {branches.map((b) => (
                    <CheckboxInput key={b._id} label={b.name} description={b.code} value={!!(role?.allBranches || field.value?.includes(b._id))} isDisabled={role?.allBranches}
                      onChange={(c) => field.onChange(c ? [...(field.value ?? []), b._id] : (field.value ?? []).filter((x) => x !== b._id))} />
                  ))}
                </Grid>
              )} />
            </Field>
          </GridSpan>
          <GridSpan columns="full">
            <Controller control={control} name="isActive" render={({ field }) => <Switch label="Active" description="Inactive users cannot sign in." value={!!field.value} onChange={field.onChange} labelSpacing="spread" labelPosition="start" width="100%" />} />
          </GridSpan>
        </Grid>
        <HStack gap={2} justify="end">
          <Button label="Cancel" variant="ghost" onClick={onClose} />
          <Button label={current ? 'Save changes' : 'Create user'} variant="primary" type="submit" isLoading={isSubmitting} />
        </HStack>
      </VStack>
    </Dialog>
  );
}

interface Login { _id: string; user?: { name: string; email: string }; email: string; success: boolean; reason?: string; ip?: string; userAgent?: string; createdAt: string }

function LoginActivity() {
  const list = useList<Login>('/auth/login-activity', {}, { limit: 25 });
  return (
    <DataTable
      dense columns={[
        { key: 'at', header: 'Time', cell: (r) => <Text textWrap="nowrap">{dateTime(r.createdAt)}</Text> },
        { key: 'user', header: 'User', cell: (r) => <VStack gap={0}><Text weight="medium">{r.user?.name ?? '—'}</Text><Text type="supporting" size="sm">{r.email}</Text></VStack> },
        { key: 'result', header: 'Result', cell: (r) => r.success ? <Badge variant="success" icon={<Icon icon={CheckCircle2} size="xsm" />} label="Success" /> : <Badge variant="error" icon={<Icon icon={XCircle} size="xsm" />} label={r.reason ?? 'Failed'} /> },
        { key: 'ip', header: 'IP address', cell: (r) => <Code color="secondary">{r.ip ?? '—'}</Code> },
        { key: 'ua', header: 'Device', cell: (r) => <Text type="supporting" size="sm" maxLines={1}>{r.userAgent ?? '—'}</Text> },
      ]}
      rows={list.items} loading={list.isLoading} error={list.error} onRetry={list.refetch} meta={list.meta} onPage={list.setPage}
      empty={<EmptyState title="No sign-in activity yet" />}
    />
  );
}
