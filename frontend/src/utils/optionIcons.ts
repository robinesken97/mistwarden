// Added for Mistwarden on 2026-12-12.
// ============================================
// Which line icon an Options row gets (components/campaign/OptionIcon.tsx draws
// it) and the ring colour of each tab. The twelve SRD classes and the nine SRD
// species have an icon each, found by name; every other row, an imported
// book's included, has its tab's generic one.
// ============================================

import type { OptionKind } from '@/utils/libraryRowContent';

export const SRD_CLASS_NAMES = ['barbarian', 'bard', 'cleric', 'druid', 'fighter', 'monk', 'paladin', 'ranger', 'rogue', 'sorcerer', 'warlock', 'wizard'] as const;
export const SRD_SPECIES_NAMES = ['dragonborn', 'dwarf', 'elf', 'gnome', 'half-elf', 'half-orc', 'halfling', 'human', 'tiefling'] as const;

const NAMED: Partial<Record<OptionKind, readonly string[]>> = { class: SRD_CLASS_NAMES, species: SRD_SPECIES_NAMES };

/** An icon's key: "class:wizard" for an SRD class by name, else the generic "class". Only a row of the SRD is matched by name. */
export function optionIconKey(kind: OptionKind, name: string, source: string): string {
  const slug = name.trim().toLowerCase().replace(/\s+/g, '-');
  return source === 'srd' && NAMED[kind]?.includes(slug) ? `${kind}:${slug}` : kind;
}

/** The ring of each tab's rows. */
export const OPTION_RING: Record<OptionKind, string> = {
  species: '#6f9a5a', class: '#8a6fc9', background: '#4f9aa8', feat: '#c9a24f', condition: '#c9605a',
};
