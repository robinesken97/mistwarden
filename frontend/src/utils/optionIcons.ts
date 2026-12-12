// Added for Mistwarden on 2026-12-12.
// ============================================
// Which line icon an Options row gets (components/campaign/OptionIcon.tsx draws
// it) and the ring colour of each tab. The nine SRD species have an icon each,
// found by name whatever the row's source (an imported book's "Elf" too); every
// other name has its tab's generic one. Classes keep the Library's class
// symbols (utils/libraryRowContent.ts, classPicture).
// ============================================

import type { OptionKind } from '@/utils/libraryRowContent';

export const SRD_SPECIES_NAMES = ['dragonborn', 'dwarf', 'elf', 'gnome', 'half-elf', 'half-orc', 'halfling', 'human', 'tiefling'] as const;

/** An icon's key: "species:elf" for an SRD species by name, case and source aside, else the generic "species". */
export function optionIconKey(kind: OptionKind, name: string): string {
  const slug = name.trim().toLowerCase().replace(/\s+/g, '-');
  return kind === 'species' && (SRD_SPECIES_NAMES as readonly string[]).includes(slug) ? `${kind}:${slug}` : kind;
}

/** The ring of each tab's rows. */
export const OPTION_RING: Record<OptionKind, string> = {
  species: '#6f9a5a', class: '#8a6fc9', background: '#4f9aa8', feat: '#c9a24f', condition: '#c9605a',
};
