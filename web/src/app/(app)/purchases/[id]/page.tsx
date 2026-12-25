'use client';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { Icon } from '@astryxdesign/core/Icon';
import { Link } from '@astryxdesign/core/Link';
import { List, ListItem } from '@astryxdesign/core/List';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Step, Stepper } from '@astryxdesign/core/Stepper';
import { Table, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { ArrowLeft, Ban, Check, CheckCircle2, FileText, PackageCheck, RotateCcw, Send, Undo2, Wallet, X } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { confirm } from '@/components/common/confirm';
import { EmptyState, ErrorState, KeyValue, PageHeader, Panel, TotalRow } from '@/components/common/page';
import { StatusPill } from '@/components/common/status-badge';
import { GrnDialog, InvoiceDialog, ReturnDialog } from '@/components/purchases/po-dialogs';
import type { PODetail, POItem } from '@/components/purchases/po-types';
import { PaymentDialog } from '@/components/purchases/payment-dialog';
import { useApi } from '@/hooks/use-list';
import { useMutate } from '@/hooks/use-mutate';
import { api } from '@/lib/api';
import { useCan } from '@/lib/auth-store';
import { date, dateTime, money } from '@/lib/format';
import { titleCase } from '@/lib/utils';

type Action = 'submit' | 'approve' | 'reject' | 'order' | 'cancel' | 'close' | 'reopen';
type Dlg = 'grn' | 'invoice' | 'pay' | 'return' | null;

function WorkflowStepper({ po }: { po: PODetail }) {
  const s = po.status;
  const after = (list: string[]) => list.includes(s);
  const steps = [
    { label: 'Request', done: s !== 'DRAFT', at: po.createdAt },
    { label: 'Approval', done: after(['APPROVED', 'ORDERED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CLOSED']), failed: s === 'REJECTED', at: po.approvedAt },
    { label: 'Ordered', done: after(['ORDERED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CLOSED']) },
    { label: 'Received', done: after(['RECEIVED', 'CLOSED']), partial: s === 'PARTIALLY_RECEIVED', at: po.grns[0]?.createdAt },
    { label: 'Invoiced', done: !!po.invoice?.number, at: po.invoice?.date },
    { label: 'Paid', done: po.paymentStatus === 'PAID', partial: po.paymentStatus === 'PARTIAL', at: po.payments[0]?.paidAt },
  ] as { label: string; done: boolean; failed?: boolean; partial?: boolean; at?: string }[];
  const current = steps.findIndex((x) => !x.done);
  return (
    <Stepper activeStep={current === -1 ? steps.length : current} label="Purchase workflow" horizontalOptions={{ minimumStepWidth: 72, collapsedVariant: "withLabel" }}>
      {steps.map((st, i) => (
        <Step
          key={st.label}
          step={i}
          label={st.failed ? 'Rejected' : st.partial ? `${st.label} (partial)` : st.label}
          description={st.at && (st.done || st.partial) ? date(st.at) : undefined}
          status={st.failed ? 'error' : st.done ? 'success' : st.partial ? 'warning' : undefined}
        />
      ))}
    </Stepper>
  );
}

type ItemRow = POItem & Record<string, unknown>;

export default function PurchaseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const q = useApi<PODetail>([`/purchases/${id}`], `/purchases/${id}`);
  const canEdit = useCan('purchases', 'edit');
  const canApprove = useCan('purchases', 'approve');
  const canReceive = useCan('purchases', 'create');
  const canPay = useCan('suppliers', 'approve');
  const [dlg, setDlg] = useState<Dlg>(null);
  const act = useMutate(({ action, note }: { action: Action; note?: string }) => api.post(`/purchases/${id}/${action}`, { note }), {
    success: (r) => `Purchase order ${titleCase(String((r as { data: { status: string } }).data.status)).toLowerCase()}`, invalidate: ['/purchases'],
  });

  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const po = q.data;
  if (!po) return <VStack gap={4}><Skeleton width={288} height={40} /><Skeleton height={96} /><Skeleton height={288} /></VStack>;

  const run = async (action: Action, opts: { title: string; description?: string; danger?: boolean; reason?: boolean | string; label: string }) => {
    const note = await confirm({ title: opts.title, description: opts.description, danger: opts.danger, reason: opts.reason, confirmLabel: opts.label });
    if (note === false) return;
    act.mutate({ action, note: note || undefined });
  };
  const s = po.status;
  const receivable = ['ORDERED', 'PARTIALLY_RECEIVED'].includes(s);
  const hasReceipts = po.items.some((i) => i.receivedQty > 0);
  const returnable = po.items.some((i) => i.receivedQty - i.returnedQty > 0.0005);
  const balance = Math.max(0, (po.invoice?.amount ?? 0) - po.paidAmount);
  const busy = act.isPending;
  const overdue = !!po.invoice?.dueDate && new Date(po.invoice.dueDate) < new Date() && balance > 0;

  const buttons = [
    s === 'DRAFT' && canEdit && <Button key="submit" label="Submit for approval" variant="primary" icon={<Icon icon={Send} />} isLoading={busy} onClick={() => run('submit', { title: `Submit ${po.number} for approval?`, label: 'Submit' })} />,
    s === 'PENDING_APPROVAL' && canApprove && <Button key="reject" label="Reject" icon={<Icon icon={X} />} isDisabled={busy} onClick={() => run('reject', { title: `Reject ${po.number}?`, reason: 'Reason for rejection', danger: true, label: 'Reject' })} />,
    s === 'PENDING_APPROVAL' && canApprove && <Button key="approve" label="Approve" variant="primary" icon={<Icon icon={Check} />} isLoading={busy} onClick={() => run('approve', { title: `Approve ${po.number}?`, description: `${money(po.grandTotal)} with ${po.supplier.name}`, reason: 'Note (optional)', label: 'Approve' })} />,
    s === 'APPROVED' && canEdit && <Button key="order" label="Mark as ordered" variant="primary" icon={<Icon icon={Send} />} isLoading={busy} onClick={() => run('order', { title: `Place ${po.number} with ${po.supplier.name}?`, description: 'Marks the order as sent to the supplier.', label: 'Mark as ordered' })} />,
    s === 'REJECTED' && canEdit && <Button key="reopen" label="Reopen as draft" icon={<Icon icon={RotateCcw} />} isLoading={busy} onClick={() => run('reopen', { title: `Reopen ${po.number} as draft?`, label: 'Reopen' })} />,
    receivable && canReceive && <Button key="grn" label="Receive goods" variant="primary" icon={<Icon icon={PackageCheck} />} onClick={() => setDlg('grn')} />,
    hasReceipts && !po.invoice?.number && canApprove && <Button key="inv" label="Record invoice" icon={<Icon icon={FileText} />} onClick={() => setDlg('invoice')} />,
    po.invoice?.number && balance > 0.005 && canPay && <Button key="pay" label={`Pay ${money(balance)}`} variant="primary" icon={<Icon icon={Wallet} />} onClick={() => setDlg('pay')} />,
    ['PARTIALLY_RECEIVED', 'RECEIVED'].includes(s) && canEdit && <Button key="close" label="Close" icon={<Icon icon={CheckCircle2} />} isLoading={busy} onClick={() => run('close', { title: `Close ${po.number}?`, description: s === 'PARTIALLY_RECEIVED' ? 'Pending quantities will no longer be expected.' : undefined, label: 'Close order' })} />,
    returnable && canApprove && <Button key="ret" label="Return" variant="ghost" icon={<Icon icon={Undo2} />} onClick={() => setDlg('return')} />,
    ['DRAFT', 'PENDING_APPROVAL', 'APPROVED'].includes(s) && canApprove && <Button key="cancel" label="Cancel" variant="destructive" icon={<Icon icon={Ban} />} isDisabled={busy} onClick={() => run('cancel', { title: `Cancel ${po.number}?`, reason: 'Reason', danger: true, label: 'Cancel order' })} />,
  ].filter(Boolean);

  const itemCols: TableColumn<ItemRow>[] = [
    { key: 'name', header: 'Item', width: proportional(2, { minWidth: 180 }), renderCell: (i) => {
      const pct = Math.min(100, (i.receivedQty / i.quantity) * 100);
      return <VStack gap={1}><Text weight="medium">{i.name}</Text><ProgressBar label={`${i.name} received`} isLabelHidden value={pct} variant={pct >= 99.9 ? 'success' : 'warning'} /></VStack>;
    } },
    { key: 'quantity', header: 'Ordered', align: 'end', renderCell: (i) => <Text hasTabularNumbers>{i.quantity} {i.unit}</Text> },
    { key: 'receivedQty', header: 'Received', align: 'end', renderCell: (i) => <Text hasTabularNumbers>{i.receivedQty}</Text> },
    { key: 'returnedQty', header: 'Returned', align: 'end', renderCell: (i) => <Text hasTabularNumbers>{i.returnedQty || '—'}</Text> },
    { key: 'unitPrice', header: 'Rate', align: 'end', renderCell: (i) => <Text hasTabularNumbers>{money(i.unitPrice)}</Text> },
    { key: 'taxRate', header: 'Tax', align: 'end', renderCell: (i) => <Text type="supporting" hasTabularNumbers>{i.taxRate}%</Text> },
    { key: 'total', header: 'Total', align: 'end', renderCell: (i) => <Text weight="medium" hasTabularNumbers>{money(i.total)}</Text> },
  ];

  return (
    <VStack gap={4}>
      <HStack><Link href="/purchases" color="secondary" type="supporting"><HStack gap={1} align="center"><Icon icon={ArrowLeft} size="sm" />Purchases</HStack></Link></HStack>
      <PageHeader
        title={po.number}
        description={`${po.supplier.name} · raised ${dateTime(po.createdAt)}${po.requestedBy ? ` by ${po.requestedBy.name}` : ''}`}
        actions={buttons}
      >
        <HStack gap={2} paddingBlockStart={1}><StatusPill status={s} /><StatusPill status={po.paymentStatus} /></HStack>
      </PageHeader>

      {s === 'REJECTED' && po.rejectionReason && <Banner status="error" title="Rejected" description={po.rejectionReason} />}

      <Card padding={5}>{s === 'CANCELLED' ? <Text type="supporting" justify="center" display="block">This purchase order was cancelled.</Text> : <WorkflowStepper po={po} />}</Card>

      <Grid columns={{ minWidth: 300, max: 3 }} gap={4} align="start">
          <Panel title="Supplier" action={<Link href={`/suppliers?open=${po.supplier._id}`} type="supporting">View</Link>}>
            <KeyValue items={[
              ['Name', po.supplier.name], ['Contact', po.supplier.contactPerson ?? '—'], ['Phone', po.supplier.phone ?? '—'], ['Terms', `${po.supplier.paymentTermsDays ?? 0} days`],
              ['GSTIN', po.supplier.gstin ?? '—'], ['Outstanding', <Text key="o" hasTabularNumbers color={po.supplier.outstanding > 0 ? 'accent' : undefined} weight={po.supplier.outstanding > 0 ? 'semibold' : undefined}>{money(po.supplier.outstanding)}</Text>],
            ]} />
          </Panel>
          <Panel title="Billing">
            <KeyValue items={[
              ['Expected', date(po.expectedDate)], ['Approved by', po.approvedBy?.name ?? '—'],
              ['Invoice', po.invoice?.number ?? '—'], ['Invoice amount', po.invoice?.amount != null ? money(po.invoice.amount) : '—'],
              ['Due', po.invoice?.dueDate ? <Text key="d" color={overdue ? 'accent' : undefined} weight={overdue ? 'semibold' : undefined}>{date(po.invoice.dueDate)}{overdue ? ' · overdue' : ''}</Text> : '—'], ['Balance', money(balance)],
            ]} />
            {po.payments.length > 0 && (
              <VStack gap={2}>
                <Divider />
                <Text type="supporting" size="sm" weight="medium">Payments</Text>
                {po.payments.map((p) => (
                  <HStack key={p._id} justify="between" align="center" gap={2}>
                    <Text size="sm">{date(p.paidAt)} <Text type="supporting" size="sm">· {titleCase(p.method)}{p.reference ? ` · ${p.reference}` : ''}</Text></Text>
                    <Text weight="semibold" hasTabularNumbers>{money(p.amount)}</Text>
                  </HStack>
                ))}
              </VStack>
            )}
            {po.notes && <VStack gap={2}><Divider /><Text type="supporting" size="sm">{po.notes}</Text></VStack>}
          </Panel>
          <Panel title="Activity" padding={0}>
            <List density="compact">
              {[...po.timeline].reverse().map((t, i) => (
                <ListItem key={i} align="first-line" startContent={<StatusDot variant="accent" label={titleCase(t.status)} />} label={titleCase(t.status)}
                  description={<VStack gap={0.5}><Text type="supporting" size="sm">{dateTime(t.at)}{t.by?.name ? ` · ${t.by.name}` : ''}</Text>{t.note && <Text size="sm">{t.note}</Text>}</VStack>} />
              ))}
            </List>
          </Panel>
      </Grid>

          <Panel title="Items" description={`${po.items.length} lines`} padding={0}>
            <Table data={po.items as ItemRow[]} columns={itemCols} idKey="_id" />
            <VStack gap={1.5} paddingInline={5} paddingBlockEnd={4}>
              <TotalRow label="Subtotal" value={money(po.subtotal)} />
              <TotalRow label="Tax" value={money(po.taxTotal)} />
              <TotalRow label="Grand total" value={money(po.grandTotal)} strong />
            </VStack>
          </Panel>

          <Panel title="Goods received notes" description="Every receipt is quality-checked and posted to stock">
            {!po.grns.length ? <EmptyState icon={PackageCheck} title="Nothing received yet" isCompact /> : po.grns.map((g) => (
              <Card key={g._id} variant="muted" padding={3}>
                <VStack gap={2}>
                  <HStack gap={2} align="center" wrap="wrap">
                    <Text weight="semibold">{g.number}</Text><StatusPill status={g.qcStatus} />
                    <StackItem size="fill"><Text type="supporting" size="sm">{dateTime(g.createdAt)} · {g.receivedBy?.name}</Text></StackItem>
                    <Text weight="medium" hasTabularNumbers>{money(g.totalValue)}</Text>
                  </HStack>
                  <VStack gap={1}>
                    {g.items.map((it, k) => (
                      <HStack key={k} gap={3} align="center" wrap="wrap">
                        <Text size="sm" weight="medium">{it.name}</Text>
                        <Text size="sm" hasTabularNumbers>{it.acceptedQty}/{it.receivedQty} {it.unit} accepted</Text>
                        {it.rejectedQty > 0 && <Badge variant="error" label={`${it.rejectedQty} rejected`} />}
                        {it.batchNo && <Text type="supporting" size="sm">Batch {it.batchNo}</Text>}
                        {it.expiryDate && <Text type="supporting" size="sm">Exp {date(it.expiryDate)}</Text>}
                        {it.qcNotes && <Text type="supporting" size="sm">“{it.qcNotes}”</Text>}
                      </HStack>
                    ))}
                  </VStack>
                  {g.notes && <Text type="supporting" size="sm">{g.notes}</Text>}
                </VStack>
              </Card>
            ))}
          </Panel>

          {po.returns.length > 0 && (
            <Panel title="Returns" padding={0}>
              <List hasDividers>
                {po.returns.map((r) => (
                  <ListItem key={r._id} label={`${r.number} · ${r.items.map((i) => `${i.name} × ${i.quantity}`).join(', ')}`}
                    description={`${dateTime(r.createdAt)}${r.reason ? ` · ${r.reason}` : ''}`}
                    endContent={<Text weight="medium" color="accent" hasTabularNumbers>−{money(r.totalValue)}</Text>} />
                ))}
              </List>
            </Panel>
          )}

      {dlg === 'grn' && <GrnDialog po={po} onClose={() => setDlg(null)} />}
      {dlg === 'invoice' && <InvoiceDialog po={po} onClose={() => setDlg(null)} />}
      {dlg === 'return' && <ReturnDialog po={po} onClose={() => setDlg(null)} />}
      {dlg === 'pay' && <PaymentDialog supplier={po.supplier} purchaseOrder={po} max={Math.min(balance, Math.max(po.supplier.outstanding, 0) || balance)} onClose={() => setDlg(null)} />}
    </VStack>
  );
}
