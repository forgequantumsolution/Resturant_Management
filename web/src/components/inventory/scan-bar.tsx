'use client';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Selector } from '@astryxdesign/core/Selector';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Camera, Link2, ScanBarcode } from 'lucide-react';
import { useCallback, useState } from 'react';
import { useMutate } from '@/hooks/use-mutate';
import { useNarrow } from '@/hooks/use-narrow';
import { useScanner } from '@/hooks/use-scanner';
import { api, ApiError, errorMessage } from '@/lib/api';
import { useCan } from '@/lib/auth-store';
import { beep } from '@/lib/barcode';
import { toast } from '@/lib/toast';
import type { IngredientBarcode, StockBatch } from '@/lib/types';
import { CameraScanner } from './camera-scanner';
import { useIngredients } from './shared';

export interface ScanResult {
  code: string;
  kind: 'pack' | 'sku' | 'batch';
  packQty: number;
  label?: string;
  batch: (Omit<StockBatch, 'ingredient'> & { ingredient: string }) | null;
  ingredient: { _id: string; name: string; sku?: string; category: string; unit: string; costPerUnit: number; isPerishable?: boolean; shelfLifeDays?: number; preferredSupplier?: string; barcodes: IngredientBarcode[] };
  stock: { quantity: number; avgCost: number; minLevel: number; reorderLevel: number; maxLevel: number; status: 'OK' | 'LOW' | 'OUT' | 'OVER'; value: number };
  batches: (Omit<StockBatch, 'ingredient'> & { ingredient: string })[];
  movements: { _id: string; type: string; quantity: number; balanceAfter?: number; reason?: string; createdAt: string; user?: { name: string } }[];
}

export const lookupCode = async (code: string) => (await api.get<ScanResult>('/inventory/scan', { code })).data;

/**
 * The scan input of the scan station. Accepts a USB/Bluetooth scanner (with or without focus),
 * the device camera, or a typed code. Unknown product barcodes can be linked to an ingredient on the spot.
 */
export function ScanBar({ onResult, hint, isDisabled }: { onResult: (r: ScanResult) => void; hint?: string; isDisabled?: boolean }) {
  const narrow = useNarrow();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [camera, setCamera] = useState(false);
  const [unknown, setUnknown] = useState<string | null>(null);

  const resolve = useCallback(async (raw: string) => {
    const code = raw.trim();
    if (!code || isDisabled) return;
    setBusy(true);
    try {
      const r = await lookupCode(code);
      beep(true);
      setText('');
      onResult(r);
    } catch (e) {
      beep(false);
      if (e instanceof ApiError && e.code === 'BARCODE_UNKNOWN') { setUnknown(code.toUpperCase()); setText(''); }
      else toast.error(errorMessage(e));
    } finally { setBusy(false); }
  }, [onResult, isDisabled]);

  // Scanner bursts while focus is elsewhere on the page (a scan into the field itself arrives through onEnter).
  useScanner(resolve, !isDisabled && !unknown && !camera);

  return (
    <VStack gap={2}>
      <HStack gap={2} align="end">
        <StackItem size="fill">
          <TextInput
            label="Barcode" isLabelHidden hasAutoFocus width="100%" startIcon={<Icon icon={ScanBarcode} />}
            placeholder={narrow ? 'Scan or type a code' : 'Scan a barcode, or type a barcode / SKU and press Enter'}
            value={text} onChange={setText} onEnter={() => resolve(text)} isDisabled={isDisabled}
          />
        </StackItem>
        {!narrow && <Button label="Find" isLoading={busy} isDisabled={!text.trim() || isDisabled} onClick={() => resolve(text)} />}
        <IconButton label="Scan with camera" icon={<Icon icon={Camera} />} isDisabled={isDisabled} onClick={() => setCamera(true)} />
      </HStack>
      {hint && <Text type="supporting" size="sm">{hint}</Text>}
      <CameraScanner open={camera} onOpenChange={setCamera} onScan={resolve} continuous />
      {unknown && <LinkBarcodeDialog code={unknown} onClose={() => setUnknown(null)} onLinked={() => { const c = unknown; setUnknown(null); resolve(c); }} />}
    </VStack>
  );
}

/** A product barcode nobody has seen yet: pick the ingredient it belongs to and how much one scan represents. */
function LinkBarcodeDialog({ code, onClose, onLinked }: { code: string; onClose: () => void; onLinked: () => void }) {
  const canEdit = useCan('inventory', 'edit');
  const ingredients = useIngredients();
  const [ingredient, setIngredient] = useState<string | null>(null);
  const [packQty, setPackQty] = useState('1');
  const [label, setLabel] = useState('');
  const ing = ingredients.data?.find((i) => i._id === ingredient);
  const m = useMutate(() => api.post(`/ingredients/${ingredient}/barcodes`, { code, packQty: Number(packQty), label: label.trim() || undefined }), {
    success: `Barcode ${code} linked`, invalidate: ['/ingredients', '/inventory'], onSuccess: onLinked,
  });
  const close = (o: boolean) => !o && onClose();
  const valid = !!ingredient && Number(packQty) > 0;
  return (
    <Dialog isOpen onOpenChange={close} width={480} purpose="form">
      <VStack gap={4}>
        <DialogHeader title="New barcode" subtitle={`${code} is not linked to any ingredient yet.`} onOpenChange={close} />
        {!canEdit ? (
          <Banner status="warning" title="You can't link barcodes" description="Ask an inventory manager to link this barcode to an ingredient (needs Inventory · Edit)." />
        ) : (
          <>
            <Selector
              label="Ingredient" isRequired hasSearch width="100%" placeholder={ingredients.isLoading ? 'Loading…' : 'Search ingredients'}
              options={(ingredients.data ?? []).filter((i) => i.isActive).map((i) => ({ value: i._id, label: i.name, description: `${i.category} · ${i.unit}${i.sku ? ` · ${i.sku}` : ''}` }))}
              value={ingredient ?? undefined} onChange={setIngredient}
            />
            <HStack gap={3}>
              <StackItem size="fill">
                <TextInput label={`One scan adds${ing ? ` (${ing.unit})` : ''}`} isRequired inputMode="decimal" width="100%" value={packQty} onChange={setPackQty}
                  description="Pack size, e.g. 5 for a 5 kg bag" status={packQty && !(Number(packQty) > 0) ? { type: 'error', message: 'Enter a positive number' } : undefined} />
              </StackItem>
              <StackItem size="fill">
                <TextInput label="Pack name" width="100%" value={label} onChange={setLabel} placeholder="e.g. 5 kg bag" />
              </StackItem>
            </HStack>
          </>
        )}
        <HStack gap={2} justify="end">
          <Button label="Cancel" onClick={onClose} />
          {canEdit && <Button label="Link and continue" variant="primary" icon={<Icon icon={Link2} />} isDisabled={!valid} isLoading={m.isPending} onClick={() => m.mutate(undefined)} />}
        </HStack>
      </VStack>
    </Dialog>
  );
}
