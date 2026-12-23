// Added for Mistwarden on 2026-12-23.
/** Which of the four tabs the sheet has, and the Effects tab's count. */

import { innateEntries } from '@/components/character-sheets/fifth-edition/components/SpellcastingBlock';
import { hasSpellcasting } from '@/utils/rules/fifthEdition';
import type { SheetTabId } from '../types';
import type { SheetCore } from './core';

export interface TabModel {
  id: SheetTabId;
  label: string;
  badge?: string;
}

export function tabModel({ data, mods }: SheetCore, effects: number): TabModel[] {
  const spells = hasSpellcasting(data) || innateEntries(data).length > 0;
  const count = effects + mods.conditions.length + ((data.exhaustionLevel ?? 0) > 0 ? 1 : 0);
  return [
    { id: 'sheet', label: 'Sheet' },
    { id: 'inventory', label: 'Inventory' },
    ...(spells ? [{ id: 'spells' as const, label: 'Spells' }] : []),
    { id: 'effects', label: 'Effects', ...(count > 0 && { badge: String(count) }) },
  ];
}
