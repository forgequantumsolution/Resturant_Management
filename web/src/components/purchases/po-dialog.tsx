'use client';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { DateInput } from '@astryxdesign/core/DateInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Grid, GridSpan } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { Plus, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { useIngredients, useSuppliers } from '@/components/inventory/shared';
import { useMutate } from '@/hooks/use-mutate';
import { api } from '@/lib/api';
import { money } from '@/lib/format';
import type { Supplier } from '@/lib/types';

type Line = { ingredient: string; quantity: string; unitPrice: string; taxRate: string };
const empty: Line = { ingredient: '', quantity: '', unitPrice: '', taxRate: '5' };
const idOf = (v: unknown) => (typeof v === 'object' && v ? (v as { _id: string })._id : String(v));
const TAX = ['0', '5', '12', '18', '28'].map((t) => ({ value: t, label: `${t}%` }));
const num = (s: string) => (s === '' ? null : Number(s));

export function PurchaseOrderDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const suppliers = useSuppliers();
  const ingredients = useIngredients();
  const [supplier, setSupplier] = useState('');
  const [expectedDate, setExpected] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Line[]>([{ ...empty }]);
  const ingMap = useMemo(() => new Map((ingredients.data ?? []).map((i) => [i._id, i])), [ingredients.data]);
  const ingOptions = useMemo(() => (ingredients.data ?? []).map((g) => ({ value: g._id, label: `${g.name} (${g.unit})` })), [ingredients.data]);
  const sup = suppliers.data?.find((s) => s._id === supplier) as Supplier | undefined;

  const pickSupplier = (id: string) => {
    setSupplier(id);
    const s = suppliers.data?.find((x) => x._id === id);
    // Prefill from the supplier's product mapping and negotiated prices.
    if (s?.products?.length && lines.every((l) => !l.ingredient)) {
      setLines(s.products.map((p) => ({ ingredient: idOf(p.ingredient), quantity: '', unitPrice: String(p.price ?? ''), taxRate: '5' })));
    }
  };
  const setLine = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const valid = lines.filter((l) => l.ingredient && Number(l.quantity) > 0);
  const totals = valid.reduce((a, l) => { const net = Number(l.quantity) * Number(l.unitPrice || 0); return { net: a.net + net, tax: a.tax + (net * Number(l.taxRate || 0)) / 100 }; }, { net: 0, tax: 0 });

  const save = useMutate((submit: boolean) => api.post<{ _id: string }>('/purchases', {
    supplier, expectedDate: expectedDate || undefined, notes: notes || undefined, submit,
    items: valid.map((l) => ({ ingredient: l.ingredient, quantity: Number(l.quantity), unitPrice: Number(l.unitPrice || 0), taxRate: Number(l.taxRate || 0) })),
  }), {
    success: 'Purchase order created', invalidate: ['/purchases'],
    onSuccess: (r) => { onOpenChange(false); setSupplier(''); setLines([{ ...empty }]); setNotes(''); router.push(`/purchases/${(r as { data: { _id: string } }).data._id}`); },
  });

  type Row = Line & { i: number } & Record<string, unknown>;
  const rows: Row[] = lines.map((l, i) => ({ ...l, i }));
  const columns: TableColumn<Row>[] = [
    { key: 'ingredient', header: 'Ingredient', width: proportional(2, { minWidth: 200 }), renderCell: (l) => (
      <Selector label="Ingredient" isLabelHidden size="sm" hasSearch width="100%" options={ingOptions} value={l.ingredient || undefined} placeholder="Select…"
        onChange={(v) => { const g = v ? ingMap.get(v) : undefined; setLine(l.i, { ingredient: v ?? '', unitPrice: l.unitPrice || String(g?.costPerUnit ?? '') }); }} />
    ) },
    { key: 'quantity', header: 'Qty', width: pixel(112), renderCell: (l) => <NumberInput label="Quantity" isLabelHidden size="sm" min={0} step={null} placeholder={ingMap.get(l.ingredient)?.unit} value={num(l.quantity)} onChange={(n) => setLine(l.i, { quantity: Number.isFinite(n) ? String(n) : '' })} /> },
    { key: 'unitPrice', header: 'Unit price', width: pixel(124), renderCell: (l) => <NumberInput label="Unit price" isLabelHidden size="sm" min={0} step={null} value={num(l.unitPrice)} onChange={(n) => setLine(l.i, { unitPrice: Number.isFinite(n) ? String(n) : '' })} /> },
    { key: 'taxRate', header: 'Tax', width: pixel(104), renderCell: (l) => <Selector label="Tax rate" isLabelHidden size="sm" options={TAX} value={l.taxRate} onChange={(v) => setLine(l.i, { taxRate: v ?? '0' })} /> },
    { key: 'total', header: 'Total', align: 'end', width: pixel(112), renderCell: (l) => <Text hasTabularNumbers>{money(Number(l.quantity || 0) * Number(l.unitPrice || 0) * (1 + Number(l.taxRate || 0) / 100))}</Text> },
    { key: 'x', header: '', width: pixel(52), renderCell: (l) => <IconButton label="Remove line" variant="ghost" size="sm" icon={<Icon icon={Trash2} />} isDisabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((_, j) => j !== l.i))} /> },
  ];

  return (
    <Dialog isOpen={open} onOpenChange={onOpenChange} width={960} purpose="form" maxHeight="90dvh">
      <VStack gap={4}>
        <DialogHeader title="New purchase order" subtitle="Raise a requisition; it goes to approval when submitted" onOpenChange={onOpenChange} />
        <Grid columns={{ minWidth: 220, max: 3 }} gap={3}>
          <GridSpan columns={2}>
            <Selector label="Supplier" isRequired hasSearch width="100%" options={(suppliers.data ?? []).map((s) => ({ value: s._id, label: s.name }))} value={supplier || undefined} placeholder="Select supplier…" onChange={(v) => v && pickSupplier(v)} />
          </GridSpan>
          <DateInput label="Expected delivery" value={(expectedDate || undefined) as never} onChange={(v) => setExpected(v ?? '')} format="date" hasClear width="100%" />
        </Grid>
        {sup && <Text type="supporting" size="sm">{sup.paymentTermsDays}-day terms · outstanding {money(sup.outstanding)} · {sup.products?.length ?? 0} mapped products</Text>}
        <Card padding={0}>
          <Table data={rows} columns={columns} idKey={(r) => r.i} density="compact" />
          <HStack padding={3} gap={2} justify="between" align="center" wrap="wrap">
            <Button label="Add line" size="sm" icon={<Icon icon={Plus} />} onClick={() => setLines((ls) => [...ls, { ...empty }])} />
            <HStack gap={5} align="center">
              <Text type="supporting">Subtotal <Text weight="semibold" color="primary" hasTabularNumbers>{money(totals.net)}</Text></Text>
              <Text type="supporting">Tax <Text weight="semibold" color="primary" hasTabularNumbers>{money(totals.tax)}</Text></Text>
              <Text>Total <Text weight="bold" hasTabularNumbers>{money(totals.net + totals.tax)}</Text></Text>
            </HStack>
          </HStack>
        </Card>
        <TextArea label="Notes" value={notes} onChange={setNotes} placeholder="Delivery instructions, quality expectations…" width="100%" />
        <HStack gap={2} justify="end" wrap="wrap">
          <Button label="Cancel" variant="ghost" onClick={() => onOpenChange(false)} />
          <Button label="Save draft" isDisabled={!supplier || !valid.length} isLoading={save.isPending && save.variables === false} onClick={() => save.mutate(false)} />
          <Button label="Submit for approval" variant="primary" isDisabled={!supplier || !valid.length} isLoading={save.isPending && save.variables === true} onClick={() => save.mutate(true)} />
        </HStack>
      </VStack>
    </Dialog>
  );
}
