// Added for Mistwarden on 2026-12-26.
// Place area on an opened row: a button of its own, as it is the only thing such a row has besides what stands on it.

import { cloneElement, type ReactElement } from 'react';
import { Target } from 'lucide-react';
import Tooltip from '@/components/ui/Tooltip';
import { requestSpellArea, type SpellAoE } from '@/utils/spells';
import { SheetRowButton, type SheetRowProps } from './SheetRow';

export function PlaceAreaButton({ area, hint = 'Shows the area, spends nothing.' }: { area: SpellAoE; hint?: string }) {
  return (
    <Tooltip className="block! min-w-0 flex-1" side="bottom" content={hint}>
      <SheetRowButton data-tour="area-button" className="w-full px-2!" icon={Target} onClick={() => requestSpellArea(area)}>Place area</SheetRowButton>
    </Tooltip>
  );
}

/** A creature's row with its area to place on the map; `area` null: the row as it is. */
export default function AreaRow({ area, children }: { area: SpellAoE | null; children: ReactElement<SheetRowProps> }) {
  const { details } = children.props;
  if (!area || !details) return children;
  return cloneElement(children, { details: { ...details, actions: <div className="flex items-center gap-2">{details.actions}<PlaceAreaButton area={area} /></div> } });
}
