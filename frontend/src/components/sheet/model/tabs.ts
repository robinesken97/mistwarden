// Added for Mistwarden on 2026-12-23.
/** Which of the four tabs the sheet has, and the Effects tab's count. */

import { innateEntries } from '@/components/character-sheets/fifth-edition/components/SpellcastingBlock';
import type { EffectView } from '@/types/effects';
import { inspirationCount } from '@/utils/inspiration';
import { hasSpellcasting } from '@/utils/rules/fifthEdition';
import { concentratingOn } from '@/utils/tokenStates';
import type { SheetTabId } from '../types';
import type { SheetCore } from './core';

export interface TabModel {
  id: SheetTabId;
  label: string;
  badge?: string;
}

/** What the Effects tab lists, counted: concentration, effects (the table's and the hand-written ones), conditions, exhaustion and inspiration. */
function effectCount({ data, mods, down }: SheetCore, effects: readonly EffectView[], characterId: string) {
  // Concentration and inspiration go with consciousness, as in the head's rings.
  const concentrating = !down && !!data.concentration?.spell;
  // Your own concentration's effect on yourself is the concentration's row: counted once.
  const applied = effects.filter((view) => !(concentrating && concentratingOn(view, { id: '', characterId })));
  return applied.length + (data.activeEffects?.length ?? 0) + mods.conditions.length + ((data.exhaustionLevel ?? 0) > 0 ? 1 : 0)
    + (concentrating ? 1 : 0) + (!down && inspirationCount(data.inspiration) > 0 ? 1 : 0);
}

export function tabModel(core: SheetCore, effects: readonly EffectView[], characterId: string): TabModel[] {
  const spells = hasSpellcasting(core.data) || innateEntries(core.data).length > 0;
  const count = effectCount(core, effects, characterId);
  return [
    { id: 'sheet', label: 'Sheet' },
    { id: 'inventory', label: 'Inventory' },
    ...(spells ? [{ id: 'spells' as const, label: 'Spells' }] : []),
    { id: 'effects', label: 'Effects', ...(count > 0 && { badge: String(count) }) },
  ];
}
