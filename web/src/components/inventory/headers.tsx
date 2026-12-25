'use client';
import type { ComponentProps } from 'react';
import type { PageHeader } from '@/components/common/page-header';
import { useApi } from '@/hooks/use-list';
import { useListView } from '@/hooks/use-list-view';
import { useCan } from '@/lib/auth-store';
import type { CsvColumn } from '@/lib/csv';
import { titleCase } from '@/lib/utils';
import { AddStockMenu } from './stock-tab';
import { INV_VIEW, useIngredients } from './shared';


type Row = Record<string, unknown> & { ingredient?: { name?: string; unit?: string } };
const STATUS: Record<string, string> = { OK: 'In stock', LOW: 'Low stock', OUT: 'Out of stock', OVER: 'Overstock' };

// Columns the header can hide / download. Keys match the tab tables' column keys.
const STOCK_COLS: CsvColumn<Row>[] = [
  { key: 'name', header: 'Ingredient' }, { key: 'quantity', header: 'Available' }, { key: 'levels', header: 'Min / Reorder / Max', value: (r) => `${r.minLevel} / ${r.reorderLevel} / ${r.maxLevel}` },
  { key: 'avgCost', header: 'Avg cost' }, { key: 'value', header: 'Value' }, { key: 'status', header: 'Status', value: (r) => STATUS[r.status as string] ?? r.status },
  { key: 'last', header: 'Last movement', value: (r) => r.lastMovementAt },
];
const STOCK_CSV: CsvColumn<Row>[] = [{ key: 'category', header: 'Category' }, { key: 'sku', header: 'SKU' }, { key: 'unit', header: 'Unit' }];
const LEDGER_COLS: CsvColumn<Row>[] = [
  { key: 'createdAt', header: 'Date' }, { key: 'ingredient', header: 'Ingredient' }, { key: 'type', header: 'Type', value: (r) => titleCase(String(r.type)) },
  { key: 'quantity', header: 'Qty' }, { key: 'value', header: 'Value' }, { key: 'balanceAfter', header: 'Balance' },
  { key: 'ref', header: 'Reference', value: (r) => [r.refNumber, r.batchNo, r.reason].filter(Boolean).join(' · ') }, { key: 'user', header: 'By', value: (r) => (r.user as { name?: string })?.name ?? 'System' },
];
const BATCH_COLS: CsvColumn<Row>[] = [
  { key: 'ingredient', header: 'Ingredient' }, { key: 'batchNo', header: 'Batch / lot', value: (r) => [r.batchNo, r.barcode].filter(Boolean).join(' · ') }, { key: 'receivedAt', header: 'Received' },
  { key: 'remaining', header: 'Remaining', value: (r) => `${r.remainingQty} / ${r.receivedQty} ${r.ingredient?.unit ?? ''}`.trim() }, { key: 'unitCost', header: 'Unit cost' }, { key: 'expiry', header: 'Expiry', value: (r) => r.expiryDate },
];
const ING_COLS: CsvColumn<Row>[] = [
  { key: 'name', header: 'Ingredient' }, { key: 'barcodes', header: 'Barcodes', value: (r) => ((r.barcodes as { code: string }[] | undefined) ?? []).map((b) => b.code).join(' ') },
  { key: 'category', header: 'Category' }, { key: 'unit', header: 'Unit' }, { key: 'costPerUnit', header: 'Last cost' }, { key: 'reorder', header: 'Default reorder', value: (r) => r.defaultReorderLevel },
  { key: 'supplier', header: 'Preferred supplier', value: (r) => r.preferredSupplier },
];

const STOCK_STATUSES = Object.entries(STATUS).map(([value, label]) => ({ value, label }));
const TYPES = ['OPENING', 'PURCHASE', 'SALE', 'REVERSAL', 'ADJUSTMENT', 'WASTAGE', 'DAMAGE', 'EXPIRED', 'TRANSFER_IN', 'TRANSFER_OUT', 'PURCHASE_RETURN', 'AUDIT'].map((t) => ({ value: t, label: titleCase(t) }));
const WINDOWS = [{ value: '0', label: 'Expired' }, { value: '3', label: 'Expiring in 3 days' }, { value: '7', label: 'Expiring in 7 days' }, { value: '30', label: 'Expiring in 30 days' }];

type HeaderProps = Omit<ComponentProps<typeof PageHeader>, 'title' | 'description'>;

/** The inventory page header's tools for the active tab: its search, filters, columns, download and main action. */
export function useInventoryHeader(tab: string): HeaderProps {
  const canCreate = useCan('inventory', 'create');
  const stock = useListView(INV_VIEW.stock);
  const ledger = useListView(INV_VIEW.ledger);
  const batches = useListView(INV_VIEW.batches);
  const ingredients = useListView(INV_VIEW.ingredients);
  const cats = useApi<string[]>(['/ingredients/categories'], '/ingredients/categories', undefined, { enabled: tab === 'stock' || tab === 'ingredients' });
  const ings = useIngredients(tab === 'ledger');
  const catOptions = (cats.data ?? []).map((c) => ({ value: c, label: c }));
  switch (tab) {
    case 'stock':
      return {
        view: stock, searchPlaceholder: 'Search ingredients…', columns: STOCK_COLS, primaryControl: <AddStockMenu />,
        filters: [{ name: 'category', label: 'Category', options: catOptions }, { name: 'status', label: 'Stock status', options: STOCK_STATUSES }],
        exportCsv: { path: '/inventory/stock', filename: 'stock', columns: [STOCK_COLS[0], ...STOCK_CSV, ...STOCK_COLS.slice(1)] },
      };
    case 'ledger':
      return {
        view: ledger, searchPlaceholder: 'Search this page: item, reference…', columns: LEDGER_COLS,
        filters: [
          { name: 'ingredient', label: 'Ingredient', hasSearch: true, options: (ings.data ?? []).map((i) => ({ value: i._id, label: i.name })) },
          { name: 'type', label: 'Movement type', options: TYPES },
          { name: 'range', label: 'Period', type: 'dateRange', presets: ['today', 'week', 'month'] },
        ],
        exportCsv: { path: '/inventory/movements', filename: 'stock-ledger', columns: LEDGER_COLS },
      };
    case 'batches':
      return {
        view: batches, searchPlaceholder: 'Search ingredient or batch…', columns: BATCH_COLS,
        filters: [{ name: 'expiringDays', label: 'Expiry window', options: WINDOWS }],
        exportCsv: { path: '/inventory/batches', filename: 'batches', columns: BATCH_COLS },
      };
    case 'ingredients':
      return {
        view: ingredients, searchPlaceholder: 'Search name, SKU, barcode…', columns: ING_COLS,
        filters: [{ name: 'category', label: 'Category', options: catOptions }, { name: 'isActive', label: 'Status', options: [{ value: 'true', label: 'Active' }, { value: 'false', label: 'Inactive' }] }],
        primary: { label: 'New ingredient', href: '/inventory?tab=ingredients&new=1', isHidden: !canCreate },
        exportCsv: { path: '/ingredients', filename: 'ingredients', columns: ING_COLS },
      };
    default:
      return {};
  }
}
