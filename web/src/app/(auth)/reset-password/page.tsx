'use client';
import { Button } from '@astryxdesign/core/Button';
import { Link } from '@astryxdesign/core/Link';
import { VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { toast } from '@/lib/toast';
import { api, errorMessage } from '@/lib/api';

function ResetForm() {
  const token = useSearchParams().get('token') ?? '';
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [confirmPw, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const weak = password.length > 0 && !(password.length >= 8 && /[A-Za-z]/.test(password) && /\d/.test(password));
  const mismatch = !!confirmPw && confirmPw !== password;
  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setLoading(true);
    try { await api.post('/auth/reset-password', { token, password }); toast.success('Password updated. Please sign in.'); router.replace('/login'); }
    catch (err) { toast.error(errorMessage(err)); } finally { setLoading(false); }
  };
  if (!token) return <Text>Invalid reset link. <Link href="/forgot-password">Request a new one</Link>.</Text>;
  return (
    <VStack as="form" gap={4} width="100%" {...{ onSubmit: submit }}>
      <VStack gap={1}><Heading level={1}>Choose a new password</Heading><Text type="supporting">At least 8 characters with a letter and a number.</Text></VStack>
      <TextInput size="lg" label="New password" type="password" value={password} onChange={setPassword} hasAutoFocus width="100%" status={weak ? { type: 'error', message: 'Too weak' } : undefined} />
      <TextInput size="lg" label="Confirm password" type="password" value={confirmPw} onChange={setConfirm} width="100%" status={mismatch ? { type: 'error', message: 'Passwords do not match' } : undefined} />
      <Button type="submit" variant="primary" size="lg" label="Update password" isLoading={loading} isDisabled={weak || !password || password !== confirmPw} width="100%" />
    </VStack>
  );
}
export default function ResetPasswordPage() { return <Suspense><ResetForm /></Suspense>; }
