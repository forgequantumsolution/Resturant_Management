'use client';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Divider } from '@astryxdesign/core/Divider';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { List, ListItem } from '@astryxdesign/core/List';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Plus, Printer, Sparkles, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useMutate } from '@/hooks/use-mutate';
import { api } from '@/lib/api';
import { useCan } from '@/lib/auth-store';
import { printLabels, type LabelLayout } from '@/lib/barcode';
import { number } from '@/lib/format';
import type { Ingredient, IngredientBarcode } from '@/lib/types';

type Ing = Pick<Ingredient, '_id' | 'name' | 'unit' | 'sku'> & { barcodes?: IngredientBarcode[] };

const LAYOUT_KEY = 'rms.labelLayout';
export const savedLayout = (): LabelLayout => (typeof window !== 'undefined' && localStorage.getItem(LAYOUT_KEY) === 'sheet' ? 'sheet' : 'roll');
export const rememberLayout = (l: LabelLayout) => localStorage.setItem(LAYOUT_KEY, l);

/** Product / pack barcodes of one ingredient: link a scanned code, generate an internal one, print shelf and pack labels. */
export function BarcodeDialog({ ingredient, onClose }: { ingredient: Ing; onClose: () => void }) {
  const canEdit = useCan('inventory', 'edit');
  const canPrint = useCan('inventory', 'print');
  const [codes, setCodes] = useState<IngredientBarcode[]>(ingredient.barcodes ?? []);
  const [code, setCode] = useState('');
  const [packQty, setPackQty] = useState('1');
  const [label, setLabel] = useState('');
  const [copies, setCopies] = useState('1');
  const [layout, setLayout] = useState<LabelLayout>(savedLayout);

  const add = useMutate((generate: boolean) => api.post<Ingredient>(`/ingredients/${ingredient._id}/barcodes`, { code: generate ? undefined : code.trim(), packQty: Number(packQty), label: label.trim() || undefined }), {
    success: 'Barcode added', invalidate: ['/ingredients', '/inventory'],
    onSuccess: (r) => { setCodes(r.data.barcodes ?? []); setCode(''); setLabel(''); setPackQty('1'); },
  });
  const remove = useMutate((c: string) => api.del<Ingredient>(`/ingredients/${ingredient._id}/barcodes/${encodeURIComponent(c)}`), {
    success: 'Barcode removed', invalidate: ['/ingredients', '/inventory'], onSuccess: (r) => setCodes(r.data.barcodes ?? []),
  });

  const print = (list: IngredientBarcode[]) => {
    rememberLayout(layout);
    printLabels(list.map((b) => ({
      code: b.code, title: ingredient.name, copies: Math.min(200, Math.max(1, Number(copies) || 1)),
      lines: [`${b.label ? `${b.label} · ` : ''}${number(b.packQty)} ${ingredient.unit}`, ...(ingredient.sku ? [`SKU ${ingredient.sku}`] : [])],
    })), layout);
  };
  const qtyOk = Number(packQty) > 0;
  const close = (o: boolean) => !o && onClose();

  return (
    <Dialog isOpen onOpenChange={close} width={600} purpose="form">
      <VStack gap={4}>
        <DialogHeader title={`Barcodes · ${ingredient.name}`} subtitle={`Each barcode stands for a pack size in ${ingredient.unit}. Scanning it adds that amount.`} onOpenChange={close} />

        {codes.length ? (
          <List hasDividers density="compact" edge="flush">
            {codes.map((b) => (
              <ListItem
                key={b.code}
                label={<HStack gap={2} align="center" wrap="wrap"><Text type="code">{b.code}</Text>{b.isInternal && <Badge variant="info" label="Internal" />}</HStack>}
                description={`${b.label ? `${b.label} · ` : ''}${number(b.packQty)} ${ingredient.unit} per scan`}
                endContent={
                  <HStack gap={1}>
                    {canPrint && <IconButton label={`Print labels for ${b.code}`} size="sm" icon={<Icon icon={Printer} />} onClick={() => print([b])} />}
                    {canEdit && <IconButton label={`Remove ${b.code}`} size="sm" variant="ghost" icon={<Icon icon={Trash2} />} isLoading={remove.isPending && remove.variables === b.code} onClick={() => remove.mutate(b.code)} />}
                  </HStack>
                }
              />
            ))}
          </List>
        ) : (
          <Text type="supporting">No barcodes yet. Scan the code printed on the supplier's pack, or generate an internal one and print labels.</Text>
        )}

        {canEdit && (
          <>
            <Divider />
            <VStack gap={3}>
              <Heading level={5}>Add a barcode</Heading>
              <HStack gap={3} wrap="wrap" align="start">
                <StackItem size="fill">
                  <TextInput label="Barcode" width="100%" placeholder="Scan into this field or type" value={code} onChange={setCode} onEnter={() => code.trim() && qtyOk && add.mutate(false)} />
                </StackItem>
                <TextInput label={`Per scan (${ingredient.unit})`} inputMode="decimal" width={128} value={packQty} onChange={setPackQty} status={packQty && !qtyOk ? { type: 'error', message: 'Must be above 0' } : undefined} />
                <TextInput label="Pack name" width={150} placeholder="e.g. 5 kg bag" value={label} onChange={setLabel} />
              </HStack>
              <HStack gap={2} justify="end" wrap="wrap">
                <Button label="Generate internal code" icon={<Icon icon={Sparkles} />} isDisabled={!qtyOk} isLoading={add.isPending && add.variables === true} onClick={() => add.mutate(true)} />
                <Button label="Add barcode" variant="primary" icon={<Icon icon={Plus} />} isDisabled={!code.trim() || !qtyOk} isLoading={add.isPending && add.variables === false} onClick={() => add.mutate(false)} />
              </HStack>
            </VStack>
          </>
        )}

        {canPrint && codes.length > 0 && (
          <>
            <Divider />
            <HStack gap={3} align="end" wrap="wrap">
              <TextInput label="Copies of each" inputMode="numeric" width={120} value={copies} onChange={setCopies} />
              <SegmentedControl label="Label stock" value={layout} onChange={(v) => setLayout(v as LabelLayout)}>
                <SegmentedControlItem value="roll" label="50×25 mm roll" />
                <SegmentedControlItem value="sheet" label="A4 sheet (24)" />
              </SegmentedControl>
              <StackItem size="fill"><HStack justify="end"><Button label="Print all labels" icon={<Icon icon={Printer} />} onClick={() => print(codes)} /></HStack></StackItem>
            </HStack>
          </>
        )}
      </VStack>
    </Dialog>
  );
}
