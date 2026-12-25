'use client';
import { VStack } from '@astryxdesign/core/Stack';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { PageHeader } from '@/components/common/page';
import { useInventoryHeader } from '@/components/inventory/headers';
import { AuditTab } from '@/components/inventory/audit-tab';
import { BatchesTab } from '@/components/inventory/batches-tab';
import { IngredientsTab } from '@/components/inventory/ingredients-tab';
import { LedgerTab } from '@/components/inventory/ledger-tab';
import { ScanTab } from '@/components/inventory/scan-tab';
import { StockTab } from '@/components/inventory/stock-tab';
import { TransferTab } from '@/components/inventory/transfer-tab';
import { useBranch } from '@/lib/auth-store';

function InventoryInner() {
  const params = useSearchParams();
  const router = useRouter();
  const branch = useBranch();
  const tab = params.get('tab') ?? 'stock';
  const header = useInventoryHeader(tab);
  return (
    <>
      <PageHeader title="Inventory" description={`Branch stock, barcode scanning, ledger, transfers and audits · ${branch?.name ?? ''}`} {...header} />
      <VStack gap={4}>
        <TabList value={tab} onChange={(t) => router.replace(`/inventory?tab=${t}`)} hasDivider>
          <Tab value="stock" label="Stock" />
          <Tab value="scan" label="Scan station" />
          <Tab value="ledger" label="Stock ledger" />
          <Tab value="transfer" label="Transfers" />
          <Tab value="audit" label="Stock audit" />
          <Tab value="batches" label="Batches & expiry" />
          <Tab value="ingredients" label="Ingredients" />
        </TabList>
        {tab === 'stock' && <StockTab initialStatus={params.get('status') ?? undefined} />}
        {tab === 'scan' && <ScanTab />}
        {tab === 'ledger' && <LedgerTab />}
        {tab === 'transfer' && <TransferTab />}
        {tab === 'audit' && <AuditTab />}
        {tab === 'batches' && <BatchesTab />}
        {tab === 'ingredients' && <IngredientsTab />}
      </VStack>
    </>
  );
}

export default function InventoryPage() { return <Suspense><InventoryInner /></Suspense>; }
