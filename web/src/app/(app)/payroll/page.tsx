'use client';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Heading, Text } from '@astryxdesign/core/Text';
import { BadgeCheck, Banknote, FileText, HandCoins, Plus, Printer, ReceiptIndianRupee, RefreshCw, Wallet } from 'lucide-react';
import { useMemo, useState } from 'react';
import { z } from 'zod';
import { confirm } from '@/components/common/confirm';
import { DataTable, type Column } from '@/components/common/data-table';
import { FormDialog, type FieldDef } from '@/components/common/form';
import { EmptyState, KeyValue, LoadingBlock, PageHeader, StatCard, TotalRow } from '@/components/common/page';
import { StatusBadge, StatusPill } from '@/components/common/status-badge';
import { clean, fullName, monthLabel, monthOffset, type EmployeeLite } from '@/components/hr/utils';
import { useApi } from '@/hooks/use-list';
import { useListView } from '@/hooks/use-list-view';
import type { CsvColumn } from '@/lib/csv';
import { useMutate } from '@/hooks/use-mutate';
import { api } from '@/lib/api';
import { useCan } from '@/lib/auth-store';
import { date, money } from '@/lib/format';

interface Earnings { basic?: number; hra?: number; allowances?: number; overtime?: number; bonus?: number }
interface Deductions { lop?: number; pf?: number; professionalTax?: number; advance?: number; other?: number }
interface PayrollRow {
  _id: string; month: string; status: 'DRAFT' | 'APPROVED' | 'PAID';
  employee: { _id: string; firstName: string; lastName?: string; employeeId: string; designation: string; bank?: { accountName?: string; accountNumber?: string; ifsc?: string } };
  workingDays?: number; paidDays?: number; lopDays?: number; overtimeHours?: number;
  earnings: Earnings; deductions: Deductions; gross: number; totalDeductions: number; net: number; paidAt?: string; paymentRef?: string;
}
interface Slip extends Omit<PayrollRow, 'employee'> {
  employee: PayrollRow['employee'] & { department?: { name: string }; joiningDate?: string };
  branch: { name: string; address?: string };
}
interface Advance { _id: string; employee: { firstName: string; lastName?: string; employeeId: string }; amount: number; recovered: number; monthlyRecovery: number; date: string; reason?: string }

const EARNING_LABELS: [keyof Earnings, string][] = [['basic', 'Basic'], ['hra', 'HRA'], ['allowances', 'Allowances'], ['overtime', 'Overtime'], ['bonus', 'Bonus']];
const DEDUCTION_LABELS: [keyof Deductions, string][] = [['lop', 'Loss of pay'], ['pf', 'Provident fund'], ['professionalTax', 'Professional tax'], ['advance', 'Advance recovery'], ['other', 'Other']];

const MONTHS = Array.from({ length: 24 }, (_, i) => monthOffset(-i)).map((m) => ({ value: m, label: monthLabel(m) }));

const RUN_VIEW = 'payroll.run';
const ADV_VIEW = 'payroll.advances';
const RUN_DEFAULTS = { month: monthOffset(-1) };

// Header column settings / CSV. Keys match the tables' column keys.
const RUN_COLS: CsvColumn<PayrollRow>[] = [
  { key: 'employee', header: 'Employee', value: (r) => `${fullName(r.employee)} (${r.employee.employeeId})` },
  { key: 'days', header: 'Paid days', value: (r) => r.paidDays }, { key: 'ot', header: 'OT', value: (r) => r.overtimeHours },
  { key: 'gross', header: 'Gross' }, { key: 'ded', header: 'Deductions', value: (r) => r.totalDeductions }, { key: 'net', header: 'Net pay' },
  { key: 'status', header: 'Status' },
];
const ADV_COLS: CsvColumn<Advance>[] = [
  { key: 'employee', header: 'Employee', value: (a) => (a.employee ? `${fullName(a.employee)} (${a.employee.employeeId})` : '') }, { key: 'date', header: 'Given on' },
  { key: 'amount', header: 'Amount' }, { key: 'emi', header: 'Per month', value: (a) => a.monthlyRecovery }, { key: 'progress', header: 'Recovered', value: (a) => a.recovered }, { key: 'reason', header: 'Reason' },
];

export default function PayrollPage() {
  const [tab, setTab] = useState('run');
  const [advanceOpen, setAdvanceOpen] = useState(false);
  const canApprove = useCan('payroll', 'approve');
  const canExport = useCan('payroll', 'export');
  const run = useListView(RUN_VIEW, RUN_DEFAULTS);
  const adv = useListView(ADV_VIEW);
  const header = tab === 'run' ? {
    view: run, searchPlaceholder: 'Search employee…', columns: RUN_COLS,
    filters: [{ name: 'month', label: 'Payroll month', options: MONTHS }],
    exportCsv: canExport ? { path: '/payroll', filename: `payroll-${run.filters.month ?? RUN_DEFAULTS.month}`, columns: RUN_COLS } : undefined,
  } : {
    view: adv, searchPlaceholder: 'Search employee, reason…', columns: ADV_COLS,
    primary: { label: 'New advance', onClick: () => setAdvanceOpen(true), isHidden: !canApprove },
    exportCsv: canExport ? { path: '/payroll/advances', filename: 'salary-advances', columns: ADV_COLS } : undefined,
  };
  return (
    <VStack gap={0}>
      <PageHeader title="Payroll" description="Monthly salary processing from attendance, overtime and advances" {...header} />
      <VStack gap={4}>
        <TabList value={tab} onChange={setTab} hasDivider>
          <Tab value="run" label="Payroll run" icon={<Icon icon={Wallet} size="sm" />} />
          <Tab value="advances" label="Salary advances" icon={<Icon icon={HandCoins} size="sm" />} />
        </TabList>
        {tab === 'run' ? <PayrollRun /> : <Advances open={advanceOpen} setOpen={setAdvanceOpen} />}
      </VStack>
    </VStack>
  );
}

function PayrollRun() {
  const view = useListView(RUN_VIEW, RUN_DEFAULTS);
  const month = view.filters.month ?? RUN_DEFAULTS.month;
  const [selected, setSelected] = useState<string[]>([]);
  const [slipId, setSlipId] = useState<string>();
  const canCreate = useCan('payroll', 'create');
  const canApprove = useCan('payroll', 'approve');

  const q = useApi<PayrollRow[]>(['/payroll', month], '/payroll', { month });
  const all = useMemo(() => q.data ?? [], [q.data]);
  // One payslip per employee for the month, so search runs here.
  const term = view.search.trim().toLowerCase();
  const rows = useMemo(() => all.filter((r) => !term || [fullName(r.employee), r.employee.employeeId, r.employee.designation].some((x) => x.toLowerCase().includes(term))), [all, term]);
  // A different month starts a fresh selection.
  const [selMonth, setSelMonth] = useState(month);
  if (selMonth !== month) { setSelMonth(month); setSelected([]); }
  const drafts = all.filter((r) => r.status === 'DRAFT');
  const totals = all.reduce((t, r) => ({ gross: t.gross + r.gross, ded: t.ded + r.totalDeductions, net: t.net + r.net, paid: t.paid + (r.status === 'PAID' ? 1 : 0) }), { gross: 0, ded: 0, net: 0, paid: 0 });

  const generate = useMutate(() => api.post<unknown[]>('/payroll/generate', { month }), {
    success: (r) => `Payroll computed for ${r.data.length} employees`, invalidate: ['/payroll'], onSuccess: () => setSelected([]),
  });
  const approve = useMutate((ids: string[]) => api.post<{ approved: number }>('/payroll/approve', { ids }), {
    success: (r) => `${r.data.approved} payslip(s) approved`, invalidate: ['/payroll'], onSuccess: () => setSelected([]),
  });
  const pay = useMutate(({ id, reference }: { id: string; reference?: string }) => api.post(`/payroll/${id}/pay`, clean({ reference })), {
    success: 'Salary marked as paid', invalidate: ['/payroll', '/expenses', '/dashboard'],
  });

  const onGenerate = async () => {
    const locked = all.length - drafts.length;
    const ok = await confirm({
      title: `${all.length ? 'Recompute' : 'Generate'} payroll for ${monthLabel(month)}?`,
      description: `Salaries are calculated from attendance, approved leave, overtime and open advances.${locked ? ` ${locked} approved/paid payslip(s) will not change.` : ''}`,
      confirmLabel: all.length ? 'Recompute' : 'Generate',
    });
    if (ok !== false) generate.mutate(undefined);
  };

  const onPay = async (r: PayrollRow) => {
    const reference = await confirm({
      title: `Pay ${money(r.net)} to ${fullName(r.employee)}?`,
      description: r.employee.bank?.accountNumber ? `A/c ${r.employee.bank.accountNumber} · ${r.employee.bank.ifsc ?? ''}` : 'No bank details on file.',
      reason: 'Payment reference (UTR / cheque no.)', confirmLabel: 'Mark paid',
    });
    if (reference !== false) pay.mutate({ id: r._id, reference: reference || undefined });
  };

  const toggle = (id: string, on: boolean) => setSelected((s) => (on ? [...s, id] : s.filter((x) => x !== id)));
  const allSelected = drafts.length > 0 && drafts.every((d) => selected.includes(d._id));

  const columns: Column<PayrollRow>[] = [
    ...(canApprove ? [{
      key: 'select', width: 48,
      header: <CheckboxInput label="Select all drafts" isLabelHidden value={allSelected ? true : selected.length ? 'indeterminate' : false} isDisabled={!drafts.length} onChange={(v) => setSelected(v ? drafts.map((d) => d._id) : [])} />,
      cell: (r: PayrollRow) => r.status === 'DRAFT' ? <CheckboxInput label={`Select ${fullName(r.employee)}`} isLabelHidden value={selected.includes(r._id)} onChange={(v) => toggle(r._id, v)} /> : null,
    } satisfies Column<PayrollRow>] : []),
    { key: 'employee', header: 'Employee', cell: (r) => <VStack gap={0}><Text weight="medium">{fullName(r.employee)}</Text><Text type="supporting" size="sm">{r.employee.employeeId} · {r.employee.designation}</Text></VStack> },
    { key: 'days', header: 'Paid days', align: 'right', cell: (r) => <HStack gap={1} justify="end" align="center"><Text hasTabularNumbers>{r.paidDays ?? '—'}</Text>{r.lopDays ? <Text size="sm" color="accent" hasTabularNumbers>−{r.lopDays}</Text> : null}</HStack> },
    { key: 'ot', header: 'OT', align: 'right', cell: (r) => <Text type="supporting" hasTabularNumbers>{r.overtimeHours ? `${r.overtimeHours}h` : '—'}</Text> },
    { key: 'gross', header: 'Gross', align: 'right', cell: (r) => <Text hasTabularNumbers>{money(r.gross)}</Text> },
    { key: 'ded', header: 'Deductions', align: 'right', cell: (r) => <Text hasTabularNumbers color="secondary">−{money(r.totalDeductions)}</Text> },
    { key: 'net', header: 'Net pay', align: 'right', cell: (r) => <Text weight="semibold" hasTabularNumbers>{money(r.net)}</Text> },
    { key: 'status', header: 'Status', cell: (r) => <VStack gap={0.5}><StatusBadge status={r.status} />{r.paidAt && <Text type="supporting" size="xsm">{date(r.paidAt)}</Text>}</VStack> },
    { key: 'actions', header: '', align: 'right', width: 160, cell: (r) => (
      <HStack gap={1.5} justify="end" align="center">
        {canApprove && r.status === 'DRAFT' && <Button label="Approve" size="sm" variant="ghost" icon={<Icon icon={BadgeCheck} />} onClick={() => approve.mutate([r._id])} />}
        {canApprove && r.status === 'APPROVED' && <Button label="Pay" size="sm" icon={<Icon icon={Banknote} />} onClick={() => onPay(r)} />}
        <IconButton label={`View payslip for ${fullName(r.employee)}`} size="sm" variant="ghost" icon={<Icon icon={FileText} />} onClick={() => setSlipId(r._id)} />
      </HStack>
    ) },
  ];

  return (
    <VStack gap={4}>
      <Grid columns={{ minWidth: 220, max: 4 }} gap={3}>
        <StatCard label="Gross payroll" value={money(totals.gross, true)} hint={`${all.length} employees`} icon={Wallet} loading={q.isLoading} />
        <StatCard label="Deductions" value={money(totals.ded, true)} hint="LOP, PF, PT, advances" icon={ReceiptIndianRupee} tone="warning" loading={q.isLoading} />
        <StatCard label="Net payable" value={money(totals.net, true)} icon={Banknote} tone="primary" loading={q.isLoading} />
        <StatCard label="Paid" value={`${totals.paid} / ${all.length}`} hint={all.length ? <ProgressBar label="Payslips paid" isLabelHidden variant="success" value={(totals.paid / all.length) * 100} /> : 'Nothing generated'} icon={BadgeCheck} tone="success" loading={q.isLoading} />
      </Grid>

      <DataTable
        columns={columns} rows={rows} loading={q.isLoading} error={q.error} onRetry={() => q.refetch()} rowKey={(r) => r._id} hidden={view.hidden}
        toolbar={<>
          <Text type="supporting">{monthLabel(month)}</Text>
          {canApprove && selected.length > 0 && <Button label={`Approve ${selected.length}`} size="sm" variant="primary" icon={<Icon icon={BadgeCheck} />} isLoading={approve.isPending} onClick={() => approve.mutate(selected)} />}
          {canCreate && <Button label={all.length ? 'Recompute' : 'Generate payroll'} size="sm" variant={all.length ? 'secondary' : 'primary'} icon={<Icon icon={all.length ? RefreshCw : Plus} />} isLoading={generate.isPending} onClick={onGenerate} />}
        </>}
        empty={<EmptyState icon={Wallet} title={`No payroll for ${monthLabel(month)}`} description={canCreate ? 'Generate payroll to compute salaries from attendance.' : undefined} />}
      />

      <PayslipDialog id={slipId} onClose={() => setSlipId(undefined)} />
    </VStack>
  );
}

function PayslipDialog({ id, onClose }: { id?: string; onClose: () => void }) {
  const q = useApi<Slip>(['/payroll/slip', id], `/payroll/${id}/slip`, undefined, { enabled: !!id });
  const canPrint = useCan('payroll', 'print');
  const s = q.data;
  return (
    <Dialog isOpen={!!id} onOpenChange={(o) => !o && onClose()} width={720} maxHeight="90dvh">
      <VStack gap={4}>
        <DialogHeader title="Salary slip" subtitle={s ? monthLabel(s.month) : undefined} onOpenChange={(o) => !o && onClose()} />
        {q.isLoading || !s ? (
          <LoadingBlock rows={3} height={48} />
        ) : (
          // astryx-exception: print-area is the hook for the @media print rule in globals.css that prints only the slip
          <VStack gap={5} className="print-area">
            <HStack gap={4} justify="between" align="start">
              <VStack gap={0.5}>
                <Heading level={3}>{s.branch?.name}</Heading>
                {s.branch?.address && <Text type="supporting" size="sm">{s.branch.address}</Text>}
              </VStack>
              <VStack gap={1} align="end">
                <Text weight="medium">Payslip · {monthLabel(s.month)}</Text>
                <StatusPill status={s.status} />
              </VStack>
            </HStack>
            <Divider />
            <KeyValue cols={3} items={[
              ['Employee', fullName(s.employee)], ['Employee ID', s.employee.employeeId], ['Designation', s.employee.designation],
              ['Department', s.employee.department?.name ?? '—'], ['Bank A/c', s.employee.bank?.accountNumber ?? '—'], ['IFSC', s.employee.bank?.ifsc ?? '—'],
              ['Working days', s.workingDays ?? '—'], ['Paid days', s.paidDays ?? '—'], ['Overtime', s.overtimeHours ? `${s.overtimeHours}h` : '—'],
            ]} />
            <Grid columns={{ minWidth: 260, max: 2 }} gap={4}>
              <SlipTable title="Earnings" rows={EARNING_LABELS.map(([k, l]) => [l, s.earnings?.[k] ?? 0])} total={['Gross earnings', s.gross]} />
              <SlipTable title="Deductions" rows={DEDUCTION_LABELS.map(([k, l]) => [l, s.deductions?.[k] ?? 0])} total={['Total deductions', s.totalDeductions]} />
            </Grid>
            <Card variant="orange" padding={4}>
              <HStack justify="between" align="center">
                <Text weight="medium">Net pay</Text>
                <Text size="xl" weight="semibold" hasTabularNumbers>{money(s.net)}</Text>
              </HStack>
            </Card>
            {s.paidAt && <Text type="supporting" size="sm">Paid on {date(s.paidAt)}{s.paymentRef ? ` · Ref ${s.paymentRef}` : ''}</Text>}
          </VStack>
        )}
        <HStack gap={2} justify="end">
          <Button label="Close" variant="ghost" onClick={onClose} />
          {canPrint && <Button label="Print" variant="primary" icon={<Icon icon={Printer} />} isDisabled={!s} onClick={() => window.print()} />}
        </HStack>
      </VStack>
    </Dialog>
  );
}

function SlipTable({ title, rows, total }: { title: string; rows: [string, number][]; total: [string, number] }) {
  return (
    <Card padding={3}>
      <VStack gap={2}>
        <Text type="label" weight="semibold" color="secondary">{title}</Text>
        <Divider />
        {rows.filter(([, v]) => v).map(([l, v]) => <TotalRow key={l} label={l} value={money(v)} />)}
        <Divider />
        <TotalRow label={total[0]} value={money(total[1])} strong />
      </VStack>
    </Card>
  );
}

const advanceSchema = z.object({
  employee: z.string().min(1, 'Select an employee'),
  amount: z.coerce.number().positive('Enter an amount'),
  monthlyRecovery: z.coerce.number().positive('Enter the monthly recovery'),
  reason: z.string(),
}).refine((v) => v.monthlyRecovery <= v.amount, { path: ['monthlyRecovery'], message: 'Cannot exceed the advance amount' });
type AdvanceValues = z.infer<typeof advanceSchema>;

function Advances({ open, setOpen }: { open: boolean; setOpen: (o: boolean) => void }) {
  const view = useListView(ADV_VIEW);
  const q = useApi<Advance[]>(['/payroll/advances'], '/payroll/advances');
  const emps = useApi<EmployeeLite[]>(['/employees', 'lite'], '/employees', { limit: 200, status: 'ACTIVE' });
  const create = useMutate((v: AdvanceValues) => api.post('/payroll/advances', clean(v)), { success: 'Advance recorded', invalidate: ['/payroll'], silent: true });

  const all = q.data ?? [];
  const term = view.search.trim().toLowerCase();
  const rows = all.filter((a) => !term || [fullName(a.employee), a.employee?.employeeId, a.reason].some((x) => x?.toLowerCase().includes(term)));
  const outstanding = all.reduce((s, a) => s + Math.max(0, a.amount - a.recovered), 0);

  const fields: FieldDef<AdvanceValues>[] = [
    { name: 'employee', label: 'Employee', type: 'select', required: true, span: 2, options: (emps.data ?? []).map((e) => ({ value: e._id, label: `${fullName(e)} · ${e.employeeId}` })) },
    { name: 'amount', label: 'Amount (₹)', type: 'number', required: true },
    { name: 'monthlyRecovery', label: 'Recover per month (₹)', type: 'number', required: true, hint: 'Deducted from each payroll until repaid' },
    { name: 'reason', label: 'Reason', type: 'textarea', span: 2 },
  ];

  const columns: Column<Advance>[] = [
    { key: 'employee', header: 'Employee', cell: (a) => <VStack gap={0}><Text weight="medium">{fullName(a.employee)}</Text><Text type="supporting" size="sm">{a.employee?.employeeId}</Text></VStack> },
    { key: 'date', header: 'Given on', cell: (a) => date(a.date) },
    { key: 'amount', header: 'Amount', align: 'right', cell: (a) => <Text hasTabularNumbers>{money(a.amount)}</Text> },
    { key: 'emi', header: 'Per month', align: 'right', cell: (a) => <Text type="supporting" hasTabularNumbers>{money(a.monthlyRecovery)}</Text> },
    { key: 'progress', header: 'Recovered', cell: (a) => (
      <VStack gap={1} minHeight={0}>
        <ProgressBar label={`Recovered for ${fullName(a.employee)}`} isLabelHidden variant="success" value={Math.max(0, Math.min(100, (a.recovered / a.amount) * 100 || 0))} />
        <Text type="supporting" size="xsm" hasTabularNumbers>{money(a.recovered)} of {money(a.amount)}</Text>
      </VStack>
    ) },
    { key: 'reason', header: 'Reason', cell: (a) => <Text type="supporting" maxLines={1}>{a.reason || '—'}</Text> },
  ];

  return (
    <>
      <DataTable
        columns={columns} rows={rows} loading={q.isLoading} error={q.error} onRetry={() => q.refetch()} rowKey={(a) => a._id} hidden={view.hidden}
        toolbar={<Text type="supporting">Outstanding: <Text weight="medium" color="primary" hasTabularNumbers>{money(outstanding)}</Text></Text>}
        empty={<EmptyState icon={HandCoins} title="No salary advances" />}
      />
      <FormDialog<AdvanceValues>
        open={open} onOpenChange={setOpen} title="Record salary advance" schema={advanceSchema} fields={fields}
        defaultValues={{ employee: '', reason: '' }} onSubmit={(v) => create.mutateAsync(v)} submitLabel="Record advance"
      />
    </>
  );
}
