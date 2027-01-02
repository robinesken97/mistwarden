// Added for Mistwarden on 2026-12-26.
/**
 * A stat block's `growth` (backend/src/utils/companionGrowth.ts) as the creature editor's text fields hold it: each number as
 * the importer's trait writes it ("+ PB", "at least 4 x Ranger level"), read back with the same reader. A field left as it was
 * opened keeps the stored formula, also one no text can write (a table, a minimum), so an unchanged save changes nothing.
 */

import { readGrowthFormula, type GrowthFormula } from './formulaText';
import { ABILITY_KEYS, ANY_CLASS, FIFTH_EDITION_ABILITY_NAMES } from './rules/fifthEdition';
import type { Formula } from './rules/effects/model';
import type { CreatureBoon } from './rules/effects/summonBuff';

export const GROWTH_FIELDS = [['ac', 'Armor class'], ['hpMax', 'Hit points'], ['attack', 'Attack bonus'], ['saveDc', 'Save DC'], ['damage', 'Damage bonus'], ['saves', 'Saving throws']] as const;
export type GrowthKey = (typeof GROWTH_FIELDS)[number][0];
/** `printed`: what stood there before a number grew; the server's (utils/companionPrinted.ts), only carried here. */
export type CompanionGrowth = Partial<Record<GrowthKey, GrowthFormula>> & { owner?: string; printed?: Partial<Record<GrowthKey, number | null | Array<[number, number]>>>; boons?: CreatureBoon[]; bond?: CompanionBond };
/** How it acts beside its owner (backend/src/utils/companionGrowth.ts). */
export interface CompanionBond { turn?: 'owner'; command?: 'bonus'; returns?: 'long' }
/** What binds it, in words, as the creature's sheet lists it. */
export const bondWords = (bond: CompanionBond | undefined): string[] => [
  ...(bond?.turn ? ['acts right after its owner'] : []), ...(bond?.command ? ["acts for its owner's bonus action, else it moves and dodges"] : []), ...(bond?.returns ? ['whole again after a long rest'] : []),
];
export type GrowthDrafts = Record<GrowthKey, string> & { owner: string } & Record<keyof CompanionBond, boolean>;
/** What a field shows for a stored formula no text writes (JSON, a level table): it is kept, or removed. */
export const IMPORTED = 'Set by an import.';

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
  if ('best' in formula) return null;
  return only('class', 'times') ? `${times(formula.times)}${formula.class === ANY_CLASS ? '' : `${formula.class.replace(/(^|[ -])[a-z]/g, (c) => c.toUpperCase())} `}level` : null;
}

/** A field's text for a stored number: with its word, and only where that reads back. */
function growthText(value: GrowthFormula): string {
  const [word, formula]: [string, Formula] = typeof value === 'object' && 'add' in value ? ['+ ', value.add]
    : typeof value === 'object' && 'atLeast' in value ? ['at least ', value.atLeast] : ['', value];
  const text = formulaText(formula);
  return text === null || readGrowthFormula(word + text) === null ? IMPORTED : word + text;
}

export function growthDrafts(growth: CompanionGrowth | undefined): GrowthDrafts {
  const text = (key: GrowthKey) => (growth?.[key] === undefined ? '' : growthText(growth[key]!));
  return { ac: text('ac'), hpMax: text('hpMax'), attack: text('attack'), saveDc: text('saveDc'), damage: text('damage'), saves: text('saves'), owner: growth?.owner ?? '', turn: !!growth?.bond?.turn, command: !!growth?.bond?.command, returns: !!growth?.bond?.returns };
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
      const formula = readGrowthFormula(text);
      if (formula === null) return { unread: label };
      growth[key] = formula;
    }
  }
  if (drafts.owner) growth.owner = drafts.owner;
  if (drafts.turn || drafts.command || drafts.returns) growth.bond = { ...(drafts.turn && { turn: 'owner' }), ...(drafts.command && { command: 'bonus' }), ...(drafts.returns && { returns: 'long' }) };
  if (Object.keys(growth).length === 0) return { growth: undefined };
  return { growth: { ...growth, ...(stored?.printed && { printed: stored.printed }) } };
}
