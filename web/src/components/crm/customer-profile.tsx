'use client';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Drawer, DrawerHeader } from '@astryxdesign/core/Drawer';
import { Grid } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutContent } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Token } from '@astryxdesign/core/Token';
import { Cake, Gift, Mail, MapPin, Minus, Pencil, Phone, Plus, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { EmptyState, KeyValue, LoadingBlock } from '@/components/common/page';
import { StatusBadge, StatusPill } from '@/components/common/status-badge';
import { useApi } from '@/hooks/use-list';
import { useMutate } from '@/hooks/use-mutate';
import { api } from '@/lib/api';
import { useCan } from '@/lib/auth-store';
import { ago, date, dateTime, money, number } from '@/lib/format';
import type { Customer } from '@/lib/types';
import { titleCase } from '@/lib/utils';
import { Stars } from './stars';

interface Profile {
  customer: Customer;
  orders: { _id: string; number: string; type: string; status: string; grandTotal: number; createdAt: string; tableName?: string }[];
  loyalty: { _id: string; type: string; points: number; balanceAfter?: number; note?: string; createdAt: string }[];
  feedback: { _id: string; rating: number; food?: number; service?: number; ambience?: number; comment?: string; createdAt: string }[];
  favourites: { _id: string; qty: number }[];
}

function Meta({ icon, children }: { icon: typeof Phone; children: React.ReactNode }) {
  return <HStack gap={1.5} align="center"><Icon icon={icon} size="sm" color="secondary" /><Text type="supporting">{children}</Text></HStack>;
}

export function CustomerProfileSheet({ customerId, onClose, onEdit }: { customerId: string | null; onClose: () => void; onEdit: (c: Customer) => void }) {
  const q = useApi<Profile>(['/customers/profile', customerId], `/customers/${customerId}/profile`, undefined, { enabled: !!customerId });
  const canEdit = useCan('customers', 'edit');
  const canApprove = useCan('customers', 'approve');
  const [tab, setTab] = useState('orders');
  const c = q.data?.customer;
  const close = (o: boolean) => !o && onClose();

  return (
    <Drawer isOpen={!!customerId} onOpenChange={close} label={c?.name ?? 'Customer'} width={560}>
      <Layout
        header={<DrawerHeader title={c?.name ?? 'Customer'} subtitle={c ? `Customer since ${date(c.createdAt)}` : undefined} onOpenChange={close} hasDivider />}
        content={
          <LayoutContent padding={5}>
            {q.isLoading || !c ? <LoadingBlock rows={4} height={64} /> : (
              <VStack gap={5}>
                <HStack gap={3} align="start">
                  <Avatar name={c.name} size="lg" tooltip={false} />
                  <StackItem size="fill">
                    <VStack gap={1}>
                      <HStack gap={2} align="center" wrap="wrap">
                        <StatusPill status={c.tier} />
                        {c.tags?.map((t) => <Badge key={t} label={t} />)}
                        {c.marketingOptIn === false && <Badge label="Opted out" />}
                      </HStack>
                      <Meta icon={Phone}>{c.phone}</Meta>
                      {c.email && <Meta icon={Mail}>{c.email}</Meta>}
                      {c.birthday && <Meta icon={Cake}>{new Date(c.birthday).toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })}</Meta>}
                    </VStack>
                  </StackItem>
                  {canEdit && <Button label="Edit" size="sm" icon={<Icon icon={Pencil} />} onClick={() => onEdit(c)} />}
                </HStack>

                <Grid columns={{ minWidth: 110, max: 4 }} gap={2}>
                  {[['Visits', number(c.visits)], ['Lifetime spend', money(c.totalSpent, true)], ['Avg bill', money(c.visits ? c.totalSpent / c.visits : 0, true)], ['Points', number(c.loyaltyPoints)]].map(([l, v]) => (
                    <Card key={l} padding={3}><VStack gap={0.5}><Text type="supporting" size="sm">{l}</Text><Text weight="semibold" hasTabularNumbers>{v}</Text></VStack></Card>
                  ))}
                </Grid>

                {c.allergies && <Banner status="error" icon={<Icon icon={ShieldAlert} />} title="Allergies" description={c.allergies} />}
                {(!!c.preferences || !!c.addresses?.length) && (
                  <Card variant="muted" padding={3}>
                    <VStack gap={2}>
                      {c.preferences && <Text><Text type="supporting">Preferences:</Text> {c.preferences}</Text>}
                      {c.addresses?.map((a, i) => <Meta key={i} icon={MapPin}>{a.label}: {a.line}{a.city ? `, ${a.city}` : ''} {a.pincode}</Meta>)}
                    </VStack>
                  </Card>
                )}

                <VStack gap={3}>
                  <TabList value={tab} onChange={setTab} hasDivider>
                    <Tab value="orders" label="Orders" /><Tab value="loyalty" label="Loyalty" /><Tab value="feedback" label="Feedback" />
                  </TabList>
                  {tab === 'orders' && (
                    <VStack gap={4}>
                      {!!q.data!.favourites.length && (
                        <VStack gap={2}>
                          <Text type="supporting" size="sm" weight="medium">Favourite dishes</Text>
                          <HStack gap={1.5} wrap="wrap">{q.data!.favourites.map((f) => <Token key={f._id} label={`${f._id} × ${f.qty}`} color="orange" size="sm" />)}</HStack>
                        </VStack>
                      )}
                      {!q.data!.orders.length ? <EmptyState title="No orders yet" isCompact /> : (
                        <Card padding={0}>
                          <List hasDividers>
                            {q.data!.orders.map((o) => (
                              <ListItem key={o._id} label={`${o.number} · ${titleCase(o.type)}${o.tableName ? ` · ${o.tableName}` : ''}`} description={dateTime(o.createdAt)}
                                endContent={<HStack gap={3} align="center"><StatusBadge status={o.status} /><Text weight="medium" hasTabularNumbers>{money(o.grandTotal, true)}</Text></HStack>} />
                            ))}
                          </List>
                        </Card>
                      )}
                    </VStack>
                  )}
                  {tab === 'loyalty' && (
                    <VStack gap={3}>
                      {canApprove && <AdjustPoints customerId={c._id} onDone={() => q.refetch()} />}
                      {!q.data!.loyalty.length ? <EmptyState icon={Gift} title="No loyalty activity" isCompact /> : (
                        <Card padding={0}>
                          <List hasDividers>
                            {q.data!.loyalty.map((l) => (
                              <ListItem key={l._id}
                                startContent={<Badge variant={l.points >= 0 ? 'success' : 'warning'} label={titleCase(l.type)} />}
                                label={l.note ?? (l.type === 'EARN' ? 'Earned on bill' : l.type === 'REDEEM' ? 'Redeemed on bill' : '—')}
                                description={ago(l.createdAt)}
                                endContent={<HStack gap={3} align="center"><Text weight="semibold" color={l.points >= 0 ? 'primary' : 'accent'} hasTabularNumbers>{l.points > 0 ? '+' : ''}{l.points}</Text><Text type="supporting" size="sm" hasTabularNumbers>{l.balanceAfter ?? ''}</Text></HStack>} />
                            ))}
                          </List>
                        </Card>
                      )}
                    </VStack>
                  )}
                  {tab === 'feedback' && (!q.data!.feedback.length ? <EmptyState title="No feedback yet" isCompact /> : (
                    <VStack gap={2}>
                      {q.data!.feedback.map((f) => (
                        <Card key={f._id} padding={3}>
                          <VStack gap={2}>
                            <HStack justify="between" align="center"><Stars value={f.rating} /><Text type="supporting" size="sm">{ago(f.createdAt)}</Text></HStack>
                            {f.comment && <Text>{f.comment}</Text>}
                            <KeyValue cols={3} items={[['Food', f.food ?? '—'], ['Service', f.service ?? '—'], ['Ambience', f.ambience ?? '—']]} />
                          </VStack>
                        </Card>
                      ))}
                    </VStack>
                  ))}
                </VStack>
              </VStack>
            )}
          </LayoutContent>
        }
      />
    </Drawer>
  );
}

function AdjustPoints({ customerId, onDone }: { customerId: string; onDone: () => void }) {
  const [points, setPoints] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const m = useMutate((v: { points: number; note: string }) => api.post(`/customers/${customerId}/loyalty`, v), {
    success: 'Points updated', invalidate: ['/customers'], onSuccess: () => { setPoints(null); setNote(''); onDone(); },
  });
  const n = Number(points);
  const ok = points != null && Number.isInteger(n) && n !== 0 && note.trim().length >= 3;
  return (
    <Card variant="muted" padding={3}>
      <HStack gap={2} align="end" wrap="wrap">
        <NumberInput label="Points" size="sm" width={128} isIntegerOnly value={points} onChange={(v) => setPoints(Number.isFinite(v) ? v : null)} placeholder="50 or -20" />
        <StackItem size="fill"><TextInput label="Reason" size="sm" width="100%" value={note} onChange={setNote} placeholder="Goodwill for delayed order" /></StackItem>
        <Button label="Adjust" size="sm" variant="primary" icon={<Icon icon={n < 0 ? Minus : Plus} />} isDisabled={!ok} isLoading={m.isPending} onClick={() => m.mutate({ points: n, note })} />
      </HStack>
    </Card>
  );
}
