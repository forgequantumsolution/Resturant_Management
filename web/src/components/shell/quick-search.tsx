'use client';
import { Button } from '@astryxdesign/core/Button';
import { CommandPalette } from '@astryxdesign/core/CommandPalette';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Kbd } from '@astryxdesign/core/Kbd';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import type { SearchableItem, SearchSource } from '@astryxdesign/core/Typeahead';
import { Boxes, ClipboardList, Contact, PackagePlus, Plus, Receipt, Search, ShoppingCart, Wallet, type LucideIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNarrow } from '@/hooks/use-narrow';
import { api } from '@/lib/api';
import { can, useAuth } from '@/lib/auth-store';
import { money } from '@/lib/format';
import { NAV } from '@/lib/nav';

interface Hit extends SearchableItem { href: string; icon: LucideIcon; group: string; hint?: string }

const ACTIONS: { label: string; href: string; icon: LucideIcon; module: string; action?: 'create' }[] = [
  { label: 'New order', href: '/pos', icon: ShoppingCart, module: 'pos', action: 'create' },
  { label: 'Receive a delivery (scan)', href: '/inventory?tab=scan&mode=receive', icon: PackagePlus, module: 'purchases', action: 'create' },
  { label: 'New ingredient', href: '/inventory?tab=ingredients&new=1', icon: Plus, module: 'inventory', action: 'create' },
  { label: 'Record an expense', href: '/expenses', icon: Wallet, module: 'expenses', action: 'create' },
];

const matches = (q: string, ...s: (string | undefined)[]) => s.some((x) => x?.toLowerCase().includes(q));

/** Ctrl/⌘ K launcher: jump to any page or action, and find orders, customers and ingredients by name or number. */
export function QuickSearch() {
  const router = useRouter();
  const narrow = useNarrow(900);
  const profile = useAuth((s) => s.profile);
  const [open, setOpen] = useState(false);
  const shown = useRef<Hit[]>([]);

  // Enter with nothing highlighted yet opens the top result (the palette itself needs an arrow key first).
  useEffect(() => {
    if (!open) return;
    const onEnter = (e: KeyboardEvent) => {
      const input = e.target as HTMLElement | null;
      if (e.key !== 'Enter' || input?.getAttribute('role') !== 'combobox' || input.getAttribute('aria-activedescendant')) return;
      const first = shown.current[0];
      if (!first) return;
      e.preventDefault(); e.stopPropagation();
      setOpen(false); router.push(first.href);
    };
    window.addEventListener('keydown', onEnter, true);
    return () => window.removeEventListener('keydown', onEnter, true);
  }, [open, router]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen((o) => !o); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const source = useMemo<SearchSource<Hit>>(() => {
    const pages: Hit[] = NAV.flatMap((g) => g.items.filter((i) => can(profile, i.module)).map((i) => ({ id: `page:${i.href}`, label: i.label, href: i.href, icon: i.icon, group: 'Go to', hint: g.label })));
    const actions: Hit[] = ACTIONS.filter((a) => can(profile, a.module, a.action)).map((a) => ({ id: `act:${a.href}`, label: a.label, href: a.href, icon: a.icon, group: 'Actions' }));
    let ctrl: AbortController | null = null;
    return {
      bootstrap: () => (shown.current = [...actions, ...pages.slice(0, 6)]),
      cancel: () => ctrl?.abort(),
      async search(raw, context) {
        const q = raw.trim().toLowerCase();
        const local = [...actions, ...pages].filter((h) => matches(q, h.label, h.hint));
        if (q.length < 2) return (shown.current = local);
        context?.update(local);
        ctrl?.abort(); ctrl = new AbortController();
        const signal = ctrl.signal;
        const find = async <T,>(module: string, path: string, map: (r: T) => Hit) => {
          if (!can(profile, module)) return [];
          try { return ((await api.get<T[]>(path, { search: q, limit: 4 }, signal)).data ?? []).map(map); } catch { return []; }
        };
        const [orders, customers, ingredients] = await Promise.all([
          find<{ _id: string; number: string; type: string; status: string; grandTotal?: number; customer?: { name?: string } }>('orders', '/orders', (o) => ({ id: `order:${o._id}`, label: o.number, href: `/orders?id=${o._id}`, icon: ClipboardList, group: 'Orders', hint: [o.customer?.name, o.status.toLowerCase(), o.grandTotal !== undefined ? money(o.grandTotal) : ''].filter(Boolean).join(' · ') })),
          find<{ _id: string; name: string; phone?: string }>('customers', '/customers', (c) => ({ id: `cust:${c._id}`, label: c.name, href: `/customers?open=${c._id}`, icon: Contact, group: 'Customers', hint: c.phone })),
          find<{ _id: string; name: string; category: string; sku?: string }>('inventory', '/ingredients', (i) => ({ id: `ing:${i._id}`, label: i.name, href: `/inventory?tab=ingredients`, icon: Boxes, group: 'Ingredients', hint: [i.category, i.sku].filter(Boolean).join(' · ') })),
        ]);
        return (shown.current = [...local, ...orders, ...customers, ...ingredients]);
      },
    };
  }, [profile]);

  return (
    <>
      {narrow
        ? <IconButton label="Search" variant="ghost" icon={<Icon icon={Search} />} onClick={() => setOpen(true)} />
        : (
          <Button label="Search pages, orders, customers…" width={400} icon={<Icon icon={Search} />} onClick={() => setOpen(true)} endContent={<Kbd keys="mod+k" />}>
            <HStack gap={2} align="center"><StackItem size="fill"><Text type="supporting">Search pages, orders, customers…</Text></StackItem></HStack>
          </Button>
        )}
      <CommandPalette<Hit>
        isOpen={open} onOpenChange={setOpen} searchSource={source} label="Quick search"
        emptySearchText="Nothing found. Try an order number, a customer's name or phone, or an ingredient."
        onValueChange={(v) => { const href = lastHits.get(v); setOpen(false); if (href) router.push(href); }}
        renderItem={(h) => {
          lastHits.set(h.id, h.href);
          return (
            <HStack gap={3} align="center" width="100%">
              <Icon icon={h.icon} size="sm" color="secondary" />
              <StackItem size="fill">
                <VStack gap={0}>
                  <Text weight="medium">{h.label}</Text>
                  {h.hint && <Text type="supporting" size="sm" maxLines={1}>{h.hint}</Text>}
                </VStack>
              </StackItem>
              <Text type="supporting" size="sm">{h.group}</Text>
            </HStack>
          );
        }}
      />
    </>
  );
}

/** Links of the rows rendered in the palette, so a keyboard pick can navigate to the record. */
const lastHits = new Map<string, string>();
