'use client';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { DateInput } from '@astryxdesign/core/DateInput';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Link } from '@astryxdesign/core/Link';
import { Selector } from '@astryxdesign/core/Selector';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Table, pixel, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { addDays } from 'date-fns';
import { ClipboardCheck, PackageCheck, Printer, Trash, X } from 'lucide-react';
import { useState } from 'react';
import { confirm } from '@/components/common/confirm';
import { EmptyState, Panel } from '@/components/common/page';
import { useMutate } from '@/hooks/use-mutate';
import { api, errorMessage } from '@/lib/api';
import { printLabels } from '@/lib/barcode';
import { date, money, number, ymd } from '@/lib/format';
import { toast } from '@/lib/toast';
import { savedLayout } from './barcode-dialog';
import type { ScanResult } from './scan-bar';
import { useSuppliers } from './shared';
import { Signed } from './signed';

/** One scanned ingredient in a receive, count or write-off session. Quantities stay strings while they are being edited. */
export interface Line {
  id: string; name: string; unit: string; scans: number; qty: string;
  system: number; avgCost: number; preferredSupplier?: string;
  unitPrice: string; batchNo: string; expiry: string; rejected: string;
}
type Row = Line & Record<string, unknown>;
type ISODate = `${number}${number}${number}${number}-${number}${number}-${number}${number}`;

const round = (n: number) => Math.round(n * 1000) / 1000;

/** Adds one scan to a session: a new line, or one more pack on the line already there. */
export function addScan(lines: Line[], r: ScanResult, mode: 'receive' | 'count' | 'waste'): Line[] {
  const i = lines.findIndex((l) => l.id === r.ingredient._id);
  if (i >= 0) {
    const l = lines[i];
    const next = { ...l, scans: l.scans + 1, qty: String(round((Number(l.qty) || 0) + r.packQty)) };
    return [next, ...lines.slice(0, i), ...lines.slice(i + 1)];
  }
  const shelf = r.ingredient.shelfLifeDays;
  return [{
    id: r.ingredient._id, name: r.ingredient.name, unit: r.ingredient.unit, scans: 1, qty: String(round(r.packQty)),
    system: r.stock.quantity, avgCost: r.stock.avgCost, preferredSupplier: r.ingredient.preferredSupplier,
    unitPrice: String(round(r.stock.avgCost || r.ingredient.costPerUnit || 0)), batchNo: '',
    expiry: mode === 'receive' && shelf ? ymd(addDays(new Date(), shelf)) : '', rejected: '',
  }, ...lines];
}

function useLineEditor(lines: Line[], setLines: (l: Line[]) => void) {
  const set = (id: string, patch: Partial<Line>) => setLines(lines.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  const remove = (id: string) => setLines(lines.filter((l) => l.id !== id));
  const nameCol: TableColumn<Row> = { key: 'name', header: 'Item', renderCell: (l) => <VStack gap={0}><Text weight="medium">{l.name}</Text><Text type="supporting" size="sm">{l.scans} scan{l.scans === 1 ? '' : 's'}</Text></VStack> };
  const qtyCol = (header: string): TableColumn<Row> => ({
    key: 'qty', header, align: 'end', width: pixel(150),
    renderCell: (l) => <HStack gap={1} align="center" justify="end"><TextInput label={`${header} ${l.name}`} isLabelHidden size="sm" inputMode="decimal" width={96} value={l.qty} onChange={(v) => set(l.id, { qty: v })} status={l.qty && !(Number(l.qty) > 0) ? { type: 'error' } : undefined} /><Text type="supporting" size="sm">{l.unit}</Text></HStack>,
  });
  const removeCol: TableColumn<Row> = { key: 'x', header: '', width: pixel(48), renderCell: (l) => <IconButton label={`Remove ${l.name}`} size="sm" variant="ghost" icon={<Icon icon={X} />} onClick={() => remove(l.id)} /> };
  const valid = lines.length > 0 && lines.every((l) => Number(l.qty) > 0);
  return { set, nameCol, qtyCol, removeCol, valid };
}

function Lines({ lines, columns, empty }: { lines: Line[]; columns: TableColumn<Row>[]; empty: string }) {
  if (!lines.length) return <EmptyState isCompact icon={PackageCheck} title="Nothing scanned yet" description={empty} />;
  return <Card padding={0}><Table data={lines as Row[]} columns={columns} idKey="id" density="compact" /></Card>;
}

/* ---------------- Receive ---------------- */

interface ReceiveResult { po: { _id: string; number: string }; grn: { number: string; totalValue: number }; batches: { _id: string; barcode?: string; batchNo: string; receivedQty: number; expiryDate?: string; receivedAt: string; ingredient: { name: string; unit: string } }[] }

export function ReceiveMode({ lines, setLines }: { lines: Line[]; setLines: (l: Line[]) => void }) {
  const suppliers = useSuppliers();
  const [supplier, setSupplier] = useState<string | null>(null);
  const [invoice, setInvoice] = useState({ number: '', date: ymd(), amount: '' });
  const [notes, setNotes] = useState('');
  const [done, setDone] = useState<ReceiveResult | null>(null);
  const { set, nameCol, qtyCol, removeCol, valid } = useLineEditor(lines, setLines);
  // The first scanned item's preferred supplier is a sensible default until someone picks one.
  const chosen = supplier ?? lines.at(-1)?.preferredSupplier ?? null;
  const total = lines.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.unitPrice) || 0), 0);

  const m = useMutate(() => api.post<ReceiveResult>('/inventory/receive', {
    supplier: chosen, notes: notes.trim() || undefined,
    invoice: invoice.number.trim() ? { number: invoice.number.trim(), date: invoice.date, amount: invoice.amount ? Number(invoice.amount) : undefined } : undefined,
    items: lines.slice().reverse().map((l) => ({
      ingredient: l.id, quantity: Number(l.qty), unitPrice: Number(l.unitPrice) || 0,
      batchNo: l.batchNo.trim() || undefined, expiryDate: l.expiry || undefined, rejectedQty: Number(l.rejected) || undefined,
    })),
  }), {
    success: (r) => `Received on ${r.data.grn.number}; stock updated`, invalidate: ['/inventory', '/purchases', '/suppliers'],
    onSuccess: (r) => { setDone(r.data); setLines([]); setInvoice({ number: '', date: ymd(), amount: '' }); setNotes(''); setSupplier(null); },
  });

  const printBatchLabels = (r: ReceiveResult) => printLabels(r.batches.filter((b) => b.barcode).map((b) => ({
    code: b.barcode!, title: b.ingredient.name,
    lines: [`Lot ${b.batchNo} · ${number(b.receivedQty)} ${b.ingredient.unit}`, `In ${date(b.receivedAt)}${b.expiryDate ? ` · Exp ${date(b.expiryDate)}` : ''}`],
  })), savedLayout());

  const columns: TableColumn<Row>[] = [
    nameCol, qtyCol('Accepted'),
    { key: 'price', header: 'Unit price', align: 'end', width: pixel(120), renderCell: (l) => <TextInput label={`Unit price ${l.name}`} isLabelHidden size="sm" inputMode="decimal" width={100} value={l.unitPrice} onChange={(v) => set(l.id, { unitPrice: v })} /> },
    { key: 'batch', header: 'Batch / lot', width: pixel(140), renderCell: (l) => <TextInput label={`Batch ${l.name}`} isLabelHidden size="sm" width={124} placeholder="Auto" value={l.batchNo} onChange={(v) => set(l.id, { batchNo: v })} /> },
    { key: 'expiry', header: 'Expiry', width: pixel(170), renderCell: (l) => <DateInput label={`Expiry ${l.name}`} isLabelHidden size="sm" width={156} value={(l.expiry || undefined) as ISODate | undefined} onChange={(v) => set(l.id, { expiry: v ?? '' })} /> },
    { key: 'rejected', header: 'Rejected (QC)', align: 'end', width: pixel(120), renderCell: (l) => <TextInput label={`Rejected ${l.name}`} isLabelHidden size="sm" inputMode="decimal" width={96} placeholder="0" value={l.rejected} onChange={(v) => set(l.id, { rejected: v })} /> },
    { key: 'amount', header: 'Amount', align: 'end', renderCell: (l) => <Text hasTabularNumbers>{money((Number(l.qty) || 0) * (Number(l.unitPrice) || 0))}</Text> },
    removeCol,
  ];

  return (
    <VStack gap={4}>
      {done && (
        <Banner status="success" title={`Goods received · ${done.grn.number}`}
          description={`Stock is in, the supplier's due is updated, and ${done.batches.length} batch${done.batches.length === 1 ? '' : 'es'} got lot labels (${money(done.grn.totalValue)}).`}
          isDismissable endContent={<HStack gap={2}><Button label="Print lot labels" size="sm" icon={<Icon icon={Printer} />} onClick={() => printBatchLabels(done)} /><Link href={`/purchases/${done.po._id}`}>Open {done.po.number}</Link></HStack>}
          onDismiss={() => setDone(null)} />
      )}
      <Panel title="Delivery" description="Scan every pack as it comes off the van. Prices default to the current average cost." gap={4}>
        <HStack gap={3} wrap="wrap" align="start">
          <Selector label="Supplier" isRequired hasSearch width={280} placeholder="Choose supplier"
            options={(suppliers.data ?? []).map((s) => ({ value: s._id, label: s.name, description: s.phone }))} value={chosen ?? undefined} onChange={setSupplier} />
          <TextInput label="Supplier invoice no." width={180} placeholder="Optional" value={invoice.number} onChange={(v) => setInvoice({ ...invoice, number: v })} />
          <DateInput label="Invoice date" width={170} value={invoice.date as ISODate} onChange={(v) => setInvoice({ ...invoice, date: v ?? ymd() })} isDisabled={!invoice.number.trim()} />
          <TextInput label="Invoice amount" width={150} inputMode="decimal" placeholder={total ? String(Math.round(total * 100) / 100) : 'From lines'} value={invoice.amount} onChange={(v) => setInvoice({ ...invoice, amount: v })} isDisabled={!invoice.number.trim()} />
        </HStack>
        <Lines lines={lines} columns={columns} empty="Scan a product barcode to add it to this delivery." />
        {lines.length > 0 && !chosen && <Text type="supporting" size="sm">Choose the supplier to receive this delivery.</Text>}
        <HStack gap={3} align="center" wrap="wrap">
          <TextInput label="Notes" isLabelHidden width={360} placeholder="Notes (e.g. delivered by Ravi, 2 crates short)" value={notes} onChange={setNotes} />
          <StackItem size="fill"><HStack justify="end" gap={1} align="center"><Text>{lines.length} item{lines.length === 1 ? '' : 's'} ·</Text><Text weight="bold" hasTabularNumbers>{money(total)}</Text></HStack></StackItem>
          <Button label="Receive into stock" variant="primary" icon={<Icon icon={PackageCheck} />} isDisabled={!valid || !chosen} isLoading={m.isPending}
            onClick={async () => { if ((await confirm({ title: 'Receive this delivery?', description: `${lines.length} item(s) worth ${money(total)} will be added to stock with a purchase order and goods receipt note.`, confirmLabel: 'Receive' })) !== false) m.mutate(undefined); }} />
        </HStack>
      </Panel>
    </VStack>
  );
}

/* ---------------- Count ---------------- */

export function CountMode({ lines, setLines }: { lines: Line[]; setLines: (l: Line[]) => void }) {
  const [notes, setNotes] = useState('');
  const { nameCol, qtyCol, removeCol, valid } = useLineEditor(lines, setLines);
  const variance = (l: Line) => (Number(l.qty) || 0) - l.system;
  const total = lines.reduce((a, l) => a + variance(l) * l.avgCost, 0);
  const m = useMutate(() => api.post('/inventory/audits', { notes: notes.trim() || 'Barcode count', counts: lines.map((l) => ({ ingredient: l.id, countedQty: Number(l.qty) })) }), {
    success: 'Count posted; stock reconciled', invalidate: ['/inventory'], onSuccess: () => { setLines([]); setNotes(''); },
  });
  const columns: TableColumn<Row>[] = [
    nameCol,
    { key: 'system', header: 'System', align: 'end', renderCell: (l) => <Text hasTabularNumbers type="supporting">{number(l.system)} {l.unit}</Text> },
    qtyCol('Counted'),
    { key: 'var', header: 'Variance', align: 'end', renderCell: (l) => { const v = round(variance(l)); return <Signed value={v}>{v > 0 ? '+' : ''}{number(v)}</Signed>; } },
    { key: 'value', header: 'Value', align: 'end', renderCell: (l) => <Text type="supporting" hasTabularNumbers>{money(variance(l) * l.avgCost)}</Text> },
    removeCol,
  ];
  return (
    <Panel title="Stock count" description="Scan every pack on the shelf. Only the items you scan are reconciled; their variance posts as an audit movement." gap={4}>
      <Lines lines={lines} columns={columns} empty="Scan the first pack on the shelf." />
      <HStack gap={3} align="center" wrap="wrap">
        <TextInput label="Notes" isLabelHidden width={360} placeholder="Notes (e.g. Dry store, shelf B)" value={notes} onChange={setNotes} />
        <StackItem size="fill"><HStack gap={1} justify="end" align="center"><Text>Variance</Text><Signed value={lines.length ? total : null}><Text weight="bold" hasTabularNumbers>{money(total)}</Text></Signed></HStack></StackItem>
        <Button label="Post count" variant="primary" icon={<Icon icon={ClipboardCheck} />} isDisabled={!valid} isLoading={m.isPending}
          onClick={async () => { if ((await confirm({ title: 'Post this count?', description: `${lines.length} item(s) will be set to the counted quantities. This cannot be undone.`, confirmLabel: 'Post count' })) !== false) m.mutate(undefined); }} />
      </HStack>
    </Panel>
  );
}

/* ---------------- Write off ---------------- */

const WASTE_TYPES = [{ value: 'WASTAGE', label: 'Wastage' }, { value: 'DAMAGE', label: 'Damaged' }, { value: 'EXPIRED', label: 'Expired' }];

export function WasteMode({ lines, setLines }: { lines: Line[]; setLines: (l: Line[]) => void }) {
  const [type, setType] = useState('WASTAGE');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const { nameCol, qtyCol, removeCol, valid } = useLineEditor(lines, setLines);
  const total = lines.reduce((a, l) => a + (Number(l.qty) || 0) * l.avgCost, 0);
  const columns: TableColumn<Row>[] = [
    nameCol, qtyCol('Quantity'),
    { key: 'onhand', header: 'On hand', align: 'end', renderCell: (l) => <Text hasTabularNumbers type="supporting">{number(l.system)} {l.unit}</Text> },
    { key: 'value', header: 'Value', align: 'end', renderCell: (l) => <Text hasTabularNumbers>{money((Number(l.qty) || 0) * l.avgCost)}</Text> },
    removeCol,
  ];

  // Posted one line at a time; lines that succeed leave the list so a failure can be fixed and retried.
  const submit = async () => {
    if ((await confirm({ title: `Write off ${lines.length} item(s)?`, description: `${money(total)} of stock will be removed as ${type.toLowerCase()}.`, confirmLabel: 'Write off', danger: true })) === false) return;
    setBusy(true);
    let left = lines;
    for (const l of lines) {
      try {
        await api.post('/inventory/movements', { ingredient: l.id, type, quantity: Number(l.qty), reason: reason.trim() });
        left = left.filter((x) => x.id !== l.id);
      } catch (e) { toast.error(`${l.name}: ${errorMessage(e)}`); }
    }
    setBusy(false);
    setLines(left);
    if (!left.length) { toast.success('Stock written off'); setReason(''); }
  };

  return (
    <Panel title="Write off" description="Wastage, damaged and expired stock leaves inventory through the ledger with your reason." gap={4}
      action={<Selector label="Type" isLabelHidden size="sm" width={150} options={WASTE_TYPES} value={type} onChange={(v) => v && setType(v)} />}>
      <Lines lines={lines} columns={columns} empty="Scan the item or the batch label being thrown away." />
      <HStack gap={3} align="end" wrap="wrap">
        <StackItem size="fill"><TextInput label="Reason" isRequired width="100%" placeholder="e.g. Spoiled overnight in the walk-in chiller" value={reason} onChange={setReason} /></StackItem>
        <HStack gap={1} align="center"><Text>Value</Text><Text weight="bold" hasTabularNumbers>{money(total)}</Text></HStack>
        <Button label="Write off" variant="destructive" icon={<Icon icon={Trash} />} isDisabled={!valid || reason.trim().length < 3} isLoading={busy} onClick={submit} />
      </HStack>
    </Panel>
  );
}
