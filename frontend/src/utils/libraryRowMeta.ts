// Added for Mistwarden on 2026-12-12.
// ============================================
// What the Options rows (species, classes, feats) show on their second line, and
// where a Library row draws the hairline between two of its columns. Kept apart
// from libraryRowContent.ts, which holds the other tabs' lines.
// ============================================

import type { Ability, CasterKind } from '@/utils/levelUp';
import type { SpeciesData, FeatData } from '@/types/characterOptions';

/** A thin space either side of the middle dot: "STR · CHA". */
export const ABILITY_SEPARATOR = ' · ';

const ABBREVIATIONS: Record<Ability, string> = {
  strength: 'STR', dexterity: 'DEX', constitution: 'CON', intelligence: 'INT', wisdom: 'WIS', charisma: 'CHA',
};

/** The three-letter code of an ability by its name ("Strength", "wisdom"); an unknown one is returned as it came, in capitals. */
export const abilityCode = (name: string) => ABBREVIATIONS[name.trim().toLowerCase() as Ability] ?? name.trim().toUpperCase();

/** Abilities as codes, each once, around the thin-spaced dot: "STR · CHA". */
export const formatAbilities = (abilities: readonly string[]) => [...new Set(abilities.filter((a) => a.trim()).map(abilityCode))].join(ABILITY_SEPARATOR);

/** The twelve SRD classes' primary abilities (a class row stores none), by lower-case name. */
const SRD_PRIMARY: Record<string, Ability[]> = {
  barbarian: ['strength'], bard: ['charisma'], cleric: ['wisdom'], druid: ['wisdom'], fighter: ['strength', 'dexterity'], monk: ['dexterity', 'wisdom'],
  paladin: ['strength', 'charisma'], ranger: ['dexterity', 'wisdom'], rogue: ['dexterity'], sorcerer: ['charisma'], warlock: ['charisma'], wizard: ['intelligence'],
};

/** A class's primary abilities: the SRD's own by name, else its spellcasting ability, else none (an empty column). */
export function classPrimary(row: { name: string; source: string; progression: { spellcastingAbility?: Ability } }): string {
  // By name from any source, as the class icons are: a book's Fighter has the SRD Fighter's abilities.
  const srd = SRD_PRIMARY[row.name.trim().toLowerCase()];
  return formatAbilities(srd ?? (row.progression.spellcastingAbility ? [row.progression.spellcastingAbility] : []));
}

export const CASTER_WORDS: Record<CasterKind, string> = { none: 'No spells', half: 'Half caster', 'half-up': 'Half caster, rounded up', full: 'Full caster', third: 'Third caster', pact: 'Pact magic' };

/** What a species without a size is shown as. */
export const DEFAULT_SIZE = 'Medium';

/** A species' size: its first size word as written, DEFAULT_SIZE for one with none. */
export function speciesSize(size: string | undefined): string {
  const word = /\b(tiny|small|medium|large|huge|gargantuan)\b/i.exec(size ?? '')?.[1];
  return word ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase() : DEFAULT_SIZE;
}

const MOVES: Record<string, string> = { flying: 'Fly', fly: 'Fly', swimming: 'Swim', swim: 'Swim', climbing: 'Climb', climb: 'Climb', burrowing: 'Burrow', burrow: 'Burrow' };
const SENSE = /darkvision|blindsight|tremorsense|truesight/i;

/**
 * A species' first notable movement ("Fly 50 ft", read from a trait's text, as a species stores no other speed than walking) or else its first sense
 * ("Darkvision"); an empty string for neither.
 */
export function speciesSpecial(data: Pick<SpeciesData, 'traits' | 'darkvision'>, featureTexts: Record<string, string> | null): string {
  for (const text of Object.values(featureTexts ?? {})) {
    const move = /\b(flying|fly|swimming|swim|climbing|climb|burrowing|burrow)\s+speed\s+of\s+(\d+)\s*(?:feet|foot|ft)/i.exec(text);
    if (move) return `${MOVES[move[1].toLowerCase()]} ${move[2]} ft`;
  }
  return (data.traits ?? []).find((t) => SENSE.test(t)) ?? (data.darkvision ? 'Darkvision' : '');
}

const NO_PREREQUISITE = 'No prerequisite';
const LOWER_FIRST = /^(proficiency|ability|the ability|spellcasting|a level|level)\b/i;

/** "Strength 13 or higher" is "Requires STR 13"; nothing is "No prerequisite". */
export function prerequisiteText(prerequisite: string | undefined): string {
  const text = (prerequisite ?? '').trim();
  if (!text) return NO_PREREQUISITE;
  const names = 'strength|dexterity|constitution|intelligence|wisdom|charisma';
  // "Intelligence or Wisdom 13 or higher" is "INT or WIS 13".
  const short = text.replace(new RegExp(`\\b((?:${names})(?:\\s+(?:or|and)\\s+(?:${names}))*)\\s+(\\d+)(?:\\s+or\\s+(?:higher|more))?`, 'gi'),
    (_, list: string, n: string) => `${list.replace(new RegExp(names, 'gi'), abilityCode)} ${n}`);
  return `Requires ${LOWER_FIRST.test(short) ? short.charAt(0).toLowerCase() + short.slice(1) : short}`;
}

/** A feat's line: its prerequisite, then an ability score it raises ("+1 INT or WIS"). */
export function featMeta(data: Pick<FeatData, 'prerequisite' | 'abilityBonus'>): string {
  const bonus = data.abilityBonus;
  const raises = bonus && bonus.from.length > 0 ? `+${bonus.value} ${bonus.from.map(abilityCode).join(' or ')}` : '';
  return [prerequisiteText(data.prerequisite), raises].filter(Boolean).join(' · ');
}

/**
 * Where a row's second line draws a hairline: in front of a column that has a value, and only when an earlier column has one. So none stands
 * in front of an empty column, none after the last value, and none in front of the first.
 */
export const separators = (cells: readonly string[]): boolean[] => cells.map((cell, i) => i > 0 && cell !== '' && cells.slice(0, i).some((c) => c !== ''));
