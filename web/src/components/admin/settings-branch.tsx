'use client';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Grid, GridSpan } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Field, Panel } from '@/components/common/page';
import { useApi } from '@/hooks/use-list';
import { useMutate } from '@/hooks/use-mutate';
import { api, type ApiResult } from '@/lib/api';
import { useAuth, useBranch, useCan, type Profile } from '@/lib/auth-store';

interface Settings {
  currency: string; currencySymbol: string; taxInclusive: boolean; taxes: { name: string; rate: number }[];
  serviceChargePercent: number; serviceChargeOnTypes: string[]; deliveryCharge: number; packagingCharge: number;
  deductStockAt: 'PREPARING' | 'COMPLETED'; reverseStockOnCancel: boolean; blockOrderOnShortage: boolean; allowNegativeStock: boolean; requireTableForDineIn?: boolean;
  loyaltyEarnPer100: number; loyaltyPointValue: number; kdsDelayMinutes: number; invoiceFooter: string; lateGraceMinutes: number;
}

function Toggle({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return <Switch label={label} description={hint} value={checked} onChange={onChange} isDisabled={disabled} labelSpacing="spread" labelPosition="start" width="100%" />;
}

export function BranchSettings() {
  const branch = useBranch();
  const branches = useApi<{ _id: string; settings: Settings }[]>(['/branches'], '/branches');
  const canEdit = useCan('settings', 'edit');
  const [s, setS] = useState<Settings | null>(null);
  const source = branches.data?.find((b) => b._id === branch?._id)?.settings;
  useEffect(() => { if (source) setS(JSON.parse(JSON.stringify(source))); }, [JSON.stringify(source)]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useMutate(async () => {
    const { _id, ...body } = s as Settings & { _id?: string }; void _id;
    const r = await api.patch(`/branches/${branch!._id}/settings`, { ...body, taxes: body.taxes.map((t) => ({ name: t.name, rate: Number(t.rate) })) });
    // Refresh the profile so POS/KDS pick up the new tax & charge settings.
    const me = (await api.get<Profile>('/auth/me')) as ApiResult<Profile>;
    useAuth.getState().setProfile(me.data);
    return r;
  }, { success: 'Branch settings saved', invalidate: ['/branches'] });

  if (!s) return <Card><Skeleton height={384} /></Card>;
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS({ ...s, [k]: v });
  const totalTax = s.taxes.reduce((a, t) => a + Number(t.rate || 0), 0);
  const dis = !canEdit;
  const num = (k: 'serviceChargePercent' | 'deliveryCharge' | 'packagingCharge' | 'loyaltyEarnPer100' | 'loyaltyPointValue' | 'kdsDelayMinutes' | 'lateGraceMinutes', label: string, extra?: { step?: number; description?: string; units?: string }) => (
    <NumberInput label={label} value={s[k]} isDisabled={dis} onChange={(v) => set(k, v)} min={0} step={extra?.step ?? 1} description={extra?.description} units={extra?.units} width="100%" />
  );

  return (
    <VStack gap={4}>
      <Text type="supporting">Settings below apply to <Text weight="semibold" color="primary">{branch?.name}</Text>. Switch branch from the top bar to configure another.</Text>
      <Grid columns={{ minWidth: 420, max: 2 }} gap={4}>
        <Panel title="Taxes (GST)" description={`Default rate applied to menu items without their own rate: ${totalTax}%`}>
          {s.taxes.map((t, i) => (
            <HStack key={i} gap={2} align="end">
              <StackItem size="fill">
                <TextInput label={`Tax ${i + 1} name`} isLabelHidden value={t.name} isDisabled={dis} placeholder="Tax name" width="100%" onChange={(v) => set('taxes', s.taxes.map((x, j) => (j === i ? { ...x, name: v } : x)))} />
              </StackItem>
              <NumberInput label={`Tax ${i + 1} rate`} isLabelHidden value={Number(t.rate)} step={0.01} min={0} units="%" isDisabled={dis} width={128} onChange={(v) => set('taxes', s.taxes.map((x, j) => (j === i ? { ...x, rate: v } : x)))} />
              {!dis && <IconButton label="Remove tax" variant="ghost" icon={<Icon icon={Trash2} />} onClick={() => set('taxes', s.taxes.filter((_, j) => j !== i))} />}
            </HStack>
          ))}
          {!dis && <HStack><Button label="Add tax component" size="sm" icon={<Icon icon={Plus} />} onClick={() => set('taxes', [...s.taxes, { name: '', rate: 0 }])} /></HStack>}
          <Toggle label="Prices include tax" hint="Menu prices are tax-inclusive; tax is back-calculated on the bill." checked={s.taxInclusive} onChange={(v) => set('taxInclusive', v)} disabled={dis} />
        </Panel>
        <Panel title="Charges" description="Service, delivery and packaging">
          <Grid columns={{ minWidth: 180, max: 2 }} gap={4}>
            {num('serviceChargePercent', 'Service charge', { step: 0.5, units: '%' })}
            <Field label="Applies to">
              <HStack gap={3} wrap="wrap">
                {['DINE_IN', 'TAKEAWAY', 'DELIVERY'].map((t) => (
                  <CheckboxInput key={t} label={t === 'DINE_IN' ? 'Dine-in' : t[0] + t.slice(1).toLowerCase()} isDisabled={dis} value={s.serviceChargeOnTypes.includes(t)}
                    onChange={(c) => set('serviceChargeOnTypes', c ? [...s.serviceChargeOnTypes, t] : s.serviceChargeOnTypes.filter((x) => x !== t))} />
                ))}
              </HStack>
            </Field>
            {num('deliveryCharge', 'Delivery charge (₹)')}
            {num('packagingCharge', 'Packaging charge (₹)', { description: 'Takeaway & delivery' })}
            <TextInput label="Currency" value={s.currency} isDisabled={dis} onChange={(v) => set('currency', v)} width="100%" />
            <TextInput label="Currency symbol" value={s.currencySymbol} isDisabled={dis} onChange={(v) => set('currencySymbol', v)} width="100%" />
          </Grid>
        </Panel>
        <Panel title="Inventory rules" description="How orders consume and restore stock">
          <Selector label="Deduct recipe ingredients when" value={s.deductStockAt} isDisabled={dis} width="100%" onChange={(v) => v && set('deductStockAt', v as Settings['deductStockAt'])}
            options={[{ value: 'COMPLETED', label: 'Order is completed (paid & served)' }, { value: 'PREPARING', label: 'Kitchen starts preparing' }]} />
          <Toggle label="Reverse stock on cancellation" hint="Cancelled items that were already deducted return to stock." checked={s.reverseStockOnCancel} onChange={(v) => set('reverseStockOnCancel', v)} disabled={dis} />
          <Toggle label="Block orders on stock shortage" hint="Reject orders when recipe ingredients are insufficient." checked={s.blockOrderOnShortage} onChange={(v) => set('blockOrderOnShortage', v)} disabled={dis} />
          <Toggle label="Allow negative stock" hint="Let deductions go below zero (flagged as out of stock)." checked={s.allowNegativeStock} onChange={(v) => set('allowNegativeStock', v)} disabled={dis} />
        </Panel>
        <Panel title="Loyalty, kitchen & staff">
          <Grid columns={{ minWidth: 180, max: 2 }} gap={4}>
            {num('loyaltyEarnPer100', 'Points earned per ₹100')}
            {num('loyaltyPointValue', 'Value of 1 point (₹)', { step: 0.01 })}
            {num('kdsDelayMinutes', 'KDS delay alert (minutes)')}
            {num('lateGraceMinutes', 'Late arrival grace (minutes)')}
            <GridSpan columns="full"><Toggle label="Require a table for dine-in" hint="When off, the POS can place dine-in orders at the counter without a table." checked={!!s.requireTableForDineIn} onChange={(v) => set('requireTableForDineIn', v)} disabled={dis} /></GridSpan>
            <GridSpan columns="full"><TextArea label="Invoice footer" value={s.invoiceFooter} isDisabled={dis} onChange={(v) => set('invoiceFooter', v)} width="100%" /></GridSpan>
          </Grid>
        </Panel>
      </Grid>
      {canEdit && (
        <HStack gap={2} justify="end">
          <Button label="Discard" variant="ghost" onClick={() => source && setS(JSON.parse(JSON.stringify(source)))} />
          <Button label="Save settings" variant="primary" isLoading={save.isPending} onClick={() => save.mutate(undefined)} isDisabled={s.taxes.some((t) => !t.name)} />
        </HStack>
      )}
    </VStack>
  );
}
