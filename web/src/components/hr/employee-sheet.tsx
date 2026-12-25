'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@astryxdesign/core/Button';
import { DateInput } from '@astryxdesign/core/DateInput';
import { Divider } from '@astryxdesign/core/Divider';
import { Drawer, DrawerHeader } from '@astryxdesign/core/Drawer';
import { FileInput } from '@astryxdesign/core/FileInput';
import { Grid, GridSpan } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { List, ListItem } from '@astryxdesign/core/List';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Switch } from '@astryxdesign/core/Switch';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Card } from '@astryxdesign/core/Card';
import { FileText, Paperclip, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Controller, useForm, type Control, type FieldPath } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { useApi } from '@/hooks/use-list';
import { useMutate } from '@/hooks/use-mutate';
import { api, ApiError, errorMessage } from '@/lib/api';
import { money } from '@/lib/format';
import type { Employee } from '@/lib/types';
import { clean, WEEKDAYS } from './utils';

const num = (msg = 'Enter an amount') => z.number({ error: msg }).min(0, 'Cannot be negative');
const schema = z.object({
  firstName: z.string().min(2, 'Required'),
  lastName: z.string().optional(),
  phone: z.string().regex(/^\d{10,15}$/, '10–15 digits'),
  email: z.union([z.email('Invalid email'), z.literal('')]).optional(),
  gender: z.string().optional(),
  dob: z.string().optional(),
  address: z.string().optional(),
  emergencyContact: z.string().optional(),
  department: z.string().min(1, 'Select a department'),
  designation: z.string().min(2, 'Required'),
  employmentType: z.enum(['FULL_TIME', 'PART_TIME', 'CONTRACT']),
  joiningDate: z.string().min(1, 'Required'),
  status: z.enum(['ACTIVE', 'ON_LEAVE', 'RESIGNED', 'TERMINATED']),
  defaultShift: z.string().optional(),
  weeklyOff: z.number().int().min(0).max(6),
  isDeliveryPartner: z.boolean(),
  salary: z.object({ basic: num(), hra: num(), allowances: num(), overtimeRatePerHour: num(), pfApplicable: z.boolean(), professionalTax: num() }),
  bank: z.object({ accountName: z.string().optional(), accountNumber: z.string().optional(), ifsc: z.string().optional() }),
});
type Values = z.infer<typeof schema>;

const toDate = (d?: string) => (d ? d.slice(0, 10) : '');
const idOf = (v: unknown) => (v && typeof v === 'object' ? (v as { _id: string })._id : (v as string | undefined)) ?? '';

function defaults(e?: Employee | null): Values {
  return {
    firstName: e?.firstName ?? '', lastName: e?.lastName ?? '', phone: e?.phone ?? '', email: e?.email ?? '', gender: e?.gender ?? '',
    dob: toDate(e?.dob), address: e?.address ?? '', emergencyContact: (e as Employee & { emergencyContact?: string })?.emergencyContact ?? '',
    department: idOf(e?.department), designation: e?.designation ?? '', employmentType: (e?.employmentType as Values['employmentType']) ?? 'FULL_TIME',
    joiningDate: toDate(e?.joiningDate) || new Date().toISOString().slice(0, 10), status: (e?.status as Values['status']) ?? 'ACTIVE',
    defaultShift: idOf(e?.defaultShift), weeklyOff: e?.weeklyOff ?? 1, isDeliveryPartner: !!e?.isDeliveryPartner,
    salary: { basic: e?.salary?.basic ?? 0, hra: e?.salary?.hra ?? 0, allowances: e?.salary?.allowances ?? 0, overtimeRatePerHour: e?.salary?.overtimeRatePerHour ?? 0, pfApplicable: e?.salary?.pfApplicable ?? false, professionalTax: e?.salary?.professionalTax ?? 200 },
    bank: { accountName: e?.bank?.accountName ?? '', accountNumber: e?.bank?.accountNumber ?? '', ifsc: e?.bank?.ifsc ?? '' },
  };
}

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <VStack gap={3}>
      <VStack gap={0.5}>
        <Heading level={4}>{title}</Heading>
        {description && <Text type="supporting" size="sm">{description}</Text>}
      </VStack>
      <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>{children}</Grid>
    </VStack>
  );
}

const opts = (pairs: [string, string][]) => pairs.map(([value, label]) => ({ value, label }));
const GENDERS = opts([['MALE', 'Male'], ['FEMALE', 'Female'], ['OTHER', 'Other']]);
const TYPES = opts([['FULL_TIME', 'Full time'], ['PART_TIME', 'Part time'], ['CONTRACT', 'Contract']]);
const STATUSES = opts([['ACTIVE', 'Active'], ['ON_LEAVE', 'On leave'], ['RESIGNED', 'Resigned'], ['TERMINATED', 'Terminated']]);

type Status = { type: 'error'; message?: string } | undefined;
const st = (m?: string): Status => (m ? { type: 'error', message: m } : undefined);

/** Text field bound to the form. */
function TF({ control, name, label, error, ...rest }: { control: Control<Values>; name: FieldPath<Values>; label: string; error?: string; type?: 'text' | 'email' | 'tel'; placeholder?: string; isRequired?: boolean; inputMode?: 'numeric' }) {
  return <Controller control={control} name={name} render={({ field }) => <TextInput label={label} width="100%" value={String(field.value ?? '')} onChange={field.onChange} status={st(error)} {...rest} />} />;
}

/** Money field bound to the form. */
function NF({ control, name, label, error, description }: { control: Control<Values>; name: FieldPath<Values>; label: string; error?: string; description?: string }) {
  return <Controller control={control} name={name} render={({ field }) => <NumberInput label={label} width="100%" min={0} step={null} units="₹" description={description} value={field.value as number} onChange={(n) => field.onChange(Number.isFinite(n) ? n : 0)} status={st(error)} />} />;
}

/** Select bound to the form. */
function SF({ control, name, label, options, error, placeholder, isRequired }: { control: Control<Values>; name: FieldPath<Values>; label: string; options: { value: string; label: string }[]; error?: string; placeholder?: string; isRequired?: boolean }) {
  return <Controller control={control} name={name} render={({ field }) => <Selector label={label} width="100%" options={options} placeholder={placeholder} isRequired={isRequired} value={field.value === '' || field.value == null ? undefined : String(field.value)} onChange={(v) => field.onChange(v ?? '')} status={st(error)} />} />;
}

/** Date field bound to the form. */
function DF({ control, name, label, error, isRequired }: { control: Control<Values>; name: FieldPath<Values>; label: string; error?: string; isRequired?: boolean }) {
  return <Controller control={control} name={name} render={({ field }) => <DateInput label={label} width="100%" format="date" isRequired={isRequired} hasClear={!isRequired} value={(field.value ? String(field.value) : undefined) as never} onChange={(v) => field.onChange(v ?? '')} status={st(error)} />} />;
}

/** Create/edit employee in a right-hand drawer (employee = undefined → closed, null → new). */
export function EmployeeSheet({ employee, onClose }: { employee: Employee | null | undefined; onClose: () => void }) {
  const open = employee !== undefined;
  const depts = useApi<{ _id: string; name: string }[]>(['/departments'], '/departments', { limit: 100 }, { enabled: open });
  const shifts = useApi<{ _id: string; name: string; startTime: string; endTime: string }[]>(['/shifts'], '/shifts', { limit: 50 }, { enabled: open });
  const [docs, setDocs] = useState<{ name: string; url: string }[]>([]);
  const [uploading, setUploading] = useState(false);
  const { handleSubmit, reset, watch, control, setError, formState: { errors, isSubmitting } } = useForm<Values>({ resolver: zodResolver(schema) as never, defaultValues: defaults(employee) });

  useEffect(() => { if (open) { reset(defaults(employee)); setDocs(employee?.documents ?? []); } }, [open, employee]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = useMutate((body: Record<string, unknown>) => (employee ? api.patch(`/employees/${employee._id}`, body) : api.post('/employees', body)), {
    success: employee ? 'Employee updated' : 'Employee added', invalidate: ['/employees', '/attendance'], silent: true,
  });

  const submit = handleSubmit(async (v) => {
    try {
      await save.mutateAsync({ ...clean(v), salary: v.salary, documents: docs.map((d) => ({ ...d, uploadedAt: new Date().toISOString() })) });
      onClose();
    } catch (e) {
      if (e instanceof ApiError && Array.isArray(e.details)) for (const d of e.details as { path: string; message: string }[]) setError(d.path as keyof Values, { message: d.message });
      toast.error(errorMessage(e));
    }
  });

  const upload = async (file?: File | null) => {
    if (!file) return;
    setUploading(true);
    try {
      const { data } = await api.upload<{ name: string; url: string }>(file);
      setDocs((d) => [...d, { name: data.name, url: data.url }]);
    } catch (e) { toast.error(errorMessage(e)); } finally { setUploading(false); }
  };

  const s = watch('salary');
  const gross = (Number(s?.basic) || 0) + (Number(s?.hra) || 0) + (Number(s?.allowances) || 0);
  const pf = s?.pfApplicable ? (Number(s.basic) || 0) * 0.12 : 0;
  const pt = gross > 15000 ? Number(s?.professionalTax) || 0 : 0;
  const err = (path: string) => (path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], errors) as { message?: string } | undefined)?.message;
  const c = control;

  return (
    <Drawer isOpen={open} onOpenChange={(o) => !o && onClose()} label={employee ? 'Edit employee' : 'Add employee'} width={680} purpose="form">
      <VStack as="form" height="100%" {...{ onSubmit: submit, noValidate: true }}>
        <Layout
          header={<DrawerHeader hasDivider title={employee ? `${employee.firstName} ${employee.lastName ?? ''}` : 'Add employee'} subtitle={employee ? `${employee.employeeId} · ${employee.designation}` : 'Employee ID is generated automatically'} onOpenChange={(o) => !o && onClose()} />}
          content={
            <LayoutContent padding={5}>
              <VStack gap={5}>
                <Section title="Personal details">
                  <TF control={c} name="firstName" label="First name" isRequired error={err('firstName')} />
                  <TF control={c} name="lastName" label="Last name" />
                  <TF control={c} name="phone" label="Mobile" type="tel" isRequired error={err('phone')} />
                  <TF control={c} name="email" label="Email" type="email" error={err('email')} />
                  <SF control={c} name="gender" label="Gender" options={GENDERS} placeholder="—" />
                  <DF control={c} name="dob" label="Date of birth" />
                  <GridSpan columns="full"><Controller control={c} name="address" render={({ field }) => <TextArea label="Address" rows={2} width="100%" value={field.value ?? ''} onChange={field.onChange} />} /></GridSpan>
                  <GridSpan columns="full"><TF control={c} name="emergencyContact" label="Emergency contact" placeholder="Name · relation · phone" /></GridSpan>
                </Section>
                <Divider />
                <Section title="Employment">
                  <SF control={c} name="department" label="Department" isRequired error={err('department')} placeholder="Select…" options={(depts.data ?? []).map((d) => ({ value: d._id, label: d.name }))} />
                  <TF control={c} name="designation" label="Designation" isRequired placeholder="Sous Chef" error={err('designation')} />
                  <SF control={c} name="employmentType" label="Employment type" options={TYPES} />
                  <DF control={c} name="joiningDate" label="Joining date" isRequired error={err('joiningDate')} />
                  <SF control={c} name="defaultShift" label="Default shift" placeholder="No fixed shift" options={(shifts.data ?? []).map((sh) => ({ value: sh._id, label: `${sh.name} (${sh.startTime}–${sh.endTime})` }))} />
                  <Controller control={c} name="weeklyOff" render={({ field }) => <Selector label="Weekly off" width="100%" options={WEEKDAYS.map((d, i) => ({ value: String(i), label: d }))} value={String(field.value)} onChange={(v) => field.onChange(Number(v))} />} />
                  <SF control={c} name="status" label="Status" options={STATUSES} />
                  <Controller control={c} name="isDeliveryPartner" render={({ field }) => <Switch label="Delivery partner" value={field.value} onChange={field.onChange} labelPosition="start" labelSpacing="spread" width="100%" />} />
                </Section>
                <Divider />
                <Section title="Salary structure" description="Monthly amounts in ₹. Loss-of-pay is prorated from attendance at payroll time.">
                  <NF control={c} name="salary.basic" label="Basic" error={err('salary.basic')} />
                  <NF control={c} name="salary.hra" label="HRA" error={err('salary.hra')} />
                  <NF control={c} name="salary.allowances" label="Other allowances" error={err('salary.allowances')} />
                  <NF control={c} name="salary.overtimeRatePerHour" label="Overtime rate / hour" error={err('salary.overtimeRatePerHour')} />
                  <NF control={c} name="salary.professionalTax" label="Professional tax" description="Applied when gross exceeds ₹15,000" error={err('salary.professionalTax')} />
                  <Controller control={c} name="salary.pfApplicable" render={({ field }) => <Switch label="Provident fund" description="12% of basic" value={field.value} onChange={field.onChange} labelPosition="start" labelSpacing="spread" width="100%" />} />
                  <GridSpan columns="full">
                    <Card variant="muted" padding={3}>
                      <Grid columns={3} gap={2}>
                        <VStack gap={0.5}><Text type="supporting" size="sm">Monthly gross</Text><Text weight="semibold" hasTabularNumbers>{money(gross, true)}</Text></VStack>
                        <VStack gap={0.5}><Text type="supporting" size="sm">Statutory deductions</Text><Text weight="semibold" hasTabularNumbers>{money(pf + pt, true)}</Text></VStack>
                        <VStack gap={0.5}><Text type="supporting" size="sm">Est. take-home</Text><Text weight="semibold" hasTabularNumbers color="accent">{money(gross - pf - pt, true)}</Text></VStack>
                      </Grid>
                    </Card>
                  </GridSpan>
                </Section>
                <Divider />
                <Section title="Bank details">
                  <TF control={c} name="bank.accountName" label="Account holder" />
                  <TF control={c} name="bank.accountNumber" label="Account number" inputMode="numeric" />
                  <TF control={c} name="bank.ifsc" label="IFSC" />
                </Section>
                <Divider />
                <VStack gap={3}>
                  <VStack gap={0.5}>
                    <Heading level={4}>Documents</Heading>
                    <Text type="supporting" size="sm">ID proof, offer letter, certificates (PDF or image, max 5 MB)</Text>
                  </VStack>
                  <FileInput label="Upload document" isLabelHidden mode="dropzone" accept="image/png,image/jpeg,image/webp,application/pdf" maxSize={5 * 1024 * 1024} isLoading={uploading} value={null} onChange={(f) => upload(Array.isArray(f) ? f[0] : f)} width="100%" />
                  {docs.length ? (
                    <Card padding={0}>
                      <List hasDividers density="compact">
                        {docs.map((d, i) => (
                          <ListItem key={`${d.url}-${i}`} startContent={<Icon icon={FileText} color="secondary" size="sm" />}
                            label={<Link href={d.url} target="_blank" rel="noreferrer" maxLines={1}>{d.name}</Link>}
                            endContent={<IconButton label="Remove document" variant="ghost" size="sm" icon={<Icon icon={Trash2} />} onClick={() => setDocs((x) => x.filter((_, j) => j !== i))} />} />
                        ))}
                      </List>
                    </Card>
                  ) : <HStack gap={2} align="center"><Icon icon={Paperclip} size="sm" color="secondary" /><Text type="supporting" size="sm">No documents uploaded</Text></HStack>}
                </VStack>
              </VStack>
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <HStack gap={2} justify="end">
                <Button label="Cancel" variant="ghost" onClick={onClose} />
                <Button label={employee ? 'Save changes' : 'Add employee'} variant="primary" type="submit" isLoading={isSubmitting} />
              </HStack>
            </LayoutFooter>
          }
        />
      </VStack>
    </Drawer>
  );
}
