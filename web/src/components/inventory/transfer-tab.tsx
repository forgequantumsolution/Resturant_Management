'use client';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Selector } from '@astryxdesign/core/Selector';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { TextInput } from '@astryxdesign/core/TextInput';
import { ArrowRight, Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { EmptyState, Panel } from '@/components/common/page';
import { useApi } from '@/hooks/use-list';
import { useMutate } from '@/hooks/use-mutate';
import { api } from '@/lib/api';
import { useAuth, useBranch, useCan } from '@/lib/auth-store';
import { number } from '@/lib/format';
import type { StockRow } from '@/lib/types';

export function TransferTab() {
  const branch = useBranch();
  const branches = useAuth((s) => s.profile?.branches ?? []);
  const others = branches.filter((b) => b._id !== branch?._id);
  const stock = useApi<StockRow[]>(['/inventory/stock'], '/inventory/stock');
  const canCreate = useCan('inventory', 'create');
  const [to, setTo] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<{ ingredient: string; quantity: string }[]>([{ ingredient: '', quantity: '' }]);
  const byId = useMemo(() => new Map((stock.data ?? []).map((s) => [s._id, s])), [stock.data]);
  const valid = to && lines.some((l) => l.ingredient && Number(l.quantity) > 0) && lines.every((l) => !l.ingredient || Number(l.quantity) <= (byId.get(l.ingredient)?.quantity ?? 0));
  const m = useMutate(() => api.post<{ reference: string }>('/inventory/transfers', { toBranch: to, notes: notes || undefined, items: lines.filter((l) => l.ingredient && Number(l.quantity) > 0).map((l) => ({ ingredient: l.ingredient, quantity: Number(l.quantity) })) }), {
    success: (r) => `Transfer ${(r as { data: { reference: string } }).data.reference} completed`, invalidate: ['/inventory'], onSuccess: () => { setLines([{ ingredient: '', quantity: '' }]); setNotes(''); },
  });
  const ingOptions = (stock.data ?? []).filter((r) => r.quantity > 0).map((r) => ({ value: r._id, label: `${r.name} — ${number(r.quantity)} ${r.unit}` }));

  if (!others.length) return <Card><EmptyState title="No other branches" description="Stock transfers move inventory between branches you have access to." /></Card>;
  return (
    <VStack maxWidth={768}>
      <Panel title="Transfer stock between branches" description="Moves quantity out of this branch and into the destination at the current average cost" gap={4}>
        <HStack gap={3} align="end" wrap="wrap">
          <TextInput label="From" isReadOnly width={200} value={branch?.name ?? ''} />
          <VStack paddingBlockEnd={2}><Icon icon={ArrowRight} color="secondary" /></VStack>
          <Selector label="To" isRequired width={200} placeholder="Select branch…" options={others.map((b) => ({ value: b._id, label: b.name }))} value={to || undefined} onChange={(v) => setTo(v ?? '')} />
        </HStack>
        <VStack gap={2}>
          {lines.map((l, i) => {
            const s = byId.get(l.ingredient);
            const over = s && Number(l.quantity) > s.quantity;
            return (
              <HStack key={i} gap={2} align="start">
                <StackItem size="fill">
                  <Selector label="Ingredient" isLabelHidden width="100%" hasSearch placeholder="Select ingredient…" options={ingOptions} value={l.ingredient || undefined} onChange={(v) => setLines(lines.map((x, j) => (j === i ? { ...x, ingredient: v ?? '' } : x)))} />
                </StackItem>
                <TextInput
                  label="Quantity" isLabelHidden width={128} inputMode="decimal" placeholder={s?.unit ?? 'Qty'} value={l.quantity}
                  status={over ? { type: 'error', message: `Max ${number(s.quantity)}` } : undefined}
                  onChange={(v) => setLines(lines.map((x, j) => (j === i ? { ...x, quantity: v } : x)))}
                />
                <IconButton label="Remove line" variant="ghost" icon={<Icon icon={Trash2} />} isDisabled={lines.length === 1} onClick={() => setLines(lines.filter((_, j) => j !== i))} />
              </HStack>
            );
          })}
          <HStack><Button label="Add line" size="sm" icon={<Icon icon={Plus} />} onClick={() => setLines([...lines, { ingredient: '', quantity: '' }])} /></HStack>
        </VStack>
        <TextInput label="Notes" width="100%" value={notes} onChange={setNotes} placeholder="e.g. Weekend demand at Indiranagar" />
        {canCreate && <HStack justify="end"><Button label="Transfer stock" variant="primary" isDisabled={!valid} isLoading={m.isPending} onClick={() => m.mutate(undefined)} /></HStack>}
      </Panel>
    </VStack>
  );
}
