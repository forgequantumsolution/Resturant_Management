'use client';
import { DateInput } from '@astryxdesign/core/DateInput';
import { DropdownMenu, DropdownMenuDivider, DropdownMenuItem } from '@astryxdesign/core/DropdownMenu';
import { FileInput } from '@astryxdesign/core/FileInput';
import { Grid } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { Token } from '@astryxdesign/core/Token';
import { ArrowDownLeft, ArrowUpRight, Check, CircleDollarSign, Clock, MoreHorizontal, Paperclip, Pencil, Repeat, Trash2, Wallet, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import { BarsChart } from '@/components/charts/charts';
import { confirm } from '@/components/common/confirm';
import { DataTable, type Column } from '@/components/common/data-table';
import { rangeLabel, type RangeValue } from '@/components/common/date-range';
import { FormDialog, type FieldDef } from '@/components/common/form';
import { EmptyState, Field, PageHeader, Panel, StatCard } from '@/components/common/page';
import { StatusBadge } from '@/components/common/status-badge';
import { useApi, useList } from '@/hooks/use-list';
import { useListView } from '@/hooks/use-list-view';
import { useMutate } from '@/hooks/use-mutate';
import { api, errorMessage } from '@/lib/api';
import { useCan } from '@/lib/auth-store';
import { date, money, time, ymd } from '@/lib/format';
import { type CsvColumn } from '@/lib/csv';
import { titleCase } from '@/lib/utils';
import { toast } from '@/lib/toast';

const CATEGORIES = ['RAW_MATERIAL', 'SALARY', 'ELECTRICITY', 'WATER', 'GAS', 'RENT', 'MAINTENANCE', 'TRANSPORT', 'MARKETING', 'PACKAGING', 'MISCELLANEOUS'];
const METHODS = ['CASH', 'BANK_TRANSFER', 'UPI', 'CARD', 'CHEQUE'];

interface Expense {
  _id: string; number: string; category: string; title: string; amount: number; taxAmount?: number; date: string; paidTo?: string; paymentMethod: string;
  reference?: string; status: string; attachments?: { name: string; url: string }[]; isRecurring?: boolean; recurrence?: { frequency?: string; nextDate?: string };
  notes?: string; createdBy?: { name: string }; approvedBy?: { name: string }; rejectionReason?: string;
}
interface Summary { byCategory: { _id: string; total: number; count: number }[]; total: number; pending: { total: number; count: number } }

const schema = z.object({
  category: z.string().min(1, 'Choose a category'),
  title: z.string().min(2, 'Describe the expense'),
  amount: z.coerce.number().positive('Enter an amount'),
  taxAmount: z.coerce.number().min(0).optional(),
  date: z.string().min(1, 'Pick a date'),
  paidTo: z.string().optional(),
  paymentMethod: z.string().min(1),
  reference: z.string().optional(),
  isRecurring: z.boolean().optional(),
  frequency: z.string().optional(),
  notes: z.string().optional(),
});
type Form = z.infer<typeof schema>;

const fields: FieldDef<Form>[] = [
  { name: 'title', label: 'Description', span: 2, required: true, placeholder: 'e.g. BESCOM electricity bill' },
  { name: 'category', label: 'Category', type: 'select', required: true, options: CATEGORIES.map((c) => ({ value: c, label: titleCase(c) })) },
  { name: 'date', label: 'Date', type: 'date', required: true },
  { name: 'amount', label: 'Amount (₹)', type: 'number', required: true },
  { name: 'taxAmount', label: 'Tax included (₹)', type: 'number' },
  { name: 'paidTo', label: 'Paid to' },
  { name: 'paymentMethod', label: 'Payment method', type: 'select', options: METHODS.map((m) => ({ value: m, label: titleCase(m) })) },
  { name: 'reference', label: 'Reference / bill no.' },
  { name: 'frequency', label: 'Repeat every', type: 'select', placeholder: 'Does not repeat', options: [{ value: 'WEEKLY', label: 'Week' }, { value: 'MONTHLY', label: 'Month' }] },
  { name: 'notes', label: 'Notes', type: 'textarea' },
];

const VIEW = 'expenses.list';
const DEFAULTS = { range: 'month' };
const STATUSES = ['PENDING', 'APPROVED', 'PAID', 'REJECTED'];

/** Columns the header can hide and the CSV download uses (the table's cells are built in ExpenseList with the same keys). */
const EXPENSE_COLUMNS: (CsvColumn<Expense> & { header: string })[] = [
  { key: 'date', header: 'Date', value: (r) => date(r.date) },
  { key: 'title', header: 'Expense', value: (r) => `${r.title}${r.paidTo ? ` (${r.paidTo})` : ''}` },
  { key: 'number', header: 'Number' },
  { key: 'category', header: 'Category', value: (r) => titleCase(r.category) },
  { key: 'method', header: 'Method', value: (r) => titleCase(r.paymentMethod) },
  { key: 'status', header: 'Status', value: (r) => titleCase(r.status) },
  { key: 'amount', header: 'Amount', value: (r) => r.amount },
];

export default function ExpensesPage() {
  const [tab, setTab] = useState('list');
  const [newRequest, setNewRequest] = useState(0);
  const canCreate = useCan('expenses', 'create');
  const view = useListView(VIEW, DEFAULTS);
  const range: RangeValue = { range: view.filters.range, from: view.filters.from, to: view.filters.to };
  const summary = useApi<Summary>(['/expenses/summary'], '/expenses/summary', range.range ? { range: range.range } : { from: range.from, to: range.to });
  const s = summary.data;
  const top = s?.byCategory[0];
  return (
    <VStack gap={5}>
      <PageHeader
        title="Expenses & cash" description={`Track spending, approvals and the daily cash book · ${rangeLabel(range)}`}
        {...(tab === 'list' ? {
          view, searchPlaceholder: 'Search description, payee, number…',
          columns: EXPENSE_COLUMNS.filter((c) => c.key !== 'number'),
          filters: [
            { name: 'range', label: 'Period', type: 'dateRange', presets: ['today', 'week', 'month', 'year'] },
            { name: 'category', label: 'Category', options: CATEGORIES.map((c) => ({ value: c, label: titleCase(c) })) },
            { name: 'status', label: 'Status', options: STATUSES.map((c) => ({ value: c, label: titleCase(c) })) },
          ],
          primary: { label: 'Add expense', onClick: () => setNewRequest((n) => n + 1), isHidden: !canCreate },
          exportCsv: { path: '/expenses', filename: 'expenses', columns: EXPENSE_COLUMNS },
        } satisfies Partial<React.ComponentProps<typeof PageHeader>> : {})}
      />
      <Grid columns={{ minWidth: 220, max: 4 }} gap={3}>
        <StatCard label="Approved spend" icon={Wallet} tone="primary" loading={summary.isLoading} value={money(s?.total, true)} hint={`${s?.byCategory.reduce((a, c) => a + c.count, 0) ?? 0} expenses`} />
        <StatCard label="Pending approval" icon={Clock} tone="warning" loading={summary.isLoading} value={money(s?.pending.total, true)} hint={`${s?.pending.count ?? 0} awaiting review`} />
        <StatCard label="Top category" icon={CircleDollarSign} tone="info" loading={summary.isLoading} value={top ? titleCase(top._id) : '—'} hint={top ? money(top.total, true) : 'No spend yet'} />
        <StatCard label="Categories used" icon={Paperclip} loading={summary.isLoading} value={s?.byCategory.length ?? 0} hint="in selected period" />
      </Grid>
      <Panel title="Spend by category" description="Approved and paid expenses">
        {summary.isLoading ? <Skeleton height={224} /> : s?.byCategory.length
          ? <BarsChart data={s.byCategory.map((c) => ({ name: titleCase(c._id), total: c.total }))} x="name" y="total" name="Spend" height={220} color="var(--chart-4)" />
          : <EmptyState title="No approved expenses in this period" isCompact />}
      </Panel>
      <VStack gap={4}>
        <TabList value={tab} onChange={setTab} hasDivider>
          <Tab value="list" label="Expenses" />
          <Tab value="cash" label="Cash book" />
        </TabList>
        {tab === 'list' ? <ExpenseList newRequest={newRequest} /> : <CashBook />}
      </VStack>
    </VStack>
  );
}

function ExpenseList({ newRequest }: { newRequest: number }) {
  const list = useList<Expense>('/expenses', DEFAULTS, { view: VIEW });
  const canEdit = useCan('expenses', 'edit');
  const canApprove = useCan('expenses', 'approve');
  const canDelete = useCan('expenses', 'delete');
  const [editing, setEditing] = useState<Expense | null | 'new'>(null);
  const [files, setFiles] = useState<{ name: string; url: string }[]>([]);
  const [uploading, setUploading] = useState(false);
  const inv = ['/expenses'];
  const review = useMutate((v: { id: string; approve: boolean; reason?: string }) => api.post(`/expenses/${v.id}/review`, v), { success: 'Expense reviewed', invalidate: inv });
  const pay = useMutate((id: string) => api.post(`/expenses/${id}/pay`, {}), { success: 'Marked as paid', invalidate: inv });
  const del = useMutate((id: string) => api.del(`/expenses/${id}`), { success: 'Expense deleted', invalidate: inv });

  const open = (e: Expense | 'new') => { setFiles(e === 'new' ? [] : e.attachments ?? []); setEditing(e); };
  // The header's "Add expense" button lives on the page; it bumps newRequest to open the form here.
  useEffect(() => { if (newRequest) { setFiles([]); setEditing('new'); } }, [newRequest]);
  const upload = async (f: File) => {
    setUploading(true);
    try { const { data } = await api.upload<{ name: string; url: string }>(f); setFiles((x) => [...x, { name: data.name, url: data.url }]); }
    catch (e) { toast.error(errorMessage(e)); } finally { setUploading(false); }
  };

  const columns: Column<Expense>[] = [
    { key: 'date', header: 'Date', cell: (r) => <Text textWrap="nowrap">{date(r.date)}</Text> },
    { key: 'title', header: 'Expense', cell: (r) => (
      <VStack gap={0.5}>
        <Text weight="medium" maxLines={1}>{r.title}</Text>
        <HStack gap={1.5} align="center" wrap="wrap">
          <Text type="supporting" size="sm">{r.number}{r.paidTo ? ` · ${r.paidTo}` : ''}</Text>
          {r.isRecurring && <Icon icon={Repeat} size="xsm" color="info" label="Recurring" />}
          {!!r.attachments?.length && <Icon icon={Paperclip} size="xsm" color="secondary" label="Has attachments" />}
        </HStack>
      </VStack>
    ) },
    { key: 'category', header: 'Category', cell: (r) => titleCase(r.category) },
    { key: 'method', header: 'Method', cell: (r) => titleCase(r.paymentMethod) },
    { key: 'status', header: 'Status', cell: (r) => <VStack gap={0.5}><StatusBadge status={r.status} />{r.rejectionReason && <Text type="supporting" size="sm" maxLines={1}>{r.rejectionReason}</Text>}</VStack> },
    { key: 'amount', header: 'Amount', align: 'right', cell: (r) => <Text weight="medium" hasTabularNumbers>{money(r.amount)}</Text> },
    { key: 'actions', header: '', align: 'right', width: 64, cell: (r) => (
      <DropdownMenu alignment="end" renderTrigger={(p) => <IconButton {...p} label={`Actions for ${r.number}`} variant="ghost" size="sm" icon={<Icon icon={MoreHorizontal} />} />}>
        {canEdit && ['PENDING', 'REJECTED'].includes(r.status) && <DropdownMenuItem label="Edit" icon={Pencil} onClick={() => open(r)} />}
        {canApprove && r.status === 'PENDING' && <DropdownMenuItem label="Approve" icon={Check} onClick={() => review.mutate({ id: r._id, approve: true })} />}
        {canApprove && r.status === 'PENDING' && <DropdownMenuItem label="Reject" icon={X} onClick={async () => { const reason = await confirm({ title: `Reject ${r.number}?`, reason: 'Why is this being rejected?', danger: true, confirmLabel: 'Reject' }); if (reason !== false) review.mutate({ id: r._id, approve: false, reason }); }} />}
        {canApprove && r.status === 'APPROVED' && <DropdownMenuItem label="Mark as paid" icon={CircleDollarSign} onClick={() => pay.mutate(r._id)} />}
        {r.attachments?.map((a) => <DropdownMenuItem key={a.url} label={a.name} icon={Paperclip} href={a.url} target="_blank" />)}
        {canDelete && r.status !== 'PAID' && <DropdownMenuDivider />}
        {canDelete && r.status !== 'PAID' && <DropdownMenuItem label="Delete" icon={Trash2} variant="destructive" onClick={async () => { if ((await confirm({ title: `Delete ${r.number}?`, description: 'This cannot be undone.', danger: true, confirmLabel: 'Delete' })) !== false) del.mutate(r._id); }} />}
      </DropdownMenu>
    ) },
  ];

  const current = editing && editing !== 'new' ? editing : null;
  return (
    <>
      <DataTable
        columns={columns} rows={list.items} loading={list.isLoading} error={list.error} onRetry={list.refetch} meta={list.meta} onPage={list.setPage}
        hidden={list.view.hidden}
        empty={<EmptyState icon={Wallet} title="No expenses found" description="Record rent, utilities, repairs and other spending to see your true profit." />}
      />
      <FormDialog<Form>
        open={!!editing} onOpenChange={(o) => !o && setEditing(null)} size="lg"
        title={current ? `Edit ${current.number}` : 'New expense'} description="Expenses are submitted for approval before payment."
        schema={schema} fields={fields}
        defaultValues={current ? {
          category: current.category, title: current.title, amount: current.amount, taxAmount: current.taxAmount ?? 0, date: ymd(new Date(current.date)),
          paidTo: current.paidTo ?? '', paymentMethod: current.paymentMethod, reference: current.reference ?? '', frequency: current.recurrence?.frequency ?? '', notes: current.notes ?? '',
        } : { category: '', title: '', date: ymd(), paymentMethod: 'CASH', frequency: '', taxAmount: 0 } as Partial<Form>}
        onSubmit={async (v) => {
          const body = {
            category: v.category, title: v.title, amount: v.amount, taxAmount: v.taxAmount || 0, date: v.date, paidTo: v.paidTo || undefined,
            paymentMethod: v.paymentMethod, reference: v.reference || undefined, notes: v.notes || undefined, attachments: files,
            isRecurring: !!v.frequency, recurrence: v.frequency ? { frequency: v.frequency } : undefined,
          };
          if (current) await api.patch(`/expenses/${current._id}`, body); else await api.post('/expenses', body);
          toast.success(current ? 'Expense updated and resubmitted' : 'Expense submitted for approval');
          list.refetch();
        }}
        extra={
          <Field label="Attachments">
            <VStack gap={2}>
              {!!files.length && (
                <HStack gap={2} wrap="wrap">
                  {files.map((f) => <Token key={f.url} label={f.name} icon={<Icon icon={Paperclip} size="xsm" />} href={f.url} onRemove={() => setFiles((x) => x.filter((y) => y.url !== f.url))} />)}
                </HStack>
              )}
              <FileInput label="Attach bill" isLabelHidden value={null} isLoading={uploading} placeholder={uploading ? 'Uploading…' : 'Attach bill (PNG, JPG, PDF)'}
                accept="image/png,image/jpeg,image/webp,application/pdf" onChange={(f) => { const one = Array.isArray(f) ? f[0] : f; if (one) upload(one); }} width="100%" />
            </VStack>
          </Field>
        }
      />
    </>
  );
}

interface CashBookData { date: string; opening: number; inflow: number; outflow: number; closing: number; lines: { at: string; type: 'IN' | 'OUT'; source: string; ref?: string; amount: number }[] }

function CashBook() {
  const [day, setDay] = useState(ymd());
  const q = useApi<CashBookData>(['/expenses/cash-book'], '/expenses/cash-book', { date: day });
  const d = q.data;
  let balance = d?.opening ?? 0;
  return (
    <VStack gap={4}>
      <HStack gap={3} align="center" wrap="wrap">
        <DateInput label="Day" isLabelHidden value={day as never} max={ymd() as never} onChange={(v) => v && setDay(v)} format="date" width={200} />
        <Text type="supporting">Cash sales, cash refunds, cash-paid expenses and supplier payments</Text>
      </HStack>
      <Grid columns={{ minWidth: 200, max: 4 }} gap={3}>
        <StatCard label="Opening balance" loading={q.isLoading} value={money(d?.opening)} />
        <StatCard label="Cash in" icon={ArrowDownLeft} tone="success" loading={q.isLoading} value={money(d?.inflow)} />
        <StatCard label="Cash out" icon={ArrowUpRight} tone="danger" loading={q.isLoading} value={money(d?.outflow)} />
        <StatCard label="Closing balance" icon={Wallet} tone="primary" loading={q.isLoading} value={money(d?.closing)} />
      </Grid>
      <DataTable<CashBookData['lines'][number] & { balance: number }>
        dense loading={q.isLoading} error={q.error} onRetry={q.refetch}
        rows={(d?.lines ?? []).map((l) => { balance += l.type === 'IN' ? l.amount : -l.amount; return { ...l, balance }; })}
        rowKey={(r) => `${r.at}-${r.ref}-${r.amount}`}
        columns={[
          { key: 'at', header: 'Time', cell: (r) => time(r.at) },
          { key: 'source', header: 'Entry', cell: (r) => <Text weight="medium">{r.source}</Text> },
          { key: 'ref', header: 'Reference', cell: (r) => <Text type="supporting">{r.ref ?? '—'}</Text> },
          { key: 'in', header: 'In', align: 'right', cell: (r) => (r.type === 'IN' ? <HStack gap={1} justify="end" align="center"><Icon icon={ArrowDownLeft} size="xsm" color="success" /><Text hasTabularNumbers>{money(r.amount)}</Text></HStack> : '') },
          { key: 'out', header: 'Out', align: 'right', cell: (r) => (r.type === 'OUT' ? <HStack gap={1} justify="end" align="center"><Icon icon={ArrowUpRight} size="xsm" color="error" /><Text hasTabularNumbers>{money(r.amount)}</Text></HStack> : '') },
          { key: 'balance', header: 'Balance', align: 'right', cell: (r) => <Text weight="medium" hasTabularNumbers>{money(r.balance)}</Text> },
        ]}
        empty={<EmptyState icon={Wallet} title="No cash movements on this day" />}
      />
    </VStack>
  );
}
