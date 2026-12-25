'use client';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Code } from '@astryxdesign/core/Code';
import { Grid } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { Cake, Gift, Megaphone, MessageSquareQuote, Plus, Repeat, Star, Users, Wallet } from 'lucide-react';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import { CampaignDialog, SEGMENTS, type CampaignDraft } from '@/components/crm/campaign-dialog';
import { CustomerProfileSheet } from '@/components/crm/customer-profile';
import { Stars } from '@/components/crm/stars';
import { DataTable, type Column } from '@/components/common/data-table';
import { FormDialog, type FieldDef } from '@/components/common/form';
import { EmptyState, LoadingBlock, PageHeader, Panel, StatCard } from '@/components/common/page';
import { StatusBadge } from '@/components/common/status-badge';
import { clean } from '@/components/hr/utils';
import { useApi, useList } from '@/hooks/use-list';
import { useMutate } from '@/hooks/use-mutate';
import { api } from '@/lib/api';
import { useCan } from '@/lib/auth-store';
import { csvColumns } from '@/lib/csv';
import { ago, dateTime, money, number } from '@/lib/format';
import type { Customer } from '@/lib/types';
import { titleCase } from '@/lib/utils';

interface Analytics { tiers: { _id: string; count: number }[]; total: number; repeatRate: number; avgSpend: number; outstandingPoints: number; rating: number | null; reviews: number; top: { _id: string; name: string; phone: string; totalSpent: number; visits: number; tier: string }[] }

const schema = z.object({
  name: z.string().min(2, 'Enter a name'),
  phone: z.string().regex(/^\d{10,15}$/, '10–15 digits'),
  email: z.union([z.email('Invalid email'), z.literal('')]).optional(),
  birthday: z.string().optional(),
  anniversary: z.string().optional(),
  preferences: z.string().optional(),
  allergies: z.string().optional(),
  tags: z.string().optional(),
  marketingOptIn: z.boolean(),
});
type FormValues = z.infer<typeof schema>;

const fields: FieldDef<FormValues>[] = [
  { name: 'name', label: 'Full name', required: true },
  { name: 'phone', label: 'Mobile', type: 'tel', required: true, placeholder: '9876543210' },
  { name: 'email', label: 'Email', type: 'email' },
  { name: 'tags', label: 'Tags', placeholder: 'corporate, regular', hint: 'Comma separated' },
  { name: 'birthday', label: 'Birthday', type: 'date' },
  { name: 'anniversary', label: 'Anniversary', type: 'date' },
  { name: 'preferences', label: 'Preferences', type: 'textarea', placeholder: 'Window seat, less spicy…' },
  { name: 'allergies', label: 'Allergies', placeholder: 'Peanuts, gluten…', span: 2 },
  { name: 'marketingOptIn', label: 'Marketing messages', type: 'switch', hint: 'Customer agreed to receive offers', span: 2 },
];

const TIER_BAR = { BRONZE: 'neutral', SILVER: 'accent', GOLD: 'warning', PLATINUM: 'success' } as const;

export default function CustomersPage() {
  const [editing, setEditing] = useState<Customer | null | undefined>(undefined);
  const [profileId, setProfileId] = useState<string | null>(null);
  // Opened from quick search (?open=<id>).
  useEffect(() => { const id = new URLSearchParams(window.location.search).get('open'); if (id) setProfileId(id); }, []);
  const [campaign, setCampaign] = useState<CampaignDraft | null>(null);
  const [tab, setTab] = useState('customers');
  const canCreate = useCan('customers', 'create');
  const canApprove = useCan('customers', 'approve');
  const analytics = useApi<Analytics>(['/customers/analytics'], '/customers/analytics');
  const list = useList<Customer>('/customers', {}, { limit: 20, view: 'customers' });
  const a = analytics.data;

  const save = useMutate(async (v: FormValues) => {
    const body = clean({ ...v, tags: v.tags ? v.tags.split(',').map((t) => t.trim()).filter(Boolean) : undefined });
    return editing ? api.patch(`/customers/${editing._id}`, body) : api.post('/customers', body);
  }, { success: editing ? 'Customer updated' : 'Customer added', invalidate: ['/customers'], silent: true });

  const columns: Column<Customer>[] = [
    { key: 'name', header: 'Customer', csv: (c) => `${c.name} (${c.phone})`, cell: (c) => <VStack gap={0.5}><Text weight="medium">{c.name}</Text><Text type="supporting" size="sm">{c.phone}</Text></VStack> },
    { key: 'tier', header: 'Tier', csv: (c) => c.tier, cell: (c) => <StatusBadge status={c.tier} /> },
    { key: 'visits', header: 'Visits', align: 'right', cell: (c) => number(c.visits) },
    { key: 'totalSpent', header: 'Total spent', align: 'right', cell: (c) => money(c.totalSpent, true) },
    { key: 'avg', header: 'Avg bill', align: 'right', csv: (c) => (c.visits ? Math.round(c.totalSpent / c.visits) : 0), cell: (c) => money(c.visits ? c.totalSpent / c.visits : 0, true) },
    { key: 'loyaltyPoints', header: 'Points', align: 'right', cell: (c) => number(c.loyaltyPoints) },
    { key: 'lastVisitAt', header: 'Last visit', cell: (c) => <Text type="supporting">{c.lastVisitAt ? ago(c.lastVisitAt) : 'Never'}</Text> },
  ];

  const tierTotal = a?.tiers.reduce((s, t) => s + t.count, 0) ?? 0;
  const tiers = ['PLATINUM', 'GOLD', 'SILVER', 'BRONZE'].map((k) => ({ k, n: a?.tiers.find((t) => t._id === k)?.count ?? 0 }));

  return (
    <VStack gap={4}>
      <PageHeader
        title="Customers"
        description="Guest profiles, loyalty, feedback and marketing campaigns"
        {...(tab === 'customers' ? {
          view: list.view, searchPlaceholder: 'Search name, phone, email…', columns,
          filters: [{ name: 'segment', label: 'Segment', options: SEGMENTS.filter(([v]) => v !== 'ALL').map(([value, label]) => ({ value, label })) }],
          exportCsv: { path: '/customers', filename: 'customers', columns: csvColumns(columns) },
        } : {})}
        actions={canApprove && <Button label="New campaign" icon={<Icon icon={Megaphone} />} onClick={() => setCampaign({})} />}
        primary={{ label: 'Add customer', onClick: () => setEditing(null), isHidden: !canCreate }}
      />

      <Grid columns={{ minWidth: 160, max: 4 }} gap={3}>
        <StatCard label="Customers" icon={Users} tone="primary" loading={analytics.isLoading} value={number(a?.total)} hint={`${a?.reviews ?? 0} reviews`} />
        <StatCard label="Repeat rate" icon={Repeat} tone="success" loading={analytics.isLoading} value={`${a?.repeatRate ?? 0}%`} hint="2+ visits" />
        <StatCard label="Avg lifetime spend" icon={Wallet} tone="info" loading={analytics.isLoading} value={money(a?.avgSpend, true)} />
        <StatCard label="Guest rating" icon={Star} tone="warning" loading={analytics.isLoading} value={a?.rating ? `${a.rating} / 5` : '—'} hint={<>{number(a?.outstandingPoints)} points outstanding</>} />
      </Grid>
      <Panel title="Membership tiers" description="By lifetime spend">
        {analytics.isLoading ? <LoadingBlock rows={2} /> : (
          <Grid columns={{ minWidth: 180, max: 4 }} gap={4}>
            {tiers.map((t) => (
              <VStack key={t.k} gap={1.5}>
                <HStack justify="between" align="center"><Text type="supporting">{titleCase(t.k)}</Text><Text weight="semibold" hasTabularNumbers>{t.n}</Text></HStack>
                <ProgressBar label={`${titleCase(t.k)} members`} isLabelHidden value={t.n} max={tierTotal || 1} variant={TIER_BAR[t.k as keyof typeof TIER_BAR]} />
              </VStack>
            ))}
          </Grid>
        )}
      </Panel>

      <TabList value={tab} onChange={setTab} hasDivider>
        <Tab value="customers" label="Customers" icon={<Icon icon={Users} size="sm" />} />
        <Tab value="feedback" label="Feedback" icon={<Icon icon={MessageSquareQuote} size="sm" />} />
        <Tab value="campaigns" label="Campaigns" icon={<Icon icon={Megaphone} size="sm" />} />
        <Tab value="birthdays" label="Birthdays" icon={<Icon icon={Cake} size="sm" />} />
      </TabList>

      {tab === 'customers' && (
        <DataTable
          columns={columns} rows={list.items} loading={list.isLoading} error={list.error} onRetry={() => list.refetch()}
          meta={list.meta} onPage={list.setPage} onRowClick={(c) => setProfileId(c._id)} hidden={list.view.hidden}
          empty={<EmptyState icon={Users} title="No customers in this segment" description="Customers are created automatically from POS orders and reservations." />}
        />
      )}
      {tab === 'feedback' && <FeedbackTab />}
      {tab === 'campaigns' && <CampaignsTab onNew={canApprove ? () => setCampaign({}) : undefined} />}
      {tab === 'birthdays' && <BirthdaysTab onOffer={canApprove ? (c) => setCampaign(c) : undefined} />}

      <FormDialog<FormValues>
        open={editing !== undefined} onOpenChange={(o) => !o && setEditing(undefined)}
        title={editing ? 'Edit customer' : 'Add customer'} schema={schema} fields={fields} size="lg"
        defaultValues={{
          name: editing?.name ?? '', phone: editing?.phone ?? '', email: editing?.email ?? '',
          birthday: editing?.birthday?.slice(0, 10) ?? '', anniversary: (editing as Customer & { anniversary?: string })?.anniversary?.slice(0, 10) ?? '',
          preferences: editing?.preferences ?? '', allergies: editing?.allergies ?? '', tags: editing?.tags?.join(', ') ?? '', marketingOptIn: editing?.marketingOptIn ?? true,
        }}
        onSubmit={(v) => save.mutateAsync(v)}
      />
      <CustomerProfileSheet customerId={profileId} onClose={() => setProfileId(null)} onEdit={(c) => { setProfileId(null); setEditing(c); }} />
      <CampaignDialog open={!!campaign} onOpenChange={(o) => !o && setCampaign(null)} initial={campaign ?? undefined} />
    </VStack>
  );
}

interface FeedbackRow { _id: string; customer?: { name: string; phone: string }; rating: number; food?: number; service?: number; ambience?: number; comment?: string; createdAt: string }

function FeedbackTab() {
  const list = useList<FeedbackRow>('/customers/feedback/list');
  return (
    <DataTable
      columns={[
        { key: 'customer', header: 'Guest', cell: (f) => f.customer ? <VStack gap={0.5}><Text weight="medium">{f.customer.name}</Text><Text type="supporting" size="sm">{f.customer.phone}</Text></VStack> : <Text type="supporting">Walk-in</Text> },
        { key: 'rating', header: 'Overall', cell: (f) => <Stars value={f.rating} /> },
        { key: 'breakdown', header: 'Food · Service · Ambience', cell: (f) => <Text type="supporting" hasTabularNumbers>{f.food ?? '—'} · {f.service ?? '—'} · {f.ambience ?? '—'}</Text> },
        { key: 'comment', header: 'Comment', cell: (f) => f.comment ? <Text maxLines={2}>{f.comment}</Text> : <Text type="supporting">—</Text> },
        { key: 'createdAt', header: 'When', cell: (f) => <Text type="supporting" textWrap="nowrap">{ago(f.createdAt)}</Text> },
      ]}
      rows={list.items} loading={list.isLoading} error={list.error} meta={list.meta} onPage={list.setPage}
      empty={<EmptyState icon={MessageSquareQuote} title="No feedback yet" />}
    />
  );
}

interface CampaignRow { _id: string; name: string; channel: string; segment: string; message: string; couponCode?: string; recipients: number; user?: { name: string }; createdAt: string }

function CampaignsTab({ onNew }: { onNew?: () => void }) {
  const q = useApi<CampaignRow[]>(['/customers/campaigns'], '/customers/campaigns/list');
  return (
    <DataTable
      columns={[
        { key: 'name', header: 'Campaign', cell: (c) => <VStack gap={0.5}><Text weight="medium">{c.name}</Text><Text type="supporting" size="sm" maxLines={1}>{c.message}</Text></VStack> },
        { key: 'channel', header: 'Channel', cell: (c) => <StatusBadge status={c.channel} /> },
        { key: 'segment', header: 'Segment', cell: (c) => SEGMENTS.find((s) => s[0] === c.segment)?.[1] ?? c.segment },
        { key: 'couponCode', header: 'Coupon', cell: (c) => c.couponCode ? <Code>{c.couponCode}</Code> : '—' },
        { key: 'recipients', header: 'Recipients', align: 'right', cell: (c) => number(c.recipients) },
        { key: 'createdAt', header: 'Sent', cell: (c) => <Text type="supporting">{dateTime(c.createdAt)}{c.user ? ` · ${c.user.name}` : ''}</Text> },
      ]}
      rows={q.data ?? []} loading={q.isLoading} error={q.error}
      empty={<EmptyState icon={Megaphone} title="No campaigns sent yet" description="Reach regulars, lapsed guests or birthday customers with an SMS or email." action={onNew && <Button label="New campaign" size="sm" variant="primary" icon={<Icon icon={Plus} />} onClick={onNew} />} />}
    />
  );
}

function BirthdaysTab({ onOffer }: { onOffer?: (c: CampaignDraft) => void }) {
  const q = useApi<(Customer & { birthday: string })[]>(['/customers/birthdays'], '/customers/birthdays', { days: 14 });
  const daysUntil = (b: string) => {
    const now = new Date(); const d = new Date(b);
    const next = new Date(now.getFullYear(), d.getMonth(), d.getDate());
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (next < today) next.setFullYear(now.getFullYear() + 1);
    return Math.round((next.getTime() - today.getTime()) / 86400_000);
  };
  const rows = [...(q.data ?? [])].sort((x, y) => daysUntil(x.birthday) - daysUntil(y.birthday));
  const offer = () => onOffer?.({ name: `Birthday offer · ${new Date().toLocaleDateString('en-IN', { month: 'long' })}`, segment: 'BIRTHDAY_MONTH', message: 'Happy birthday {name}! Celebrate with us this week and enjoy a complimentary dessert on your bill. 🎂', channel: 'SMS' });
  return (
    <Panel title="Upcoming birthdays" description="Next 14 days"
      action={onOffer && rows.length > 0 && <Button label="Send birthday offer" size="sm" icon={<Icon icon={Gift} />} onClick={offer} />}>
      {q.isLoading ? <LoadingBlock rows={3} height={48} /> : !rows.length ? <EmptyState icon={Cake} title="No birthdays in the next two weeks" isCompact /> : (
        <Grid columns={{ minWidth: 260, max: 3 }} gap={2}>
          {rows.map((c) => {
            const n = daysUntil(c.birthday);
            const d = new Date(c.birthday);
            return (
              <Card key={c._id} padding={3}>
                <HStack gap={3} align="center">
                  <Card variant="orange" padding={1.5} width={44}>
                    <VStack align="center" gap={0}>
                      <Text size="2xs" weight="medium" color="accent">{d.toLocaleDateString('en-IN', { month: 'short' }).toUpperCase()}</Text>
                      <Text weight="semibold" color="accent" hasTabularNumbers>{d.getDate()}</Text>
                    </VStack>
                  </Card>
                  <StackItem size="fill">
                    <VStack gap={0.5}><Text weight="medium" maxLines={1}>{c.name}</Text><Text type="supporting" size="sm">{c.phone} · {titleCase(c.tier)}</Text></VStack>
                  </StackItem>
                  <Text size="sm" weight="medium" color={n === 0 ? 'accent' : 'secondary'} textWrap="nowrap">{n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : `in ${n} days`}</Text>
                </HStack>
              </Card>
            );
          })}
        </Grid>
      )}
    </Panel>
  );
}
