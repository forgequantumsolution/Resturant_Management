'use client';
import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { Link } from '@astryxdesign/core/Link';
import { VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { ArrowLeft, MailCheck } from 'lucide-react';
import { useState } from 'react';
import { toast } from '@/lib/toast';
import { api, errorMessage } from '@/lib/api';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setLoading(true);
    try { await api.post('/auth/forgot-password', { email }); setSent(true); } catch (err) { toast.error(errorMessage(err)); } finally { setLoading(false); }
  };
  return (
    <VStack gap={6} width="100%">
      <Link href="/login" type="supporting" color="secondary"><Icon icon={ArrowLeft} size="sm" /> Back to sign in</Link>
      {sent ? (
        <VStack gap={3}>
          <Icon icon={MailCheck} size="lg" color="success" />
          <Heading level={1}>Check your email</Heading>
          <Text type="supporting">If an account exists for <Text weight="semibold">{email}</Text>, we&apos;ve sent a reset link. It expires in 30 minutes. (In development the link is printed in the API log.)</Text>
        </VStack>
      ) : (
        <VStack as="form" gap={4} {...{ onSubmit: submit }}>
          <VStack gap={1}><Heading level={1}>Reset password</Heading><Text type="supporting">We&apos;ll email you a secure link.</Text></VStack>
          <TextInput size="lg" label="Email" type="email" isRequired value={email} onChange={setEmail} hasAutoFocus width="100%" />
          <Button type="submit" variant="primary" size="lg" label="Send reset link" isLoading={loading} isDisabled={!email} width="100%" />
        </VStack>
      )}
    </VStack>
  );
}
