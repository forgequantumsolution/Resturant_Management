import { Icon } from '@astryxdesign/core/Icon';
import { HStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';

/** A signed quantity or value: a green up / red down arrow beside the number (Text has no status colours). */
export function Signed({ value, children, muted }: { value: number | null | undefined; children: React.ReactNode; muted?: boolean }) {
  if (value == null) return <Text type="supporting">—</Text>;
  return (
    <HStack gap={1} align="center" justify="end">
      {value !== 0 && <Icon icon={value < 0 ? ArrowDownRight : ArrowUpRight} size="xsm" color={value < 0 ? 'error' : 'success'} label={value < 0 ? 'Decrease' : 'Increase'} />}
      <Text hasTabularNumbers color={muted ? 'secondary' : undefined}>{children}</Text>
    </HStack>
  );
}
