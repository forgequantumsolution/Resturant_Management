'use client';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Code } from '@astryxdesign/core/Code';
import { Grid, GridSpan } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Building2, Pencil, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { z } from 'zod';
import { confirm } from '@/components/common/confirm';
import { DataTable, type Column } from '@/components/common/data-table';
import { FormDialog, type FieldDef } from '@/components/common/form';
import { EmptyState, Panel } from '@/components/common/page';
import { StatusBadge } from '@/components/common/status-badge';
import { useApi } from '@/hooks/use-list';
import { useMutate } from '@/hooks/use-mutate';
import { api } from '@/lib/api';
import { useCan } from '@/lib/auth-store';

interface Restaurant { _id: string; name: string; legalName?: string; gstin?: string; pan?: string; email?: string; phone?: string; address?: string; currency?: string; logoUrl?: string }

export function RestaurantProfile() {
  const q = useApi<Restaurant>(['/restaurant'], '/restaurant');
  const canEdit = useCan('settings', 'edit');
  const [form, setForm] = useState<Partial<Restaurant>>({});
  useEffect(() => { if (q.data) setForm(q.data); }, [q.data]);
  const save = useMutate(() => api.patch('/restaurant', { name: form.name, legalName: form.legalName, gstin: form.gstin, pan: form.pan, email: form.email, phone: form.phone, address: form.address, currency: form.currency }), { success: 'Restaurant profile saved', invalidate: ['/restaurant'] });
  if (q.isLoading) return <Card><Skeleton height={256} /></Card>;
  const f = (k: keyof Restaurant, label: string) => {
    const set = (v: string) => setForm({ ...form, [k]: v });
    return k === 'address'
      ? <GridSpan key={k} columns="full"><TextArea label={label} value={form[k] ?? ''} isDisabled={!canEdit} onChange={set} width="100%" /></GridSpan>
      : <TextInput key={k} label={label} value={form[k] ?? ''} isDisabled={!canEdit} onChange={set} width="100%" isRequired={k === 'name'} />;
  };
  return (
    <Panel title="Restaurant profile" description="Legal and GST details printed on invoices">
      <Grid columns={{ minWidth: 240, max: 2 }} gap={4}>
        {f('name', 'Trading name')}{f('legalName', 'Legal entity name')}{f('gstin', 'GSTIN')}{f('pan', 'PAN')}{f('email', 'Email')}{f('phone', 'Phone')}{f('currency', 'Currency')}{f('logoUrl', 'Logo URL')}{f('address', 'Registered address')}
      </Grid>
      {canEdit && <HStack justify="end"><Button label="Save profile" variant="primary" isLoading={save.isPending} isDisabled={!form.name} onClick={() => save.mutate(undefined)} /></HStack>}
    </Panel>
  );
}

interface Branch { _id: string; name: string; code: string; city?: string; phone?: string; email?: string; address?: string; gstin?: string; openingTime?: string; closingTime?: string; isActive: boolean }
const branchSchema = z.object({
  name: z.string().min(2, 'Required'), code: z.string().min(2).max(10), city: z.string().optional(), phone: z.string().optional(), email: z.string().optional(),
  gstin: z.string().optional(), openingTime: z.string().regex(/^\d{2}:\d{2}$/, 'HH:MM'), closingTime: z.string().regex(/^\d{2}:\d{2}$/, 'HH:MM'), address: z.string().optional(), isActive: z.boolean(),
});
type BranchForm = z.infer<typeof branchSchema>;
const branchFields: FieldDef<BranchForm>[] = [
  { name: 'name', label: 'Branch name', required: true }, { name: 'code', label: 'Code', required: true, hint: 'Short unique code, e.g. KOR' },
  { name: 'city', label: 'City' }, { name: 'gstin', label: 'GSTIN' }, { name: 'phone', label: 'Phone' }, { name: 'email', label: 'Email' },
  { name: 'openingTime', label: 'Opens at', type: 'time' }, { name: 'closingTime', label: 'Closes at', type: 'time' },
  { name: 'address', label: 'Address', type: 'textarea' }, { name: 'isActive', label: 'Active', type: 'switch', span: 2 },
];

export function Branches() {
  const q = useApi<Branch[]>(['/branches'], '/branches');
  const canCreate = useCan('branches', 'create');
  const canEdit = useCan('branches', 'edit');
  const [editing, setEditing] = useState<Branch | 'new' | null>(null);
  const current = editing && editing !== 'new' ? editing : null;
  return (
    <>
      <DataTable
        rows={q.data ?? []} loading={q.isLoading} error={q.error} onRetry={q.refetch}
        toolbar={canCreate && <Button label="Add branch" variant="primary" size="sm" icon={<Icon icon={Plus} />} onClick={() => setEditing('new')} />}
        columns={[
          { key: 'name', header: 'Branch', cell: (b) => <HStack gap={2} align="center"><Icon icon={Building2} color="secondary" /><VStack gap={0}><Text weight="medium">{b.name}</Text><Text type="supporting" size="sm" maxLines={1}>{b.address ?? b.city}</Text></VStack></HStack> },
          { key: 'code', header: 'Code', cell: (b) => <Badge label={b.code} /> },
          { key: 'hours', header: 'Hours', cell: (b) => `${b.openingTime ?? '—'} – ${b.closingTime ?? '—'}` },
          { key: 'gstin', header: 'GSTIN', cell: (b) => <Code color="secondary">{b.gstin ?? '—'}</Code> },
          { key: 'status', header: 'Status', cell: (b) => <StatusBadge status={b.isActive ? 'ACTIVE' : 'INACTIVE'} /> },
          { key: 'a', header: '', align: 'right', width: 64, cell: (b) => canEdit && <IconButton label={`Edit ${b.name}`} variant="ghost" size="sm" icon={<Icon icon={Pencil} />} onClick={() => setEditing(b)} /> },
        ]}
        empty={<EmptyState icon={Building2} title="No branches" />}
      />
      <FormDialog<BranchForm>
        open={!!editing} onOpenChange={(o) => !o && setEditing(null)} title={current ? `Edit ${current.name}` : 'New branch'} size="lg"
        schema={branchSchema} fields={branchFields}
        defaultValues={current ? { ...current, city: current.city ?? '', phone: current.phone ?? '', email: current.email ?? '', gstin: current.gstin ?? '', address: current.address ?? '', openingTime: current.openingTime ?? '10:00', closingTime: current.closingTime ?? '23:00' } : { name: '', code: '', openingTime: '10:00', closingTime: '23:00', isActive: true }}
        onSubmit={async (v) => {
          if (current) await api.patch(`/branches/${current._id}`, v); else await api.post('/branches', v);
          toast.success(current ? 'Branch updated' : 'Branch created — assign users to give them access');
          q.refetch();
        }}
      />
    </>
  );
}

/** Generic master-data section (tables, departments, coupons) backed by a CRUD endpoint. */
export function CrudSection<T extends { _id: string }, F extends Record<string, unknown>>({ path, module, title, noun, columns, schema, fields, toForm, empty, toBody, newDefaults }: {
  path: string; module: string; title: string; noun: string;
  columns: Column<T>[];
  schema: z.ZodType<F>; fields: FieldDef<F>[]; toForm: (row: T) => F; newDefaults: F; toBody?: (f: F) => unknown; empty?: string;
}) {
  const q = useApi<T[]>([path], path, { limit: 200 });
  const canCreate = useCan(module, 'create');
  const canEdit = useCan(module, 'edit');
  const canDelete = useCan(module, 'delete');
  const [editing, setEditing] = useState<T | 'new' | null>(null);
  const current = editing && editing !== 'new' ? editing : null;
  const del = useMutate((id: string) => api.del(`${path}/${id}`), { success: `${noun} deleted`, invalidate: [path] });
  return (
    <>
      <DataTable
        rows={q.data ?? []} loading={q.isLoading} error={q.error} onRetry={q.refetch}
        toolbar={<><Text weight="semibold">{title}</Text>{canCreate && <Button label={`Add ${noun.toLowerCase()}`} variant="primary" size="sm" icon={<Icon icon={Plus} />} onClick={() => setEditing('new')} />}</>}
        columns={[...columns, { key: '_a', header: '', align: 'right', cell: (r: T) => (
          <HStack gap={1} justify="end">
            {canEdit && <Button label="Edit" variant="ghost" size="sm" onClick={() => setEditing(r)} />}
            {canDelete && <Button label="Delete" variant="ghost" size="sm" onClick={async () => { if ((await confirm({ title: `Delete this ${noun.toLowerCase()}?`, danger: true, confirmLabel: 'Delete' })) !== false) del.mutate(r._id); }} />}
          </HStack>
        ) }]}
        empty={<EmptyState title={empty ?? `No ${noun.toLowerCase()}s yet`} />}
      />
      <FormDialog<F>
        open={!!editing} onOpenChange={(o) => !o && setEditing(null)} title={current ? `Edit ${noun.toLowerCase()}` : `New ${noun.toLowerCase()}`}
        schema={schema} fields={fields} defaultValues={(current ? toForm(current) : newDefaults) as never}
        onSubmit={async (v) => {
          const body = toBody ? toBody(v) : v;
          if (current) await api.patch(`${path}/${current._id}`, body); else await api.post(path, body);
          toast.success(`${noun} saved`);
          q.refetch();
        }}
      />
    </>
  );
}
