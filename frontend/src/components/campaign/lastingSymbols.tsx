// Added for Mistwarden on 2026-12-26.
/** The symbol of one kind of lasting change, in the Lasting change window and on the card after a restoring cast. */

import type { ReactNode } from 'react';
import { ChartNoAxesColumn, Heart } from 'lucide-react';
import { CastSymbol } from '@/components/ui/SpellAndLevel';
import ElementIcon from '@/components/ui/ElementIcon';
import type { LastingKind } from '@/utils/rules/effects/lasting';

export function lastingSymbol(kind: LastingKind, size: number): ReactNode {
  const style = { width: size, height: size };
  switch (kind) {
    case 'hpMax': return <Heart aria-hidden="true" style={style} />;
    case 'damage': return <ElementIcon name="resisted" size={size} />;
    case 'condition': return <ElementIcon name="immune" size={size} />;
    case 'curse': return <CastSymbol name="Bestow Curse" className={size > 14 ? 'size-4' : 'size-3.5'} />;
    // Narrower in ink than the others: drawn up so its larger side is theirs.
    default: return <ChartNoAxesColumn aria-hidden="true" style={style} viewBox="1.2 1.2 21.6 21.6" />;
  }
}
