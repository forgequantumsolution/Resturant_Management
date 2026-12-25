'use client';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Drawer, DrawerHeader } from '@astryxdesign/core/Drawer';
import { Grid } from '@astryxdesign/core/Grid';
import { Layout, LayoutContent } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { useState } from 'react';
import { EmptyState, KeyValue, LoadingBlock, StatCard } from '@/components/common/page';
import { StatusBadge } from '@/components/common/status-badge';
import { useApi } from '@/hooks/use-list';
import { useCan } from '@/lib/auth-store';
import { date, money, number } from '@/lib/format';
import type { Supplier } from '@/lib/types';
import { titleCase } from '@/lib/utils';
import { PaymentDialog } from './payment-dialog';

interface Statement {
  supplier: Omit<Supplier, 'products'> & { products: { ingredient: { _id: string; name: string; unit: string }; price: number; leadTimeDays?: number }[]; bankDetails?: string };
  orders: { _id: string; number: string; status: string; grandTotal: number; invoice?: { number: string; amount: number; dueDate?: string }; paidAmount: number; paymentStatus: string; createdAt: string }[];
  payments: { _id: string; number: string; amount: number; method: string; reference?: string; paidAt: string }[];
  performance: { deliveries: number; acceptanceRate: number | null; onTimeRate: number | null; totalPurchased: number };
}

export function SupplierDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useApi<Statement>(['/suppliers', 'statement', id], `/suppliers/${id}/statement`);
  const canPay = useCan('suppliers', 'approve');
  const [pay, setPay] = useState(false);
  const [tab, setTab] = useState('orders');
  const d = q.data;
  const s = d?.supplier;
  const close = (o: boolean) => !o && onClose();
  return (
    <Drawer isOpen onOpenChange={close} label={s?.name ?? 'Supplier'} width={640}>
      <Layout
        header={<DrawerHeader title={s?.name ?? 'Supplier'} subtitle={s ? `${s.code ?? ''} · ${s.contactPerson ?? ''} · ${s.phone}` : undefined} onOpenChange={close} hasDivider />}
        content={
          <LayoutContent padding={5}>
            {q.isLoading || !d || !s ? <LoadingBlock rows={6} height={48} /> : (
              <VStack gap={5}>
                <Grid columns={{ minWidth: 200, max: 2 }} gap={3}>
                  <StatCard label="Outstanding" value={money(s.outstanding)} tone={s.outstanding > 0 ? 'warning' : 'success'} hint={`${s.paymentTermsDays}-day terms`} />
                  <StatCard label="Total invoiced" value={money(d.performance.totalPurchased, true)} hint={`${d.orders.length} recent orders`} />
                  <StatCard label="QC acceptance" value={d.performance.acceptanceRate === null ? '—' : `${d.performance.acceptanceRate}%`} tone="info" hint={`${d.performance.deliveries} deliveries`} />
                  <StatCard label="On-time delivery" value={d.performance.onTimeRate === null ? '—' : `${d.performance.onTimeRate}%`} tone="info" hint={`Rating ${s.rating}/5`} />
                </Grid>
                {canPay && s.outstanding > 0 && <Button label="Record payment" variant="primary" width="100%" onClick={() => setPay(true)} />}
                <VStack gap={3}>
                  <TabList value={tab} onChange={setTab} hasDivider>
                    <Tab value="orders" label="Orders" /><Tab value="payments" label="Payments" /><Tab value="products" label="Products" /><Tab value="info" label="Details" />
                  </TabList>
                  {tab === 'orders' && (
                    <Card padding={0}>
                      {!d.orders.length ? <EmptyState isCompact title="No purchase orders yet" /> : (
                        <List hasDividers>
                          {d.orders.map((o) => (
                            <ListItem
                              key={o._id} href={`/purchases/${o._id}`} label={o.number}
                              description={`${date(o.createdAt)}${o.invoice?.number ? ` · Inv ${o.invoice.number}` : ''}${o.invoice?.dueDate ? ` · due ${date(o.invoice.dueDate)}` : ''}`}
                              endContent={<HStack gap={3} align="center"><StatusBadge status={o.status} /><StatusBadge status={o.paymentStatus} /><Text hasTabularNumbers weight="medium">{money(o.invoice?.amount ?? o.grandTotal)}</Text></HStack>}
                            />
                          ))}
                        </List>
                      )}
                    </Card>
                  )}
                  {tab === 'payments' && (
                    <Card padding={0}>
                      {!d.payments.length ? <EmptyState isCompact title="No payments yet" /> : (
                        <List hasDividers>
                          {d.payments.map((p) => (
                            <ListItem key={p._id} label={p.number} description={`${date(p.paidAt)} · ${titleCase(p.method)}${p.reference ? ` · ${p.reference}` : ''}`} endContent={<Text hasTabularNumbers weight="medium">{money(p.amount)}</Text>} />
                          ))}
                        </List>
                      )}
                    </Card>
                  )}
                  {tab === 'products' && (
                    <Card padding={0}>
                      {!s.products?.length ? <EmptyState isCompact title="No products mapped" /> : (
                        <List hasDividers density="compact">
                          {s.products.map((p) => (
                            <ListItem key={p.ingredient?._id} label={p.ingredient?.name} endContent={<Text type="supporting" hasTabularNumbers>{money(p.price)}/{p.ingredient?.unit}{p.leadTimeDays ? ` · ${number(p.leadTimeDays)}d lead` : ''}</Text>} />
                          ))}
                        </List>
                      )}
                    </Card>
                  )}
                  {tab === 'info' && (
                    <KeyValue items={[['Contact', s.contactPerson], ['Phone', s.phone], ['Email', s.email], ['GSTIN', s.gstin], ['Payment terms', `${s.paymentTermsDays} days`], ['Status', s.isActive ? 'Active' : 'Inactive'], ['Address', s.address], ['Bank', s.bankDetails]]} />
                  )}
                </VStack>
              </VStack>
            )}
            {pay && s && <PaymentDialog supplier={{ _id: s._id, name: s.name, outstanding: s.outstanding }} onClose={() => setPay(false)} />}
          </LayoutContent>
        }
      />
    </Drawer>
  );
}
