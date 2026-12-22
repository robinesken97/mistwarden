// Added for Mistwarden on 2026-12-22.
/** The turn's four symbols, as the app draws them elsewhere (TurnFields). */

import { CirclePlus, Footprints, Sword } from 'lucide-react';
import ElementIcon from '@/components/ui/ElementIcon';
import { cn } from '@/utils/cn';
import type { TurnSlotId } from './turnState';

const LUCIDE = { action: Sword, bonus: CirclePlus, movement: Footprints } as const;

export default function TurnSymbol({ slot, size, className }: { slot: TurnSlotId; size: 16 | 18; className?: string }) {
  if (slot === 'reaction') return <ElementIcon name="reaction" size={size} className={cn('shrink-0', className)} />;
  const Icon = LUCIDE[slot];
  return <Icon className={cn('shrink-0', size === 16 ? 'size-4' : 'size-4.5', className)} strokeWidth={2} aria-hidden="true" />;
}
