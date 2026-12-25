'use client';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { TextArea } from '@astryxdesign/core/TextArea';
import * as React from 'react';
import { create } from 'zustand';

interface ConfirmOptions { title: string; description?: string; confirmLabel?: string; danger?: boolean; reason?: boolean | string }
interface State { opts: ConfirmOptions | null; resolve?: (v: string | false) => void }
const useConfirmStore = create<State>(() => ({ opts: null }));

/** `await confirm({...})` resolves to the entered reason ('' if none) or false if dismissed. */
export function confirm(opts: ConfirmOptions) {
  return new Promise<string | false>((resolve) => useConfirmStore.setState({ opts, resolve }));
}

export function ConfirmHost() {
  const { opts, resolve } = useConfirmStore();
  const [reason, setReason] = React.useState('');
  React.useEffect(() => setReason(''), [opts]);
  const close = (v: string | false) => { resolve?.(v); useConfirmStore.setState({ opts: null, resolve: undefined }); };
  const needsReason = !!opts?.reason;
  return (
    <Dialog isOpen={!!opts} onOpenChange={(o) => !o && close(false)} width={420} purpose={needsReason ? 'form' : 'info'}>
      {opts && (
        <VStack gap={4}>
          <DialogHeader title={opts.title} subtitle={opts.description} onOpenChange={(o) => !o && close(false)} />
          {needsReason && (
            <TextArea label="Reason" hasAutoFocus value={reason} onChange={setReason} placeholder={typeof opts.reason === 'string' ? opts.reason : 'At least 3 characters'} isRequired />
          )}
          <HStack gap={2} justify="end">
            <Button label="Cancel" variant="ghost" onClick={() => close(false)} />
            <Button label={opts.confirmLabel ?? 'Confirm'} variant={opts.danger ? 'destructive' : 'primary'} isDisabled={needsReason && reason.trim().length < 3} onClick={() => close(reason.trim())} />
          </HStack>
        </VStack>
      )}
    </Dialog>
  );
}
