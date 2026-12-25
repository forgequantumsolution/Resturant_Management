'use client';
import { AppShell as AstryxAppShell } from '@astryxdesign/core/AppShell';
import { Center } from '@astryxdesign/core/Center';
import { Icon } from '@astryxdesign/core/Icon';
import { Spinner } from '@astryxdesign/core/Spinner';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { ShieldOff } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, refreshToken } from '@/lib/api';
import { can, useAuth, type Profile } from '@/lib/auth-store';
import { findNav } from '@/lib/nav';
import { getSocket } from '@/lib/socket';
import { AppSideNav } from './sidebar';
import { AppTopNav } from './topbar';

/** Restores the session from the refresh cookie, guards routes by permission and joins the branch socket room. */
export function AppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const { token, profile, branchId, setProfile } = useAuth();
  const [booting, setBooting] = useState(!profile);

  useEffect(() => {
    if (profile && token) { setBooting(false); return; }
    (async () => {
      const t = token ?? (await refreshToken());
      if (!t) { router.replace(`/login?next=${encodeURIComponent(path)}`); return; }
      try { setProfile((await api.get<Profile>('/auth/me')).data); } catch { router.replace('/login'); return; }
      setBooting(false);
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const s = getSocket(token);
    if (!s || !branchId) return;
    const join = () => s.emit('branch:join', branchId);
    join();
    s.on('connect', join);
    return () => { s.off('connect', join); };
  }, [token, branchId]);

  if (booting || !profile) return <Center height="100dvh"><Spinner size="xl" label="Loading your workspace" /></Center>;
  const nav = findNav(path);
  const allowed = !nav || can(profile, nav.module);
  const fullBleed = path.startsWith('/pos') || path.startsWith('/kitchen');

  return (
    <AstryxAppShell variant="elevated" contentPadding={fullBleed ? 3 : 6} topNav={<AppTopNav />} sideNav={<AppSideNav />} mobileNav={{ breakpoint: 'lg' }}>
      {allowed ? children : (
        <EmptyState
          icon={<Icon icon={ShieldOff} size="lg" />}
          title="Access restricted"
          description={`Your role doesn't include access to ${nav?.label}. Ask an administrator to update your permissions.`}
        />
      )}
    </AstryxAppShell>
  );
}
