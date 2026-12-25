'use client';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Icon } from '@astryxdesign/core/Icon';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { useQuery } from '@tanstack/react-query';
import { Download, Printer } from 'lucide-react';
import { api, download } from '@/lib/api';
import { printHtml, receiptHtml, RECEIPT_CSS, type Invoice } from '@/lib/print';

/** 80mm thermal-style receipt preview. Print sends the same HTML to the printer; PDF comes from the API. */
export function ReceiptDialog({ invoiceId, open, onOpenChange }: { invoiceId: string | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const q = useQuery({ queryKey: ['/billing/invoices', invoiceId], queryFn: async () => (await api.get<Invoice>(`/billing/invoices/${invoiceId}`)).data, enabled: !!invoiceId && open });
  const inv = q.data;
  // receiptHtml escapes every value it interpolates.
  const doc = inv ? `<!doctype html><html><head><style>${RECEIPT_CSS} html,body{margin:0;background:#fff} body{display:flex;justify-content:center;padding:12px}</style></head><body>${receiptHtml(inv)}</body></html>` : '';
  return (
    <Dialog isOpen={open} onOpenChange={onOpenChange} width={420}>
      <VStack gap={4}>
        <DialogHeader title="Receipt" subtitle={inv?.number} onOpenChange={onOpenChange} />
        <Card variant="muted" padding={3}>
          {/* astryx-exception: the receipt is printer HTML, previewed in an isolated frame */}
          {!inv ? <Skeleton height={480} /> : <iframe title="Receipt preview" srcDoc={doc} width="100%" height={480} frameBorder={0} />}
        </Card>
        <HStack gap={2} justify="end">
          <Button label="PDF" icon={<Icon icon={Download} />} onClick={() => invoiceId && download(`/billing/invoices/${invoiceId}/pdf`, undefined, true)} isDisabled={!invoiceId} />
          <Button label="Print" variant="primary" icon={<Icon icon={Printer} />} isDisabled={!inv} onClick={() => inv && printHtml(receiptHtml(inv))} />
        </HStack>
      </VStack>
    </Dialog>
  );
}
