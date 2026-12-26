// Added for Mistwarden on 2026-12-20.
// What a game element named in a calculation is, so one lookup gives it its symbol (components/ui/TermParts.tsx): an item's kind
// (the library's item symbols), a class feature's class (its symbol until the feature has its own, rules §4). The makers of the terms
// (rules/fifthEdition.ts, rules/effects/) know the source and say it; a name alone is read here, as the SRD tables know it.

// A twin file (backend/src/utils/termElement.ts, byte for byte, kept by the parity test beside effectsParity): relative imports only.
import { srdArmorByName } from './rules/fifthEdition';
import { srdWeaponByName } from './rules/effects/attacks';
import { mappingKeyParts, srdMappingByName } from './rules/effects/srdFeatures';

/** The library's item symbols (components/ui/ItemKindIcon draws them). */
export const ITEM_KIND_SYMBOLS = ['weapon', 'bow', 'armor', 'wondrous', 'shield', 'potion', 'scroll', 'ring', 'rod', 'staff', 'wand', 'gear', 'tool', 'mount', 'vehicle', 'trade', 'condition'] as const;
export type ItemKindSymbol = (typeof ITEM_KIND_SYMBOLS)[number];

/**
 * The library symbol of an item by its name: armor and shield and weapons by the SRD tables, a ring, rod, staff, wand, potion and scroll by their
 * word, any other magic item a wondrous one.
 * shortcut: a name, not the row's own `kind`; an effect's source (EffectSource) carries no item kind. Pass the kind once a source does.
 */
export function itemKindOf(name: string): ItemKindSymbol {
  const plain = name.replace(/\s*\([^)]*\)\s*$/, '').trim();
  const armor = srdArmorByName(plain);
  if (armor) return armor.kind === 'shield' ? 'shield' : 'armor';
  if (srdWeaponByName(plain)) return 'weapon';
  const word = /\b(ring|rod|staff|wand|potion|scroll)\b/i.exec(plain)?.[1]?.toLowerCase();
  return (word as ItemKindSymbol | undefined) ?? 'wondrous';
}

/** The class of each SRD 5.1 subclass, by its name in the feature tables. */
const SUBCLASS_OF: Readonly<Record<string, string>> = {
  'path of the berserker': 'barbarian', 'college of lore': 'bard', 'life domain': 'cleric', 'circle of the land': 'druid', champion: 'fighter', 'way of the open hand': 'monk',
  'oath of devotion': 'paladin', hunter: 'ranger', thief: 'rogue', 'draconic bloodline': 'sorcerer', fiend: 'warlock', 'the fiend': 'warlock', /** The tables' key for a patron under any name: the Fiend's two. */ '*': 'warlock', 'school of evocation': 'wizard',
};

/**
 * A feature's symbol source: `class:<name>` for a class's or its subclass's feature (the class's symbol), the kind alone (`species`, `background`, `feat`)
 * for the others, undefined for a name the SRD tables do not know (it then stands as words, and is on the exceptions list).
 */
export function featureSourceOf(name: string): string | undefined {
  const found = srdMappingByName(name, ['class', 'subclass', 'species', 'background', 'feat']);
  if (!found) return undefined;
  const { kind, owner } = mappingKeyParts(found.key);
  const cls = kind === 'class' ? owner : kind === 'subclass' ? SUBCLASS_OF[owner] : undefined;
  return cls ? `class:${cls}` : kind;
}
