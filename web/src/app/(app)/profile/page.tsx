'use client';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Grid, GridSpan } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
import { List, ListItem } from '@astryxdesign/core/List';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { KeyRound, Laptop, LogOut, ShieldCheck, Smartphone } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { toast } from '@/lib/toast';
import { confirm } from '@/components/common/confirm';
import { EmptyState, KeyValue, PageHeader, Panel } from '@/components/common/page';
import { useApi } from '@/hooks/use-list';
import { useMutate } from '@/hooks/use-mutate';
import { api, errorMessage } from '@/lib/api';
import { useAuth, type Profile } from '@/lib/auth-store';
import { ago, dateTime } from '@/lib/format';

function ProfileView() {
  const params = useSearchParams();
  const router = useRouter();
  const tab = params.get('tab') ?? 'profile';
  const profile = useAuth((s) => s.profile);
  if (!profile) return null;
  return (
    <VStack gap={4}>
      <PageHeader title="My account" description="Your profile, password and signed-in devices" />
      <Card>
        <HStack gap={4} align="center">
          <Avatar name={profile.user.name} size="lg" tooltip={false} />
          <VStack gap={1}>
            <Text size="lg" weight="semibold">{profile.user.name}</Text>
            <Text type="supporting">{profile.user.email}</Text>
            <HStack gap={1.5} wrap="wrap">
              <Badge variant="orange" label={profile.user.role?.name} />
              {profile.user.department && <Badge label={profile.user.department.name} />}
            </HStack>
          </VStack>
        </HStack>
      </Card>
      <TabList value={tab} onChange={(t) => router.replace(`/profile?tab=${t}`)} hasDivider>
        <Tab value="profile" label="Profile" />
        <Tab value="security" label="Password & sessions" />
      </TabList>
      {tab === 'profile' ? <ProfileForm profile={profile} /> : <VStack gap={4}><ChangePassword /><Sessions /></VStack>}
    </VStack>
  );
}

function ProfileForm({ profile }: { profile: Profile }) {
  const [name, setName] = useState(profile.user.name);
  const [phone, setPhone] = useState(profile.user.phone ?? '');
  const save = useMutate(async () => {
    await api.patch('/auth/me', { name, phone: phone || undefined });
    useAuth.getState().setProfile((await api.get<Profile>('/auth/me')).data);
  }, { success: 'Profile updated' });
  return (
    <Grid columns={{ minWidth: 360, max: 2 }} gap={4}>
      <Panel title="Personal details" gap={4}>
        <TextInput label="Full name" value={name} onChange={setName} width="100%" />
        <TextInput label="Phone" type="tel" value={phone} onChange={setPhone} width="100%" />
        <TextInput label="Email" value={profile.user.email} isDisabled disabledMessage="Contact an administrator to change your sign-in email." description="Contact an administrator to change your sign-in email." width="100%" />
        <HStack justify="end"><Button variant="primary" label="Save" isLoading={save.isPending} isDisabled={name.trim().length < 2} onClick={() => save.mutate(undefined)} /></HStack>
      </Panel>
      <Panel title="Access" description="Granted by your role" gap={4}>
        <KeyValue items={[['Restaurant', profile.restaurant.name], ['Role', profile.user.role?.name], ['Branch access', profile.allBranches ? 'All branches' : `${profile.branches.length} branch(es)`], ['Modules', `${Object.values(profile.permissions ?? {}).filter((a) => a.length).length}`]]} />
        <HStack gap={1.5} wrap="wrap">{profile.branches.map((b) => <Badge key={b._id} label={b.name} />)}</HStack>
      </Panel>
    </Grid>
  );
}

function ChangePassword() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const weak = next.length > 0 && !(next.length >= 8 && /[A-Za-z]/.test(next) && /\d/.test(next));
  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    try {
      await api.post('/auth/change-password', { currentPassword: current, newPassword: next });
      toast.success('Password changed. Other devices have been signed out.');
      setCurrent(''); setNext(''); setAgain('');
    } catch (err) { toast.error(errorMessage(err)); } finally { setBusy(false); }
  };
  return (
    <Panel title="Change password" description="At least 8 characters with a letter and a number. Other sessions are signed out.">
      <VStack as="form" gap={4} maxWidth={960} {...{ onSubmit: submit }}>
        <Grid columns={{ minWidth: 220, max: 3 }} gap={4}>
          <TextInput label="Current password" type="password" autoComplete="current-password" value={current} onChange={setCurrent} width="100%" />
          <TextInput label="New password" type="password" autoComplete="new-password" value={next} onChange={setNext} width="100%" status={weak ? { type: 'error', message: 'Too weak' } : undefined} />
          <TextInput label="Confirm new password" type="password" autoComplete="new-password" value={again} onChange={setAgain} width="100%" status={again && again !== next ? { type: 'error', message: "Doesn't match" } : undefined} />
          <GridSpan columns="full"><HStack>
            <Button type="submit" variant="primary" label="Update password" icon={<Icon icon={KeyRound} />} isLoading={busy} isDisabled={!current || !next || weak || next !== again} />
          </HStack></GridSpan>
        </Grid>
      </VStack>
    </Panel>
  );
}

interface Session { _id: string; ip?: string; userAgent?: string; createdAt: string; lastUsedAt?: string; current: boolean }

function device(ua?: string) {
  if (!ua) return 'Unknown device';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : /curl/.test(ua) ? 'API client' : 'Browser';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
  return `${browser}${os ? ` on ${os}` : ''}`;
}

function Sessions() {
  const q = useApi<Session[]>(['/auth/sessions'], '/auth/sessions');
  const revoke = useMutate((id: string) => api.del(`/auth/sessions/${id}`), { success: 'Session signed out', invalidate: ['/auth/sessions'] });
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 60_000); return () => clearInterval(t); }, []);
  return (
    <Panel title="Active sessions" description="Devices currently signed in to your account">
      {q.isLoading ? <Skeleton height={96} /> : !q.data?.length ? <EmptyState icon={ShieldCheck} title="No active sessions" isCompact /> : (
        <List hasDividers edge="outset">
          {q.data.map((s) => (
            <ListItem
              key={s._id}
              startContent={<Icon icon={/Android|iPhone|iPad/.test(s.userAgent ?? '') ? Smartphone : Laptop} color="secondary" />}
              label={<HStack gap={2} align="center"><Text weight="medium">{device(s.userAgent)}</Text>{s.current && <Badge variant="success" label="This device" />}</HStack>}
              description={`${s.ip?.replace('::ffff:', '') ?? '—'} · signed in ${dateTime(s.createdAt)} · active ${ago(s.lastUsedAt ?? s.createdAt)}`}
              endContent={!s.current && (
                <Button size="sm" label="Sign out" icon={<Icon icon={LogOut} />} isLoading={revoke.isPending && revoke.variables === s._id} onClick={async () => { if ((await confirm({ title: 'Sign out this device?', confirmLabel: 'Sign out' })) !== false) revoke.mutate(s._id); }} />
              )}
            />
          ))}
        </List>
      )}
    </Panel>
  );
}

export default function ProfilePage() { return <Suspense><ProfileView /></Suspense>; }
