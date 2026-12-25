// Added for Mistwarden on 2026-12-25.
/**
 * What the feat picker says about a library feat for one character: whether its
 * prerequisite is met and whether it was taken before. SRD 5.1, "Feats": you
 * must meet a prerequisite to take a feat, and you can take each feat only once
 * unless its description says otherwise. A missing prerequisite warns and stays
 * choosable (the DM has the last word); what a sentence says is only judged
 * where it can be read.
 */

import type { SpeciesRow, FeatRow } from '@/types/characterOptions';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { innateSpells } from '@/utils/rules/effects/innate';
import { castingClasses } from '@/utils/rules/spellAbility';
import { FIFTH_EDITION_ABILITY_NAMES, sheetAbilityScore } from '@/utils/rules/fifthEdition';
import { readProficiencyGroups } from '@/utils/proficiencies';

const ABILITY = `(?:${FIFTH_EDITION_ABILITY_NAMES.join('|')})`;
const SCORE = new RegExp(`^(${ABILITY}(?:(?:,| or|, or) ${ABILITY})*) (\\d+) or higher$`);
const REPEATABLE = /\b(?:take|select|choose|gain) this feat (?:multiple times|more than once|twice|a second time)|\bcan be (?:taken|selected) (?:multiple times|more than once)/i;

/** False: the sheet does not meet it. True or undefined: met, or a sentence this cannot read. */
export function prerequisiteMet(prerequisite: string, sheet: FifthEditionCharacterData, speciesNames: readonly string[]): boolean | undefined {
  const text = prerequisite.trim().replace(/\.$/, '').toLowerCase();
  const score = SCORE.exec(text);
  if (score) {
    return score[1].split(/,? or |, /).some((name) => {
      const key = name as (typeof FIFTH_EDITION_ABILITY_NAMES)[number];
      return sheetAbilityScore(sheet, key, sheet.stats?.[key]?.score ?? 10) >= Number(score[2]);
    });
  }
  const armor = /^proficiency with (light|medium|heavy) armor$/.exec(text);
  if (armor) return new RegExp(`\\b(?:${armor[1]}|all)\\b`, 'i').test(readProficiencyGroups(sheet).armor);
  if (/^proficiency with (?:a |at least one )?martial weapons?$/.test(text)) return /\bmartial\b/i.test(readProficiencyGroups(sheet).weapons);
  if (/^(?:the )?ability to cast (?:at least one|a) spell$|^spellcasting$/.test(text)) {
    const { cantrips, spells, slots } = sheet.spellcasting ?? {};
    return !!(cantrips?.length || spells?.length || Object.values(slots ?? {}).some((s) => (s as { total?: number }).total! > 0) || castingClasses(sheet).length || innateSpells(sheet).length);
  }
  // A species or a choice of species: every part must be one the library knows.
  const wanted = text.split(/\s*(?:,|\bor\b)\s*/).map((part) => part.replace(/^an? /, '')).filter(Boolean);
  const known = new Set(speciesNames.map((n) => n.toLowerCase()));
  if (!wanted.length || !wanted.every((part) => known.has(part))) return undefined;
  const race = ` ${(sheet.race ?? '').trim().toLowerCase()} `;
  return wanted.some((part) => race.includes(` ${part} `));
}

export interface FeatStanding {
  unmet: boolean;
  taken: boolean;
  /** Taken, and its readable text does not allow it again. */
  blocked: boolean;
}

/** `own`: the name in the slot being filled, which the sheet may hold already (the builder's preview). */
export function featStanding(row: FeatRow, sheet: FifthEditionCharacterData, speciesNames: readonly string[], own?: string): FeatStanding {
  const name = row.name.trim().toLowerCase();
  const held = (sheet.featuresAndTraits ?? []).filter((f) => {
    if (typeof f === 'string') return f.trim().toLowerCase() === name;
    return (!f.origin || f.origin.kind === 'feat') && f.name.trim().toLowerCase() === name;
  }).length - (own?.trim().toLowerCase() === name ? 1 : 0);
  const taken = held > 0;
  return {
    unmet: !!row.data.prerequisite && prerequisiteMet(row.data.prerequisite, sheet, speciesNames) === false,
    taken,
    blocked: taken && !!row.description && !REPEATABLE.test(row.description),
  };
}

/** Every species and subspecies of the library, as a prerequisite may name them. */
export const speciesNamesOf = (rows: readonly SpeciesRow[]): string[] => rows.flatMap((s) => [s.name, ...s.data.subspecies.map((x) => x.name)]);
