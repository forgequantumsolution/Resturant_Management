'use client';
import { DateRangeInput, type DateRange } from '@astryxdesign/core/DateRangeInput';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Selector } from '@astryxdesign/core/Selector';
import { VStack } from '@astryxdesign/core/Stack';
import { HStack } from '@astryxdesign/core/Stack';

export interface RangeValue { range?: string; from?: string; to?: string }
const PRESETS = [['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'This week'], ['month', 'This month'], ['year', 'This year']] as const;

export function rangeLabel(v: RangeValue) {
  if (v.range) return PRESETS.find((p) => p[0] === v.range)?.[1] ?? v.range;
  return `${v.from} → ${v.to}`;
}

/** Preset + custom date range filter used by dashboard and reports. */
export function DateRangeFilter({ value, onChange, presets = ['today', 'yesterday', 'week', 'month'], isCompact }: { value: RangeValue; onChange: (v: RangeValue) => void; presets?: string[]; isCompact?: boolean }) {
  const custom = !value.range;
  const range = value.from && value.to ? ({ start: value.from, end: value.to } as DateRange) : null;
  const pick = (v: string | null) => (!v ? undefined : v === 'custom' ? onChange({ from: value.from ?? today(), to: value.to ?? today() }) : onChange({ range: v }));
  if (isCompact) {
    // Narrow spaces (the Filters popover): a dropdown instead of a row of segments.
    return (
      <VStack gap={2}>
        <Selector label="Date range" isLabelHidden width="100%" value={value.range ?? (value.from ? 'custom' : 'any')}
          options={[...PRESETS.filter((p) => presets.includes(p[0])).map(([k, l]) => ({ value: k, label: l })), { value: 'custom', label: 'Custom range…' }]}
          onChange={pick} />
        {custom && value.from && <DateRangeInput label="Custom range" isLabelHidden width="100%" value={range} hasClear={false} onChange={(r) => r && onChange({ from: r.start, to: r.end })} />}
      </VStack>
    );
  }
  return (
    <HStack gap={2} align="center" wrap="wrap">
      <SegmentedControl
        label="Date range"
        size="sm"
        value={value.range ?? 'custom'}
        onChange={(v) => (v === 'custom' ? onChange({ from: value.from ?? today(), to: value.to ?? today() }) : onChange({ range: v }))}
      >
        {PRESETS.filter((p) => presets.includes(p[0])).map(([k, l]) => <SegmentedControlItem key={k} value={k} label={l} />)}
        <SegmentedControlItem value="custom" label="Custom" />
      </SegmentedControl>
      {custom && (
        <DateRangeInput label="Custom range" isLabelHidden size="sm" value={range} hasClear={false} onChange={(r) => r && onChange({ from: r.start, to: r.end })} />
      )}
    </HStack>
  );
}

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
