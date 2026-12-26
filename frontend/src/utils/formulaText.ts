// Added for Mistwarden on 2026-12-25.
/**
 * A number as a book's text writes it, read into a Formula (rules/effects/model.ts): "13 + PB", "5 plus five times your ranger
 * level", "Wisdom modifier + proficiency bonus". Null for anything else: nothing is guessed, and the text stays text.
 */

import { ABILITY_KEYS, FIFTH_EDITION_ABILITY_NAMES } from './rules/fifthEdition';
import type { Formula } from './rules/effects/model';

const WORDS: Record<string, number> = { twice: 2, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
/** The most characters a formula's text is read of. */
const TEXT_MAX = 200;
/** Words before "level" that name no class: a level this cannot read. */
const NO_CLASS = /\b(?:half|third|quarter|spell|slot|cast|casting|creature|monster|challenge|this|that|each|every|per)\b/;
/** Whose number it is says nothing: a formula is read on one sheet. */
const OWNER = String.raw`(?:(?:(?:the |its )?(?:owner|summoner)'s|the|your|its|his|her|their)\s+)?`;
const TIMES = new RegExp(String.raw`^(?:(\d{1,3}|${Object.keys(WORDS).filter((w) => w !== 'twice').join('|')})\s*(?:x|×|\*|times)|(twice))\s+(.+)$`, 'i');

function readTerm(raw: string): Formula | null {
  let text = raw.trim();
  if (/^\d{1,3}$/.test(text)) return Number(text);
  const many = TIMES.exec(text);
  const times = many ? (many[2] ? 2 : WORDS[many[1].toLowerCase()] ?? Number(many[1])) : 1;
  if (many) text = many[3];
  const own = new RegExp(`^${OWNER}(.+)$`, 'i').exec(text);
  const what = (own?.[1] ?? text).trim().toLowerCase();
  const more = times > 1 ? { times } : {};
  if (times < 1) return null;
  if (what === 'pb' || what === 'proficiency bonus') return times <= 4 ? { proficiency: true, ...more } : null;
  const level = /^(?:([a-z][a-z' -]{1,38}?)\s+)?level$/.exec(what);
  if (level) {
    if (level[1] && NO_CLASS.test(level[1])) return null;
    if (level[1] && level[1] !== 'character') return times <= 100 ? { class: level[1], ...more } : null;
    return times <= 10 ? { totalLevel: true, ...more } : null;
  }
  const ability = /^([a-z]+)(?:\s+modifier)?$/.exec(what)?.[1];
  const at = FIFTH_EDITION_ABILITY_NAMES.findIndex((name) => name === ability);
  return at >= 0 && times === 1 && what.endsWith('modifier') ? { ability: ABILITY_KEYS[at] } : null;
}

/** The formula of a text, or null: up to four terms joined by "+" or "plus". */
export function readFormulaText(text: string): Formula | null {
  const plain = text.replace(/[*_]/g, '').replace(/’/g, "'").replace(/\s+/g, ' ').trim().replace(/\.$/, '');
  if (!plain || plain.length > TEXT_MAX) return null;
  const terms = plain.split(/\s*\+\s*|\s+plus\s+/i).map(readTerm);
  if (terms.length > 4 || terms.some((t) => t === null)) return null;
  return terms.length === 1 ? terms[0] : { sum: terms as Formula[] };
}

/** A companion's number (utils/companionGrowth.ts): a formula replaces the printed one, `add` is added to it, `atLeast` takes the higher of both. */
export type GrowthFormula = Formula | { add: Formula } | { atLeast: Formula };

/** As readFormulaText, with the two words a growth has: "+ PB" adds, "at least 4 x ranger level" takes the higher one. */
export function readGrowthFormula(text: string): GrowthFormula | null {
  const [, word, rest] = /^(\+|at least\b)?\s*([\s\S]*)$/i.exec(text.replace(/[*_]/g, '').trim())!;
  const formula = readFormulaText(rest);
  if (formula === null || !word) return formula;
  return word === '+' ? { add: formula } : { atLeast: formula };
}
