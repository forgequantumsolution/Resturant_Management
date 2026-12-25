'use client';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useState } from 'react';
import { useMutate } from '@/hooks/use-mutate';
import { api } from '@/lib/api';
import { money } from '@/lib/format';

const METHODS = [['BANK_TRANSFER', 'Bank transfer'], ['UPI', 'UPI'], ['CHEQUE', 'Cheque'], ['CASH', 'Cash'], ['CARD', 'Card']].map(([value, label]) => ({ value, label }));

/** Records a supplier payment, optionally against a specific purchase order invoice. */
export function PaymentDialog({ supplier, purchaseOrder, max, onClose }: { supplier: { _id: string; name: string; outstanding: number }; purchaseOrder?: { _id: string; number: string }; max?: number; onClose: () => void }) {
  const limit = Math.round((max ?? supplier.outstanding) * 100) / 100;
  const [amount, setAmount] = useState<number | null>(limit);
  const [method, setMethod] = useState('BANK_TRANSFER');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const m = useMutate(() => api.post('/suppliers/payments', { supplier: supplier._id, purchaseOrder: purchaseOrder?._id, amount: Number(amount), method, reference: reference || undefined, notes: notes || undefined }), {
    success: 'Payment recorded', invalidate: ['/suppliers', '/purchases'], onSuccess: onClose,
  });
  const over = Number(amount) > limit + 0.01;
  const invalid = !(Number(amount) > 0) || over;
  return (
    <Dialog isOpen onOpenChange={(o) => !o && onClose()} width={420} purpose="form">
      <VStack gap={4}>
        <DialogHeader title="Record supplier payment" subtitle={`${supplier.name}${purchaseOrder ? ` · ${purchaseOrder.number}` : ''} · balance ${money(limit)}`} onOpenChange={(o) => !o && onClose()} />
        <NumberInput label="Amount (₹)" isRequired hasAutoFocus value={amount} onChange={setAmount} min={0} step={0.01} width="100%" status={over ? { type: 'error', message: `Cannot exceed ${money(limit)}` } : undefined} />
        <Selector label="Method" options={METHODS} value={method} onChange={(v) => v && setMethod(v)} width="100%" />
        <TextInput label="Reference" value={reference} onChange={setReference} placeholder="UTR / cheque no." width="100%" />
        <TextInput label="Notes" value={notes} onChange={setNotes} width="100%" />
        <HStack gap={2} justify="end">
          <Button label="Cancel" variant="ghost" onClick={onClose} />
          <Button label="Record payment" variant="primary" isDisabled={invalid} isLoading={m.isPending} onClick={() => m.mutate(undefined)} />
        </HStack>
      </VStack>
    </Dialog>
  );
}
