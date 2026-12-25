'use client';
import { Button } from '@astryxdesign/core/Button';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { SelectableCard } from '@astryxdesign/core/SelectableCard';
import { SelectableCardGroup } from '@astryxdesign/core/SelectableCardGroup';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Minus, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { FoodTypeMark } from '@/components/common/status-badge';
import { money } from '@/lib/format';
import type { MenuItem } from '@/lib/types';

export interface CartLine { key: string; item: MenuItem; variant?: string; addons: string[]; quantity: number; notes?: string; unitPrice: number }

export function priceOf(item: MenuItem, variant?: string, addons: string[] = []) {
  const base = variant ? item.variants.find((v) => v.name === variant)?.price ?? item.price : item.price;
  return base + addons.reduce((a, n) => a + (item.addons.find((x) => x.name === n)?.price ?? 0), 0);
}

export function CustomizeDialog({ item, onClose, onAdd }: { item: MenuItem | null; onClose: () => void; onAdd: (l: Omit<CartLine, 'key'>) => void }) {
  const [variant, setVariant] = useState<string>();
  const [addons, setAddons] = useState<string[]>([]);
  const [qty, setQty] = useState(1);
  const [notes, setNotes] = useState('');
  useEffect(() => { setVariant(item?.variants[0]?.name); setAddons([]); setQty(1); setNotes(''); }, [item]);
  if (!item) return null;
  const unit = priceOf(item, variant, addons);
  return (
    <Dialog isOpen={!!item} onOpenChange={(o) => !o && onClose()} width={440}>
      <VStack gap={4}>
        <DialogHeader title={<>{item.name}</>} subtitle={item.description} onOpenChange={(o) => !o && onClose()} startContent={<FoodTypeMark type={item.foodType} />} />
        {item.variants.length > 0 && (
          <SelectableCardGroup label="Size / variant" value={variant ?? null} onChange={(v: string) => setVariant(v)}>
            {item.variants.map((v) => (
              <SelectableCard key={v.name} value={v.name} label={v.name} padding={3}>
                <VStack gap={0.5}><Text weight="medium">{v.name}</Text><Text type="supporting" hasTabularNumbers>{money(v.price)}</Text></VStack>
              </SelectableCard>
            ))}
          </SelectableCardGroup>
        )}
        {item.addons.length > 0 && (
          <VStack gap={2}>
            <Text type="supporting" weight="medium">Add-ons</Text>
            {item.addons.map((a) => (
              <CheckboxInput key={a.name} label={`${a.name} (+${money(a.price)})`} value={addons.includes(a.name)} onChange={(c) => setAddons(c ? [...addons, a.name] : addons.filter((x) => x !== a.name))} />
            ))}
          </VStack>
        )}
        <TextInput label="Kitchen note" value={notes} onChange={(v) => setNotes(v.slice(0, 200))} placeholder="e.g. less spicy, no onion" />
        <HStack gap={2} justify="between" align="center">
          <HStack gap={2} align="center">
            <IconButton label="Fewer" size="sm" icon={<Icon icon={Minus} />} onClick={() => setQty(Math.max(1, qty - 1))} />
            <Text weight="semibold" hasTabularNumbers>{qty}</Text>
            <IconButton label="More" size="sm" icon={<Icon icon={Plus} />} onClick={() => setQty(qty + 1)} />
          </HStack>
          <Button variant="primary" label={`Add · ${money(unit * qty)}`} onClick={() => { onAdd({ item, variant, addons, quantity: qty, notes: notes || undefined, unitPrice: unit }); onClose(); }} />
        </HStack>
      </VStack>
    </Dialog>
  );
}
