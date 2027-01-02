// Added for Mistwarden on 2026-12-19.
/**
 * Builders of the server's combat requests (`combat.request`, utils/rules/effects/combatEvent.ts CombatRequest): a weapon
 * attack from the sheet's attack row, a creature's stat block action, and a spell at its targets. Pure; called for a pressed
 * row by components/sheet/target/request.ts, where the healing, effect and feature builders are too.
 *
 * No second rule: the numbers come from the functions the sheet's own roll path calls (attacks.ts attackOptions,
 * optionRider and attackDamage via sheetAttacks.ts attackDamageRoll; rollModes.ts applyRollMode; targetContext.ts
 * coverOnAttack; spellDice.ts spellDamage and spellMods.ts withSpellDamageMods). The request is built from the same inputs
 * the sheet rolls with, so it carries the same bonus, dice and types (utils/__tests__/combatRequests.test.ts renders the
 * sheet's attack list and compares).
 *
 * What the server adds itself is never put in: the dice an effect adds to an attack roll (Bless, Bane), a critical hit's doubled dice, Brutal Critical's extra dice, Overchannel's
 * most damage, the cover's AC, the target's saves. `secret` is sent only as `true`, as the table's own roll path does
 * (MapCanvas rollAtTable while the GM prepares a map the table is not on; InitiativeTracker rollFor and the sheet viewer's
 * `secretRolls` for a combatant on a map the table is not on; the concentration save passes the same through
 * `rollContext`): a `false` would make a hidden token's roll public, the server reads a missing flag from the token
 * (`request.secret ?? actor.visible === false`). The caller decides it from those sources; the builders only forward it.
 *
 * A builder gives `{ ok: false, reason }` where no request would say what the sheet's own path does (the caller keeps the
 * sheet's roll path then), and `notCarried` for what a built request leaves out, to be said to the player.
 */

import type { CombatArea, CombatAttackRequest, CombatCasting, CombatRequest, CombatSaveRequest } from '@/utils/rules/effects/combatEvent';
import { attackDamageRoll } from '@/utils/sheetAttacks';
import {
  collectModifiers, deriveAttacks, optionRider, itemHit, readDamageType, withSpellDamageMods,
  type AttackOptionOffer, type AttackRider, type DamageRollPart, type HitItem, type SourcedModifier,
} from '@/utils/rules/effects';
import { spellDamage, damageAddsUp, noDamageOnCast, ADDITIVE_SPELLS } from '@/utils/spellDice';
import { applyRollMode, type RollMode } from '@/utils/rollModes';
import { coverOnAttack } from '@/utils/rules/targetContext';
import type { CoverLevel } from '@/utils/rules/optionalRules';
import { ABILITY_KEYS, ABILITY_LABELS, type AbilityKey } from '@/utils/rules/fifthEdition';
import { diceExpressionProblem } from '@/utils/diceExpression';
import { formulaValue } from '@/utils/rules/effects/formula';
import type { DamageType, Effect } from '@/utils/rules/effects/model';
import { extractAttackBonus } from '@/utils/npcRolls';
import { termLabel, type RollTerm } from '@/utils/rules/effects/rollTerms';
import { signedTerms } from '@/utils/rules/effects/damageParts';
import { withoutLowered } from '@/utils/rules/creatureTraits';
import { namedTerm } from '@/utils/sheetRollTerms';
import { spellEffectFor, spellKey, spellVariantsFor, type SpellMappingRow } from '@/utils/rules/effects/srdSpells';
import { CASTER_ONLY_SPELLS } from '@/utils/castEffect';
import type { SpellSummary } from '@/types/spells';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

export type Built<R> = { ok: true; request: R; notCarried: string[] } | { ok: false; reason: string };
export type BuiltMany = { ok: true; requests: CombatRequest[]; notCarried: string[] } | { ok: false; reason: string };

/** Who asks, on which map; the actor and the targets are tokens. */
export interface RequestContext {
  mapId: string;
  actorTokenId: string;
  /** What the table's own roll path would send as `secret` (see the head of this file). Required, so no caller forgets it. Only `true` is sent: false leaves the key out and the server reads a hidden token as secret. */
  secret: boolean;
  /** The asker is the GM: only then the request may carry a DC or what a passed save does (the server refuses it from a player). */
  gm?: boolean;
  /** The acting creature's stat block makes its weapon attacks magical (attacks.ts magicWeaponsTrait). */
  magicWeapons?: boolean;
}

/**
 * What the attacker's client worked out of the target (SheetRollPopup): the mode the roll menu ended on (the rules' mode
 * in Auto, the player's pick otherwise), cover and an automatic critical hit. An attack the rules fail (a condition) or
 * the map rules out (out of range) is the caller's refusal: no request is built for it.
 */
export interface AttackSituation {
  mode?: RollMode;
  /** The mode stands: an advantage and a disadvantage cancelled in it, or the roller picked it. Without it the server adds a stat block trait's advantage (combatEvent.ts CombatAttackRequest `roll`). */
  settled?: boolean;
  /** What of the mode is the attacker's own, whoever it attacks (combatEvent.ts CombatAttackRequest `roll.own`); absent for a plain d20, and for a mode picked by hand. */
  own?: { adv?: true; dis?: true };
  /** A number the rules add to the d20 (the 2024 exhaustion's -2 a level). */
  modifier?: number;
  cover?: CoverLevel;
  ignoresCover?: boolean;
  /** A hit that is a critical hit by the target's condition (attackAutomation.ts tableAutoCrit). */
  autoCrit?: boolean;
  /** A melee hit that drops the target to 0 hit points knocks it out. */
  knockOut?: boolean;
  /**
   * A melee weapon thrown (its thrown property) at a target beyond its reach, as targetContext.ts attackSituation reads
   * `ranged`: the throw's range in feet (its normal range). The attack is then a ranged weapon attack: no melee weapon's
   * critical dice, no grip, and the server reads this range, not the reach, and that it was thrown.
   */
  thrownRange?: number;
}

export const secretOf = (ctx: RequestContext) => (ctx.secret ? { secret: true as const } : {});
const bonus = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
export const refused = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });
export const COVER_REFUSAL = 'Total cover: it cannot be targeted';

/** The d20 as the roll menu rolls it in the mode it ended on. */
const d20 = (toHit: number, s: AttackSituation): CombatAttackRequest['roll'] => ({ expression: applyRollMode(`1d20${bonus(toHit + (s.modifier ?? 0))}`, '', s.mode ?? 'normal', 'FIFTH_EDITION').expression, ...(s.settled && { settled: true as const }), ...(s.own && { own: s.own }) });

/** The request's cover: half or three-quarters only (the server adds its AC); total cover is no attack. */
function coverOf(s: AttackSituation): { cover?: 'half' | 'threeQuarters' } | { reason: string } {
  if (!s.cover) return {};
  const on = coverOnAttack(s.cover, s.ignoresCover === true);
  if (on.blocks) return { reason: COVER_REFUSAL };
  return on.acBonus > 0 ? { cover: s.cover as 'half' | 'threeQuarters' } : {};
}

/** The number in an expression beside its dice. */
const flatOf = (expression: string) => (signedTerms(expression) ?? []).reduce((sum, { sign, term }) => (term.includes('d') ? sum : sum + sign * Number(term)), 0);
/** What a rider adds under its name: its flat number, and each of its dice. */
const riderTerms = (name: string, expression: string): RollTerm[] => {
  const source = namedTerm(termLabel(name), flatOf(expression));
  const dice = (signedTerms(expression) ?? []).flatMap(({ sign, term }) => (term.includes('d') ? [{ ...source, amount: 0, dice: `${sign < 0 ? '-' : ''}${term}` }] : []));
  return [...(source.amount ? [source] : []), ...dice];
};

const situationFields = (s: AttackSituation) => ({ ...(s.autoCrit && { autoCrit: true as const }), ...(s.knockOut && { knockOut: true as const }) });

// ---------------------------------------------------------------------------
// 1. A weapon attack
// ---------------------------------------------------------------------------

/** A sheet's attack row, stored or worked out (sheetAttacks.ts AttackRow, attacks.ts DerivedAttack). */
export interface WeaponAttackInput {
  name: string;
  attackBonus: number;
  damageRoll?: string;
  damageType?: string;
  range?: number | null;
  properties?: string[];
  /** A worked-out attack's ability, for a critical hit's extra dice (the server reads it with the range). */
  ability?: AbilityKey;
  /**
   * The sheet's hand use for the row (fifthEdition.ts equipSlotUse(row).hands): 2 where it is held in both hands. The grip
   * is read from this alone, never from a property the row lacks: a row that does not say 2 is held in one.
   */
  hands?: 1 | 2;
  additionalDamage?: Array<{ label?: string; damageRoll?: string; damageType?: string }>;
  /** A form's "plus" damage: every part, the first being `damageRoll` (types/game-systems/fifthEdition.ts). */
  damageParts?: Array<{ expression: string; type: string | null }>;
  /** A worked-out row of a versatile weapon held in both hands: its one-handed dice, which a throw rolls (attacks.ts DerivedAttack). */
  oneHandedDamageRoll?: string;
  /** What features add where it is thrown (attacks.ts DerivedAttack). */
  whenThrown?: readonly AttackOptionOffer[];
  riders?: AttackRider[];
  /** Dice an effect adds to the roll (Bless): the sheet shows them, the server adds them to its roll by itself. */
  toHitDice?: Array<{ label: string; dice: string }>;
}

export interface WeaponAttackOptions {
  /** The library item the row links to: its rarity, material and bonus make the hit magical, silvered or adamantine (attacks.ts itemHit). */
  item?: Partial<HitItem>;
  /** The options switched on (attacks.ts attackOptions): their to-hit and flat damage join the roll. */
  options?: readonly AttackOptionOffer[];
  /** The player's rider switches by name; absent, a rider's own default. */
  on?: Readonly<Record<string, boolean>>;
  situation?: AttackSituation;
  /** Dice the player put on this attack before it is rolled (Sneak Attack), without a sign, as sheetAttacks.ts attackDamageRoll takes them. */
  added?: ReadonlyArray<DamageRollPart & { label: string }>;
  /** Stop after a hit: something is decided there (Divine Smite). Only with damage. */
  stopAfterHit?: boolean;
  /**
   * An opportunity attack taken by hand: the server spends the actor's reaction. Only where the campaign offers no card
   * for it (`automation.opportunityAttacks` manual); where it does, the card's `reaction.resolve` spends it and the server
   * refuses this.
   */
  reaction?: boolean;
  /** A lasting spell's own attack (Spiritual Weapon's on a later turn), by the spell's name: a spell attack, so nothing is said of a weapon. */
  spell?: string;
}

/** The label of a versatile weapon's two-handed line, as a worked-out row (attacks.ts build) and the sheet's templates write it, or typed by hand ("Versatile", "2H"). */
export const TWO_HANDED_LINE = /^\s*(?:two[-\s]?hand(?:ed|s)?|versatile|2h)\s*$/i;
const ONE_HANDED_LINE = /^\s*one[-\s]?hand(?:ed|s)?\s*$/i;

/** A damage typed with its type word ("1d8 + 3 slashing", as old sheets have it): the dice roll and the word is the symbol. A word that is not
 *  the stored type, and a slash before dice ("1d8/1d10", two grips and no division), stay text: they would roll something else. */
export function typedDamage(text: string, type: string | undefined): { roll: string; type?: string } {
  const m = /^(.*?\S)\s+([a-z]+)(?:\s+damage)?$/i.exec(text.trim());
  const word = m && readDamageType(m[2]);
  const clear = word && (!type?.trim() || readDamageType(type) === word) && !/\/\s*\d*d\d/i.test(m[1]!);
  return clear && diceExpressionProblem(m[1]!) === null ? { roll: m[1]!, type: type || word } : { roll: text.trim(), type };
}

/**
 * The damage line the roll uses, by the sheet's hand use: a versatile weapon held in both hands for a melee attack rolls
 * its "Two-handed" line where the row has one (a stored row keeps the one-handed dice first; a worked-out row in both
 * hands already rolls the two-handed dice and has none). Otherwise the first line, as the attack block picks the one the
 * Attack and damage rule rolls after a hit, never the two-handed one. The grip is `hands` alone, never a property.
 */
function damageLine(attack: WeaponAttackInput, s: AttackSituation): { roll: string; label: string | undefined; type?: string } | undefined {
  const extras = (attack.additionalDamage ?? []).flatMap((e) => (e.damageRoll?.trim() ? [{ ...typedDamage(e.damageRoll, e.damageType), label: e.label?.trim() || 'Alternate' }] : []))
    .filter((e) => diceExpressionProblem(e.roll) === null);
  const bothHands = attack.hands === 2 && s.thrownRange === undefined;
  const twoHanded = extras.find((e) => TWO_HANDED_LINE.test(e.label));
  if (bothHands && twoHanded) return twoHanded;
  const main = attack.damageRoll ? typedDamage(attack.damageRoll, attack.damageType) : undefined;
  if (main && diceExpressionProblem(main.roll) === null) return { roll: main.roll, label: undefined, type: main.type };
  return extras.find((e) => !TWO_HANDED_LINE.test(e.label));
}

/** A row's other damage lines, which are alternatives to the one rolled: only said, never added. The two grips of a versatile weapon are one weapon's dice and are not named. */
function linesNotRolled(attack: WeaponAttackInput, rolled: { roll: string; type: string } | undefined): string[] {
  const others = (attack.additionalDamage ?? []).flatMap((e) => {
    const label = e.label?.trim() ?? '';
    const { roll, type } = typedDamage(e.damageRoll ?? '', e.damageType);
    // By value: the sheet may have made this line the row's own (fight/model.ts weaponInput).
    const isRolled = roll === rolled?.roll && (type || readDamageType(label) || attack.damageType || '') === rolled.type;
    return !roll || isRolled || TWO_HANDED_LINE.test(label) || ONE_HANDED_LINE.test(label) ? [] : [[roll, type, label && `(${label})`].filter(Boolean).join(' ')];
  });
  return others.length ? [`Not rolled: ${others.join(', ')}`] : [];
}

/**
 * A melee weapon attack (`damage.weapon`: a critical hit's extra dice, Brutal Critical and Savage Attacks): the row's
 * reach (up to 10 ft) and not a ranged weapon by its properties (ammunition, a range), and not thrown (`thrownRange`).
 */
const isMelee = (a: Pick<WeaponAttackInput, 'range' | 'properties'>, s: AttackSituation) =>
  s.thrownRange === undefined && typeof a.range === 'number' && a.range <= 10 && !(a.properties ?? []).some((p) => /^(?:ammunition|range)/i.test(p));
/**
 * Where SRD 5.1 lets Great Weapon Fighting reroll (`weaponAttack.twoHanded`): a melee weapon attack with a two-handed or
 * versatile weapon the sheet says is held in both hands. The server rerolls the weapon's own dice only (the first part).
 */
export const twoHandedMelee = (a: Pick<WeaponAttackInput, 'range' | 'properties' | 'hands'>, s: AttackSituation) =>
  isMelee(a, s) && a.hands === 2 && (a.properties ?? []).some((p) => /^(?:two-handed|versatile)/i.test(p));
/** The validator's limit on a name (validators/diceLimits.ts MAX_ROLL_CHARACTER_NAME_LENGTH). */
export const NAME_MAX = 200;

/** Part counts and lengths the server's schema takes (validators/combatEvent.ts damageParts, expression). */
const PARTS_MAX = 8;
export const EXPRESSION_MAX = 200;

/** `spent`: the one-hit riders in the damage; their effects end once the attack hits (the caller's, as attackDamage says). */
export type WeaponBuilt = { ok: true; request: CombatAttackRequest; notCarried: string[]; spent: AttackRider[] } | { ok: false; reason: string };

export function weaponAttackRequest(ctx: RequestContext, targetTokenId: string, attack: WeaponAttackInput, o: WeaponAttackOptions = {}): WeaponBuilt {
  // A versatile weapon thrown from both hands rolls its one-handed dice (SRD 5.1, Versatile: the larger die is a melee attack's).
  if (o.situation?.thrownRange !== undefined && attack.oneHandedDamageRoll) return weaponAttackRequest(ctx, targetTokenId, { ...attack, damageRoll: attack.oneHandedDamageRoll, oneHandedDamageRoll: undefined }, o);
  const situation = o.situation ?? {};
  // What features add to a throw alone joins the options that are on.
  const onOptions = [...(o.options ?? []), ...(situation.thrownRange !== undefined ? attack.whenThrown ?? [] : [])];
  const toHit = attack.attackBonus + onOptions.reduce((sum, offer) => sum + offer.toHit, 0);
  // Only what the options and riders add: the row's own terms the sheet joins to them (sheetRollTerms.ts requestWithTerms).
  const byOption = onOptions.filter((offer) => offer.toHit).map((offer) => namedTerm(offer.name, offer.toHit));
  const roll = { ...d20(toHit, situation), ...(byOption.length > 0 && { terms: byOption }) };
  const cover = coverOf(situation);
  if ('reason' in cover) return refused(cover.reason);

  const riders = (attack.riders ?? []).filter((r) => r.effectId);
  const optionRiders = onOptions.filter((offer) => offer.damage > 0).map(optionRider);
  const line = damageLine(attack, situation);
  const damageType = line?.type || readDamageType(line?.label) || attack.damageType || '';
  let damage: CombatAttackRequest['damage'];
  let spent: AttackRider[] = [];
  if (line) {
    const withRiders = { name: attack.name, damageRoll: line.roll, damageType, riders: [...riders, ...optionRiders], damageParts: attack.damageParts };
    const rolled = attackDamageRoll(withRiders, { on: o.on, label: line.label, added: o.added });
    if (rolled.damageParts.length > PARTS_MAX || rolled.expression.length > EXPRESSION_MAX) return refused('The damage has more parts than a request takes');
    // The weapon's own dice are the first part (attackDamage puts the riders after it): the server's extra critical dice and rerolls keep to it.
    const byRider = rolled.damageParts.slice(1).flatMap((part, i) => riderTerms(rolled.sources[i + 1]!, part.expression));
    damage = { expression: rolled.expression, parts: rolled.damageParts, ...(byRider.length > 0 && { terms: byRider }), ...(!o.spell && isMelee(attack, situation) && { weapon: true }) };
    spent = rolled.spent;
  }

  const hit = itemHit({ ...o.item, name: attack.name, properties: attack.properties });
  const traits = Object.fromEntries(Object.entries(hit.traits).filter(([, on]) => on));
  const properties = (attack.properties ?? []).filter((p) => p.length > 0 && p.length <= 40).slice(0, 20);
  const notCarried = [
    ...(attack.riders ?? []).filter((r) => !r.effectId && o.on?.[r.name] === true && !o.added?.some((a) => a.label === r.name)).map((r) => `${r.name} is added from the roll menu, which spends its use`),
    ...linesNotRolled(attack, line && { roll: line.roll, type: damageType }),
  ];
  const range = situation.thrownRange ?? attack.range;
  const name = attack.name.trim();
  const sweep = onOptions.find((offer) => offer.sweep);
  const forgo = onOptions.find((offer) => offer.forgo);
  const request: CombatAttackRequest = {
    kind: 'attack', mapId: ctx.mapId, actorTokenId: ctx.actorTokenId, targetTokenId, roll,
    ...(damage && { damage }),
    ...(!o.spell && Object.keys(traits).length > 0 && { traits }),
    ...cover, ...situationFields(situation),
    ...(o.spell && { spell: { name: o.spell } }),
    // Without damage too: the server reads its reach and that it is a melee attack.
    ...(!o.spell && typeof range === 'number' && {
      weaponAttack: { range, ...(properties.length > 0 && { properties }), ...(attack.ability && { ability: attack.ability }), ...(twoHandedMelee(attack, situation) && { twoHanded: true }), ...(situation.thrownRange !== undefined && { thrown: true }) },
    }),
    ...(!o.spell && name && name.length <= NAME_MAX && { weapon: { name } }),
    ...(sweep && { sweep: sweep.name }),
    ...(forgo && { forgo: forgo.name }),
    ...(o.reaction && { reaction: true as const }),
    ...(damage && o.stopAfterHit && { stopAfterHit: true as const }),
    ...secretOf(ctx),
  };
  return { ok: true, request, notCarried, spent };
}

// ---------------------------------------------------------------------------
// 2. A creature's stat block action
// ---------------------------------------------------------------------------

const ABILITY_WORDS = ABILITY_KEYS.map((k) => ABILITY_LABELS[k]).join('|');
const SAVE_DC = new RegExp(String.raw`\bDC\s*(\d+)\s+(${ABILITY_WORDS})\s+saving\s+throw`, 'gi');
const DICE = String.raw`\d+d\d+(?:\s*[+-]\s*\d+)?`;
/** One damage part: "7 (1d8 + 3) slashing damage" (groups 1, 2) or "1 piercing damage" (groups 3, 4). */
const DAMAGE = new RegExp(String.raw`\d+\s*\(\s*(${DICE})\s*\)\s+([a-z]+)\s+damage|\b(\d+)\s+([a-z]+)\s+damage`, 'iy');
const ANY_DICE = new RegExp(DICE, 'i');
const CONDITION = /\b(?:be|become|becomes|is|are)\s+(blinded|charmed|deafened|frightened|grappled|incapacitated|paralyzed|petrified|poisoned|prone|restrained|stunned|unconscious)\b/i;
/** The versatile form: ", or 8 (1d10 + 3) slashing damage if used with two hands" (the only "or" of a hit the reader takes). */
const TWO_HANDS = /,?\s+or\s+(?:\d+\s*\([^)]*\)|\d+)\s+[a-z]+\s+damage\s+if\s+used\s+with\s+two\s+hands(?:\s+to\s+make\s+a\s+melee\s+attack)?/i;
const PLUS = /^,?\s+plus\s+/i;
/** Any other way a text says "half": of the damage, as much, halved. ("half its speed" is no damage.) */
const HALF_WORDS = /\bhalf\s+(?:as\s+much|the|of\s+the)\b|\bhalf\b[^.]*\bdamage\b|\bhalved\b/i;
const WORKS_AGAINST_TURNS = /\b(?:at the (?:start|end) of|whenever|each time|every|until|while)\b/i;

interface DamageRead { expression: string; type: string; raw: string; at: number }

/** The damage parts that start `text` at `from`, joined by "plus" and nothing else; `end` is where the last one stops. */
function readDamageChain(text: string, from = 0): { parts: DamageRead[]; end: number } | null {
  const parts: DamageRead[] = [];
  let pos = from;
  let end = from;
  for (;;) {
    const re = new RegExp(DAMAGE.source, 'iy');
    re.lastIndex = pos;
    const m = re.exec(text);
    if (!m) break;
    parts.push({ expression: (m[1] ?? m[3]).replace(/\s+/g, ''), type: m[2] ?? m[4], raw: m[0], at: m.index });
    end = re.lastIndex;
    const plus = PLUS.exec(text.slice(end));
    if (!plus) break;
    pos = end + plus[0].length;
  }
  return parts.length > 0 ? { parts, end } : null;
}

/** Every damage part in the text, wherever it stands. */
const damageIn = (text: string): number => [...text.matchAll(new RegExp(DAMAGE.source, 'ig'))].length;

/** The text with the damage parts that were read taken out: dice that remain are ones the reader did not account for. */
const withoutParts = (text: string, parts: readonly DamageRead[]): string => parts.reduce((rest, p) => rest.replace(p.raw, ''), text);

const toParts = (read: readonly DamageRead[]): DamageRollPart[] | { reason: string } => {
  const parts = read.map((p) => ({ expression: p.expression, type: readDamageType(p.type) }));
  if (parts.some((p) => p.type === null)) return { reason: 'The damage type is not one the server takes' };
  if (parts.length > PARTS_MAX) return { reason: 'The damage has more parts than a request takes' };
  if (parts.some((p) => diceExpressionProblem(p.expression) !== null)) return { reason: 'The damage is not dice the server rolls' };
  return parts;
};

/** The sentence of `text` around `index` (a sentence ends in a full stop and a capital or the end of the text). */
function sentenceAround(text: string, index: number): { start: number; end: number } {
  let start = 0;
  for (const m of text.slice(0, index).matchAll(/[.!?]\s+(?=[A-Z*"])/g)) start = m.index + m[0].length;
  const stop = /[.!?](?:\s+(?=[A-Z*"])|\s*$)/.exec(text.slice(index));
  return { start, end: stop ? index + stop.index + 1 : text.length };
}

/** An entry's name as a request carries it; empty for one too long. */
const carriedName = (name: string | undefined): string => { const trimmed = (name ?? '').trim(); return trimmed.length <= NAME_MAX ? trimmed : ''; };
const abilityOf = (word: string): AbilityKey => ABILITY_KEYS.find((k) => ABILITY_LABELS[k].toLowerCase() === word.toLowerCase())!;

/**
 * The reader is never wrong silently: a text it is not certain of is refused with a reason (the caller keeps the sheet's
 * own path), and what a built request leaves out is in `notCarried`. It reads the plain SRD 5.1 forms only:
 * - an attack: "+N to hit", one "Hit:" whose first sentence is `damage (plus damage)*`, with the versatile "or ... if used
 *   with two hands" alternative named in `notCarried`; riders after it (a save, a condition, more dice) are named too;
 * - a save: one "DC n Ability saving throw", and its damage in that sentence as "taking damage on a failed save, or half as
 *   much damage on a successful one" (half) or "or take damage" (none); a save with no damage at all.
 * Refused: several saves or attacks in one text, damage anywhere else, "or" damage types or alternatives, a second damage
 * part that is not plainly "plus", per-turn damage, any other word for half.
 * A save is the GM's (`ctx.gm`); an attack may be a player's with a creature they control. An attack names the action
 * (`weapon.name`) as a weapon attack names its row; the attack of a spell that runs on the creature names the `spell`.
 */
export function creatureActionRequest(ctx: RequestContext, action: { name: string; description: string; spell?: string }, targetTokenIds: readonly string[], situation: AttackSituation = {}): Built<CombatAttackRequest | CombatSaveRequest> {
  const said = action.description ?? '';
  const atk = extractAttackBonus(said);
  // The lower damage of a swarm with half its hit points is the server's to count, by the name of the entry the attack carries. Any other stays in the text, and is refused.
  const text = atk !== null && !action.spell && carriedName(action.name) ? withoutLowered(said) : said;
  const saves = [...text.matchAll(SAVE_DC)];
  if (atk !== null) {
    if (targetTokenIds.length !== 1) return refused('An attack is made on one target');
    if ((text.match(/\bto\s+hit\b/gi) ?? []).length > 1 || (text.match(/\bHit:/gi) ?? []).length > 1) return refused('The text holds several attacks');
    const roll = d20(atk, situation);
    const cover = coverOf(situation);
    if ('reason' in cover) return refused(cover.reason);
    const hit = /\bHit:\s*/i.exec(text);
    const hitText = hit ? text.slice(hit.index + hit[0].length) : '';
    // The first sentence, without a "the target must make a DC 11 ... saving throw, taking ..." (a save of its own).
    const sentence = hitText.split(/\.\s/)[0].split(/,?\s+(?:and\s+)?(?:the\s+)?(?:target|creature)\s+must\b/i)[0];
    const twoHands = TWO_HANDS.exec(sentence);
    const plain = twoHands ? sentence.replace(TWO_HANDS, '') : sentence;
    const chain = readDamageChain(plain);
    if (!chain && /\bdamage\b|\bdice\b|\d+d\d+/i.test(sentence)) return refused('The hit\'s damage is not in a form the reader takes');
    if (chain && /\bdamage\b|\bplus\b|\d+\s*\(/i.test(plain.slice(chain.end))) return refused('The hit\'s damage has alternatives or parts the reader does not take');
    const read = chain?.parts ?? [];
    const typed = toParts(read);
    if ('reason' in typed) return refused(typed.reason);
    const rider = hitText.slice(sentence.length);
    const rest = withoutParts(text.replace(TWO_HANDS, ''), read);
    const riderSave = [...rider.matchAll(SAVE_DC)][0];
    const name = carriedName(action.name);
    const notCarried = [
      ...(twoHands ? ['The alternative damage (two hands) is not carried'] : []),
      ...(riderSave ? [`A saving throw after the hit (${riderSave[0]}) is not carried`] : []),
      ...(CONDITION.test(rider) ? [`What follows the hit (${CONDITION.exec(rider)![1]}) is not carried`] : []),
      ...(ANY_DICE.test(rest) ? ['Further dice in the text (damage after the hit, healing) are not carried'] : []),
      ...(typed.length === 0 && /\bdamage\b/i.test(text) ? ['The damage the text names is not carried'] : []),
    ];
    return {
      ok: true, notCarried,
      request: {
        kind: 'attack', mapId: ctx.mapId, actorTokenId: ctx.actorTokenId, targetTokenId: targetTokenIds[0], roll,
        ...(typed.length > 0 && { damage: { expression: typed.map((p) => p.expression).join('+'), parts: typed } }),
        ...cover, ...situationFields(situation),
        // A creature whose stat block makes its weapon attacks magical; the server counts the trait on the hit.
        ...(ctx.magicWeapons && /\bweapon attack\b/i.test(text) && { traits: { magical: true } }),
        // The action's name for the log ("attacks with Scimitar"), as a weapon attack names its row; the server masks it where it masks the creature.
        ...(action.spell ? { spell: { name: action.spell } } : name && { weapon: { name } }),
        ...secretOf(ctx),
      },
    };
  }
  if (saves.length === 0) return refused(/saving\s+throw/i.test(text) ? 'The saving throw is not in the form "DC n Ability saving throw"' : 'The action names neither an attack bonus nor a save');
  if (saves.length > 1) return refused('The text holds several saving throws');
  // The targets roll the save; a creature that rolls its own ("with a successful DC 10 Dexterity saving throw, it catches") is no request for them.
  if (!/\b(?:must\s+(?:succeed\s+on|make(?:\s+on)?)|fails?|can\s+make)\s+a\s+DC/i.test(text)) return refused('The save is not one the targets roll');
  // The server refuses a DC and what a passed save does from a player, and a creature has no sheet DC to fall back on.
  if (!ctx.gm) return refused('Only the DM sets a DC');
  if (targetTokenIds.length === 0) return refused('A save needs a target');
  const save = saves[0];
  const { start, end } = sentenceAround(text, save.index);
  const clause = text.slice(start, end);
  const asked = damageIn(text);
  let read: DamageRead[] = [];
  let onSuccess: 'half' | 'none' | undefined;
  if (asked > 0) {
    const half = /\bsaving\s+throw(?:\s+against\s+this\s+magic)?,\s+taking\s+/i.exec(clause);
    const takes = half ? null : /\bsaving\s+throw\s+or\s+take\s+/i.exec(clause);
    const lead = half ?? takes;
    const chain = lead ? readDamageChain(clause, lead.index + lead[0].length) : null;
    const tail = chain ? clause.slice(chain.end) : '';
    const plain = half
      ? /^\s+on\s+a\s+failed\s+save,\s+or\s+half\s+as\s+much\s+damage\s+on\s+a\s+successful\s+one\.?\s*$/i.test(tail)
      : /^(?:\s+and\s+[^,]*)?\.?\s*$/i.test(tail) && !/\bdamage\b|\bor\b|\bhalf\b|\d+\s*\(/i.test(tail);
    if (!lead || !chain || !plain || WORKS_AGAINST_TURNS.test(clause.slice(0, lead.index))) return refused('The save\'s damage is not in a plain form');
    read = chain.parts;
    if (damageIn(clause) !== read.length || asked !== read.length) return refused('Damage outside the save\'s own sentence is not carried');
    if (HALF_WORDS.test(text.replace(tail, ''))) return refused('Half is said in words the reader does not take');
    onSuccess = half ? 'half' : 'none';
  }
  if (ANY_DICE.test(withoutParts(text, read))) return refused('Dice outside the save\'s damage are not carried');
  const typed = toParts(read);
  if ('reason' in typed) return refused(typed.reason);
  const condition = CONDITION.exec(text.slice(save.index));
  return {
    ok: true,
    notCarried: [
      ...(condition ? [`What a failed save does besides damage (${condition[1]}) is not carried`] : []),
      ...(typed.length === 0 && /\bdamage\b/i.test(text) ? ['The damage the text names is not carried'] : []),
    ],
    request: {
      kind: 'save', mapId: ctx.mapId, actorTokenId: ctx.actorTokenId, targetTokenIds: [...targetTokenIds], ability: abilityOf(save[2]), dc: Number(save[1]),
      ...(typed.length > 0 && { damage: { expression: typed.map((p) => p.expression).join('+'), parts: typed }, onSuccess }),
      // What else a failed save does, the server reads in the entry of this name.
      ...(action.name?.trim() && action.name.trim().length <= NAME_MAX && { action: { name: action.name.trim() } }),
      ...secretOf(ctx),
    },
  };
}

// ---------------------------------------------------------------------------
// 3. An opportunity attack
// ---------------------------------------------------------------------------

// weaponAttackRequest of a melee attack. Where the card is offered, its `reaction.resolve` spends the reaction and the
// request carries nothing more; taken by hand (`automation.opportunityAttacks` manual), with `reaction: true`.

// ---------------------------------------------------------------------------
// 4. A spell
// ---------------------------------------------------------------------------

export interface SpellCastInput {
  /** The spell as the sheet lists it. */
  spell: { name: string; level: number; school?: string | null };
  /** Its library row: the mechanics are read from it (types/spells.ts); without one nothing is known of it. */
  linked: SpellSummary | null;
  /** The slot it is cast at; null for a cantrip or a ritual. */
  slotLevel: number | null;
  /** The caster's total level, for a cantrip's steps. */
  characterLevel: number;
  /** The sheet and its modifiers: Empowered Evocation and the like join the damage (spellMods.ts). */
  sheet?: FifthEditionCharacterData;
  mods: readonly SourcedModifier[];
  /** A stat block creature's spellcasting ability modifier: what a weapon its spell puts on it deals with, there being no sheet. */
  abilityModifier?: number;
  /** The spell attack bonus the sheet rolls with (fifthEditionSpellAttackBonus, or innateAttack). */
  attackBonus: number;
  /** One target per attack for a spell attack (a ray each), all the creatures for a save. */
  targets: readonly string[];
  /** Per target (token id): cover, mode and an automatic critical hit, as for a weapon. */
  situations?: Readonly<Record<string, AttackSituation>>;
  casting?: CombatCasting;
  /** A save's area: the server adds every creature whose centre is in it, those the caster is not sent included; `targets` may then be empty. */
  area?: CombatArea;
  /** A spell a feature gives: a player's DC is their sheet's, which may not be its own. */
  innate?: boolean;
  /** The instance's own mappings: one may give the spell several effects, or one in place of the SRD's several. */
  mappings?: readonly SpellMappingRow[];
  /** The GM's DC; ignored for a player (the server reads the sheet's). */
  dc?: number;
}

const ABILITY_BY_WORD: Record<string, AbilityKey> = Object.fromEntries(ABILITY_KEYS.map((k) => [ABILITY_LABELS[k].toLowerCase(), k]));

/** Whether the spell's darts hit by themselves (Magic Missile): no attack roll and no save. */
export const hasDarts = (linked: Pick<SpellSummary, 'projectiles' | 'attackType' | 'saveAbility'>): boolean => !!linked.projectiles && !linked.attackType && !linked.saveAbility;
/** How many rays or darts a spell of several has at this level; 1 where its row names none. */
export const projectilesAt = (linked: Pick<SpellSummary, 'projectiles' | 'projectilesPerSlot'>, above: number): number => (linked.projectiles ? linked.projectiles + (linked.projectilesPerSlot ?? 0) * Math.max(0, above) : 1);

export const NO_ROW = 'The spell has no library row to read its mechanics from';

/** Why no request says what this spell does, whatever it asks for; null where one may. */
export function spellBar(name: string, linked: SpellSummary, mappings: readonly SpellMappingRow[] = []): string | null {
  if (spellVariantsFor(name, mappings).length > 0) return `${name} comes in several effects and the request carries no choice`;
  if (linked.missEffect) return 'What a missed spell attack still deals is not carried';
  if (linked.delayedDamage) return 'Damage at the end of the next turn is not carried';
  return linked.hpPool ? 'A pool of hit points is not a request yet' : null;
}

/** The slot a request names: a cantrip and a ritual cast at none (the schema takes 1 to 9). */
export const spellSent = (spell: { name: string }, linked: Pick<SpellSummary, 'id'>, slotLevel: number | null) =>
  ({ ...(linked.id && { id: linked.id }), name: spell.name, ...(slotLevel !== null && slotLevel >= 1 && { slotLevel }) });

/**
 * A spell at its targets: one save request for all of them, one request for darts that hit by themselves (a target named once a dart), or one attack request per attack (each ray of a spell of
 * several; the later ones go out in the first one's group, which castWithTargets sets). Never guessed: a spell the
 * request cannot say gives a reason and the sheet's own cast stays.
 */
/** The damage of the attack a running spell gives a stat block's creature (Spiritual Weapon): its dice as cast, with the casting modifier. Null for an effect that gives none. */
export function creatureSpellWeapon(effect: Pick<Effect, 'modifiers'>, abilityModifier: number): { expression: string; type: DamageType } | null {
  const given = effect.modifiers.find((m) => m.kind === 'attack')?.attack;
  if (!given?.die) return null;
  const bonus = abilityModifier ? `${abilityModifier > 0 ? '+' : ''}${abilityModifier}` : '';
  return { expression: `${formulaValue(given.die.count, undefined)}d${formulaValue(given.die.sides, undefined)}${bonus}`, type: given.damageType };
}

/**
 * The damage of the weapon a cast puts on the caster (Spiritual Weapon): its library row has no dice, so the attack made with
 * the cast rolls the weapon's, as the weapon's row does on later turns, a creature's by creatureSpellWeapon.
 */
function casterWeaponDamage({ spell, sheet, mods, mappings, abilityModifier }: SpellCastInput, level: number): CombatAttackRequest['damage'] {
  const effect = CASTER_ONLY_SPELLS.has(spellKey(spell.name)) ? spellEffectFor(spell.name, mappings, level) : undefined;
  if (!effect) return undefined;
  if (!sheet) {
    const weapon = abilityModifier === undefined ? null : creatureSpellWeapon(effect, abilityModifier);
    return weapon ? { expression: weapon.expression, parts: [weapon] } : undefined;
  }
  // The new effect's modifiers first: the same weapon already in force (another slot) gives no second row. A stored row does not stand in its place here.
  const weapon = deriveAttacks({ ...sheet, attacks: [] }, [...collectModifiers({ applied: [effect] }), ...mods])
    .find((attack) => attack.derivedFrom.feature === effect.source.name);
  if (!weapon) return undefined;
  const { expression, damageParts } = attackDamageRoll(weapon);
  return { expression, parts: damageParts, ...(weapon.damage.terms.length > 0 && { terms: weapon.damage.terms }) };
}

export function spellRequests(ctx: RequestContext, i: SpellCastInput): BuiltMany {
  const { linked } = i;
  if (!linked) return refused(NO_ROW);
  const bar = spellBar(i.spell.name, linked, i.mappings);
  if (bar) return refused(bar);
  const darts = hasDarts(linked);
  if (!darts && !!linked.saveAbility === !!linked.attackType) return refused(linked.saveAbility ? 'A spell with an attack and a save is not carried' : 'The spell makes no attack and asks for no save');
  if (i.targets.length === 0 && !(i.area && linked.saveAbility)) return refused('Pick a target first');

  const level = i.slotLevel ?? i.spell.level;
  // `later`: a further attack of the same cast, which a modifier that counts once a cast leaves alone.
  const partsOf = (later: boolean) => withSpellDamageMods(
    // What the cast itself rolls: none of the row's dice where they are no part of casting it, at a target as without one.
    noDamageOnCast(linked.name, linked.noCastDamage) ? [] : spellDamage({ damage: linked.damage, higherLevel: linked.higherLevel, scaledDamage: linked.scaledDamage, spellLevel: i.spell.level, slotLevel: i.slotLevel, characterLevel: i.characterLevel }),
    i.sheet, i.mods, { level, school: linked.school ?? i.spell.school, classes: linked.classes, name: i.spell.name, attack: !!linked.attackType }, later,
  );
  const parts = partsOf(false);
  const rows = parts.filter((p) => !p.added);
  // Several entries may be alternatives or one hit (Flame Strike): read only where the row or its SRD name says they add up.
  if (rows.length > 1 && !damageAddsUp(i.spell.name, linked.damageAddsUp)) return refused('A spell with several damage entries is not guessed: they may be alternatives');
  const upcast = rows.length > 1 && i.slotLevel !== null && i.slotLevel > i.spell.level;
  // A row that says which entries grow has grown them; else the SRD name says whether the first is one of them.
  const misplaced = upcast && parts[0].scaled && !linked.scaledDamage && !ADDITIVE_SPELLS.get(i.spell.name.trim().toLowerCase())?.includes(readDamageType(parts[0].type) ?? '');
  if (misplaced) return refused('The dice a higher slot adds would go on the wrong damage entry');
  const damageOf = (of: typeof parts) => {
    const typed = of.map((p) => ({ expression: p.expression, type: readDamageType(p.type) }));
    // A term is a number or dice, never both.
    const terms = of.flatMap((p) => p.terms.flatMap(({ dice, once: _once, amount, ...term }): RollTerm[] => [...(amount ? [{ ...term, amount }] : []), ...(dice ? [{ ...term, amount: 0, dice }] : [])]));
    return typed.length > 0 ? { expression: typed.map((p) => p.expression).join('+'), parts: typed, ...(terms.length > 0 && { terms }) } : undefined;
  };
  const damage = damageOf(parts) ?? (linked.attackType ? casterWeaponDamage(i, level) : undefined);
  const notCarried = [
    // The row reads its per-slot dice from "At Higher Levels" (backend spellMechanics.ts higherLevel); one without them adds none.
    ...(upcast && !parts.some((p) => p.scaled) ? ['The dice a higher slot adds are not in the library row and not added'] : []),
    ...(i.spell.name.trim().toLowerCase() === 'eldritch blast' && !linked.projectiles && i.characterLevel >= 5 ? ['Eldritch Blast: the row has no beam count, one beam is requested (two from level 5, three from 11, four from 17)'] : []),
  ];
  if (damage && (diceExpressionProblem(damage.expression) !== null || damage.expression.length > EXPRESSION_MAX)) return refused('The damage is not dice the server rolls');
  const spell = spellSent(i.spell, linked, i.slotLevel);
  const casting = i.casting ? { casting: i.casting } : {};

  if (linked.saveAbility) {
    if (i.innate && !ctx.gm) return refused('A player\'s DC is the sheet\'s, which is not this spell\'s');
    const request: CombatSaveRequest = {
      kind: 'save', mapId: ctx.mapId, actorTokenId: ctx.actorTokenId, targetTokenIds: [...i.targets], ability: ABILITY_BY_WORD[linked.saveAbility],
      ...(i.area && { area: i.area }), ...(damage && { damage }), ...(ctx.gm && i.dc !== undefined && { dc: i.dc }), spell, ...casting, ...secretOf(ctx),
    };
    return { ok: true, requests: [request], notCarried };
  }

  // Attacks: the first creates the cast, the later ones are sent with its group.
  const rays = projectilesAt(linked, level - i.spell.level);
  if (darts) {
    if (!damage) return refused('The library row has no damage for a dart');
    if (i.targets.length !== rays) return refused(`Name a target for each of the ${rays} darts`);
    const at = new Map<string, number>();
    for (const id of i.targets) at.set(id, (at.get(id) ?? 0) + 1);
    for (const id of at.keys()) {
      const cover = coverOf(i.situations?.[id] ?? {});
      if ('reason' in cover) return refused(cover.reason);
    }
    return { ok: true, requests: [{ kind: 'darts', mapId: ctx.mapId, actorTokenId: ctx.actorTokenId, targetTokenIds: [...at.keys()], darts: [...at.values()], damage, spell, ...casting, ...secretOf(ctx) }], notCarried };
  }
  if (i.targets.length !== rays) return refused(`Name a target for each of the ${rays} attack${rays === 1 ? '' : 's'}`);
  const requests: CombatRequest[] = [];
  const laterDamage = damageOf(partsOf(true)) ?? damage;
  for (const [at, targetTokenId] of i.targets.entries()) {
    const situation = i.situations?.[targetTokenId] ?? {};
    const roll = d20(i.attackBonus, situation);
    const cover = coverOf(situation);
    if ('reason' in cover) return refused(cover.reason);
    requests.push({
      kind: 'attack', mapId: ctx.mapId, actorTokenId: ctx.actorTokenId, targetTokenId, roll,
      ...(damage && { damage: at === 0 ? damage : laterDamage }), ...cover, ...situationFields(situation), spell, ...casting, ...secretOf(ctx),
    });
  }
  return { ok: true, requests, notCarried };
}
