// Added for Mistwarden on 2026-12-23.
/** Which of the four tabs the sheet has, and the Effects tab's count. */

import { innateEntries } from '@/components/character-sheets/fifth-edition/components/SpellcastingBlock';
import type { EffectView } from '@/types/effects';
import { hasSpellcasting } from '@/utils/rules/fifthEdition';
import { effectCount } from '../tab-effects/model';
import type { SheetTabId } from '../types';
import type { SheetCore } from './core';

export interface TabModel {
  id: SheetTabId;
  label: string;
  badge?: string;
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
