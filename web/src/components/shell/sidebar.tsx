'use client';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { SideNav, SideNavItem, SideNavSection } from '@astryxdesign/core/SideNav';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useApi } from '@/hooks/use-list';
import { can, useAuth } from '@/lib/auth-store';
import { NAV } from '@/lib/nav';

type Counts = Partial<Record<'orders' | 'kitchen' | 'reservations' | 'inventory' | 'purchases' | 'expenses', number>>;

/** Which live count each page shows, and whether it is a warning (needs action) or just activity. */
const BADGES: Record<string, { key: keyof Counts; variant: 'info' | 'warning'; hint: string }> = {
  '/orders': { key: 'orders', variant: 'info', hint: 'open orders' },
  '/kitchen': { key: 'kitchen', variant: 'info', hint: 'tickets in the kitchen' },
  '/reservations': { key: 'reservations', variant: 'info', hint: 'reservations today' },
  '/inventory': { key: 'inventory', variant: 'warning', hint: 'items low or out of stock' },
  '/purchases': { key: 'purchases', variant: 'warning', hint: 'purchase orders awaiting approval' },
  '/expenses': { key: 'expenses', variant: 'warning', hint: 'expenses awaiting approval' },
};

/** Main navigation: brand and branch, a quick "New order", grouped pages with live counts, and the signed-in user. */
export function AppSideNav() {
  const path = usePathname();
  const profile = useAuth((s) => s.profile);
  const collapsed = useAuth((s) => s.sidebarCollapsed);
  const toggle = useAuth((s) => s.toggleSidebar);
  const counts = useApi<Counts>(['/reports/nav-counts'], '/reports/nav-counts', undefined, { enabled: !!profile, refetchInterval: 20_000 }).data ?? {};
  const isActive = (href: string) => path === href || path.startsWith(`${href}/`);

  return (
    <SideNav
      collapsible={{ isCollapsed: collapsed, onCollapsedChange: (c) => { if (c !== collapsed) toggle(); }, hasButton: true, buttonLabel: collapsed ? 'Expand navigation' : 'Collapse navigation' }}
      topContent={can(profile, 'pos', 'create') && !collapsed ? (
        <VStack paddingInline={2} paddingBlock={2}>
          <Button label="New order" variant="primary" width="100%" icon={<Icon icon={Plus} />} href="/pos" as={Link} />
        </VStack>
      ) : undefined}
      footer={profile && !collapsed ? (
        <Link href="/profile" aria-label="My profile">
          <HStack gap={2} align="center" paddingInline={2} paddingBlock={2}>
            <Avatar name={profile.user.name} size="sm" tooltip={false} />
            <StackItem size="fill">
              <VStack gap={0}>
                <Text weight="medium" size="sm" maxLines={1}>{profile.user.name}</Text>
                <Text type="supporting" size="sm" maxLines={1}>{profile.user.role?.name}</Text>
              </VStack>
            </StackItem>
          </HStack>
        </Link>
      ) : undefined}
    >
      {NAV.map((g) => {
        const items = g.items.filter((i) => can(profile, i.module));
        if (!items.length) return null;
        return (
          <SideNavSection key={g.label} title={g.label} isHeaderHidden={g.label === 'Overview'}>
            {items.map((i) => {
              const b = BADGES[i.href];
              const n = b ? counts[b.key] ?? 0 : 0;
              return (
                <SideNavItem
                  key={i.href} label={i.label} icon={i.icon} size="lg" href={i.href} as={Link} isSelected={isActive(i.href)}
                  endContent={n > 0 ? <Badge variant={b!.variant} label={n > 99 ? '99+' : String(n)} aria-label={`${n} ${b!.hint}`} /> : undefined}
                />
              );
            })}
          </SideNavSection>
        );
      })}
    </SideNav>
  );
}
