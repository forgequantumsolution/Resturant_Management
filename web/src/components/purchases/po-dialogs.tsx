'use client';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { DateInput } from '@astryxdesign/core/DateInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { List, ListItem } from '@astryxdesign/core/List';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useState } from 'react';
import { useMutate } from '@/hooks/use-mutate';
import { api } from '@/lib/api';
import { money, ymd } from '@/lib/format';
import type { PODetail } from './po-types';

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const num = (s: string) => (s === '' ? null : Number(s));
const str = (n: number) => (Number.isFinite(n) ? String(n) : '');

/** Goods received note with per-line quality check: rejected quantity never enters stock. */
export function GrnDialog({ po, onClose }: { po: PODetail; onClose: () => void }) {
  const open = po.items.filter((i) => i.quantity - i.receivedQty > 0.0005);
  const [rows, setRows] = useState(open.map((i) => ({ ingredient: i.ingredient, received: String(r3(i.quantity - i.receivedQty)), accepted: String(r3(i.quantity - i.receivedQty)), batchNo: '', expiryDate: '', qcNotes: '' })));
  const [notes, setNotes] = useState('');
  const set = (k: number, p: Partial<(typeof rows)[number]>) => setRows((rs) => rs.map((r, j) => (j === k ? { ...r, ...p } : r)));
  const items = rows.filter((r) => Number(r.received) > 0);
  const bad = items.some((r) => Number(r.accepted) > Number(r.received) || Number(r.accepted) < 0);
  const value = rows.reduce((a, r, k) => a + Number(r.accepted || 0) * open[k].unitPrice, 0);
  const m = useMutate(() => api.post(`/purchases/${po._id}/receive`, {
    notes: notes || undefined,
    items: items.map((r) => ({ ingredient: r.ingredient, receivedQty: Number(r.received), acceptedQty: Number(r.accepted), batchNo: r.batchNo || undefined, expiryDate: r.expiryDate || undefined, qcNotes: r.qcNotes || undefined })),
  }), { success: 'Goods received — stock updated', invalidate: ['/purchases', '/inventory', '/suppliers'], onSuccess: onClose });

  type Row = (typeof open)[number] & { k: number } & Record<string, unknown>;
  const data = open.map((i, k) => ({ ...i, k })) as Row[];
  const columns: TableColumn<Row>[] = [
    { key: 'name', header: 'Item', width: proportional(1, { minWidth: 140 }), renderCell: (i) => <Text weight="medium">{i.name}</Text> },
    { key: 'pending', header: 'Pending', width: pixel(100), renderCell: (i) => <Text type="supporting" hasTabularNumbers>{r3(i.quantity - i.receivedQty)} {i.unit}</Text> },
    { key: 'received', header: 'Received', width: pixel(112), renderCell: (i) => <NumberInput label={`Received ${i.name}`} isLabelHidden size="sm" min={0} step={null} value={num(rows[i.k].received)} onChange={(n) => set(i.k, { received: str(n), accepted: str(n) })} /> },
    { key: 'accepted', header: 'Accepted (QC)', width: pixel(124), renderCell: (i) => <NumberInput label={`Accepted ${i.name}`} isLabelHidden size="sm" min={0} step={null} value={num(rows[i.k].accepted)} onChange={(n) => set(i.k, { accepted: str(n) })} status={Number(rows[i.k].accepted) > Number(rows[i.k].received) ? { type: 'error' } : undefined} /> },
    { key: 'batch', header: 'Batch', width: pixel(124), renderCell: (i) => <TextInput label={`Batch ${i.name}`} isLabelHidden size="sm" value={rows[i.k].batchNo} onChange={(v) => set(i.k, { batchNo: v })} placeholder="Auto" /> },
    { key: 'expiry', header: 'Expiry', width: pixel(168), renderCell: (i) => <DateInput label={`Expiry ${i.name}`} isLabelHidden size="sm" format="date" hasClear min={ymd(new Date()) as never} value={(rows[i.k].expiryDate || undefined) as never} onChange={(v) => set(i.k, { expiryDate: v ?? '' })} /> },
    { key: 'qc', header: 'QC notes', width: pixel(176), renderCell: (i) => <TextInput label={`QC notes ${i.name}`} isLabelHidden size="sm" value={rows[i.k].qcNotes} onChange={(v) => set(i.k, { qcNotes: v })} placeholder={Number(rows[i.k].accepted) < Number(rows[i.k].received) ? 'Reason for rejection' : ''} /> },
  ];

  return (
    <Dialog isOpen onOpenChange={(o) => !o && onClose()} width={1200} purpose="form" maxHeight="90dvh">
      <VStack gap={4}>
        <DialogHeader title={`Receive goods · ${po.number}`} subtitle="Accepted quantity is added to branch stock with its batch & expiry. Rejected quantity is recorded on the GRN only." onOpenChange={(o) => !o && onClose()} />
        <Card padding={0}><Table data={data} columns={columns} idKey={(r) => r.k} density="compact" /></Card>
        {bad && <Banner status="error" title="Accepted quantity cannot exceed received quantity." />}
        <TextArea label="Notes" value={notes} onChange={setNotes} placeholder="Vehicle no., delivery condition…" width="100%" />
        <HStack gap={2} align="center" wrap="wrap">
          <StackItem size="fill"><Text type="supporting">Stock value added <Text weight="semibold" color="primary" hasTabularNumbers>{money(value)}</Text></Text></StackItem>
          <Button label="Cancel" variant="ghost" onClick={onClose} />
          <Button label="Post GRN" variant="primary" isDisabled={!items.length || bad} isLoading={m.isPending} onClick={() => m.mutate(undefined)} />
        </HStack>
      </VStack>
    </Dialog>
  );
}

export function InvoiceDialog({ po, onClose }: { po: PODetail; onClose: () => void }) {
  const received = po.items.reduce((a, i) => a + (i.receivedQty - i.returnedQty) * i.unitPrice * (1 + i.taxRate / 100), 0);
  const [number, setNumber] = useState('');
  const [date, setDate] = useState(ymd(new Date()));
  const [amount, setAmount] = useState<number | null>(Math.round(received * 100) / 100);
  const m = useMutate(() => api.post(`/purchases/${po._id}/invoice`, { number, date, amount: Number(amount) }), { success: 'Supplier invoice recorded', invalidate: ['/purchases', '/suppliers'], onSuccess: onClose });
  const diff = Number(amount) - received;
  return (
    <Dialog isOpen onOpenChange={(o) => !o && onClose()} width={420} purpose="form">
      <VStack gap={4}>
        <DialogHeader title="Record supplier invoice" subtitle={`${po.supplier.name} · ${po.supplier.paymentTermsDays ?? 0}-day terms`} onOpenChange={(o) => !o && onClose()} />
        <TextInput label="Invoice number" isRequired hasAutoFocus value={number} onChange={setNumber} width="100%" />
        <DateInput label="Invoice date" isRequired format="date" value={date as never} onChange={(v) => setDate(v ?? '')} width="100%" />
        <NumberInput label="Amount (₹)" isRequired min={0} step={0.01} value={amount} onChange={setAmount} width="100%"
          description={`Received goods value ${money(received)}${Math.abs(diff) > 1 ? ` · difference ${money(diff)}` : ''}`} />
        <HStack gap={2} justify="end">
          <Button label="Cancel" variant="ghost" onClick={onClose} />
          <Button label="Save invoice" variant="primary" isDisabled={!number || !date || !(Number(amount) > 0)} isLoading={m.isPending} onClick={() => m.mutate(undefined)} />
        </HStack>
      </VStack>
    </Dialog>
  );
}

export function ReturnDialog({ po, onClose }: { po: PODetail; onClose: () => void }) {
  const lines = po.items.filter((i) => i.receivedQty - i.returnedQty > 0.0005);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const items = lines.filter((i) => Number(qty[i.ingredient]) > 0).map((i) => ({ ingredient: i.ingredient, quantity: Number(qty[i.ingredient]) }));
  const over = lines.some((i) => Number(qty[i.ingredient] || 0) > r3(i.receivedQty - i.returnedQty));
  const value = lines.reduce((a, i) => a + Number(qty[i.ingredient] || 0) * i.unitPrice, 0);
  const m = useMutate(() => api.post(`/purchases/${po._id}/return`, { reason, items }), { success: 'Return posted — stock deducted', invalidate: ['/purchases', '/inventory', '/suppliers'], onSuccess: onClose });
  return (
    <Dialog isOpen onOpenChange={(o) => !o && onClose()} width={720} purpose="form" maxHeight="90dvh">
      <VStack gap={4}>
        <DialogHeader title={`Return goods · ${po.number}`} subtitle="Returned quantity is removed from stock and credited against the supplier's balance." onOpenChange={(o) => !o && onClose()} />
        <Card padding={0}>
          <List hasDividers>
            {lines.map((i) => {
              const max = r3(i.receivedQty - i.returnedQty);
              return (
                <ListItem
                  key={i._id} label={i.name}
                  description={`Returnable ${max} ${i.unit} · ${money(i.unitPrice)}/${i.unit}`}
                  endContent={<NumberInput label={`Return ${i.name}`} isLabelHidden size="sm" width={120} min={0} step={null} placeholder="0" value={num(qty[i.ingredient] ?? '')} onChange={(n) => setQty((q) => ({ ...q, [i.ingredient]: str(n) }))}
                    status={Number(qty[i.ingredient] || 0) > max ? { type: 'error' } : undefined} />}
                />
              );
            })}
          </List>
        </Card>
        {over && <Banner status="error" title="A return cannot exceed the received quantity." />}
        <TextArea label="Reason" isRequired value={reason} onChange={setReason} placeholder="Damaged, spoiled, wrong item…" width="100%" />
        <HStack gap={2} align="center" wrap="wrap">
          <StackItem size="fill"><Text type="supporting">Credit <Text weight="semibold" color="primary" hasTabularNumbers>{money(value)}</Text></Text></StackItem>
          <Button label="Cancel" variant="ghost" onClick={onClose} />
          <Button label="Post return" variant="destructive" isDisabled={!items.length || over || reason.trim().length < 3} isLoading={m.isPending} onClick={() => m.mutate(undefined)} />
        </HStack>
      </VStack>
    </Dialog>
  );
}
