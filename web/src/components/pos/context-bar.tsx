'use client';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { ClickableCard } from '@astryxdesign/core/ClickableCard';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { List, ListItem } from '@astryxdesign/core/List';
import { Popover } from '@astryxdesign/core/Popover';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Token } from '@astryxdesign/core/Token';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, Armchair, Bike, Coffee, MapPin, Minus, Phone, Plus, ShoppingBag, UserRound } from 'lucide-react';
import { useState } from 'react';
import { useApi, useDebounced } from '@/hooks/use-list';
import { api } from '@/lib/api';
import { useBranch } from '@/lib/auth-store';
import type { Customer, Order, Table } from '@/lib/types';

export type OrderType = 'DINE_IN' | 'TAKEAWAY' | 'DELIVERY';
export interface PosContext { type: OrderType; table?: Table; guests: number; customer?: Pick<Customer, '_id' | 'name' | 'phone' | 'tier' | 'loyaltyPoints'> & { addresses?: Customer['addresses'] }; newCustomer?: { name: string; phone: string }; address: string; noTable?: boolean }

export function OrderTypeToggle({ value, onChange, disabled }: { value: OrderType; onChange: (t: OrderType) => void; disabled?: boolean }) {
  const opts = [['DINE_IN', 'Dine-in', Armchair], ['TAKEAWAY', 'Takeaway', ShoppingBag], ['DELIVERY', 'Delivery', Bike]] as const;
  return (
    <SegmentedControl label="Order type" layout="fill" value={value} onChange={(v) => onChange(v as OrderType)} isDisabled={disabled}>
      {opts.map(([k, l, I]) => <SegmentedControlItem key={k} value={k} label={l} icon={<Icon icon={I} size="sm" />} />)}
    </SegmentedControl>
  );
}

export function TablePicker({ value, onChange, disabled, invalid, noTable, onNoTable }: { value?: Table; onChange: (t?: Table) => void; disabled?: boolean; invalid?: boolean; className?: string; noTable?: boolean; onNoTable?: () => void }) {
  const [open, setOpen] = useState(false);
  const q = useApi<Table[]>(['/tables/floor'], '/tables/floor', undefined, { enabled: open });
  const areas = [...new Set((q.data ?? []).map((t) => t.area))];
  const label = noTable ? 'No table · counter' : value ? `${value.name} · ${value.capacity} seats` : 'Select table';
  return (
    <Popover
      label="Choose a table"
      isOpen={open}
      onOpenChange={setOpen}
      width={360}
      content={
        <VStack gap={3}>
          {onNoTable && (
            <ClickableCard label="No table" padding={3} variant={noTable ? 'orange' : 'muted'} onClick={() => { onNoTable(); setOpen(false); }}>
              <HStack gap={2} align="center">
                <Icon icon={Coffee} color="secondary" />
                <VStack gap={0.5}><Text weight="medium">No table</Text><Text type="supporting" size="sm">Counter / quick dine-in. A table can be assigned later.</Text></VStack>
              </HStack>
            </ClickableCard>
          )}
          {areas.map((a) => (
            <VStack key={a} gap={1.5}>
              <Text type="supporting" weight="medium">{a}</Text>
              <Grid columns={5} gap={1.5}>
                {q.data!.filter((t) => t.area === a).map((t) => {
                  const busy = !!t.currentOrder || t.status === 'OUT_OF_SERVICE';
                  const variant = value?._id === t._id ? 'orange' : busy ? 'muted' : t.status === 'RESERVED' ? 'blue' : t.status === 'CLEANING' ? 'yellow' : 'default';
                  return (
                    <ClickableCard key={t._id} label={`${t.name}, ${t.capacity} seats${busy ? ', busy' : ''}`} padding={1.5} variant={variant} isDisabled={busy} onClick={() => { onChange(t); setOpen(false); }}>
                      <VStack gap={0} align="center">
                        <Text size="sm" weight="medium" hasStrikethrough={busy} color={busy ? 'secondary' : undefined}>{t.name}</Text>
                        <Text type="supporting" size="xsm">{t.capacity}p</Text>
                      </VStack>
                    </ClickableCard>
                  );
                })}
              </Grid>
            </VStack>
          ))}
          {!q.data && <Text type="supporting" justify="center">Loading tables…</Text>}
        </VStack>
      }
    >
      <Button label={label} size="md" width="100%" isDisabled={disabled} icon={<Icon icon={noTable ? Coffee : Armchair} color={invalid ? 'error' : undefined} />} />
    </Popover>
  );
}

export function CustomerPicker({ ctx, setCtx, disabled, invalid }: { ctx: PosContext; setCtx: (p: Partial<PosContext>) => void; disabled?: boolean; invalid?: boolean; className?: string }) {
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const p = useDebounced(phone, 250);
  const q = useQuery({ queryKey: ['/customers/lookup', p], queryFn: async () => (await api.get<PosContext['customer'][]>('/customers/lookup', { phone: p })).data, enabled: p.length >= 4 });
  const c = ctx.customer;
  if (c || ctx.newCustomer) {
    const label = `${c ? c.name : ctx.newCustomer!.name || 'New guest'} · ${c?.phone ?? ctx.newCustomer?.phone}${c ? ` · ${c.tier} · ${c.loyaltyPoints} pts` : ''}`;
    return (
      <HStack>
        <Token label={label} color="orange" size="lg" icon={<Icon icon={UserRound} size="sm" />} onRemove={disabled ? undefined : () => setCtx({ customer: undefined, newCustomer: undefined })} />
      </HStack>
    );
  }
  return (
    <Popover
      label="Find or add a customer"
      isOpen={open}
      onOpenChange={setOpen}
      width={320}
      content={
        <VStack gap={2}>
          <TextInput label="Phone number" isLabelHidden hasAutoFocus placeholder="Phone number" inputMode="tel" type="tel" value={phone} onChange={(v) => setPhone(v.replace(/\D/g, '').slice(0, 10))} />
          {!!q.data?.length && (
            <List density="compact">
              {q.data.map((x) => x && (
                <ListItem key={x._id} label={x.name} description={x.phone} endContent={<Badge label={x.tier} />}
                  onClick={() => { setCtx({ customer: x, address: x.addresses?.[0] ? `${x.addresses[0].line}, ${x.addresses[0].city ?? ''}` : ctx.address }); setOpen(false); }} />
              ))}
            </List>
          )}
          {phone.length === 10 && !q.data?.some((x) => x?.phone === phone) && (
            <VStack gap={2}>
              <Divider label="New customer" />
              <TextInput label="Name" value={name} onChange={setName} placeholder="Guest name" />
              <Button label={`Use ${phone}`} variant="primary" width="100%" onClick={() => { setCtx({ newCustomer: { name, phone } }); setOpen(false); }} />
            </VStack>
          )}
        </VStack>
      }
    >
      <Button label="Add customer (phone)" width="100%" isDisabled={disabled} icon={<Icon icon={Phone} color={invalid ? 'error' : undefined} />} />
    </Popover>
  );
}

/** Order details shown at the top of the cart: type, table and guests, customer, delivery address. */
export function OrderDetails({ ctx, setCtx, order, hasItems }: { ctx: PosContext; setCtx: (p: Partial<PosContext>) => void; order: Order | null; hasItems: boolean }) {
  const branch = useBranch();
  if (order) {
    const rows: [typeof Armchair, string][] = [];
    if (order.type === 'DINE_IN') rows.push([Armchair, `${order.tableName ?? '—'}${order.guests ? ` · ${order.guests} guests` : ''}`]);
    else rows.push([order.type === 'DELIVERY' ? Bike : ShoppingBag, order.type === 'DELIVERY' ? 'Delivery' : 'Takeaway']);
    if (order.customerName || order.customerPhone) rows.push([UserRound, [order.customerName, order.customerPhone].filter(Boolean).join(' · ')]);
    if (order.delivery?.address) rows.push([MapPin, order.delivery.address]);
    return (
      <HStack gap={4} wrap="wrap" paddingInline={4} paddingBlock={2}>
        {rows.map(([I, t], i) => <HStack key={i} gap={1.5} align="center"><Icon icon={I} size="sm" color="secondary" /><Text type="supporting" maxLines={1}>{t}</Text></HStack>)}
      </HStack>
    );
  }
  const tableOptional = !branch?.settings.requireTableForDineIn;
  const needTable = hasItems && ctx.type === 'DINE_IN' && !ctx.table && !(tableOptional && ctx.noTable);
  const needCustomer = hasItems && ctx.type === 'DELIVERY' && !ctx.customer && !ctx.newCustomer;
  const needAddress = hasItems && ctx.type === 'DELIVERY' && ctx.address.trim().length < 5;
  const saved = ctx.customer?.addresses ?? [];
  const message = needTable ? (tableOptional ? 'Select a table, or choose “No table” for a counter order.' : 'Select a table to send this order.') : needCustomer ? 'Add the customer for this delivery.' : needAddress ? 'Enter the delivery address.' : null;
  return (
    <VStack gap={2} paddingInline={4} paddingBlock={3}>
      <OrderTypeToggle value={ctx.type} onChange={(type) => setCtx({ type })} />
      {ctx.type === 'DINE_IN' && (
        <HStack gap={2} align="center">
          <StackItem size="fill">
            <TablePicker value={ctx.table} onChange={(table) => setCtx({ table, noTable: false, guests: table ? Math.min(Math.max(ctx.guests, 1), table.capacity) : ctx.guests })} invalid={needTable}
              noTable={tableOptional && ctx.noTable} onNoTable={tableOptional ? () => setCtx({ table: undefined, noTable: true }) : undefined} />
          </StackItem>
          <HStack gap={1} align="center">
            <IconButton label="Fewer guests" size="sm" variant="ghost" icon={<Icon icon={Minus} />} onClick={() => setCtx({ guests: Math.max(1, ctx.guests - 1) })} />
            <Text size="sm" hasTabularNumbers textWrap="nowrap"><Text weight="semibold">{ctx.guests}</Text> guests</Text>
            <IconButton label="More guests" size="sm" variant="ghost" icon={<Icon icon={Plus} />} onClick={() => setCtx({ guests: Math.min(50, ctx.guests + 1) })} />
          </HStack>
        </HStack>
      )}
      <CustomerPicker ctx={ctx} setCtx={setCtx} invalid={needCustomer} />
      {ctx.type === 'DELIVERY' && (
        <VStack gap={1.5}>
          <TextArea label="Delivery address" isLabelHidden value={ctx.address} onChange={(v) => setCtx({ address: v })} placeholder="Delivery address, landmark" rows={2} status={needAddress ? { type: 'error' } : undefined} />
          {saved.length > 1 && (
            <HStack gap={1.5} wrap="wrap">
              {saved.map((a) => { const v = `${a.line}${a.city ? `, ${a.city}` : ''}`; return <Token key={a.label + a.line} label={a.label} size="sm" color={ctx.address === v ? 'orange' : 'default'} onClick={() => setCtx({ address: v })} />; })}
            </HStack>
          )}
        </VStack>
      )}
      {message && (
        <HStack gap={1.5} align="center"><Icon icon={AlertCircle} size="sm" color="error" /><Text size="sm" color="accent">{message}</Text></HStack>
      )}
    </VStack>
  );
}
