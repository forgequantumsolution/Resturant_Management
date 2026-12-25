'use client';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Link } from '@astryxdesign/core/Link';
import { List, ListItem } from '@astryxdesign/core/List';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Switch } from '@astryxdesign/core/Switch';
import { Table, TableBody, TableCell, TableHeader, TableHeaderCell, TableRow } from '@astryxdesign/core/Table';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Banner } from '@astryxdesign/core/Banner';
import { Lock, Save, ShieldCheck, Trash2, Users } from 'lucide-react';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { toast } from '@/lib/toast';
import { confirm } from '@/components/common/confirm';
import { ErrorState, PageHeader } from '@/components/common/page';
import { useApi } from '@/hooks/use-list';
import { useMutate } from '@/hooks/use-mutate';
import { api, errorMessage } from '@/lib/api';
import { useCan } from '@/lib/auth-store';
import { titleCase } from '@/lib/utils';

type Perms = Record<string, string[]>;
interface Role { _id: string; key: string; name: string; description?: string; permissions: Perms; allBranches: boolean; isSystem: boolean; userCount: number }

const GROUPS: { label: string; modules: string[] }[] = [
  { label: 'Overview & analytics', modules: ['dashboard', 'reports', 'notifications', 'activityLogs'] },
  { label: 'Front of house', modules: ['pos', 'orders', 'tables', 'reservations', 'coupons', 'delivery', 'customers'] },
  { label: 'Kitchen & stock', modules: ['kitchen', 'menu', 'inventory', 'suppliers', 'purchases'] },
  { label: 'People', modules: ['employees', 'attendance', 'payroll'] },
  { label: 'Finance', modules: ['expenses'] },
  { label: 'Administration', modules: ['users', 'roles', 'departments', 'branches', 'settings'] },
];
const LABEL: Record<string, string> = { pos: 'Point of Sale', activityLogs: 'Activity logs', employees: 'Staff / employees' };

export default function RolesPage() {
  const roles = useApi<Role[]>(['/roles'], '/roles');
  const catalog = useApi<{ modules: string[]; actions: string[] }>(['/roles/catalog'], '/roles/catalog');
  const canCreate = useCan('roles', 'create');
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  useEffect(() => { if (!selected && roles.data?.length) setSelected(roles.data[0]._id); }, [roles.data, selected]);
  const role = roles.data?.find((r) => r._id === selected);

  return (
    <VStack gap={0}>
      <PageHeader title="Roles & access" description="Configure what each role can view, create, edit, delete, approve, export and print — per module." primary={{ label: 'New role', onClick: () => setCreating(true), isHidden: !canCreate }} />
      {roles.error ? <Card><ErrorState error={roles.error} onRetry={() => roles.refetch()} /></Card> : (
        <HStack gap={4} align="start" wrap="wrap">
          <Card padding={2} width={280}>
            {roles.isLoading ? <VStack gap={2}>{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} height={48} index={i} />)}</VStack> : (
              <List density="compact">
                {roles.data?.map((r) => (
                  <ListItem
                    key={r._id}
                    align="start"
                    isSelected={r._id === selected}
                    onClick={() => setSelected(r._id)}
                    startContent={<Icon icon={ShieldCheck} size="sm" color={r._id === selected ? 'accent' : 'secondary'} />}
                    label={<HStack gap={1.5} align="center"><Text weight="medium">{r.name}</Text>{r.isSystem && <Icon icon={Lock} size="xsm" color="secondary" label="System role" />}</HStack>}
                    description={r.description ?? r.key}
                    endContent={<HStack gap={1} align="center"><Icon icon={Users} size="xsm" color="secondary" /><Text type="supporting" size="sm" hasTabularNumbers>{r.userCount}</Text></HStack>}
                  />
                ))}
              </List>
            )}
          </Card>
          <StackItem size="fill">
            {role && catalog.data ? <RoleEditor key={`${role._id}-${role.name}-${role.allBranches}-${JSON.stringify(role.permissions)}`} role={role} actions={catalog.data.actions} modules={catalog.data.modules} onDeleted={() => setSelected(null)} />
              : <Card><Skeleton height={384} /></Card>}
          </StackItem>
        </HStack>
      )}
      <CreateRole open={creating} onClose={() => setCreating(false)} onCreated={(id) => { setSelected(id); roles.refetch(); }} />
    </VStack>
  );
}

function RoleEditor({ role, actions, modules, onDeleted }: { role: Role; actions: string[]; modules: string[]; onDeleted: () => void }) {
  const canEdit = useCan('roles', 'edit');
  const canDelete = useCan('roles', 'delete');
  const readOnly = role.key === 'super_admin' || !canEdit;
  const [perms, setPerms] = useState<Perms>(role.permissions ?? {});
  const [allBranches, setAllBranches] = useState(role.allBranches);
  const [name, setName] = useState(role.name);
  const [description, setDescription] = useState(role.description ?? '');
  const dirty = JSON.stringify(perms) !== JSON.stringify(role.permissions ?? {}) || allBranches !== role.allBranches || name !== role.name || description !== (role.description ?? '');

  const groups = useMemo(() => {
    const known = new Set(GROUPS.flatMap((g) => g.modules));
    const rest = modules.filter((m) => !known.has(m));
    return [...GROUPS.map((g) => ({ ...g, modules: g.modules.filter((m) => modules.includes(m)) })), ...(rest.length ? [{ label: 'Other', modules: rest }] : [])];
  }, [modules]);

  const has = (m: string, a: string) => role.key === 'super_admin' || !!perms[m]?.includes(a);
  const toggle = (m: string, a: string, on: boolean) => setPerms((p) => {
    let next = new Set(p[m] ?? []);
    if (on) { next.add(a); if (a !== 'view') next.add('view'); } else { next.delete(a); if (a === 'view') next = new Set(); }
    return { ...p, [m]: actions.filter((x) => next.has(x)) };
  });
  const toggleRow = (m: string) => setPerms((p) => ({ ...p, [m]: (p[m]?.length ?? 0) === actions.length ? [] : [...actions] }));
  const toggleCol = (a: string) => {
    const allOn = modules.every((m) => perms[m]?.includes(a));
    modules.forEach((m) => toggle(m, a, !allOn));
  };

  const save = useMutate(() => api.patch(`/roles/${role._id}`, { name, description, permissions: perms, allBranches }), { success: 'Role saved — applies to signed-in users immediately', invalidate: ['/roles'] });
  const del = useMutate(() => api.del(`/roles/${role._id}`), { success: 'Role deleted', invalidate: ['/roles'], onSuccess: onDeleted });
  const granted = Object.values(perms).reduce((a, x) => a + x.length, 0);
  const moduleLabel = (m: string) => LABEL[m] ?? titleCase(m.replace(/([A-Z])/g, ' $1'));
  const cap = (a: string) => a[0].toUpperCase() + a.slice(1);

  return (
    <Card padding={0}>
      <VStack gap={0}>
        <HStack gap={3} padding={4} align="start" wrap="wrap" justify="between">
          <StackItem size="fill">
            <VStack gap={2}>
              {readOnly ? <Heading level={2}>{role.name}</Heading> : <TextInput label="Role name" isLabelHidden value={name} onChange={setName} width={360} />}
              {readOnly ? <Text type="supporting">{role.description}</Text> : <TextInput label="Description" isLabelHidden value={description} onChange={setDescription} placeholder="Description" width="100%" />}
              <HStack gap={2} align="center" wrap="wrap">
                {role.isSystem && <Badge icon={<Icon icon={Lock} size="xsm" />} label="System role" />}
                <Badge variant="info" label={`${role.userCount} user${role.userCount === 1 ? '' : 's'}`} />
                <Text type="supporting" size="sm">{role.key === 'super_admin' ? 'Unrestricted access' : `${granted} permissions granted`}</Text>
              </HStack>
            </VStack>
          </StackItem>
          <HStack gap={2} align="center">
            <Switch label="All branches" value={allBranches} onChange={setAllBranches} isDisabled={readOnly} />
            {canDelete && !role.isSystem && <IconButton label="Delete role" icon={<Icon icon={Trash2} />} onClick={async () => { if ((await confirm({ title: `Delete ${role.name}?`, description: 'Users must be reassigned first.', danger: true, confirmLabel: 'Delete' })) !== false) del.mutate(undefined); }} />}
            {!readOnly && <Button label="Save" variant="primary" icon={<Icon icon={Save} />} isDisabled={!dirty} isLoading={save.isPending} onClick={() => save.mutate(undefined)} />}
          </HStack>
        </HStack>
        {role.key === 'super_admin' && <VStack paddingInline={4} paddingBlockEnd={3}><Banner status="info" title="Super Admin always has every permission and cannot be modified." /></VStack>}
        <Table density="compact" hasHover>
          <TableHeader>
            <TableRow isHeaderRow>
              <TableHeaderCell>Module</TableHeaderCell>
              {actions.map((a) => (
                <TableHeaderCell key={a}>
                  {readOnly ? <Text type="supporting" weight="medium">{cap(a)}</Text> : <Link color="secondary" weight="medium" tooltip={`Toggle ${a} for all modules`} onClick={() => toggleCol(a)}>{cap(a)}</Link>}
                </TableHeaderCell>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {groups.map((g) => (
              <Fragment key={g.label}>
                <TableRow>
                  <TableCell colSpan={actions.length + 1}><Text type="supporting" size="sm" weight="semibold">{g.label}</Text></TableCell>
                </TableRow>
                {g.modules.map((m) => (
                  <TableRow key={m}>
                    <TableCell>
                      {readOnly ? <Text weight="medium">{moduleLabel(m)}</Text> : <Link color="primary" weight="medium" tooltip="Toggle every action for this module" onClick={() => toggleRow(m)}>{moduleLabel(m)}</Link>}
                    </TableCell>
                    {actions.map((a) => (
                      <TableCell key={a}>
                        <CheckboxInput label={`${moduleLabel(m)}: ${a}`} isLabelHidden value={has(m, a)} isDisabled={readOnly} onChange={(c) => toggle(m, a, c)} />
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </Fragment>
            ))}
          </TableBody>
        </Table>
      </VStack>
    </Card>
  );
}

function CreateRole({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setName(''); setDescription(''); } }, [open]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { data } = await api.post<Role>('/roles', { name, description, permissions: { dashboard: ['view'], notifications: ['view'] } });
      toast.success('Role created — now choose its permissions');
      onCreated(data._id); onClose();
    } catch (err) { toast.error(errorMessage(err)); } finally { setBusy(false); }
  };
  return (
    <Dialog isOpen={open} onOpenChange={(o) => !o && onClose()} width={420} purpose="form">
      <VStack as="form" gap={4} {...{ onSubmit: submit }}>
        <DialogHeader title="New role" subtitle="Starts with dashboard access only; grant more in the matrix." onOpenChange={(o) => !o && onClose()} />
        <TextInput label="Role name" isRequired value={name} onChange={setName} hasAutoFocus placeholder="e.g. Shift Supervisor" width="100%" />
        <TextArea label="Description" value={description} onChange={setDescription} width="100%" />
        <HStack gap={2} justify="end">
          <Button label="Cancel" variant="ghost" onClick={onClose} />
          <Button label="Create" variant="primary" type="submit" isLoading={busy} isDisabled={name.trim().length < 2} />
        </HStack>
      </VStack>
    </Dialog>
  );
}
