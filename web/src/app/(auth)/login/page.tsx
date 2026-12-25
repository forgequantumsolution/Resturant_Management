'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { InputGroup } from '@astryxdesign/core/InputGroup';
import { Link } from '@astryxdesign/core/Link';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { Boxes, ChefHat, Crown, Eye, EyeOff, LogIn, Receipt, Store, Users, type LucideIcon } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { toast } from '@/lib/toast';
import { z } from 'zod';
import { api, errorMessage } from '@/lib/api';
import { useAuth, type Profile } from '@/lib/auth-store';

const schema = z.object({ email: z.email('Enter a valid email'), password: z.string().min(1, 'Password is required') });
const DEMO: [string, string, LucideIcon][] = [['admin@rms.local', 'Admin', Crown], ['manager@rms.local', 'Manager', Store], ['cashier@rms.local', 'Cashier', Receipt], ['chef@rms.local', 'Chef', ChefHat], ['inventory@rms.local', 'Inventory', Boxes], ['hr@rms.local', 'HR', Users]];
/** Staggered entrance for the form's blocks. */
// astryx-exception: decorative entrance animation wrapper.
const Rise = ({ delay, children }: { delay: number; children: React.ReactNode }) => <div className="auth-rise" style={{ animationDelay: `${delay}ms` }}>{children}</div>;
const err = (m?: string) => (m ? { type: 'error' as const, message: m } : undefined);

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [show, setShow] = useState(false);
  const [demo, setDemo] = useState<string | null>(null);
  const { control, handleSubmit, setValue, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(schema), defaultValues: { email: '', password: '' } });

  const onSubmit = handleSubmit(async (v) => {
    try {
      const { data } = await api.post<Profile & { accessToken: string }>('/auth/login', v);
      const { accessToken, ...profile } = data;
      useAuth.getState().setSession(accessToken, profile);
      toast.success(`Welcome back, ${profile.user.name.split(' ')[0]}`);
      const home = profile.roleKey === 'chef' || profile.roleKey === 'kitchen_manager' ? '/kitchen' : profile.roleKey === 'cashier' || profile.roleKey === 'waiter' ? '/pos' : '/dashboard';
      router.replace(params.get('next') || home);
    } catch (e) { toast.error(errorMessage(e)); }
  });

  return (
    <VStack gap={6} width="100%">
      <Rise delay={120}>
        <VStack gap={1}>
          <Heading level={1} type="display-3">Welcome back</Heading>
          <Text type="supporting">Sign in with your staff account to continue.</Text>
        </VStack>
      </Rise>
      <Rise delay={220}>
      <VStack as="form" gap={4} {...{ onSubmit, noValidate: true }}>
        <Controller control={control} name="email" render={({ field }) => (
          <TextInput label="Email" size="lg" type="email" autoComplete="email" hasAutoFocus value={field.value} onChange={field.onChange} placeholder="you@restaurant.com" status={err(errors.email?.message)} width="100%" />
        )} />
        <Controller control={control} name="password" render={({ field }) => (
          <InputGroup label="Password" size="lg" status={err(errors.password?.message)}>
            <TextInput label="Password" isLabelHidden type={show ? 'text' : 'password'} autoComplete="current-password" placeholder="Enter your password" value={field.value} onChange={field.onChange} onEnter={onSubmit} />
            <IconButton label={show ? 'Hide password' : 'Show password'} icon={<Icon icon={show ? EyeOff : Eye} />} onClick={() => setShow(!show)} />
          </InputGroup>
        )} />
        <HStack justify="end"><Link href="/forgot-password" type="supporting" weight="medium">Forgot password?</Link></HStack>
        <Button type="submit" variant="primary" size="lg" label="Sign in" icon={<Icon icon={LogIn} />} isLoading={isSubmitting} width="100%" />
      </VStack>
      </Rise>
      <Rise delay={340}>
        <VStack gap={3}>
          <HStack gap={3} align="center"><StackItem size="fill"><Divider /></StackItem><Text type="supporting" size="sm" maxLines={1}>Try a demo role</Text><StackItem size="fill"><Divider /></StackItem></HStack>
          <Grid columns={{ minWidth: 120, max: 3 }} gap={2}>
            {DEMO.map(([email, label, I]) => (
              <Button key={email} label={label} size="sm" variant={demo === email ? 'primary' : 'secondary'} icon={<Icon icon={I} />} width="100%"
                onClick={() => { setDemo(email); setValue('email', email, { shouldValidate: true }); setValue('password', 'Password@123', { shouldValidate: true }); }} />
            ))}
          </Grid>
          <HStack justify="center"><Text type="supporting" size="sm">Fills in the form · password Password@123</Text></HStack>
        </VStack>
      </Rise>
    </VStack>
  );
}

export default function LoginPage() { return <Suspense><LoginForm /></Suspense>; }
