'use client';
import { Avatar } from '@astryxdesign/core/Avatar';
import { BreadcrumbItem, Breadcrumbs } from '@astryxdesign/core/Breadcrumbs';
import { Button } from '@astryxdesign/core/Button';
import { Divider } from '@astryxdesign/core/Divider';
import { DropdownMenu, DropdownMenuDivider, DropdownMenuItem } from '@astryxdesign/core/DropdownMenu';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { List, ListItem } from '@astryxdesign/core/List';
import { NavIcon } from '@astryxdesign/core/NavIcon';
import { Popover } from '@astryxdesign/core/Popover';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { TopNav, TopNavHeading } from '@astryxdesign/core/TopNav';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, BellDot, Building2, CalendarDays, Check, ChevronDown, KeyRound, LogOut, Monitor, Moon, Sun, UserRound, UtensilsCrossed } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import { toast } from '@/lib/toast';
import { useRealtime } from '@/hooks/use-realtime';
import { api } from '@/lib/api';
import { useNarrow } from '@/hooks/use-narrow';
import { useAuth, useBranch } from '@/lib/auth-store';
import { ago } from '@/lib/format';
import { findNav } from '@/lib/nav';
import { disconnectSocket } from '@/lib/socket';
import { useEffect, useState } from 'react';
import { QuickSearch } from './quick-search';

function Crumbs() {
  const path = usePathname();
  const nav = findNav(path);
  const deep = path.split('/').filter(Boolean).length > 1;
  if (!nav) return null;
  return (
    <Breadcrumbs variant="supporting">
      <BreadcrumbItem href={nav.href} isCurrent={!deep}>{nav.label}</BreadcrumbItem>
      {deep && <BreadcrumbItem isCurrent>Details</BreadcrumbItem>}
    </Breadcrumbs>
  );
}

/** True on phone-width screens, where the top bar must stay compact. */
function BranchSwitcher() {
  const narrow = useNarrow();
  const { profile, setBranch } = useAuth();
  const branch = useBranch();
  const qc = useQueryClient();
  if (!profile) return null;
  return (
    <DropdownMenu
      alignment="end"
      menuWidth={240}
      {...(narrow
        ? { renderTrigger: (p: object) => <IconButton {...p} label={`Branch: ${branch?.name ?? 'none'}`} variant="ghost" icon={<Icon icon={Building2} />} /> }
        : { button: { label: branch?.name ?? 'Select branch', icon: <Icon icon={Building2} /> } })}
    >
      {profile.branches.map((b) => (
        <DropdownMenuItem
          key={b._id}
          label={b.name}
          description={b.code}
          icon={Building2}
          endContent={b._id === branch?._id ? <Icon icon={Check} color="accent" size="sm" /> : undefined}
          onClick={() => { setBranch(b._id); qc.invalidateQueries(); toast.success(`Switched to ${b.name}`); }}
        />
      ))}
    </DropdownMenu>
  );
}

interface Notification { _id: string; title: string; message?: string; type: string; link?: string; read: boolean; createdAt: string }
const DOT = { info: 'accent', success: 'success', warning: 'warning', danger: 'error' } as const;

function Notifications() {
  const branchId = useAuth((s) => s.branchId);
  const router = useRouter();
  const q = useQuery({ queryKey: ['/notifications', branchId], queryFn: () => api.get<Notification[]>('/notifications', { limit: 25 }), refetchInterval: 60_000 });
  useRealtime(['notification:new'], ['/notifications'], (_e, p) => {
    const n = p as Notification;
    toast(n.title, { description: n.message, action: n.link ? { label: 'Open', onClick: () => router.push(n.link!) } : undefined });
  });
  const unread = q.data?.meta?.unread ?? 0;
  const open = async (n: Notification) => { await api.post(`/notifications/${n._id}/read`); q.refetch(); if (n.link) router.push(n.link); };
  return (
    <Popover
      label="Notifications"
      placement="below"
      alignment="end"
      width={360}
      padding={0}
      content={
        <VStack>
          <HStack padding={3} justify="between" align="center">
            <Text weight="semibold">Notifications</Text>
            {unread > 0 && <Button label="Mark all read" variant="ghost" size="sm" clickAction={async () => { await api.post('/notifications/read-all'); await q.refetch(); }} />}
          </HStack>
          <VStack isScrollable height={384}>
            {!q.data?.data.length
              ? <VStack padding={6} align="center"><Text type="supporting">You&apos;re all caught up</Text></VStack>
              : (
                <List hasDividers density="compact">
                  {q.data.data.map((n) => (
                    <ListItem
                      key={n._id}
                      align="start"
                      startContent={<StatusDot variant={n.read ? 'neutral' : DOT[n.type as keyof typeof DOT] ?? 'accent'} label={n.read ? 'Read' : 'Unread'} />}
                      label={n.title}
                      description={<VStack gap={0.5}>{n.message && <Text type="supporting" maxLines={1}>{n.message}</Text>}<Text type="supporting" size="xsm">{ago(n.createdAt)}</Text></VStack>}
                      onClick={() => open(n)}
                    />
                  ))}
                </List>
              )}
          </VStack>
        </VStack>
      }
    >
      <IconButton label={unread ? `Notifications, ${unread} unread` : 'Notifications'} variant="ghost" icon={<Icon icon={unread ? BellDot : Bell} color={unread ? 'error' : 'inherit'} />} />
    </Popover>
  );
}

function ThemeToggle() {
  const { theme, resolvedTheme, setTheme } = useTheme();
  const opts = [['light', Sun, 'Light'], ['dark', Moon, 'Dark'], ['system', Monitor, 'System']] as const;
  return (
    <DropdownMenu
      alignment="end"
      renderTrigger={(p) => <IconButton {...p} label="Theme" variant="ghost" icon={<Icon icon={resolvedTheme === 'dark' ? Moon : Sun} />} />}
    >
      {opts.map(([k, I, l]) => (
        <DropdownMenuItem key={k} label={l} icon={I} endContent={theme === k ? <Icon icon={Check} color="accent" size="sm" /> : undefined} onClick={() => setTheme(k)} />
      ))}
    </DropdownMenu>
  );
}

function UserMenu() {
  const profile = useAuth((s) => s.profile);
  const router = useRouter();
  const logout = async () => {
    await api.post('/auth/logout').catch(() => undefined);
    disconnectSocket();
    useAuth.getState().clear();
    router.replace('/login');
  };
  if (!profile) return null;
  return (
    <DropdownMenu
      alignment="end"
      menuWidth={240}
      header={<VStack paddingInline={3} paddingBlock={2}><Text weight="semibold">{profile.user.name}</Text><Text type="supporting">{profile.user.role?.name} · {profile.user.email}</Text></VStack>}
      renderTrigger={(p) => <UserTrigger {...p} name={profile.user.name} role={profile.user.role?.name} />}
    >
      <DropdownMenuItem label="My profile" icon={UserRound} onClick={() => router.push('/profile')} />
      <DropdownMenuItem label="Password & sessions" icon={KeyRound} onClick={() => router.push('/profile?tab=security')} />
      <DropdownMenuDivider />
      <DropdownMenuItem label="Sign out" icon={LogOut} variant="destructive" onClick={logout} />
    </DropdownMenu>
  );
}

/** Avatar with the signed-in name and role; just the avatar on small screens. */
function UserTrigger({ name, role, ...p }: { name: string; role?: string } & Record<string, unknown>) {
  const narrow = useNarrow(900);
  if (narrow) return <Avatar {...p} name={name} size="sm" tooltip={false} />;
  return (
    <Button {...p} label={`Account: ${name}`} variant="ghost" size="lg">
      <HStack gap={2} align="center">
        <Avatar name={name} size="sm" tooltip={false} />
        <VStack gap={0} align="start"><Text weight="semibold" size="sm">{name}</Text><Text type="supporting" size="xsm">{role}</Text></VStack>
        <Icon icon={ChevronDown} size="xsm" color="secondary" />
      </HStack>
    </Button>
  );
}

/** Today's date and a live clock: handy on a busy floor. */
function Clock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => { setNow(new Date()); const t = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(t); }, []);
  if (!now) return null;
  return (
    <HStack gap={1.5} align="center" paddingInline={2}>
      <Icon icon={CalendarDays} size="sm" color="secondary" />
      <Text size="sm" weight="medium" hasTabularNumbers>{now.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</Text>
      <Text type="supporting" size="sm" hasTabularNumbers>{now.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</Text>
    </HStack>
  );
}

export function AppTopNav() {
  const name = useAuth((s) => s.profile?.restaurant.name);
  const narrow = useNarrow();
  const mid = useNarrow(1280);
  return (
    <TopNav
      label="Main navigation"
      heading={<TopNavHeading heading={name ?? 'RMS'} subheading={narrow ? undefined : 'Restaurant ERP'} headingHref="/dashboard" logo={<NavIcon icon={<Icon icon={UtensilsCrossed} size="sm" />} />} />}
      startContent={narrow ? undefined : <Crumbs />}
      centerContent={<QuickSearch />}
      endContent={
        <HStack gap={1} align="center">
          {!mid && <Clock />}
          {!mid && <Divider orientation="vertical" />}
          <BranchSwitcher />
          <Notifications />
          <ThemeToggle />
          <UserMenu />
        </HStack>
      }
    />
  );
}
