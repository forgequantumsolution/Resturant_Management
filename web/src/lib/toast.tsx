'use client';
import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { useToast, type ToastOptions } from '@astryxdesign/core/Toast';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';

type Kind = 'default' | 'success' | 'error' | 'info' | 'warning';
interface Opts { description?: ReactNode; action?: { label: string; onClick: () => void }; duration?: number }

let show: ((o: ToastOptions) => () => void) | null = null;
const queue: ToastOptions[] = [];
const ICON = { success: [CheckCircle2, 'success'], error: [XCircle, 'error'], info: [Info, 'info'], warning: [AlertTriangle, 'warning'] } as const;

function emit(kind: Kind, title: ReactNode, o: Opts = {}) {
  const ic = kind === 'default' ? null : ICON[kind];
  const opts: ToastOptions = {
    type: kind === 'error' ? 'error' : 'info',
    isAutoHide: true,
    autoHideDuration: o.duration ?? (kind === 'error' ? 7000 : 4500),
    body: (
      <HStack gap={2} align="start">
        {ic && <Icon icon={ic[0]} size="sm" color={kind === 'error' ? 'inherit' : ic[1]} />}
        <VStack gap={0.5}>
          <Text color="inherit" weight="medium">{title}</Text>
          {o.description && <Text color="inherit" size="sm">{o.description}</Text>}
        </VStack>
      </HStack>
    ),
    endContent: o.action ? <Button size="sm" label={o.action.label} onClick={o.action.onClick} /> : undefined,
  };
  if (show) show(opts); else queue.push(opts);
}

/** sonner-compatible toast API rendered with Astryx Toast. */
export const toast = Object.assign((title: ReactNode, o?: Opts) => emit('default', title, o), {
  success: (title: ReactNode, o?: Opts) => emit('success', title, o),
  error: (title: ReactNode, o?: Opts) => emit('error', title, o),
  info: (title: ReactNode, o?: Opts) => emit('info', title, o),
  warning: (title: ReactNode, o?: Opts) => emit('warning', title, o),
});

/** Mount once inside the Astryx Theme: connects the imperative `toast` to Astryx's toast viewport. */
export function ToastBridge() {
  const s = useToast();
  useEffect(() => {
    show = s;
    while (queue.length) s(queue.shift()!);
    return () => { show = null; };
  }, [s]);
  return null;
}
