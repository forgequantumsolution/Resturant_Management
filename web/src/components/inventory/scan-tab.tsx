'use client';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { List, ListItem } from '@astryxdesign/core/List';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';
import { Barcode, ClipboardCheck, PackagePlus, Printer, Search, Trash } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useCallback, useState } from 'react';
import { EmptyState, KeyValue, Panel } from '@/components/common/page';
import { StatusBadge } from '@/components/common/status-badge';
import { api, errorMessage } from '@/lib/api';
import { useNarrow } from '@/hooks/use-narrow';
import { useCan } from '@/lib/auth-store';
import { printLabels } from '@/lib/barcode';
import { ago, date, money, number } from '@/lib/format';
import { toast } from '@/lib/toast';
import { BarcodeDialog, savedLayout } from './barcode-dialog';
import { ScanBar, type ScanResult } from './scan-bar';
import { addScan, CountMode, ReceiveMode, WasteMode, type Line } from './scan-modes';

type Mode = 'lookup' | 'receive' | 'count' | 'waste';
const HINTS: Record<Mode, string> = {
  lookup: 'Scan anything: a supplier pack, an internal label, a batch label or a SKU.',
  receive: 'Each scan adds one pack to the delivery. Batch labels are not accepted here.',
  count: 'Each scan adds one pack to the counted quantity. Edit a line to type a loose quantity.',
  waste: 'Scan what is being thrown away. A batch label adds that whole lot.',
};

const MODE_NAMES: Record<Mode, string> = { lookup: 'Look up', receive: 'Receive', count: 'Count', waste: 'Write off' };

/** Scan station: one place to look up, receive, count and write off stock with a barcode scanner or the camera. */
export function ScanTab() {
  const canReceive = useCan('purchases', 'create') && useCan('purchases', 'approve');
  const canCount = useCan('inventory', 'approve');
  const canWaste = useCan('inventory', 'create');
  const narrow = useNarrow();
  const initial = useSearchParams().get('mode');
  const [mode, setMode] = useState<Mode>(initial === 'receive' || initial === 'count' || initial === 'waste' ? initial : 'lookup');
  const [last, setLast] = useState<ScanResult | null>(null);
  const [lines, setLines] = useState<Record<Exclude<Mode, 'lookup'>, Line[]>>({ receive: [], count: [], waste: [] });

  const onResult = useCallback((r: ScanResult) => {
    setLast(r);
    if (mode === 'lookup') return;
    if (mode === 'receive' && r.kind === 'batch') { toast.warning('That is a batch label of stock already received. Scan the product barcode.'); return; }
    setLines((all) => ({ ...all, [mode]: addScan(all[mode], r, mode) }));
  }, [mode]);

  const setModeLines = (m: Exclude<Mode, 'lookup'>) => (next: Line[]) => setLines((all) => ({ ...all, [m]: next }));
  const count = (m: Exclude<Mode, 'lookup'>) => (lines[m].length ? ` (${lines[m].length})` : '');

  return (
    <VStack gap={4}>
      <Panel
        title="Scan station"
        description="Works with USB and Bluetooth scanners (no need to click the field first), the device camera, or a typed code."
        action={
          <SegmentedControl label="What are you doing?" layout={narrow ? 'fill' : 'hug'} value={mode} onChange={(v) => setMode(v as Mode)}>
            <SegmentedControlItem value="lookup" label="Look up" isLabelHidden={narrow} icon={<Icon icon={Search} />} />
            <SegmentedControlItem value="receive" label={`Receive${count('receive')}`} isLabelHidden={narrow} icon={<Icon icon={PackagePlus} />} isDisabled={!canReceive} />
            <SegmentedControlItem value="count" label={`Count${count('count')}`} isLabelHidden={narrow} icon={<Icon icon={ClipboardCheck} />} isDisabled={!canCount} />
            <SegmentedControlItem value="waste" label={`Write off${count('waste')}`} isLabelHidden={narrow} icon={<Icon icon={Trash} />} isDisabled={!canWaste} />
          </SegmentedControl>
        }
        gap={4}
      >
        <ScanBar onResult={onResult} hint={narrow ? `${MODE_NAMES[mode]}: ${HINTS[mode]}` : HINTS[mode]} />
      </Panel>

      {mode === 'lookup' && (last ? <LookupCard r={last} /> : (
        <Panel><EmptyState icon={Barcode} title="Scan an item" description="Stock on hand, open batches, expiry and recent movements show here." /></Panel>
      ))}
      {mode === 'receive' && <ReceiveMode lines={lines.receive} setLines={setModeLines('receive')} />}
      {mode === 'count' && <CountMode lines={lines.count} setLines={setModeLines('count')} />}
      {mode === 'waste' && <WasteMode lines={lines.waste} setLines={setModeLines('waste')} />}
    </VStack>
  );
}

function LookupCard({ r }: { r: ScanResult }) {
  const canPrint = useCan('inventory', 'print');
  const [manage, setManage] = useState(false);
  const { ingredient: ing, stock } = r;
  const kindLabel = r.kind === 'batch' ? `Batch ${r.batch?.batchNo}` : r.kind === 'sku' ? 'SKU' : r.label ? `Pack · ${r.label}` : 'Pack';

  const printBatch = async (batchId: string) => {
    try {
      const b = (await api.post<{ barcode: string; batchNo: string; expiryDate?: string; receivedAt: string; receivedQty: number }>(`/inventory/batches/${batchId}/label`)).data;
      printLabels([{ code: b.barcode, title: ing.name, lines: [`Lot ${b.batchNo} · ${number(b.receivedQty)} ${ing.unit}`, `In ${date(b.receivedAt)}${b.expiryDate ? ` · Exp ${date(b.expiryDate)}` : ''}`] }], savedLayout());
    } catch (e) { toast.error(errorMessage(e)); }
  };

  return (
    <Grid columns={{ minWidth: 320, max: 2 }} gap={4}>
      <Panel
        title={ing.name}
        description={<HStack gap={2} align="center" wrap="wrap"><Text type="supporting">{ing.category}{ing.sku ? ` · SKU ${ing.sku}` : ''}</Text><Badge variant="neutral" label={kindLabel} /><Text type="code" size="sm">{r.code}</Text></HStack>}
        action={<HStack gap={2}>
          {r.kind === 'batch' && r.batch && canPrint && <Button label="Print lot label" size="sm" icon={<Icon icon={Printer} />} onClick={() => printBatch(r.batch!._id)} />}
          <Button label="Barcodes" size="sm" icon={<Icon icon={Barcode} />} onClick={() => setManage(true)} />
        </HStack>}
      >
        <HStack gap={2} align="center">
          <Heading level={2}>{number(stock.quantity)} {ing.unit}</Heading>
          <StatusBadge status={stock.status} />
        </HStack>
        <KeyValue cols={3} items={[
          ['Stock value', money(stock.value)],
          ['Average cost', `${money(stock.avgCost)} / ${ing.unit}`],
          ['One scan', `${number(r.packQty)} ${ing.unit}`],
          ['Minimum', `${number(stock.minLevel)} ${ing.unit}`],
          ['Reorder at', `${number(stock.reorderLevel)} ${ing.unit}`],
          ['Maximum', stock.maxLevel ? `${number(stock.maxLevel)} ${ing.unit}` : '—'],
        ]} />
        <VStack gap={1}>
          <Heading level={5}>Open batches (first to expire first)</Heading>
          {r.batches.length ? (
            <List hasDividers density="compact" edge="flush">
              {r.batches.map((b) => {
                const days = b.expiryDate ? Math.ceil((new Date(b.expiryDate).getTime() - Date.now()) / 86400000) : null;
                return (
                  <ListItem key={b._id} isSelected={b._id === r.batch?._id}
                    label={<HStack gap={2} align="center"><Text weight="medium">{b.batchNo}</Text>{days !== null && <Badge variant={days < 0 ? 'error' : days <= 3 ? 'warning' : 'neutral'} label={days < 0 ? 'Expired' : `${days}d left`} />}</HStack>}
                    description={`${number(b.remainingQty)} of ${number(b.receivedQty)} ${ing.unit} · in ${date(b.receivedAt)}${b.expiryDate ? ` · exp ${date(b.expiryDate)}` : ''}`}
                    endContent={canPrint ? <Button label="Label" size="sm" variant="ghost" icon={<Icon icon={Printer} />} onClick={() => printBatch(b._id)} /> : undefined}
                  />
                );
              })}
            </List>
          ) : <Text type="supporting">No open batches in this branch.</Text>}
        </VStack>
      </Panel>
      <Panel title="Recent movements" description="Last six stock ledger entries for this branch">
        {r.movements.length ? (
          <List hasDividers density="compact" edge="flush">
            {r.movements.map((m) => (
              <ListItem key={m._id}
                label={<HStack gap={2} align="center"><StatusBadge status={m.type} /><Text hasTabularNumbers weight="medium">{m.quantity > 0 ? '+' : ''}{number(m.quantity)} {ing.unit}</Text></HStack>}
                description={`${m.reason ?? ''}${m.reason ? ' · ' : ''}${m.user?.name ?? 'System'} · ${ago(m.createdAt)}`}
                endContent={m.balanceAfter !== undefined ? <Text type="supporting" size="sm" hasTabularNumbers>→ {number(m.balanceAfter)}</Text> : undefined}
              />
            ))}
          </List>
        ) : <Text type="supporting">No movements yet.</Text>}
      </Panel>
      {manage && <BarcodeDialog ingredient={ing} onClose={() => setManage(false)} />}
    </Grid>
  );
}
