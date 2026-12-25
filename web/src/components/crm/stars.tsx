import { Icon } from '@astryxdesign/core/Icon';
import { HStack } from '@astryxdesign/core/Stack';
import { Star } from 'lucide-react';

/** 0–5 rating: filled stars in the warning colour, the rest muted. */
export function Stars({ value, size = 'sm' }: { value?: number | null; size?: 'sm' | 'xs' }) {
  const v = Math.round(value ?? 0);
  return (
    <HStack gap={0.5} align="center">
      {[1, 2, 3, 4, 5].map((i) => (
        <Icon key={i} icon={Star} size={size === 'xs' ? 'xsm' : 'sm'} color={i <= v ? 'warning' : 'disabled'} label={i === 1 ? `${v} of 5` : undefined} />
      ))}
    </HStack>
  );
}
