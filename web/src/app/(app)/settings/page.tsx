'use client';
import { Code } from '@astryxdesign/core/Code';
import { VStack } from '@astryxdesign/core/Stack';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { z } from 'zod';
import { BranchSettings } from '@/components/admin/settings-branch';
import { Branches, CrudSection, RestaurantProfile } from '@/components/admin/settings-org';
import { PageHeader } from '@/components/common/page';
import { StatusBadge } from '@/components/common/status-badge';
import { useCan } from '@/lib/auth-store';
import { date, money } from '@/lib/format';
import { titleCase } from '@/lib/utils';

interface TableRow { _id: string; name: string; area: string; capacity: number; shape: string; status: string; isActive: boolean }
interface Dept { _id: string; name: string; description?: string; isActive: boolean }
interface Coupon { _id: string; code: string; description?: string; type: 'PERCENT' | 'FLAT'; value: number; minOrderValue?: number; maxDiscount?: number; validFrom?: string; validTo?: string; usageLimit?: number; usedCount: number; isActive: boolean }

const tableSchema = z.object({ name: z.string().min(1, 'Required'), area: z.string().min(1, 'Required'), capacity: z.coerce.number().int().min(1).max(30), shape: z.string(), isActive: z.boolean() });
const deptSchema = z.object({ name: z.string().min(2, 'Required'), description: z.string().optional(), isActive: z.boolean() });
const couponSchema = z.object({
  code: z.string().min(3).max(20), description: z.string().optional(), type: z.string().min(1), value: z.coerce.number().positive(),
  minOrderValue: z.coerce.number().min(0).optional(), maxDiscount: z.union([z.number(), z.string()]).optional(), validFrom: z.string().optional(), validTo: z.string().optional(), usageLimit: z.union([z.number(), z.string()]).optional(), isActive: z.boolean(),
});
type CouponForm = z.infer<typeof couponSchema>;
const optNum = (s?: string | number) => (s ? Number(s) : undefined);

function SettingsView() {
  const params = useSearchParams();
  const router = useRouter();
  const tab = params.get('tab') ?? 'restaurant';
  const canBranches = useCan('branches', 'view');
  const go = (t: string) => router.replace(`/settings?tab=${t}`);
  return (
    <VStack gap={4}>
      <PageHeader title="Settings" description="Restaurant, branches, tax rules, floor plan and master data" />
      <TabList value={tab} onChange={go} hasDivider>
        <Tab value="restaurant" label="Restaurant" />
        {canBranches && <Tab value="branches" label="Branches" />}
        <Tab value="branch" label="Branch settings" />
        <Tab value="tables" label="Tables" />
        <Tab value="departments" label="Departments" />
        <Tab value="coupons" label="Coupons" />
      </TabList>
      {tab === 'restaurant' && <RestaurantProfile />}
      {canBranches && tab === 'branches' && <Branches />}
      {tab === 'branch' && <BranchSettings />}
      {tab === 'tables' && (
          <CrudSection<TableRow, z.infer<typeof tableSchema>>
            path="/tables" module="tables" title="Tables in this branch" noun="Table" schema={tableSchema}
            fields={[
              { name: 'name', label: 'Table name', required: true, placeholder: 'T1' }, { name: 'area', label: 'Area / section', required: true, placeholder: 'Main Hall' },
              { name: 'capacity', label: 'Seats', type: 'number', required: true },
              { name: 'shape', label: 'Shape', type: 'select', options: [{ value: 'square', label: 'Square' }, { value: 'round', label: 'Round' }, { value: 'rect', label: 'Rectangle' }] },
              { name: 'isActive', label: 'Active', type: 'switch', span: 2 },
            ]}
            newDefaults={{ name: '', area: 'Main Hall', capacity: 4, shape: 'square', isActive: true }}
            toForm={(t) => ({ name: t.name, area: t.area, capacity: t.capacity, shape: t.shape, isActive: t.isActive })}
            columns={[
              { key: 'name', header: 'Table', cell: (t) => <Text weight="medium">{t.name}</Text> },
              { key: 'area', header: 'Area' }, { key: 'capacity', header: 'Seats', align: 'right' },
              { key: 'shape', header: 'Shape', cell: (t) => titleCase(t.shape) },
              { key: 'status', header: 'Status', cell: (t) => <StatusBadge status={t.isActive ? t.status : 'INACTIVE'} /> },
            ]}
          />
      )}
      {tab === 'departments' && (
          <CrudSection<Dept, z.infer<typeof deptSchema>>
            path="/departments" module="departments" title="Departments" noun="Department" schema={deptSchema}
            fields={[{ name: 'name', label: 'Name', required: true, span: 2 }, { name: 'description', label: 'Description', type: 'textarea' }, { name: 'isActive', label: 'Active', type: 'switch', span: 2 }]}
            newDefaults={{ name: '', description: '', isActive: true }}
            toForm={(d) => ({ name: d.name, description: d.description ?? '', isActive: d.isActive })}
            columns={[
              { key: 'name', header: 'Department', cell: (d) => <Text weight="medium">{d.name}</Text> },
              { key: 'description', header: 'Description', cell: (d) => <Text type="supporting">{d.description || '—'}</Text> },
              { key: 'status', header: 'Status', cell: (d) => <StatusBadge status={d.isActive ? 'ACTIVE' : 'INACTIVE'} /> },
            ]}
          />
      )}
      {tab === 'coupons' && (
          <CrudSection<Coupon, CouponForm>
            path="/coupons" module="coupons" title="Coupons & offers" noun="Coupon" schema={couponSchema}
            fields={[
              { name: 'code', label: 'Code', required: true, placeholder: 'WELCOME10' }, { name: 'type', label: 'Type', type: 'select', options: [{ value: 'PERCENT', label: 'Percentage' }, { value: 'FLAT', label: 'Flat amount' }] },
              { name: 'value', label: 'Value', type: 'number', required: true, hint: '% or ₹ depending on type' }, { name: 'maxDiscount', label: 'Max discount (₹)', type: 'number' },
              { name: 'minOrderValue', label: 'Minimum order (₹)', type: 'number' }, { name: 'usageLimit', label: 'Usage limit', type: 'number' },
              { name: 'validFrom', label: 'Valid from', type: 'date' }, { name: 'validTo', label: 'Valid until', type: 'date' },
              { name: 'description', label: 'Description', type: 'textarea' }, { name: 'isActive', label: 'Active', type: 'switch', span: 2 },
            ]}
            newDefaults={{ code: '', type: 'PERCENT', value: 10, minOrderValue: 0, maxDiscount: '', validFrom: '', validTo: '', usageLimit: '', description: '', isActive: true }}
            toForm={(c) => ({ code: c.code, type: c.type, value: c.value, minOrderValue: c.minOrderValue ?? 0, maxDiscount: c.maxDiscount ? String(c.maxDiscount) : '', validFrom: c.validFrom?.slice(0, 10) ?? '', validTo: c.validTo?.slice(0, 10) ?? '', usageLimit: c.usageLimit ? String(c.usageLimit) : '', description: c.description ?? '', isActive: c.isActive })}
            toBody={(f) => ({ ...f, maxDiscount: optNum(f.maxDiscount), usageLimit: optNum(f.usageLimit), validFrom: f.validFrom || undefined, validTo: f.validTo || undefined, description: f.description || undefined })}
            columns={[
              { key: 'code', header: 'Code', cell: (c) => <VStack gap={0.5}><Code>{c.code}</Code>{c.description && <Text type="supporting" size="sm">{c.description}</Text>}</VStack> },
              { key: 'value', header: 'Offer', cell: (c) => (c.type === 'PERCENT' ? `${c.value}% off${c.maxDiscount ? ` (max ${money(c.maxDiscount, true)})` : ''}` : `${money(c.value, true)} off`) },
              { key: 'min', header: 'Min. order', align: 'right', cell: (c) => money(c.minOrderValue, true) },
              { key: 'valid', header: 'Validity', cell: (c) => (c.validFrom || c.validTo ? `${date(c.validFrom)} – ${date(c.validTo)}` : 'Always') },
              { key: 'used', header: 'Used', align: 'right', cell: (c) => `${c.usedCount}${c.usageLimit ? ` / ${c.usageLimit}` : ''}` },
              { key: 'status', header: 'Status', cell: (c) => <StatusBadge status={c.isActive ? 'ACTIVE' : 'INACTIVE'} /> },
            ]}
          />
      )}
    </VStack>
  );
}

export default function SettingsPage() { return <Suspense><SettingsView /></Suspense>; }
