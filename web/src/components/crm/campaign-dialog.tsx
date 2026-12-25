'use client';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Grid, GridSpan } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
import { Selector } from '@astryxdesign/core/Selector';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Megaphone } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useMutate } from '@/hooks/use-mutate';
import { api } from '@/lib/api';

export const SEGMENTS = [
  ['ALL', 'All customers'], ['NEW', 'New (last 30 days)'], ['REGULAR', 'Regulars (3+ visits)'], ['VIP', 'VIP (Gold & Platinum)'], ['LAPSED', 'Lapsed (90+ days)'], ['BIRTHDAY_MONTH', 'Birthday this month'],
] as const;

export interface CampaignDraft { name?: string; channel?: 'SMS' | 'EMAIL'; segment?: string; message?: string; couponCode?: string }

const LIMIT = 480;

export function CampaignDialog({ open, onOpenChange, initial }: { open: boolean; onOpenChange: (o: boolean) => void; initial?: CampaignDraft }) {
  const [v, setV] = useState<Required<CampaignDraft>>({ name: '', channel: 'SMS', segment: 'ALL', message: '', couponCode: '' });
  useEffect(() => {
    if (open) setV({ name: initial?.name ?? '', channel: initial?.channel ?? 'SMS', segment: initial?.segment ?? 'ALL', message: initial?.message ?? 'Hi {name}, ', couponCode: initial?.couponCode ?? '' });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const send = useMutate((body: CampaignDraft) => api.post<{ recipients: number }>('/customers/campaigns', body), {
    success: (r) => `Campaign sent to ${r.data.recipients} customers`,
    invalidate: ['/customers/campaigns'], onSuccess: () => onOpenChange(false),
  });
  const set = <K extends keyof CampaignDraft>(k: K) => (val: string) => setV((s) => ({ ...s, [k]: val }));
  const preview = v.message.replace('{name}', 'Ananya');
  const valid = v.name.trim().length >= 3 && v.message.trim().length >= 10 && v.message.length <= LIMIT;
  const smsParts = Math.max(1, Math.ceil(v.message.length / 160));

  return (
    <Dialog isOpen={open} onOpenChange={onOpenChange} width={720} purpose="form" maxHeight="90dvh">
      <VStack gap={4}>
        <DialogHeader title="New campaign" subtitle="Send a promotional message to a customer segment. Only opted-in customers receive it." onOpenChange={onOpenChange} />
        <Grid columns={{ minWidth: 240, max: 2 }} gap={4}>
          <GridSpan columns="full"><TextInput label="Campaign name" isRequired value={v.name} onChange={set('name')} placeholder="Weekend biryani offer" width="100%" /></GridSpan>
          <Selector label="Channel" options={[{ value: 'SMS', label: 'SMS' }, { value: 'EMAIL', label: 'Email' }]} value={v.channel} onChange={(c) => c && setV((s) => ({ ...s, channel: c as 'SMS' | 'EMAIL' }))} width="100%" />
          <Selector label="Segment" options={SEGMENTS.map(([value, label]) => ({ value, label }))} value={v.segment} onChange={(c) => c && set('segment')(c)} width="100%" />
          <GridSpan columns="full">
            <VStack gap={1}>
              <TextArea
                label="Message" isRequired rows={4} value={v.message} onChange={set('message')} width="100%"
                description="Use {name} to insert the customer's name."
                status={v.message.length > LIMIT ? { type: 'error', message: `Keep it under ${LIMIT} characters` } : undefined}
              />
              <HStack justify="between">
                <Text type="supporting" size="sm">{v.channel === 'SMS' ? `${smsParts} SMS part${smsParts > 1 ? 's' : ''}` : 'Email body'}</Text>
                <Text type="supporting" size="sm" hasTabularNumbers>{v.message.length}/{LIMIT}</Text>
              </HStack>
            </VStack>
          </GridSpan>
          <TextInput label="Coupon code (optional)" description="Mention it in the message, e.g. WEEKEND15" value={v.couponCode} onChange={(c) => setV((s) => ({ ...s, couponCode: c.toUpperCase() }))} width="100%" />
          <Card variant="muted" padding={3}>
            <VStack gap={1}>
              <Text type="supporting" size="sm" weight="medium">Preview</Text>
              <Text wordBreak="break-word">{preview || '—'}</Text>
            </VStack>
          </Card>
        </Grid>
        <HStack gap={2} justify="end">
          <Button label="Cancel" variant="ghost" onClick={() => onOpenChange(false)} />
          <Button label="Send campaign" variant="primary" icon={<Icon icon={Megaphone} />} isDisabled={!valid} isLoading={send.isPending} onClick={() => send.mutate({ ...v, couponCode: v.couponCode || undefined })} />
        </HStack>
      </VStack>
    </Dialog>
  );
}
