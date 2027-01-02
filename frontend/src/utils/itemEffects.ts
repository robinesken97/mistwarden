// Added for Mistwarden on 2026-12-25.
/**
 * An item's effects in words, and the fields of the window that writes one (components/campaign/ItemEffects.tsx).
 *
 * The window offers a setting only where the rules count it (rules/effects/evaluate.ts): a number waits for the armor worn and
 * nothing else, dice come only with a roll, and "against spells" is a save's. What it cannot show stays as it is stored.
 */

import type { DiceGroup } from '@/components/ui/DiceTerm';
import { DAMAGE_TYPES, DICE_SIDES, EFFECT_CONDITIONS, type DamageType, MOMENTS, USED_ACTIONS, type DiceFormula, type Effect, type EffectCondition, type Formula, type Knack, type Modifier, type RollSelector, type SENSES, type SpellMatch, type StatTarget, type Trigger, type When } from './rules/effects/model';
import { poisonClash } from './rules/effects/moments';
import { poisonEffect } from './rules/effects/poisons';
import type { BonusActionMove } from './rules/effects/bonusAttacks';
import { CONTEXT_WORDS } from './rules/effects/evaluate';
import { readFormulaText } from './formulaText';
import { formulaText } from './growthDrafts';
import { ABILITY_KEYS, FIFTH_EDITION_SKILLS } from './rules/fifthEdition';
import { INITIATIVE_ROLL } from './rules/initiative';
import { levelName } from './sheetMechanics';
import type { SpellKind } from './spellKinds';
import { rollHelps } from './tokenStates';

type Sense = (typeof SENSES)[number];
export type EffectKind = 'bonus' | 'set' | 'roll' | 'resist' | 'conditionImmunity' | 'sense' | 'natural1' | 'healDealt' | 'summonBuff' | 'itemGate' | 'poison';
/** What the window's first field offers, in the drawing's order. */
export const EFFECT_KINDS: ReadonlyArray<[EffectKind, string]> = [
  ['bonus', 'Bonus'], ['set', 'Set a value'], ['roll', 'Advantage or disadvantage'], ['resist', 'Damage resistance'], ['conditionImmunity', 'Condition immunity'], ['sense', 'Sense'], ['natural1', 'On a Natural 1'],
  ['healDealt', 'Healing on a hit'], ['summonBuff', 'Summoned creatures'], ['itemGate', 'Who can use it'], ['poison', 'Poison for a weapon'],
];

export type Option = [value: string, label: string];
const SHORT = (key: string) => key.toUpperCase();

/** What a bonus goes to. */
export const BONUS_TARGETS: ReadonlyArray<[StatTarget, string]> = [
  ['ac', 'Armor Class'], ['initiative', 'Initiative'], ['save.all', 'Every save'], ...ABILITY_KEYS.map((k) => [`save.${k}`, `${SHORT(k)} save`] as [StatTarget, string]),
  ['check.all', 'Every check'], ['attack.all', 'Attack rolls'], ['damage.all', 'Damage rolls'], ['spellDC', 'Spell save DC'], ['spellAttack', 'Spell attack'], ['speed.walk', 'Walking speed'], ['hpMax', 'Hit point maximum'],
];
/** What can be set to a number: the rest has no reader for it. */
export const SET_TARGETS: ReadonlyArray<[StatTarget, string]> = [
  ['ac', 'Armor Class'], ...ABILITY_KEYS.map((k) => [`score.${k}`, `${SHORT(k)} score`] as [StatTarget, string]),
  ['speed.fly', 'Flying speed'], ['speed.swim', 'Swimming speed'], ['speed.climb', 'Climbing speed'], ['speed.burrow', 'Burrowing speed'],
];
/** Targets the window does not offer and an item may hold all the same (the SRD's stones, a mapping). */
const OTHER_TARGETS: Partial<Record<string, string>> = {
  proficiencyBonus: 'Proficiency bonus', attunementMax: 'Attunement limit', carry: 'Carrying size', 'attack.melee': 'Melee attack rolls', 'attack.ranged': 'Ranged attack rolls', 'attack.spell': 'Spell attack rolls',
  'damage.melee': 'Melee damage rolls', 'damage.ranged': 'Ranged damage rolls', 'damage.spell': 'Spell damage rolls',
  ...Object.fromEntries(ABILITY_KEYS.map((k) => [`check.${k}`, `${SHORT(k)} checks`])),
};
const skillName = (key: string) => FIFTH_EDITION_SKILLS.find((s) => s.key === key)?.label ?? key;
export function targetLabel(target: string): string {
  const known = [...BONUS_TARGETS, ...SET_TARGETS].find(([t]) => t === target)?.[1] ?? OTHER_TARGETS[target];
  if (known) return known;
  const [group, key] = target.split('.');
  return group === 'skill' ? `${skillName(key)} checks` : group === 'passive' ? `Passive ${skillName(key)}` : target;
}

const rollKey = (on: RollSelector) => JSON.stringify([on.kind, on.ability ?? null, on.skill ?? null]);
const ROLLS: ReadonlyArray<[RollSelector, string]> = [
  [{ kind: 'save' }, 'Every save'], ...ABILITY_KEYS.map((ability) => [{ kind: 'save', ability }, `${SHORT(ability)} save`] as [RollSelector, string]),
  [{ kind: 'check' }, 'Every check'], ...ABILITY_KEYS.map((ability) => [{ kind: 'check', ability }, `${SHORT(ability)} checks`] as [RollSelector, string]),
  [{ kind: 'attack' }, 'Attack rolls'], [INITIATIVE_ROLL, 'Initiative'],
  ...FIFTH_EDITION_SKILLS.map(({ key, label, ability }) => [{ kind: 'check', ability, skill: key }, `${label} checks`] as [RollSelector, string]),
];
export const ROLL_TARGETS: readonly Option[] = ROLLS.map(([on, label]) => [rollKey(on), label]);
const rollLabel = (on: RollSelector): string | undefined => ROLLS.find(([known]) => rollKey(known) === rollKey(on))?.[1]
  ?? (on.kind === 'check' && on.skill && !on.ability ? `${skillName(on.skill)} checks` : undefined);
const rollOf = (key: string): RollSelector => ROLLS.find(([on]) => rollKey(on) === key)?.[0] ?? { kind: 'save' };

const IN_USE = '[]';
const SHEET_WORDS: Partial<Record<string, string>> = {
  noBodyArmor: 'Without armor', noShield: 'Without a shield', noHeavyArmor: 'Without heavy armor', wearingArmor: 'In armor', oneMeleeWeaponOnly: 'With one melee weapon alone', hears: 'While hearing',
  holdingShield: 'With a shield', wearingHeavyArmor: 'In heavy armor', meleeWeaponEachHand: 'With a melee weapon in each hand',
};
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const tagWords = (tag: string): string => SHEET_WORDS[tag] ?? capital((CONTEXT_WORDS as Record<string, string>)[tag] ?? `while ${tag.replace(/^state:/, '')}`);
export const whenLabel = (key: string): string => { const tags = JSON.parse(key) as string[]; return tags.length === 0 ? 'While in use' : tags.map((t, i) => (i ? low(tagWords(t)) : tagWords(t))).join(', '); };

export interface EffectDraft {
  what: EffectKind;
  /** A stat of BONUS_TARGETS. */
  stat: string;
  /** A stat of SET_TARGETS. */
  setStat: string;
  amount: number;
  dice: string;
  die: string;
  value: number;
  ifHigher: boolean;
  roll: string;
  mode: 'adv' | 'dis';
  level: 'resistance' | 'immunity' | 'vulnerability';
  type: DamageType;
  conditions: string[];
  sense: Sense;
  feet: number;
  /** The tags it waits for, as JSON. */
  when: string;
  /** What a natural 1 does, and its text. */
  does: 'damage' | 'condition' | 'text';
  text: string;
  /** A poison for a weapon: its save, what a success leaves of the damage, how long the conditions last, and how long it stays on the weapon (0: until it hits). */
  dc: number;
  half: boolean;
  minutes: number;
  again: boolean;
  /** What a save failed by 5 or more adds; '' for nothing. */
  deep: string;
  onWeapon: number;
  pieces: number;
  /** How much of the damage dealt a hit heals, and of which type alone ('' for every type). */
  share: 'all' | 'half';
  only: DamageType | '';
  /** What a summoner's creatures get, each number as text ("PB", "Wizard level"). */
  gives: Record<SummonNumber, string>;
  magical: boolean;
  /** Names, with commas between them. */
  spells: string;
  types: string[];
  classes: string;
  /** '' for no level. */
  minLevel: string;
  attuned: boolean;
}
export const SUMMON_NUMBERS = [['hp', 'Hit points'], ['hpPerHitDie', 'Per Hit Die'], ['toHit', 'To hit'], ['damage', 'Damage'], ['saves', 'Saving throws'], ['tempHp', 'Temporary hit points']] as const;
export type SummonNumber = (typeof SUMMON_NUMBERS)[number][0];
const NO_GIVES: Record<SummonNumber, string> = { hp: '', hpPerHitDie: '', toHit: '', damage: '', saves: '', tempHp: '' };
const namesOf = (text: string): string[] => [...new Set(text.split(',').map((n) => n.trim()).filter(Boolean))];
export const NEW_EFFECT: EffectDraft = {
  what: 'bonus', stat: 'ac', setStat: 'score.str', amount: 1, dice: '', die: '', value: 19, ifHigher: true, roll: rollKey({ kind: 'save' }), mode: 'adv', level: 'resistance', type: 'fire',
  conditions: [], sense: 'darkvision', feet: 60, when: IN_USE, does: 'damage', text: '',
  dc: 10, half: true, minutes: 1, again: false, deep: '', onWeapon: 0, pieces: 1,
  share: 'half', only: '', gives: NO_GIVES, magical: false, spells: '', types: [], classes: '', minLevel: '', attuned: false,
};
export const DICE: readonly string[] = DICE_SIDES.filter((s) => s > 3 && s !== 20).map((s) => `d${s}`);

/** Whether dice given to the stat are rolled: with a d20, never on a number (evaluate.ts rollDiceTerms). */
export const takesDice = (stat: string): boolean => /^(save|check|attack|skill)\./.test(stat);
const hasDice = (d: EffectDraft) => d.what === 'bonus' && takesDice(d.stat) && (d.dice !== '' || d.die !== '');

/** When the drafted effect can wait: only what the rules ask for this kind. None for a kind that always holds. */
export function whenOptions(d: EffectDraft): Option[] {
  if (!['bonus', 'set', 'roll', 'resist'].includes(d.what)) return [];
  const kind = d.what === 'roll' ? rollOf(d.roll).kind : null;
  const tags = [
    // Dice are rolled whatever is worn.
    ...(hasDice(d) ? [] : [['noBodyArmor'], ['noShield']]),
    ...(kind === 'save' ? [['vsSpell'], ['vsPoison'], ['vsFrightened'], ['vsCharmed']] : []),
    ...(kind ? [['inDimLight'], ['inSunlight']] : []),
  ];
  return [[], ...tags].map((t) => { const key = JSON.stringify(t); return [key, whenLabel(key)]; });
}

const whole = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n);
const whenOf = (m: { when?: When }) => JSON.stringify(m.when ?? []);

/** The fields a stored modifier fills, or null for one the window does not show whole. */
export function effectDraft(m: Modifier): EffectDraft | null {
  const d = { ...NEW_EFFECT };
  switch (m.kind) {
    case 'bonus':
      if ((m.amount !== undefined && !whole(m.amount)) || (m.dice && (!whole(m.dice.count) || !DICE.includes(`d${m.dice.sides}`)))) return null;
      return { ...d, what: 'bonus', stat: m.target, amount: whole(m.amount) ? m.amount : 0, dice: m.dice ? String(m.dice.count) : '', die: m.dice ? `d${m.dice.sides}` : '', when: whenOf(m) };
    case 'set':
      return whole(m.value) && !m.plusAbility && !m.asWalk ? { ...d, what: 'set', setStat: m.target, value: m.value, ifHigher: m.ifHigher === true, when: whenOf(m) } : null;
    case 'roll':
      return (m.mode === 'adv' || m.mode === 'dis') && ROLLS.some(([on]) => rollKey(on) === rollKey(m.on)) ? { ...d, what: 'roll', roll: rollKey(m.on), mode: m.mode, when: whenOf(m) } : null;
    case 'resist':
      return m.damage.length === 1 && !m.ofAncestry ? { ...d, what: 'resist', type: m.damage[0], level: m.level, when: whenOf(m as { when?: When }) } : null;
    case 'conditionImmunity':
      return !m.when && m.conditions.every((c) => (EFFECT_CONDITIONS as readonly string[]).includes(c)) ? { ...d, what: 'conditionImmunity', conditions: m.conditions } : null;
    case 'sense':
      return m.when ? null : { ...d, what: 'sense', sense: m.sense, feet: m.feet };
    case 'summonBuff': {
      const gives = Object.fromEntries(SUMMON_NUMBERS.map(([key]) => [key, m[key] === undefined ? '' : formulaText(m[key]!)]));
      if (Object.values(gives).includes(null)) return null;
      return { ...d, what: 'summonBuff', gives: gives as Record<SummonNumber, string>, magical: m.magical === true, spells: m.spells?.join(', ') ?? '', types: m.types ?? [] };
    }
    case 'itemGate':
      return { ...d, what: 'itemGate', classes: m.classes?.join(', ') ?? '', minLevel: m.level ? String(m.level) : '', attuned: m.attuned === true };
    default:
      return null;
  }
}

/** The drafted modifier, or what is still missing. `was`: the stored one it takes the place of, whose further fields stay. */
export function draftModifier(d: EffectDraft, was?: Modifier): Modifier | string {
  const kept = was?.kind === d.what ? was : undefined;
  const { when: _when, ...rest } = (kept ?? {}) as Record<string, unknown>;
  const tags = JSON.parse(d.when) as When;
  const when = tags.length > 0 ? { when: tags } : {};
  if (d.what === 'natural1' || d.what === 'healDealt' || d.what === 'poison') return 'A trigger is no modifier.'; // draftNatural1, draftHealDealt, draftPoison
  switch (d.what) {
    case 'bonus': {
      const dice = takesDice(d.stat) && d.die ? { count: Number(d.dice || 1), sides: Number(d.die.slice(1)) } : null;
      if (takesDice(d.stat) && d.dice !== '' && !d.die) return 'Choose the die.';
      if (dice && dice.count < 1) return 'Give at least one die.';
      if (d.amount === 0 && !dice) return 'Give an amount.';
      const { amount: _a, dice: _d, ...same } = rest;
      // Another number: what limited the old one (a damage type, a weapon, a cap) is not its business, and the window does not show it.
      const { damageType: _t, onWeapon: _w, max: _m, ...other } = same;
      const more = same.target === d.stat ? same : other;
      return { ...more, kind: 'bonus', target: d.stat, ...(d.amount !== 0 && { amount: d.amount }), ...(dice && { dice }), ...when } as Modifier;
    }
    case 'set': {
      const { ifHigher: _i, ...more } = rest;
      return { ...more, kind: 'set', target: d.setStat, value: d.value, ...(d.ifHigher && { ifHigher: true }), ...when } as Modifier;
    }
    case 'roll': return { ...rest, kind: 'roll', on: rollOf(d.roll), mode: d.mode, ...when } as Modifier;
    case 'resist': return { ...rest, kind: 'resist', damage: [d.type], level: d.level, ...when } as Modifier;
    case 'conditionImmunity': return d.conditions.length > 0 ? { ...rest, kind: 'conditionImmunity', conditions: d.conditions } as Modifier : 'Choose a condition.';
    case 'sense': return { ...rest, kind: 'sense', sense: d.sense, feet: d.feet } as Modifier;
    case 'summonBuff': {
      const numbers: Record<string, unknown> = {};
      for (const [key, label] of SUMMON_NUMBERS) {
        if (!d.gives[key].trim()) continue;
        const formula = readFormulaText(d.gives[key]);
        if (formula === null) return `${label}: write a number, PB, or a level such as Wizard level.`;
        if (formula !== 0) numbers[key] = formula;
      }
      if (Object.keys(numbers).length === 0 && !d.magical) return 'Give the creatures something.';
      const spells = namesOf(d.spells);
      return { kind: 'summonBuff', ...numbers, ...(d.magical && { magical: true }), ...(spells.length > 0 && { spells }), ...(d.types.length > 0 && { types: d.types }) } as Modifier;
    }
    case 'itemGate': {
      const [classes, level] = [namesOf(d.classes), Number(d.minLevel)];
      if (classes.length === 0 && !level && !d.attuned) return 'Name a class, a level or attunement.';
      return { kind: 'itemGate', ...(classes.length > 0 && { classes }), ...(level > 0 && { level }), ...(d.attuned && { attuned: true }) };
    }
  }
}

// ── On a natural 1: an effect with a trigger and no modifier (model.ts Trigger) ──

/** The fields a stored one fills, or null for an effect the window does not show whole (a save, a duration and the like). */
export function natural1Draft({ modifiers, trigger, hooks }: Effect): EffectDraft | null {
  const action = trigger?.on === 'natural1' && Object.keys(trigger).length === 2 ? trigger.action : null;
  if (!action || modifiers.length > 0 || hooks?.length) return null;
  const d: EffectDraft = { ...NEW_EFFECT, what: 'natural1' };
  if ('prompt' in action) return { ...d, does: 'text', text: action.prompt };
  if ('damage' in action) {
    const { damage } = action;
    if (typeof damage !== 'object' || !('sides' in damage)) return null;
    const { count, sides } = damage;
    return whole(count) && count <= 99 && DICE.includes(`d${sides}`) && action.type ? { ...d, dice: String(count), die: `d${sides}`, type: action.type } : null;
  }
  if (!('modifiers' in action)) return null;
  const conditions = action.modifiers.flatMap((m) => (m.kind === 'condition' && !m.sleep ? [m.condition] : []));
  return conditions.length > 0 && conditions.length === action.modifiers.length ? { ...d, does: 'condition', conditions } : null;
}

/** The drafted trigger, or what is still missing. */
export function draftNatural1(d: EffectDraft): Trigger | string {
  const on = (action: Trigger['action']): Trigger => ({ on: 'natural1', action });
  if (d.does === 'text') return d.text.trim() ? on({ prompt: d.text.trim() }) : 'Write what happens.';
  if (d.does === 'condition') return d.conditions.length > 0 ? on({ modifiers: d.conditions.map((c) => ({ kind: 'condition', condition: c as EffectCondition })) }) : 'Choose a condition.';
  if (!d.die) return 'Choose the die.';
  const count = Number(d.dice || 1);
  return count > 0 ? on({ damage: { count, sides: Number(d.die.slice(1)) as (typeof DICE_SIDES)[number] }, type: d.type }) : 'Give at least one die.';
}

// ── A poison for a weapon: an effect with a trigger that coats (rules/effects/poisons.ts) ──

/** The fields a stored one fills, or null for one the window does not show whole. */
export function poisonDraft({ modifiers, trigger, hooks }: Effect): EffectDraft | null {
  const { save, action, coats } = trigger ?? {};
  if (!coats || !save || !action || modifiers.length > 0 || hooks?.length || !whole(save.dc)) return null;
  const gives = 'modifiers' in action ? action.modifiers : trigger!.also ?? [];
  const rounds = trigger!.duration && 'rounds' in trigger!.duration ? trigger!.duration.rounds : 0;
  const dice = 'damage' in action && typeof action.damage === 'object' && 'sides' in action.damage ? action.damage : null;
  const d: EffectDraft = {
    ...NEW_EFFECT, what: 'poison', dc: save.dc, half: save.half === true, dice: dice ? String(dice.count) : '', die: dice ? `d${dice.sides}` : '',
    conditions: gives.flatMap((m) => (m.kind === 'condition' ? [m.condition] : [])), minutes: gives.length > 0 ? rounds / 10 : NEW_EFFECT.minutes, again: !!trigger!.hooks?.length, deep: trigger!.failedBy5 ?? '', onWeapon: coats.minutes ?? 0, pieces: coats.pieces,
  };
  // What the window would lose (some rounds, another ability) keeps the effect as it is stored.
  const made = draftPoison(d);
  const same = (a: unknown) => JSON.stringify(a, (_k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : 1))) : v));
  return typeof made !== 'string' && same(made) === same(trigger) ? d : null;
}

/** The drafted poison, or what is still missing. */
export function draftPoison(d: EffectDraft): Trigger | string {
  if (d.dice !== '' && !d.die) return 'Choose the die.';
  const count = d.die ? Number(d.dice || 1) : 0;
  if (d.die && count < 1) return 'Give at least one die.';
  if (!count && d.conditions.length === 0) return 'Give damage or a condition.';
  return poisonEffect('', {
    dc: d.dc, ...(count > 0 && { damage: { count, sides: Number(d.die.slice(1)), half: d.half } }), conditions: d.conditions as EffectCondition[],
    ...(d.minutes > 0 && { rounds: d.minutes * 10 }), again: d.again, ...(d.deep && { failedBy5: d.deep as EffectCondition }), ...(d.onWeapon > 0 && { minutes: d.onWeapon }), pieces: d.pieces,
  }).trigger!;
}

/** What a poison does, as its row says it. */
function poisonWords({ trigger }: Effect): { title: string; line: string } {
  const { save, action, also, coats } = trigger!;
  const conditions = ('modifiers' in action ? action.modifiers : also ?? []).flatMap((m) => (m.kind === 'condition' ? [m.condition] : []));
  const dice = 'damage' in action && typeof action.damage === 'object' && 'sides' in action.damage ? `${String(action.damage.count)}d${action.damage.sides} poison damage` : '';
  const stays = coats!.minutes === undefined ? 'On a weapon until it hits' : `On a weapon for ${coats!.minutes} minute${coats!.minutes === 1 ? '' : 's'}`;
  return { title: capital([dice, conditions.join(', ')].filter(Boolean).join(', ') || 'Poison'), line: poisonClash(trigger!) ?? `${stays}, DC ${String(save?.dc)} Constitution save` };
}

/** The fields a stored healing by the damage dealt fills, or null for another effect or one with more to it. */
export function healDealtDraft({ modifiers, trigger, hooks }: Effect): EffectDraft | null {
  const action = trigger?.on === 'hit' && Object.keys(trigger).length === 2 ? trigger.action : null;
  if (!action || !('healDealt' in action) || modifiers.length > 0 || hooks?.length) return null;
  return { ...NEW_EFFECT, what: 'healDealt', share: action.healDealt, only: action.type ?? '' };
}
export const draftHealDealt = (d: EffectDraft): Trigger => ({ on: 'hit', action: { healDealt: d.share, ...(d.only && { type: d.only }) } });

/** A new effect of the item that waits for a natural 1, for a hit, or for a weapon to be coated. */
export const newTrigger = (trigger: Trigger): Effect => ({ name: '', source: { kind: 'item', name: '' }, modifiers: [], trigger });

// ── In words ──

const signed = (n: number) => `${n < 0 ? '−' : '+'}${Math.abs(n)}`;
/** Inside a sentence: "every save", but "Armor Class" and "STR save". */
const low = (label: string) => (/^(Armor Class|[A-Z]{2})/.test(label) ? label : label.charAt(0).toLowerCase() + label.slice(1));
const LEVEL = { resistance: 'Resistance', immunity: 'Immunity', vulnerability: 'Vulnerability' } as const;
const MODE: Partial<Record<string, string>> = { adv: 'Advantage on', dis: 'Disadvantage on', noAdv: 'No advantage on', fail: 'Automatic failure on', success: 'Automatic success on' };
/** What a knack does, for the ones the effect rows name. */
const KNACK_WORDS: Partial<Record<Knack, string>> = {
  noCriticals: 'Critical hits against you are normal hits',
  critSurprised: 'Hits on a surprised creature are critical', sneakAlone: 'Sneak Attack while only the target is within 5 ft',
  hidesInDim: 'Can hide where only lightly obscured', hidesBehind: 'Can hide behind a creature at least one size larger',
  mountEvades: 'Your mount takes no damage on a passed Dexterity save for half damage, and half on a failed one',
  nimble: 'Moves through the space of any larger creature', guardAfterHit: '+4 Armor Class against a creature that hit, for the rest of the turn', markMoves: 'Moves to another creature once its target falls',
};
const EXTRA_AFTER = {
  firstTurn: 'With the Attack action on the first turn of a fight', miss: 'Once per turn, after a weapon attack that missed',
  nearTarget: 'Once per turn, with the same weapon on another creature within 5 ft of the first', flurry: 'Each strike against another creature',
} as const;
const count = (n: unknown): string | null => (whole(n) ? String(n) : null);

const MOVE_WORDS: Partial<Record<BonusActionMove, string>> = { useObject: 'Use an Object', sleightOfHand: 'Sleight of Hand', thievesTools: 'Thieves\' tools', castCantrip: 'a cantrip' };
const moveLabel = (move: BonusActionMove): string => MOVE_WORDS[move] ?? (move.startsWith('cast') ? `a spell of ${low(move.slice(4))}` : capital(move));
const PROFICIENCY_LEVEL = { half: 'Half proficiency', halfUp: 'Half proficiency, rounded up,', proficient: 'Proficiency', expertise: 'Expertise' } as const;
/** "Expertise in every tool", "Proficiency in WIS saves". */
function proficiencyTitle({ what, key, level }: Extract<Modifier, { kind: 'proficiency' }>): string {
  const ability = (ABILITY_KEYS as readonly string[]).includes(key) ? `${SHORT(key)} ` : '';
  const on = key === '*' ? `every ${what}` : what === 'save' ? `${ability}saves` : what === 'skill' ? (ability ? `${ability}checks` : skillName(key)) : low(key);
  return `${PROFICIENCY_LEVEL[level]} in ${on}`;
}

/** What a modifier does, as a row's title ("+1 to Armor Class"); null for one the app has no words for. */
export function modifierTitle(m: Modifier): string | null {
  switch (m.kind) {
    case 'bonus': {
      const dice = m.dice && count(m.dice.count) ? `${m.dice.count}d${m.dice.sides}` : null;
      if ((m.amount !== undefined && !whole(m.amount)) || (m.dice && !dice)) return null;
      const parts = [whole(m.amount) ? signed(m.amount) : null, dice && (whole(m.amount) ? dice : `+${dice}`)].filter(Boolean).join(' and ');
      return `${parts} to ${low(targetLabel(m.target))}`;
    }
    case 'set': return whole(m.value) && !m.plusAbility && !m.asWalk ? `${targetLabel(m.target)} ${m.value}${m.target.startsWith('speed.') ? ' ft' : ''}` : null;
    case 'roll': { const on = rollLabel(m.on); return on ? `${MODE[m.mode]} ${low(on)}` : null; }
    case 'resist': return m.ofAncestry ? null : `${LEVEL[m.level]} to ${m.damage.length === DAMAGE_TYPES.length ? 'all damage' : m.damage.join(', ')}`;
    case 'conditionImmunity': return `Cannot be ${m.conditions.join(', ')}`;
    case 'sense': return `${capital(m.sense)} ${m.feet} ft`;
    case 'zeroHpSave': return `${SHORT(m.ability)} save, DC ${m.dc}${m.dcDamage ? ' plus the damage' : ''}, to stay at 1 hit point`;
    case 'reflect': return m.amount === 'half' ? `Half the damage taken goes back as ${m.type}` : m.amount === 'same' ? `The damage taken goes back as ${m.type}` : whole(m.amount) ? `${m.amount} ${m.type} damage back` : null;
    case 'zeroHpStay': return 'Stay at 1 hit point instead of 0';
    case 'reaction': { const does = reactionTitle(m.reaction); return does && `Reaction: ${does}`; }
    case 'turning': return `Turns ${m.one ? 'one of ' : ''}${m.types.join(', ')}`;
    case 'extraAttack': return m.after === 'flurry' ? `Up to ${m.attacks} more strikes with Flurry of Blows` : `One more weapon attack${m.dice ? `, +${m.dice.count}d${m.dice.sides} damage` : ''}`;
    case 'opportunity': return m.rule.do === 'onMove' ? 'Opportunity attack on a creature that moves within your reach' : null;
    case 'bonusAction': return `Bonus action: ${m.does.map(moveLabel).join(', ')}`;
    case 'proficiency': return proficiencyTitle(m);
    case 'weaponType': return `Weapon damage is ${m.type}`;
    case 'spellMod': return m.mod.do === 'saveHinder' ? 'Disadvantage for others on saves against your spells' : m.mod.do === 'noConcentration' ? `Casts ${m.mod.spell} without concentration` : m.mod.do === 'range' ? `Range of ${m.mod.spell} ${m.mod.feet} ft` : null;
    case 'situation': return `${m.does === 'adv' ? 'Advantage' : 'Double proficiency'} ${m.text}`;
    case 'grantMore': return [m.ac && 'may go on Armor Class as a reaction', m.plus !== undefined && `+${amountOf(m.plus)} with the die`, m.tempHp !== undefined && `${amountOf(m.tempHp)} temporary hit points`, m.gives?.modifiers.map((x) => (x.kind === 'condition' ? capital(x.condition) : modifierTitle(x))).filter(Boolean).join(', ')].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase()) || null;
    case 'actSurprised': return `Acts while surprised once ${m.state.replace(/-/g, ' ')} begins`;
    case 'saveAttack': return `${m.ability ? `${SHORT(m.ability)} save` : 'A save'} asked of ${m.area?.shape === 'one' ? 'a creature' : 'each creature in an area'}`;
    case 'turn': return m.hook.do === 'heal' ? `Regain ${[m.hook.dice && amountOf(m.hook.dice), m.hook.amount !== undefined && amountOf(m.hook.amount)].filter(Boolean).join(' + ')} hit points` : null;
    case 'nextHitDoubled': return 'The next hit on it deals double damage';
    case 'reach': return `Melee attacks reach ${m.feet} ft farther`;
    case 'creatureType': return `Creature type: ${m.type}`;
    case 'size': return `One size ${m.steps > 0 ? 'larger' : 'smaller'}`;
    case 'terrain': return `No extra movement ${m.ignores === 'named' ? `on difficult terrain named ${m.named?.join(', ')}` : { nonmagical: 'on nonmagical difficult terrain', dashing: 'on difficult terrain while you dash', magical: 'on difficult terrain a spell makes', creatures: 'in the spaces of other creatures' }[m.ignores]}`;
    case 'knack': return KNACK_WORDS[m.does] ?? null;
    case 'summonBuff': {
      const text = (key: SummonNumber) => (m[key] === undefined ? null : formulaText(m[key]!) ?? 'more');
      const plus = (key: SummonNumber, words: string) => { const n = text(key); return n && `${/^-/.test(n) ? n.replace('-', '−') : `+${n}`} ${words}`; };
      return `Summoned creatures: ${[
        plus('hp', 'hit points'), plus('hpPerHitDie', 'hit points for each Hit Die'), plus('toHit', 'to hit'), plus('damage', 'damage'), m.magical && 'magical attacks', plus('saves', 'to saving throws'),
        m.tempHp !== undefined && `${text('tempHp')} temporary hit points`,
      ].filter(Boolean).join(', ')}`;
    }
    case 'itemGate': return `Only ${[
      m.classes ? `for ${m.classes.join(' or ')}${m.level ? ` from level ${m.level}` : ''}` : m.level && `from level ${m.level}`, m.attuned && 'while attuned',
    ].filter(Boolean).join(', ')}`;
    case 'slotTrade': return m.slot ? `${m.slot.spent ? 'Regain' : 'Make'} a spell slot of up to level ${m.slot.costs.length}` : 'Turn a spell slot into points';
    case 'chosenCost': {
      const does = triggerTitle({ on: 'used', action: m.does, ...(m.save && { save: m.save }) });
      const number = 'heal' in m.does ? m.does.heal : 'tempHp' in m.does ? m.does.tempHp : 'damage' in m.does ? m.does.damage : undefined;
      const die = typeof number === 'object' && 'sides' in number ? `d${number.sides}` : undefined;
      const more = [m.each.dice && `${m.each.dice} more ${die ? `${die}${m.each.dice === 1 ? '' : 's'}` : m.each.dice === 1 ? 'die' : 'dice'}`, m.each.amount && `${m.each.amount} more`, m.each.rounds && `${m.each.rounds} more ${m.each.rounds === 1 ? 'round' : 'rounds'}`].filter(Boolean).join(' and ');
      return does && `${does}, ${more} for each ${m.slot ? `${m.per ? `${m.per} slot levels` : 'slot level'} above ${levelName(m.least ?? 1).split(' ')[0]}` : m.per ? `${m.per} more points` : 'more point'}`;
    }
    case 'absorb': return m.points === undefined ? 'Takes damage before you do' : `A ward that takes ${formulaText(m.points) ?? 'some'} damage first`;
    case 'rollAhead': return `Roll ${typeof m.count === 'number' ? m.count : 'some '}d${m.sides} ahead of time`;
    case 'makesItem': return `Make ${m.item.quantity && m.item.quantity > 1 ? `${m.item.quantity} × ` : ''}${m.item.name}`;
    case 'showsDefenses': return 'Learn what a creature is immune, resistant and vulnerable to';
    case 'placesArea': {
      const { zone } = m;
      const does = zone && [zone.damage && `${amountOf(zone.damage)} ${zone.type} damage`, zone.effect && { slowed: 'slows', difficult: 'difficult terrain', heavilyObscured: 'heavily obscured', light: 'bright light', dimLight: 'dim light' }[zone.effect]].filter(Boolean).join(', ');
      return does ? `Place an area of ${m.feet} ft: ${does}` : `Place an aura of ${m.feet} ft`;
    }
    case 'allyActs': return `An ally may ${m.does.map((d) => (d === 'attack' ? 'attack' : `move${m.half ? ' half its speed' : ''}`)).join(' or ')} at once`;
    case 'teleport': return m.who === 'other' ? `Teleport a willing creature ${m.feet} ft` : `Teleport ${m.feet} ft${m.who === 'swap' ? ' or swap places' : ''}`;
    default: return null;
  }
}

type Reaction = Extract<Modifier, { kind: 'reaction' }>['reaction'];
/** What a reaction to a hit or to damage does; null for one the app has no words for. */
export function reactionTitle(r: Reaction): string | null {
  const dice = 'dice' in r && r.dice && count(r.dice.count) ? `${r.dice.count}d${r.dice.sides}` : null;
  const fixed = 'amount' in r && whole(r.amount) ? r.amount : null;
  const much = [dice, fixed].filter(Boolean).join(' + ');
  if (r.do === 'attack' && (r.on === 'attackOver' || r.on === 'foeHit' || r.on === 'saveAsked' || (r.on === 'damaged' && r.keptBy))) return 'an attack on that creature';
  if (r.do === 'save' && r.on === 'savePassed') return `${SHORT(r.ability)} save or ${r.gives.join(' or ')}${r.atAsker ? ' for who asked' : ''}`;
  if (r.do === 'save' && r.on === 'castSpell') return `${r.ability === 'casting' ? 'a save with the spell\'s ability' : `${SHORT(r.ability)} save`} or the spell fails${r.spares ? ' against you' : ''}`;
  if (r.do === 'save' && (r.on === 'turnStart' || r.on === 'turnEnd' || r.on === 'comesNear')) {
    const fails = [r.type && `${dice ? `${dice} ` : ''}${r.type} damage`, r.gives?.join(' and '), r.stops && 'speed 0', r.move && `moved ${r.move} ft`].filter(Boolean);
    return `${SHORT(r.ability)} save or ${fails.join(', ')}`;
  }
  const typed = 'type' in r && ('amount' in r && r.amount === 'same' ? `the damage taken as ${r.type}` : `${much && `${much} `}${r.type} damage`);
  switch (r.do) {
    case 'ac': return dice || fixed !== null ? `+${dice ?? fixed} to Armor Class` : 'more Armor Class';
    case 'halve': return 'half the damage';
    case 'none': return 'no damage';
    case 'reduce': return much && !r.die ? `${much} less damage` : 'less damage';
    case 'miss': return r.die ? `the attack misses on ${r.die.min} or more on a d${r.die.sides}` : 'the attack misses';
    case 'instead': return r.half ? 'take half of the damage in its place' : 'take the damage in its place';
    case 'normal': return 'a critical hit is a normal one';
    case 'elsewhere': return 'the attack hits another creature in its place';
    case 'soften': return fixed === null ? 'less damage from the fall' : `${fixed} less damage from the fall`;
    case 'float': return `up to ${r.creatures} falling creatures land unhurt`;
    case 'divert': return r.to === 'holder' ? 'an attack on your mount is made on you' : r.to === 'cover' ? 'the attack is made on a creature that gives you cover' : `${SHORT(r.ability)} save or the attack is made on the creature nearest to the attacker`;
    case 'plus': return `${much ? `+${much}` : 'more'} on a failed save`;
    case 'reroll': return r.on === 'hit' ? null : 'the d20 of a failed save is rolled again';
    case 'move': return 'move up to half your speed';
    case 'damage': return r.on === 'savePassed' ? `${typed} to who asked for the save` : `${typed} back`;
    case 'save': return r.on === 'damaged' || r.on === 'allyDamaged' ? `${SHORT(r.ability)} save against ${typed}` : null;
    default: return null;
  }
}

const savePassedLine = (r: Reaction): string => {
  if ('abilities' in r) return `when you or another creature saves with ${r.abilities.map(SHORT).join(' or ')}`;
  return 'atAsker' in r && r.atAsker ? `when you save against being ${r.gives.join(' or ')}` : 'when you or another creature saves against being charmed or frightened';
};

/** What a reaction answers, and what it asks for: the parts of its second line. */
const reactionLine = (r: Reaction): Array<string | false | undefined> => [
  { falls: 'when a creature falls', hit: 'when hit', allyHit: `when ${r.self ? 'you or another creature' : 'another creature'} is hit`, damaged: 'when damaged', allyDamaged: 'when another creature is damaged', attackOver: 'afterMiss' in r && r.afterMiss ? `when ${r.afterMiss} makes an attack miss` : 'when a foe attacked you', foeHit: 'when another creature hits a foe', saveAsked: 'before a save a foe asks for, and a hit makes that save', attacked: 'do' in r && r.do === 'divert' && 'when attacked', savePassed: savePassedLine(r), turnStart: 'when a foe starts its turn near you', turnEnd: 'when a foe ends its turn near you', comesNear: 'when a foe comes near you', saveFailed: 'when you fail a save', allySaveFailed: 'when another creature fails a save' }[r.on as string],
  r.saves && 'or a save lets damage through',
  'types' in r && !!r.types && `${r.types.join(', ')} damage only`,
  r.attack && `${r.attack} attacks only`,
  'alone' in r && !!r.alone && 'when a spell targets you alone',
  'spares' in r && !!r.spares && !r.alone && 'when a spell targets you',
  'keptBy' in r && !!r.keptBy && `and kept at 1 hit point by ${r.keptBy}`,
  'ends' in r && !!r.ends && `${r.ends.replace(/-/g, ' ')} ends with it`,
  'minSize' in r && !!r.minSize && `${r.minSize} or larger`,
  'natural1' in r && !!r.natural1 && 'on a rolled 1',
  'free' in r && !!r.free && 'without your reaction',
  'maxSize' in r && !!r.maxSize && `${r.maxSize} or smaller`,
  r.feet !== undefined && `within ${r.feet} ft`,
  r.marked && 'from the creature the state names',
  'orHalve' in r && r.orHalve && 'half the damage if it still hits',
  'perSlotLevel' in r && !!r.perSlotLevel && `${r.perSlotLevel} for each level of a spell slot`,
  'back' in r && !!r.back && `as much back as ${r.back.type} with ${r.back.with}`,
  !!r.costs && `for ${r.costs}`,
];

const onAction = (action: 'action' | 'bonus' | 'reaction' | undefined): string => (action ? { action: 'Action', bonus: 'Bonus action', reaction: 'Reaction' }[action] : 'No action');

/** When it counts: the row's second line. */
export function modifierLine(m: Modifier): string {
  if (m.kind === 'turning') {
    return [
      m.one ? 'One chosen creature within 30 ft' : 'Each within 30 ft', m.hear && 'that hears you', `Wisdom save against your ${m.class} DC`,
      `uses ${m.cost.from}`, m.keepsReactions && 'keeps its reactions',
    ].filter(Boolean).join(', ');
  }
  if (m.kind === 'teleport') {
    const after = m.after?.modifiers.map(modifierTitle).filter(Boolean).join(', ');
    return [
      m.surge ? 'With Action Surge' : onAction(m.action),
      m.cost && `uses ${m.cost.from}`,
      after && `then ${low(after)} until your next turn${m.after?.level ? `, from level ${m.after.level}` : ''}`,
    ].filter(Boolean).join(', ');
  }
  if (m.kind === 'slotTrade') {
    const from = m.from ? [m.from].flat()[0] : 'its own points or uses';
    return [
      onAction(m.action), m.slot && `for ${m.slot.costs.join(', ')} of ${from} by level`,
      m.points && `a slot${m.points.highest ? ` of up to level ${m.points.highest}` : ''} gives ${m.points.each ?? `${m.points.perLevel} for each level`}${m.slot ? ' back' : ` of ${from}`}`,
    ].filter(Boolean).join(', ');
  }
  if (m.kind === 'chosenCost') {
    const most = formulaText(m.most);
    if (m.slot) return [onAction(m.action), `for a spell slot of level ${m.least ?? 1}${most === String(m.least ?? 1) ? '' : ` to ${most ?? 'some'}`}`, m.to && `one creature within ${m.feet ?? 5} ft`, m.inForm && 'in another shape'].filter(Boolean).join(', ');
    return [onAction(m.action), `for ${m.least ?? 1}${most === String(m.least ?? 1) ? '' : ` to ${most ?? 'some'}`} of ${m.from ? [m.from].flat()[0] : 'its own points or uses'}`, m.to && `one creature within ${m.feet ?? 5} ft`, m.inForm && 'in another shape'].filter(Boolean).join(', ');
  }
  if (m.kind === 'rollAhead') return [`Later one ${{ add: 'is added to a roll', subtract: 'is taken off a roll', replace: 'stands for the d20 of a roll' }[m.does]}`, m.on && `of the kind ${m.on.join(' or ')}`, m.perTurn && `${m.perTurn} a turn`].filter(Boolean).join(', ');
  if (m.kind === 'makesItem') {
    const most = formulaText(m.atMost) ?? 'some';
    return [
      onAction(m.action), m.cost && `uses ${[m.cost.from].flat()[0]}`, `${most} at once${m.oldestGoes ? ', or the oldest is gone' : ''}`,
      m.lasts && ('rounds' in m.lasts ? `gone after ${m.lasts.rounds} ${m.lasts.rounds === 1 ? 'round' : 'rounds'}` : m.lasts.until === 'dawn' ? 'gone at dawn' : `gone after a ${m.lasts.until} rest`),
    ].filter(Boolean).join(', ');
  }
  if (m.kind === 'showsDefenses') return [onAction(m.action), m.cost && `uses ${[m.cost.from].flat()[0]}`, `within ${m.feet} ft`, 'told to you alone'].filter(Boolean).join(', ');
  if (m.kind === 'placesArea') {
    return [
      onAction(m.action), m.cost && `uses ${[m.cost.from].flat()[0]}`, `within ${m.range} ft`, m.reach && { allies: 'for allies', enemies: 'for enemies', all: 'for every creature', others: 'for every other creature' }[m.reach], m.tempHp !== undefined && `${amountOf(m.tempHp)} temporary hit points at the start`,
      m.zone?.save && `half on a ${SHORT(m.zone.save.ability)} save`, 'rounds' in m.lasts ? `for ${m.lasts.rounds} ${m.lasts.rounds === 1 ? 'round' : 'rounds'}` : `until a ${m.lasts.until} rest`, m.move && `moved up to ${m.move.feet} ft with ${m.move.cost === 'bonus' ? 'a bonus action' : 'an action'}`,
    ].filter(Boolean).join(', ');
  }
  if (m.kind === 'allyActs') return [onAction(m.action), m.cost && `uses ${[m.cost.from].flat()[0]}`, `within ${m.feet} ft`, m.reaction && 'with its reaction', m.safe && 'without opportunity attacks'].filter(Boolean).join(', ');
  if (m.kind === 'extraAttack') return EXTRA_AFTER[m.after];
  if (m.kind === 'itemGate') return 'For anyone else its effects do nothing.';
  if (m.kind === 'summonBuff') return ['While in use', m.spells && `summoned with ${m.spells.join(' or ')}`, m.types && `${m.types.join(' or ')} only`].filter(Boolean).join(', ');
  const tags = JSON.parse(whenOf(m as { when?: When })) as string[];
  return [
    'While in use', ...tags.map((t) => low(tagWords(t))),
    m.kind === 'set' && m.ifHigher && 'if it is higher',
    m.kind === 'bonus' && m.max !== undefined && `at most ${m.max}`,
    m.kind === 'resist' && m.nonmagical && (m.damage.length === 1 ? `nonmagical ${m.damage[0]} only` : 'nonmagical only'),
    m.kind === 'resist' && m.attacks && 'from attacks',
    m.kind === 'resist' && m.except && `not ${m.except}`,
    m.kind === 'reflect' && (m.on === 'damage' ? `when ${m.types ? `${m.types.join(', ')} ` : ''}damage is taken` : `when ${m.melee ? 'a melee attack' : 'an attack'} hits`),
    m.kind === 'reflect' && m.feet !== undefined && `from within ${m.feet} ft`,
    m.kind === 'reflect' && m.able && 'not while incapacitated',
    m.kind === 'zeroHpSave' && m.dcStep && `DC ${m.dcStep} more each time`,
    m.kind === 'zeroHpSave' && m.notFrom && `not from ${m.notFrom.join(', ')} damage`,
    m.kind === 'zeroHpSave' && m.notCritical && 'not from a critical hit',
    m.kind === 'zeroHpStay' && m.cost && `for ${typeof m.cost.amount === 'object' ? '' : `${m.cost.amount ?? 1} `}${[m.cost.from].flat()[0]}`,
    m.kind === 'conditionImmunity' && m.suspends && 'what already does so is suspended',
    m.kind === 'weaponType' && m.on && `with ${{ heavyMelee: 'a heavy melee weapon', ranged: 'a ranged weapon', strengthMelee: 'a melee weapon and Strength', melee: 'a melee weapon', any: 'any weapon' }[m.on]}`,
    m.kind === 'reach' && m.ownTurn && 'on your own turn',
    m.kind === 'saveAttack' && m.hinders && `disadvantage for ${m.hinders.join(', ')}`,
    m.kind === 'saveAttack' && m.passed && `on a success ${low(m.passed.modifiers.map((x) => (x.kind === 'condition' ? capital(x.condition) : modifierTitle(x))).filter(Boolean).join(', ') || 'an effect')}`,
    m.kind === 'situation' && `a switch on ${low(rollLabel(m.on) ?? 'a check')}`,
    m.kind === 'grantMore' && `for who gets your ${m.of} die`,
    m.kind === 'turn' && m.hook.do === 'heal' && `as your turn starts${m.hook.atMostHalf ? ', with half of your hit points or fewer' : ''}`,
    m.kind === 'spellMod' && m.mod.do === 'range' && 'if it is higher',
    m.kind === 'absorb' && m.stays && `waits at 0 for its refill${m.refills ? ` or a ${m.refills} rest` : ''}`,
    ...(m.kind === 'reaction' ? reactionLine(m.reaction) : []),
  ].filter(Boolean).join(', ');
}

const amountOf = (of: Formula | DiceFormula): string => (typeof of === 'number' ? String(of) : typeof of === 'object' && 'sides' in of && count(of.count) ? `${of.count}d${of.sides}` : 'some');
const ORDINAL = (level: number) => (level === 0 ? 'a cantrip' : `level ${level}`);
/** "a spell of level 1 or higher, evocation, of the Cleric list". */
function spellWords({ least, most, schools, list }: SpellMatch): string {
  const level = least !== undefined && least === most ? ORDINAL(least) : least !== undefined && most !== undefined ? `level ${least} to ${most}` : least ? `level ${least} or higher` : most !== undefined ? `${ORDINAL(most)}${most ? ' or lower' : ''}` : null;
  return ['a spell', [level && (level === 'a cantrip' ? 'that is a cantrip' : `of ${level}`), schools && `of ${schools.join(' or ')}`, list && `of the ${list} list`].filter(Boolean).join(', ')].filter(Boolean).join(' ');
}

/** What a trigger does, as a row's title; null for one the app has no words for. */
export function triggerTitle(t: Trigger): string | null {
  const a = t.action;
  const does = 'heal' in a ? `Regain ${amountOf(a.heal)} hit points` : 'tempHp' in a ? `${amountOf(a.tempHp)} temporary hit points` : 'damage' in a ? `${capital(amountOf(a.damage))} ${a.type ? `${a.type} ` : ''}damage`
    : 'refill' in a ? `${a.refill} regains ${a.perSpellLevel ? `${a.perSpellLevel} points for each level of the spell` : `${amountOf(a.amount ?? 0)} points`}`
    : 'table' in a ? `Roll 1d${a.table.sides} on its table: ${a.table.rows.map((r, i) => `${(a.table.rows[i - 1]?.upTo ?? 0) + 1 === r.upTo ? r.upTo : `${(a.table.rows[i - 1]?.upTo ?? 0) + 1} to ${r.upTo}`} ${low(r.text.replace(/\.$/, ''))}`).join('; ')}`
    : 'push' in a ? `Pushed ${a.push} ft` : 'prompt' in a ? a.prompt
      : 'modifiers' in a ? a.modifiers.map((m) => (m.kind === 'condition' ? capital(m.condition) : modifierTitle(m))).filter(Boolean).join(', ') || null : null;
  return does && t.save ? `${SHORT(t.save.ability)} save or ${low(does)}` : does;
}
/** When a trigger acts, and on whom: the row's second line. Empty for a trigger the app has no words for. */
export function triggerLine(t: Trigger): string {
  const when: Partial<Record<Trigger['on'], string>> = {
    castSpell: `After you cast ${spellWords(t.spell ?? {})}`,
    used: `When you use ${(USED_ACTIONS as readonly string[]).includes(t.used ?? '') ? capital(t.used!) : t.used}`,
    passes: `When you move by a foe within ${t.feet ?? 5} ft on your turn`,
    ...((t.runUp || t.second) && { hit: `When you hit${t.runUp ? ` after moving ${t.runUp} ft straight toward the target` : ''}` }),
    diesNear: `When ${t.foe ? 'a foe' : 'a creature'} within ${t.feet ?? 5} ft dies`,
    zeroHp: `When you bring a creature to 0 hit points${t.spell ? ` with ${spellWords(t.spell)}` : ''}`,
  };
  if (!when[t.on]) return '';
  const clash = poisonClash(t);
  if (clash) return clash;
  return [when[t.on], t.second && `also on another foe within ${t.second} ft of it`, t.foesWithin && `for each foe within ${t.foesWithin} ft`, t.save?.half && 'half on a success', t.cost && `for ${[t.cost.from].flat()[0]}`, t.oncePerTurn && 'once per turn', ...(t.when ?? []).map((tag) => low(tagWords(tag)))].filter(Boolean).join(', ');
}

/** One row of the group: a modifier, or a whole effect that has none (a trigger). */
export interface EffectLine { effect: number; modifier: number | null; m: Modifier | null; natural1?: EffectDraft; healDealt?: EffectDraft; poison?: EffectDraft; /** A poison, whether the window shows it whole or not. */ coats?: true; title: string; /** Damage a row deals: the row writes it as dice with the type's symbol, the title stays the words. */ damage?: DiceGroup; line: string; ring: SpellKind }

/**
 * A row's ring: what the effect does to its holder (rules §5): helps green, harms red, else neither. `of` is the effect the row
 * belongs to: its own tone counts first, and a row without a modifier goes by its turn hooks and its natural 1.
 */
export function effectRing(m: Modifier | null, of: Pick<Effect, 'tone' | 'trigger' | 'hooks'> = {}): SpellKind {
  if (of.tone) return of.tone === 'beneficial' ? 'helps' : of.tone === 'harmful' ? 'harms' : 'plain';
  if (!m) {
    const { trigger, hooks = [] } = of;
    const natural1 = trigger?.on === 'natural1' && (!!trigger.save || 'damage' in trigger.action || 'modifiers' in trigger.action);
    if (natural1 || hooks.some((h) => 'damage' in h.action)) return 'harms';
    if (trigger && ('foesWithin' in trigger || trigger.on === 'passes' || 'runUp' in trigger || 'second' in trigger)) return 'helps';
    if (trigger && (MOMENTS as readonly string[]).includes(trigger.on)) return 'damage' in trigger.action ? 'harms' : 'helps';
    return [...hooks.map((h) => h.action), ...(trigger ? [trigger.action] : [])].some((a) => 'heal' in a || 'healDealt' in a || 'tempHp' in a) ? 'helps' : 'plain';
  }
  switch (m.kind) {
    case 'bonus': return typeof m.amount === 'number' && m.amount < 0 ? 'harms' : 'helps';
    case 'minusDice': case 'noReactions': return 'harms';
    case 'speedScale': return m.factor < 1 ? 'harms' : 'helps';
    case 'roll': return rollHelps(m) ? 'helps' : 'harms';
    case 'set': return m.ifHigher ? 'helps' : 'plain';
    case 'resist': return m.level === 'vulnerability' ? 'harms' : 'helps';
    case 'condition': return m.condition === 'invisible' ? 'plain' : 'harms';
    case 'itemGate': return 'plain';
    default: return 'helps';
  }
}

/** An item's effects as rows: one for each modifier. What the app has no words for goes by the effect's own name. */
export const effectLines = (effects: readonly Effect[]): EffectLine[] => effects.flatMap((effect, i): EffectLine[] => {
  const other = { title: effect.name || 'Another effect', line: 'While in use, as it was set.' };
  if (effect.modifiers.length === 0) {
    if (effect.trigger?.coats) return [{ effect: i, modifier: null, m: null, ring: effectRing(null, effect), coats: true, poison: poisonDraft(effect) ?? undefined, ...poisonWords(effect) }];
    const heals = healDealtDraft(effect);
    if (heals) return [{ effect: i, modifier: null, m: null, ring: effectRing(null, effect), healDealt: heals, title: `Regain ${heals.share === 'half' ? 'half ' : ''}the ${heals.only ? `${heals.only} ` : ''}damage dealt`, line: 'On a hit' }];
    const d = natural1Draft(effect);
    const does = d && (d.does === 'text' ? d.text : d.does === 'condition' ? capital(d.conditions.join(', ')) : `${d.dice}${d.die} ${d.type} damage`);
    const damage = d?.does === 'damage' ? { expression: `${d.dice}${d.die}`, type: d.type } : undefined;
    const line = !d && effect.trigger ? triggerLine(effect.trigger) : '';
    const title = line && triggerTitle(effect.trigger!);
    if (title) return [{ effect: i, modifier: null, m: null, ring: effectRing(null, effect), title, line }];
    return [{ effect: i, modifier: null, m: null, ring: effectRing(null, effect), ...(d ? { natural1: d, title: does!, damage, line: 'On a Natural 1' } : other) }];
  }
  return effect.modifiers.map((m, j) => {
    const title = modifierTitle(m);
    return { effect: i, modifier: j, m, ring: effectRing(m, effect), ...(title ? { title, line: modifierLine(m) } : other) };
  });
});

/** The effects with the modifier of a row changed, or taken out (`next` null); an effect left with nothing to do goes with it. */
export function withModifier(effects: readonly Effect[], at: Pick<EffectLine, 'effect' | 'modifier'>, next: Modifier | null): Effect[] {
  return effects.flatMap((effect, i) => {
    if (i !== at.effect) return [effect];
    if (at.modifier === null) return next ? [effect] : [];
    const modifiers = effect.modifiers.flatMap((m, j) => (j !== at.modifier ? [m] : next ? [next] : []));
    return modifiers.length > 0 || effect.trigger || effect.hooks?.length ? [{ ...effect, modifiers }] : [];
  });
}

/** A new effect of the item. Its name is the item's, which may not be typed yet: filled in as the item is saved (withItemName). */
export const newEffect = (m: Modifier): Effect => ({ name: '', source: { kind: 'item', name: '' }, modifiers: [m] });

/** The effects under the item's name: new ones, and those that went by the name it had. */
export const withItemName = (effects: readonly Effect[], had: string, name: string): Effect[] => effects.map((e) => ({
  ...e, name: e.name === '' || e.name === had ? name : e.name, source: e.source.name === '' || e.source.name === had ? { ...e.source, name } : e.source,
}));
