// Added for Mistwarden on 2026-12-26.
/**
 * A stat block's `growth` (backend/src/utils/companionGrowth.ts) as the creature editor's text fields hold it: each number as
 * the importer's trait writes it ("11 + PB", "5 x ranger level"), read back with the same reader. A field left as it was opened
 * keeps the stored formula, also one no text can write (a table, a minimum), so an unchanged save changes nothing.
 */

import { readFormulaText } from './formulaText';
import { ABILITY_KEYS, FIFTH_EDITION_ABILITY_NAMES } from './rules/fifthEdition';
import type { Formula } from './rules/effects/model';

export const GROWTH_FIELDS = [['ac', 'Armor class'], ['hpMax', 'Hit points'], ['attack', 'Attack bonus'], ['saveDc', 'Save DC'], ['damage', 'Damage bonus']] as const;
export type GrowthKey = (typeof GROWTH_FIELDS)[number][0];
export type CompanionGrowth = Partial<Record<GrowthKey, Formula>> & { owner?: string };
export type GrowthDrafts = Record<GrowthKey, string> & { owner: string };

/** The text of a formula that reads back as it, or null. */
export function formulaText(formula: Formula): string | null {
  if (typeof formula === 'number') return String(formula);
  if ('sum' in formula) {
    const terms = formula.sum.map(formulaText);
    return terms.some((t) => t === null) ? null : terms.join(' + ');
  }
  const times = (n?: number) => (n && n > 1 ? `${n} x ` : '');
  const only = (...keys: string[]) => Object.keys(formula).every((k) => keys.includes(k));
  if ('proficiency' in formula) return only('proficiency', 'times') ? `${times(formula.times)}PB` : null;
  if ('totalLevel' in formula) return only('totalLevel', 'times') ? `${times(formula.times)}level` : null;
  if ('ability' in formula) {
    const name = FIFTH_EDITION_ABILITY_NAMES[ABILITY_KEYS.indexOf(formula.ability)];
    return only('ability') ? `${name.replace(/^./, (c) => c.toUpperCase())} modifier` : null;
  }
  return only('class', 'times') ? `${times(formula.times)}${formula.class} level` : null;
}

export function growthDrafts(growth: CompanionGrowth | undefined): GrowthDrafts {
  const text = (key: GrowthKey) => (growth?.[key] === undefined ? '' : formulaText(growth[key]!) ?? '');
  return { ac: text('ac'), hpMax: text('hpMax'), attack: text('attack'), saveDc: text('saveDc'), damage: text('damage'), owner: growth?.owner ?? '' };
}

/**
 * The growth to save: the stored one where nothing was changed, undefined where nothing is left, or the label of the first field
 * whose text is no number the app reads.
 */
export function growthFromDrafts(stored: CompanionGrowth | undefined, drafts: GrowthDrafts): { growth: CompanionGrowth | undefined } | { unread: string } {
  const opened = growthDrafts(stored);
  if (Object.entries(drafts).every(([key, value]) => value === opened[key as keyof GrowthDrafts])) return { growth: stored };
  const growth: CompanionGrowth = {};
  for (const [key, label] of GROWTH_FIELDS) {
    const text = drafts[key].trim();
    if (drafts[key] === opened[key]) {
      if (stored?.[key] !== undefined) growth[key] = stored[key];
    } else if (text) {
      const formula = readFormulaText(text);
      if (formula === null) return { unread: label };
      growth[key] = formula;
    }
  }
  if (drafts.owner) growth.owner = drafts.owner;
  return { growth: Object.keys(growth).length > 0 ? growth : undefined };
}
