'use client';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Drawer, DrawerHeader } from '@astryxdesign/core/Drawer';
import { Grid, GridSpan } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Switch } from '@astryxdesign/core/Switch';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { TimeInput } from '@astryxdesign/core/TimeInput';
import { ToggleButton, ToggleButtonGroup } from '@astryxdesign/core/ToggleButton';
import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { EmptyState, LoadingBlock } from '@/components/common/page';
import { compatibleUnits, UNITS, useIngredients } from '@/components/inventory/shared';
import { useDebounced } from '@/hooks/use-list';
import { useMutate } from '@/hooks/use-mutate';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth-store';
import { money } from '@/lib/format';
import type { Costing, MenuItem } from '@/lib/types';

interface Category { _id: string; name: string }
type Line = { ingredient: string; quantity: number | ''; unit: string };
interface FormState {
  category: string; name: string; code: string; description: string; imageUrl: string; foodType: 'VEG' | 'NON_VEG' | 'EGG';
  price: number | ''; taxRate: number | ''; prepTimeMinutes: number | ''; isActive: boolean; tags: string;
  variants: { name: string; price: number | ''; recipeMultiplier: number | '' }[];
  addons: { name: string; price: number | ''; ingredient: string; quantity: number | ''; unit: string }[];
  recipe: Line[];
  isCombo: boolean; comboItems: { item: string; quantity: number | '' }[];
  branchOverrides: { branch: string; price: number | ''; isAvailable: boolean }[];
  schedule: { days: number[]; from: string; to: string };
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const idOf = (v: unknown) => (typeof v === 'object' && v ? String((v as { _id: string })._id) : String(v ?? ''));
const num = (v: number | '') => (v === '' ? undefined : Number(v));
/** NumberInput value ⇄ our `number | ''` form state. */
const nv = (v: number | '') => (v === '' ? null : v);
const fromN = (n: number | null | undefined): number | '' => (n == null || !Number.isFinite(n) ? '' : n);
const opts = (xs: readonly string[]) => xs.map((u) => ({ value: u, label: u }));

function blankForm(categories: Category[]): FormState {
  return {
    category: categories[0]?._id ?? '', name: '', code: '', description: '', imageUrl: '', foodType: 'VEG', price: '', taxRate: '', prepTimeMinutes: 15, isActive: true, tags: '',
    variants: [], addons: [], recipe: [], isCombo: false, comboItems: [], branchOverrides: [], schedule: { days: [0, 1, 2, 3, 4, 5, 6], from: '', to: '' },
  };
}

function fromItem(i: MenuItem & { schedule?: { days?: number[]; from?: string; to?: string } }): FormState {
  return {
    category: idOf(i.category), name: i.name, code: i.code ?? '', description: i.description ?? '', imageUrl: i.imageUrl ?? '', foodType: i.foodType,
    price: i.price, taxRate: i.taxRate ?? '', prepTimeMinutes: i.prepTimeMinutes ?? 15, isActive: i.isActive, tags: (i.tags ?? []).join(', '),
    variants: i.variants.map((v) => ({ name: v.name, price: v.price, recipeMultiplier: v.recipeMultiplier ?? 1 })),
    addons: i.addons.map((a) => ({ name: a.name, price: a.price, ingredient: idOf(a.ingredient), quantity: a.quantity ?? '', unit: a.unit ?? '' })),
    recipe: i.recipe.map((r) => ({ ingredient: idOf(r.ingredient), quantity: r.quantity, unit: r.unit })),
    isCombo: i.isCombo, comboItems: i.comboItems.map((c) => ({ item: idOf(c.item), quantity: c.quantity })),
    branchOverrides: i.branchOverrides.map((b) => ({ branch: idOf(b.branch), price: b.price ?? '', isAvailable: b.isAvailable })),
    schedule: { days: i.schedule?.days ?? [0, 1, 2, 3, 4, 5, 6], from: i.schedule?.from ?? '', to: i.schedule?.to ?? '' },
  };
}

function toPayload(f: FormState) {
  return {
    category: f.category, name: f.name.trim(), code: f.code || undefined, description: f.description || undefined, imageUrl: f.imageUrl || undefined,
    foodType: f.foodType, price: Number(f.price || 0), taxRate: f.taxRate === '' ? null : Number(f.taxRate), prepTimeMinutes: num(f.prepTimeMinutes), isActive: f.isActive,
    tags: f.tags.split(',').map((t) => t.trim()).filter(Boolean),
    variants: f.variants.filter((v) => v.name).map((v) => ({ name: v.name, price: Number(v.price || 0), recipeMultiplier: Number(v.recipeMultiplier || 1) })),
    addons: f.addons.filter((a) => a.name).map((a) => ({ name: a.name, price: Number(a.price || 0), ...(a.ingredient && a.quantity && a.unit ? { ingredient: a.ingredient, quantity: Number(a.quantity), unit: a.unit } : {}) })),
    recipe: f.isCombo ? [] : f.recipe.filter((r) => r.ingredient && Number(r.quantity) > 0).map((r) => ({ ingredient: r.ingredient, quantity: Number(r.quantity), unit: r.unit })),
    isCombo: f.isCombo,
    comboItems: f.isCombo ? f.comboItems.filter((c) => c.item && Number(c.quantity) > 0).map((c) => ({ item: c.item, quantity: Number(c.quantity) })) : [],
    branchOverrides: f.branchOverrides.map((b) => ({ branch: b.branch, price: b.price === '' ? null : Number(b.price), isAvailable: b.isAvailable })),
    schedule: { days: f.schedule.days, from: f.schedule.from || undefined, to: f.schedule.to || undefined },
  };
}

export function ItemEditor({ open, onOpenChange, itemId, categories }: { open: boolean; onOpenChange: (o: boolean) => void; itemId?: string; categories: Category[] }) {
  const branches = useAuth((s) => s.profile?.branches ?? []);
  const ingredients = useIngredients();
  const menuItems = useQuery({ queryKey: ['/menu/items', 'combo-src'], queryFn: async () => (await api.get<MenuItem[]>('/menu/items', { limit: 200 })).data, enabled: open });
  const [form, setForm] = useState<FormState>(() => blankForm(categories));
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState('basics');

  useEffect(() => {
    if (!open) return;
    setTab('basics');
    if (!itemId) { setForm(blankForm(categories)); return; }
    setLoading(true);
    api.get<MenuItem>(`/menu/items/${itemId}`).then((r) => setForm(fromItem(r.data as never))).catch((e) => toast.error(errorMessage(e))).finally(() => setLoading(false));
  }, [open, itemId]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm((f) => ({ ...f, [k]: v }));
  const ingMap = useMemo(() => new Map((ingredients.data ?? []).map((i) => [i._id, i])), [ingredients.data]);
  const ingOptions = (ingredients.data ?? []).map((g) => ({ value: g._id, label: `${g.name} (${g.unit})` }));

  // Live costing: debounced preview of recipe/combo against branch weighted-average costs.
  const previewInput = useDebounced(JSON.stringify({ price: Number(form.price || 0), isCombo: form.isCombo, recipe: toPayload(form).recipe, comboItems: toPayload(form).comboItems }), 400);
  const costing = useQuery({
    queryKey: ['costing-preview', previewInput],
    queryFn: async () => (await api.post<Costing>('/menu/items/costing-preview', JSON.parse(previewInput))).data,
    enabled: open,
  });

  const save = useMutate(
    () => (itemId ? api.patch(`/menu/items/${itemId}`, toPayload(form)) : api.post('/menu/items', toPayload(form))),
    { success: itemId ? 'Menu item updated' : 'Menu item created', invalidate: ['/menu'], onSuccess: () => onOpenChange(false) },
  );
  const valid = form.name.trim().length >= 2 && form.category && form.price !== '';

  const basics = (
    <Grid columns={{ minWidth: 220, max: 2 }} gap={4}>
      <GridSpan columns="full"><TextInput label="Name" isRequired width="100%" value={form.name} onChange={(v) => set('name', v)} placeholder="e.g. Chicken Dum Biryani" /></GridSpan>
      <Selector label="Category" isRequired width="100%" options={categories.map((c) => ({ value: c._id, label: c.name }))} value={form.category || undefined} onChange={(v) => v && set('category', v)} />
      <Selector label="Food type" width="100%" options={[{ value: 'VEG', label: 'Veg' }, { value: 'NON_VEG', label: 'Non-veg' }, { value: 'EGG', label: 'Egg' }]} value={form.foodType} onChange={(v) => v && set('foodType', v as FormState['foodType'])} />
      <NumberInput label="Selling price" units="₹" isRequired width="100%" min={0} value={nv(form.price)} onChange={(n) => set('price', fromN(n))} />
      <NumberInput label="Tax rate override" units="%" description="Leave blank to use branch GST" width="100%" min={0} hasClear value={nv(form.taxRate)} onChange={(n) => set('taxRate', fromN(n))} />
      <TextInput label="Code" width="100%" value={form.code} onChange={(v) => set('code', v)} />
      <NumberInput label="Prep time" units="min" width="100%" min={1} hasClear value={nv(form.prepTimeMinutes)} onChange={(n) => set('prepTimeMinutes', fromN(n))} />
      <GridSpan columns="full"><TextArea label="Description" width="100%" value={form.description} onChange={(v) => set('description', v)} /></GridSpan>
      <TextInput label="Image URL" width="100%" value={form.imageUrl} onChange={(v) => set('imageUrl', v)} placeholder="/uploads/… or https://" />
      <TextInput label="Tags" description="Comma separated" width="100%" value={form.tags} onChange={(v) => set('tags', v)} placeholder="bestseller, spicy" />
      <Card variant="muted" padding={3}><Switch label="Active on menu" labelPosition="start" labelSpacing="spread" width="100%" value={form.isActive} onChange={(v) => set('isActive', v)} /></Card>
      <Card variant="muted" padding={3}><Switch label="Combo meal" description="Built from other menu items" labelPosition="start" labelSpacing="spread" width="100%" value={form.isCombo} onChange={(v) => set('isCombo', v)} /></Card>
    </Grid>
  );

  const recipe = form.isCombo ? (
    <VStack gap={3}>
      <Text type="supporting">Stock is deducted using each component item&apos;s recipe.</Text>
      {form.comboItems.map((c, i) => (
        <HStack key={i} gap={2} align="center">
          <StackItem size="fill">
            <Selector
              label="Combo item" isLabelHidden width="100%" hasSearch placeholder="Select item…"
              options={(menuItems.data ?? []).filter((m) => !m.isCombo && m._id !== itemId).map((m) => ({ value: m._id, label: `${m.name} · ${money(m.price)}` }))}
              value={c.item || undefined} onChange={(v) => set('comboItems', form.comboItems.map((x, j) => (j === i ? { ...x, item: v ?? '' } : x)))}
            />
          </StackItem>
          <NumberInput label="Quantity" isLabelHidden width={96} min={1} value={nv(c.quantity)} onChange={(n) => set('comboItems', form.comboItems.map((x, j) => (j === i ? { ...x, quantity: fromN(n) } : x)))} />
          <IconButton label="Remove item" variant="ghost" icon={<Icon icon={Trash2} />} onClick={() => set('comboItems', form.comboItems.filter((_, j) => j !== i))} />
        </HStack>
      ))}
      <HStack><Button label="Add item" size="sm" icon={<Icon icon={Plus} />} onClick={() => set('comboItems', [...form.comboItems, { item: '', quantity: 1 }])} /></HStack>
    </VStack>
  ) : (
    <VStack gap={3}>
      {form.recipe.length > 0 && (
        <HStack gap={2} align="center">
          <StackItem size="fill"><Text type="supporting" size="sm" weight="medium">Ingredient</Text></StackItem>
          <VStack width={104}><Text type="supporting" size="sm" weight="medium">Qty</Text></VStack>
          <VStack width={96}><Text type="supporting" size="sm" weight="medium">Unit</Text></VStack>
          <VStack width={88} align="end"><Text type="supporting" size="sm" weight="medium">Cost</Text></VStack>
          <VStack width={36} />
        </HStack>
      )}
      {form.recipe.map((r, i) => {
        const ing = ingMap.get(r.ingredient);
        const line = costing.data?.lines.find((l) => l.name === ing?.name);
        const units = ing ? compatibleUnits(ing.unit) : UNITS;
        return (
          <HStack key={i} gap={2} align="center">
            <StackItem size="fill">
              <Selector
                label="Ingredient" isLabelHidden width="100%" hasSearch placeholder="Select ingredient…" options={ingOptions} value={r.ingredient || undefined}
                onChange={(v) => { const g = ingMap.get(v ?? ''); set('recipe', form.recipe.map((x, j) => (j === i ? { ...x, ingredient: v ?? '', unit: g ? (g.unit === 'kg' ? 'g' : g.unit === 'l' ? 'ml' : g.unit) : x.unit } : x))); }}
              />
            </StackItem>
            <NumberInput label="Quantity" isLabelHidden width={104} min={0} step={null} value={nv(r.quantity)} onChange={(n) => set('recipe', form.recipe.map((x, j) => (j === i ? { ...x, quantity: fromN(n) } : x)))} />
            <Selector label="Unit" isLabelHidden width={96} options={opts(units)} value={r.unit || undefined} onChange={(v) => set('recipe', form.recipe.map((x, j) => (j === i ? { ...x, unit: v ?? '' } : x)))} />
            <VStack width={88} align="end"><Text hasTabularNumbers>{line ? money(line.cost) : '—'}</Text></VStack>
            <IconButton label="Remove ingredient" variant="ghost" icon={<Icon icon={Trash2} />} onClick={() => set('recipe', form.recipe.filter((_, j) => j !== i))} />
          </HStack>
        );
      })}
      {!form.recipe.length && (
        <Card variant="muted"><EmptyState isCompact title="No recipe yet" description="Map ingredients so stock is deducted automatically when this item is sold." /></Card>
      )}
      <HStack><Button label="Add ingredient" size="sm" icon={<Icon icon={Plus} />} onClick={() => set('recipe', [...form.recipe, { ingredient: '', quantity: '', unit: 'g' }])} /></HStack>
    </VStack>
  );

  const options = (
    <VStack gap={6}>
      <VStack gap={2}>
        <HStack justify="between" align="center">
          <Heading level={4}>Variants / sizes</Heading>
          <Button label="Add variant" size="sm" icon={<Icon icon={Plus} />} onClick={() => set('variants', [...form.variants, { name: '', price: '', recipeMultiplier: 1 }])} />
        </HStack>
        {form.variants.map((v, i) => (
          <HStack key={i} gap={2} align="end">
            <StackItem size="fill"><TextInput label="Variant name" isLabelHidden={i > 0} width="100%" value={v.name} placeholder="Regular" onChange={(t) => set('variants', form.variants.map((x, j) => (j === i ? { ...x, name: t } : x)))} /></StackItem>
            <NumberInput label="Price" units="₹" isLabelHidden={i > 0} width={120} value={nv(v.price)} onChange={(n) => set('variants', form.variants.map((x, j) => (j === i ? { ...x, price: fromN(n) } : x)))} />
            <NumberInput label="Recipe ×" isLabelHidden={i > 0} width={112} step={0.1} value={nv(v.recipeMultiplier)} onChange={(n) => set('variants', form.variants.map((x, j) => (j === i ? { ...x, recipeMultiplier: fromN(n) } : x)))} />
            <IconButton label="Remove variant" variant="ghost" icon={<Icon icon={Trash2} />} onClick={() => set('variants', form.variants.filter((_, j) => j !== i))} />
          </HStack>
        ))}
        {!form.variants.length && <Text type="supporting" size="sm">No variants. The base price applies.</Text>}
      </VStack>
      <VStack gap={2}>
        <HStack justify="between" align="center">
          <Heading level={4}>Add-ons</Heading>
          <Button label="Add add-on" size="sm" icon={<Icon icon={Plus} />} onClick={() => set('addons', [...form.addons, { name: '', price: '', ingredient: '', quantity: '', unit: '' }])} />
        </HStack>
        {form.addons.map((a, i) => {
          const g = ingMap.get(a.ingredient);
          return (
            <Card key={i} variant="muted" padding={3}>
              <HStack gap={2} align="end" wrap="wrap">
                <StackItem size="fill"><TextInput label="Add-on" width="100%" value={a.name} placeholder="Extra raita" onChange={(t) => set('addons', form.addons.map((x, j) => (j === i ? { ...x, name: t } : x)))} /></StackItem>
                <NumberInput label="Price" units="₹" width={104} value={nv(a.price)} onChange={(n) => set('addons', form.addons.map((x, j) => (j === i ? { ...x, price: fromN(n) } : x)))} />
                <Selector
                  label="Consumes" width={200} hasSearch options={[{ value: 'none', label: 'No stock consumption' }, ...(ingredients.data ?? []).map((x) => ({ value: x._id, label: x.name }))]}
                  value={a.ingredient || 'none'} onChange={(v) => { const id = !v || v === 'none' ? '' : v; const x = ingMap.get(id); set('addons', form.addons.map((y, j) => (j === i ? { ...y, ingredient: id, unit: x?.unit ?? '' } : y))); }}
                />
                <NumberInput label="Qty" width={88} isDisabled={!a.ingredient} value={nv(a.quantity)} step={null} onChange={(n) => set('addons', form.addons.map((x, j) => (j === i ? { ...x, quantity: fromN(n) } : x)))} />
                <Selector label="Unit" width={88} isDisabled={!a.ingredient} options={opts(g ? compatibleUnits(g.unit) : UNITS)} value={a.unit || undefined} placeholder="Unit" onChange={(v) => set('addons', form.addons.map((x, j) => (j === i ? { ...x, unit: v ?? '' } : x)))} />
                <IconButton label="Remove add-on" variant="ghost" icon={<Icon icon={Trash2} />} onClick={() => set('addons', form.addons.filter((_, j) => j !== i))} />
              </HStack>
            </Card>
          );
        })}
      </VStack>
    </VStack>
  );

  const availability = (
    <VStack gap={6}>
      <VStack gap={3}>
        <Heading level={4}>Schedule</Heading>
        <ToggleButtonGroup
          label="Days served" type="multiple" size="sm"
          value={form.schedule.days.map(String)}
          onChange={(v) => set('schedule', { ...form.schedule, days: ((v as string[] | null) ?? []).map(Number).sort() })}
        >
          {DAYS.map((d, i) => <ToggleButton key={d} value={String(i)} label={d} />)}
        </ToggleButtonGroup>
        <HStack gap={3} wrap="wrap">
          <TimeInput label="From" hasClear value={(form.schedule.from || undefined) as never} onChange={(v) => set('schedule', { ...form.schedule, from: v ?? '' })} />
          <TimeInput label="To" hasClear value={(form.schedule.to || undefined) as never} onChange={(v) => set('schedule', { ...form.schedule, to: v ?? '' })} />
        </HStack>
        <Text type="supporting" size="sm">Leave times empty to serve all day.</Text>
      </VStack>
      <VStack gap={2}>
        <Heading level={4}>Branch availability & pricing</Heading>
        {branches.map((b) => {
          const o = form.branchOverrides.find((x) => x.branch === b._id);
          const update = (patch: Partial<FormState['branchOverrides'][number]>) => {
            const next = { branch: b._id, price: o?.price ?? '', isAvailable: o?.isAvailable ?? true, ...patch };
            const rest = form.branchOverrides.filter((x) => x.branch !== b._id);
            set('branchOverrides', next.isAvailable && next.price === '' ? rest : [...rest, next]);
          };
          return (
            <Card key={b._id} variant="muted" padding={3}>
              <HStack gap={3} align="center">
                <StackItem size="fill"><Text weight="medium">{b.name}</Text></StackItem>
                <NumberInput label={`${b.name} price`} isLabelHidden units="₹" width={160} hasClear placeholder={`Default ${money(Number(form.price || 0))}`} value={nv(o?.price ?? '')} onChange={(n) => update({ price: fromN(n) })} />
                <Switch label={`Available at ${b.name}`} isLabelHidden value={o?.isAvailable ?? true} onChange={(v) => update({ isAvailable: v })} />
              </HStack>
            </Card>
          );
        })}
      </VStack>
    </VStack>
  );

  const title = itemId ? 'Edit menu item' : 'New menu item';
  return (
    <Drawer isOpen={open} onOpenChange={onOpenChange} label={title} width={768} purpose="form">
      <Layout
        header={<DrawerHeader title={title} subtitle="Pricing, recipe (BOM), availability and live food costing" onOpenChange={onOpenChange} hasDivider />}
        content={
          <LayoutContent padding={5}>
            {loading ? <LoadingBlock rows={6} height={40} /> : (
              <VStack gap={5}>
                <CostingSummary costing={costing.data} loading={costing.isFetching && !costing.data} price={Number(form.price || 0)} />
                <TabList value={tab} onChange={setTab} hasDivider>
                  <Tab value="basics" label="Basics" />
                  <Tab value="recipe" label={form.isCombo ? 'Combo items' : 'Recipe'} />
                  <Tab value="options" label="Variants & add-ons" />
                  <Tab value="availability" label="Availability" />
                </TabList>
                {tab === 'basics' ? basics : tab === 'recipe' ? recipe : tab === 'options' ? options : availability}
              </VStack>
            )}
          </LayoutContent>
        }
        footer={
          <LayoutFooter hasDivider>
            <HStack gap={2} justify="end">
              <Button label="Cancel" variant="ghost" onClick={() => onOpenChange(false)} />
              <Button label={itemId ? 'Save changes' : 'Create item'} variant="primary" isDisabled={!valid || loading} isLoading={save.isPending} onClick={() => save.mutate(undefined)} />
            </HStack>
          </LayoutFooter>
        }
      />
    </Drawer>
  );
}

function CostingSummary({ costing, loading, price }: { costing?: Costing; loading: boolean; price: number }) {
  const pct = costing?.foodCostPercent ?? 0;
  const tone = pct > 40 ? 'error' : pct > 32 ? 'warning' : 'success';
  const tiles: [string, string][] = [
    ['Selling price', money(price)],
    ['Food cost', loading ? '…' : money(costing?.foodCost)],
    ['Margin', loading ? '…' : money(costing?.margin)],
  ];
  return (
    <Grid columns={{ minWidth: 140, max: 4 }} gap={2}>
      {tiles.map(([l, v]) => (
        <Card key={l} variant="muted" padding={3}>
          <VStack gap={0.5}><Text type="supporting" size="sm">{l}</Text><Text weight="semibold" hasTabularNumbers>{v}</Text></VStack>
        </Card>
      ))}
      <Card variant="muted" padding={3}>
        <VStack gap={0.5} align="start"><Text type="supporting" size="sm">Food cost %</Text><Badge variant={tone} label={`${pct}%`} /></VStack>
      </Card>
    </Grid>
  );
}
