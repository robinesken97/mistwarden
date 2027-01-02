// Added for Mistwarden on 2026-12-25.
/**
 * The clear rule terms in the text of a spell, feature, item or stat block, for the symbols drawn before them
 * (components/ui/RuleText.tsx). A text is cut into parts that join to the same text again: nothing is rewritten. A word that could
 * mean something else stays text ("fire a bolt", "an invisible barrier"): unsure means no symbol.
 *
 * Rules reference: SRD 5.1, the damage types, the conditions of Appendix PH-A, Actions in Combat, Resting, Concentration.
 */

import { DAMAGE_TYPES, type DamageType } from '@/utils/rules/effects/model';
import type { Ability } from '@/utils/levelUp';
import type { BreakdownTerm } from '@/utils/rules/fifthEdition';

export type RuleAction = 'action' | 'bonus' | 'reaction' | 'dash' | 'disengage' | 'dodge' | 'help' | 'hide' | 'ready' | 'search' | 'attack';

export type RuleTerm =
  | { kind: 'damage'; key: DamageType }
  | { kind: 'ability'; key: Ability }
  | { kind: 'action'; key: RuleAction }
  /** `key`: the condition's own name ("prone", "exhaustion"). */
  | { kind: 'condition'; key: string }
  /** `heal`: its sentence says "regain". */
  | { kind: 'hitPoints'; key: 'heal' | 'plain' }
  | { kind: 'rest'; key: 'short' | 'long' }
  | { kind: 'advantage'; key: 'advantage' | 'disadvantage' }
  /** Words a figure of the sheet stands behind (RuleFigures), no symbol of their own. */
  | { kind: 'castingModifier' | 'spellAttack'; key?: undefined }
  /** `dice`: with their count ("2d8 + 3"); `die`: a die alone ("a d20"). */
  | { kind: 'dice' | 'die' | 'distance' | 'save' | 'armorClass' | 'spellSlot' | 'concentration'; key?: undefined };

/** The sheet's numbers for what a spell's text only names: said once each, right behind the words (Robin 25.12.: the calculation in the description). */
export interface RuleFigures {
  /** "your spellcasting ability modifier": the ability's modifier, and what features add to a heal. */
  modifier?: readonly BreakdownTerm[];
  /** "a ranged spell attack". */
  attack?: readonly BreakdownTerm[];
  /** "a Dexterity saving throw": "DC 14", never behind another ability's save or "all saving throws". */
  save?: { ability: string; text: string };
  /** "8d6 fire damage", where a feature adds to it; never behind "resistance to fire damage". */
  damage?: Partial<Record<DamageType, readonly BreakdownTerm[]>>;
}

export type RuleTextPart = { text: string; term?: RuleTerm; figure?: string | readonly BreakdownTerm[] };

interface Found { start: number; end: number; term: RuleTerm }

const ABILITIES: readonly Ability[] = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];
const KNOWN_ACTIONS = ['dash', 'disengage', 'dodge', 'help', 'hide', 'ready', 'search', 'attack'];

/** "A noun", "A or B noun", "A, B, and C noun": without its "and" or "or" a list is none ("if you are cold, fire damage"). */
const listBefore = (word: string, noun: string) => String.raw`\b(?:${word}(?:,\s+${word})*,?\s+(?:and|or)\s+)?${word}\s+${noun}\b`;
const oneOf = (words: readonly string[]) => `(?:${words.join('|')})`;

const DAMAGE = oneOf(DAMAGE_TYPES);
const ACTION = oneOf(KNOWN_ACTIONS);

/** Every word of `word` in a list is a term of its own; the last one takes the list's noun along ("fire damage"). */
function listRule(pattern: string, word: string, term: (key: string) => RuleTerm): (text: string) => Found[] {
  const list = new RegExp(pattern, 'gi');
  const each = new RegExp(String.raw`\b${word}`, 'gi');
  return (text) => [...text.matchAll(list)].flatMap((match) => {
    const words = [...match[0].matchAll(each)];
    return words.map((w, i) => ({
      start: match.index + w.index,
      end: match.index + (i === words.length - 1 ? match[0].length : w.index + w[0].length),
      term: term(/^\w+/.exec(w[0])![0].toLowerCase()),
    }));
  });
}

function rule(pattern: RegExp, term: (match: RegExpExecArray, text: string) => RuleTerm): (text: string) => Found[] {
  return (text) => [...text.matchAll(pattern)].map((m) => ({ start: m.index, end: m.index + m[0].length, term: term(m, text) }));
}

// A sentence ends at its mark before a capital ("30 ft. of" goes on), or with its paragraph.
const SENTENCE_END = /[.!?][)"'\u2019\u201d]*\s+(?=["'(\u2018\u201c]?[A-Z])|\n(?=\s*(?:\n|[A-Z*\u2022-]))/g;

function sentenceAt(text: string, at: number): string {
  let start = 0;
  for (const end of text.matchAll(SENTENCE_END)) {
    if (end.index >= at) return text.slice(start, end.index);
    start = end.index + end[0].length;
  }
  return text.slice(start);
}

const RULES: ReadonlyArray<(text: string) => Found[]> = [
  listRule(listBefore(DAMAGE, 'damage'), String.raw`${DAMAGE}\b(?:\s+damage\b)?`, (key) => ({ kind: 'damage', key: key as DamageType })),
  // Dice with their count. What is added is a number on the same line, never more dice or a distance.
  // A sign right before them goes with them ("+1d4"), so that their symbol keeps its distance (RuleText).
  rule(/(?:(?<![^\s(])[+\u2212-])?(?<![\w.])\d+d(?:4|6|8|10|12|20|100)\b(?:[ \t\u00a0]*[+\u2212-][ \t\u00a0]*\d+\b(?!\s*(?:-|feet\b|foot\b|ft\b)))?/gi, () => ({ kind: 'dice' })),
  rule(/(?<![\w.+\u2212-])d(?:4|6|8|10|12|20|100)s?\b/g, () => ({ kind: 'die' })),
  rule(/(?<![\w.,/\u2013-])(?:\d{1,3}(?:,\d{3})+|\d+)(?:\s*[/\u2013-]\s*\d+)?(?:-(?:foot|feet|ft)\b\.?(?:-[a-z0-9]+)*(?:\s+(?:radius|diameter|cone|cube|cylinder|line|sphere|square)\b)?|\s+(?:feet|foot)\b|\s*ft\b\.?)/gi, () => ({ kind: 'distance' })),
  listRule(listBefore(String.raw`${oneOf(ABILITIES)}(?:\s+\([^()\n]{1,40}\))?`, String.raw`(?:saving\s+throws?|checks?|scores?|modifiers?)`), String.raw`${oneOf(ABILITIES)}\b`, (key) => ({ kind: 'ability', key: key as Ability })),
  // The short names, where a feature's line says them (itemEffects.ts modifierTitle): "+1 to WIS save".
  rule(/\b(?:STR|DEX|CON|INT|WIS|CHA)\s+(?:saves?|checks?|saving\s+throws?)\b/g, (m) => ({ kind: 'ability', key: ABILITIES.find((a) => a.startsWith(m[0].slice(0, 3).toLowerCase()))! })),
  rule(/\bsaving\s+throws?\b/gi, () => ({ kind: 'save' })),
  rule(/\bbonus\s+actions?\b/gi, () => ({ kind: 'action', key: 'bonus' })),
  // "A chemical reaction" is none, "an extra reaction" is one.
  rule(/(?<!\ban?\s+(?!(?:additional|extra|single|special)\b)\w+\s+)\breactions?\b/gi, () => ({ kind: 'action', key: 'reaction' })),
  rule(/(?<=\b(?:an|your)\s+)action\b(?!\s+surge\b)/gi, () => ({ kind: 'action', key: 'action' })),
  listRule(String.raw`(?<=\bthe\s+)${listBefore(ACTION, 'action')}`, String.raw`${ACTION}\b`, (key) => ({ kind: 'action', key: key as RuleAction })),
  rule(/\b(?:blinded|charmed|deafened|exhaustion|frightened|grappled|incapacitated|paralyzed|petrified|restrained|stunned|unconscious)\b|\bprone\b(?!\s+to\b)/gi, (m) => ({ kind: 'condition', key: m[0].toLowerCase() })),
  // "A poisoned dagger" is no condition, "a poisoned creature" has it.
  rule(/(?<!\b(?:an?|the)\s+)\bpoisoned\b|\bpoisoned\b(?=\s+(?:condition|creatures?|targets?|characters?)\b)/gi, () => ({ kind: 'condition', key: 'poisoned' })),
  // "An invisible barrier" is no condition: only what someone is or becomes, or the condition by its name.
  rule(/(?<=\b(?:is|are|be|being|been|becomes?|becoming|turn(?:s|ed|ing)?|remains?|while)\s+)invisible\b|(?<=\bthe\s+)invisible(?=\s+condition\b)/gi, () => ({ kind: 'condition', key: 'invisible' })),
  rule(/\bhit\s+points?\b/gi, (m, text) => ({ kind: 'hitPoints', key: /\bregain(?:s|ed|ing)?\b/i.test(sentenceAt(text, m.index)) ? 'heal' : 'plain' })),
  rule(/\barmor\s+class\b(?:\s+\(AC\))?/gi, () => ({ kind: 'armorClass' })),
  rule(/\bAC\b/g, () => ({ kind: 'armorClass' })),
  // "A short or long rest" is one term, with the first one's symbol.
  rule(/\b(short|long)(?:\s+(?:or|and)\s+(?:a\s+)?(?:short|long))?\s+rests?\b/gi, (m) => ({ kind: 'rest', key: m[1]!.toLowerCase() as 'short' | 'long' })),
  // "Take advantage of", "to your advantage" are everyday words.
  rule(/(?<!\b(?:tak(?:e|es|ing|en)|took|your|their|its|an)\s+(?:full\s+)?)\b(?:dis)?advantage\b(?!\s+of\b)/gi, (m) => ({ kind: 'advantage', key: m[0].toLowerCase() as 'advantage' | 'disadvantage' })),
  rule(/\bspell\s+slots?\b/gi, () => ({ kind: 'spellSlot' })),
  // "A high concentration of salt" is an amount.
  rule(/(?<!\ban?\s+\w+\s+)\bconcentration\b(?!\s+of\b)/gi, () => ({ kind: 'concentration' })),
];

const FIGURE_RULES: typeof RULES = [
  rule(/\byour\s+spellcasting\s+(?:ability\s+)?modifier\b/gi, () => ({ kind: 'castingModifier' })),
  rule(/\b(?:ranged|melee)\s+spell\s+attacks?\b/gi, () => ({ kind: 'spellAttack' })),
];

/** The figure behind a term, taken out of `left`: each is said once in a text. */
function takeFigure({ text, term }: RuleTextPart, left: RuleFigures, afterDice: boolean): RuleTextPart['figure'] {
  const take = <K extends keyof RuleFigures>(key: K): RuleFigures[K] => { const value = left[key]; delete left[key]; return value; };
  if (term?.kind === 'castingModifier') return take('modifier');
  if (term?.kind === 'spellAttack') return take('attack');
  const saves = left.save && (term?.kind === 'ability' ? term.key.startsWith(left.save.ability.slice(0, 3).toLowerCase()) && /saving\s+throws?$/i.test(text) : term?.kind === 'save' && /throw$/i.test(text));
  if (saves) return take('save')?.text;
  if (afterDice && term?.kind === 'damage' && left.damage?.[term.key]) {
    const { [term.key]: found, ...rest } = left.damage;
    left.damage = rest;
    return found;
  }
  return undefined;
}

/** Part of a longer word ("accident-prone", "action-packed"): no term. Dice keep theirs ("1d8-1d4"). */
const inCompound = (text: string, { start, end, term }: Found) => term.kind !== 'dice' && (/[-\u2010\u2011]/.test(text[start - 1] ?? '') || /^[-\u2010\u2011]\w/.test(text.slice(end, end + 2)));

/** `text` in parts, in order; joined they are `text`. `figures`: what is still to be said of the sheet's numbers; what is said leaves it. */
export function cutRuleTerms(text: string, figures?: RuleFigures): RuleTextPart[] {
  // Where two overlap the earlier one holds: "Dexterity saving throw" is the ability's, not the save's as well.
  const found = (figures ? [...RULES, ...FIGURE_RULES] : RULES).flatMap((find) => find(text)).filter((f) => !inCompound(text, f)).sort((a, b) => a.start - b.start || b.end - a.end);
  const parts: RuleTextPart[] = [];
  let at = 0;
  for (const { start, end, term } of found) {
    if (start < at) continue;
    if (start > at) parts.push({ text: text.slice(at, start) });
    const part: RuleTextPart = { text: text.slice(start, end), term };
    const [dice, gap] = parts.slice(-2);
    const afterDice = parts[parts.length - 1]?.term?.kind === 'dice' || (dice?.term?.kind === 'dice' && !gap?.term && /^\s*$/.test(gap!.text));
    const figure = figures && takeFigure(part, figures, afterDice);
    parts.push(figure?.length ? { ...part, figure } : part);
    at = end;
  }
  if (at < text.length) parts.push({ text: text.slice(at) });
  return parts;
}
