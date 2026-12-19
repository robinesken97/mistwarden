// Added for Mistwarden on 2026-12-19.
/**
 * Builders of the server's combat requests (`combat.request`, utils/rules/effects/combatEvent.ts CombatRequest): a weapon
 * attack from the sheet's attack row, a creature's stat block action, and a spell at its targets. Pure; nothing calls them yet.
 *
 * No second rule: the numbers come from the functions the sheet's own roll path calls (attacks.ts attackOptions,
 * optionRider and attackDamage via sheetAttacks.ts attackDamageRoll; rollModes.ts applyRollMode; targetContext.ts
 * coverOnAttack; spellDice.ts spellDamage and spellMods.ts withSpellDamageMods). The request is built from the same inputs
 * the sheet rolls with, so it carries the same bonus, dice and types (utils/__tests__/combatRequests.test.ts renders the
 * sheet's attack list and compares).
 *
 * What the server adds itself is never put in: a critical hit's doubled dice, Brutal Critical's extra dice, Overchannel's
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
  optionRider, itemHit, readDamageType, withSpellDamageMods,
  type AttackOptionOffer, type AttackRider, type DamageRollPart, type HitItem, type SourcedModifier,
} from '@/utils/rules/effects';
import { spellDamage } from '@/utils/spellDice';
import { applyRollMode, type RollMode } from '@/utils/rollModes';
import { coverOnAttack } from '@/utils/rules/targetContext';
import type { CoverLevel } from '@/utils/rules/optionalRules';
import { ABILITY_KEYS, ABILITY_LABELS, type AbilityKey } from '@/utils/rules/fifthEdition';
import { diceExpressionProblem } from '@/utils/diceExpression';
import { extractAttackBonus } from '@/utils/npcRolls';
import { srdSpellVariants } from '@/utils/rules/effects/srdSpells';
import type { SpellSummary } from '@/types/spells';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

export type Built<R> = { ok: true; request: R; notCarried: string[] } | { ok: false; reason: string };
export type BuiltMany = { ok: true; requests: CombatRequest[]; notCarried: string[] } | { ok: false; reason: string };

/** Who asks, on which map; the actor and the targets are tokens. */
export interface RequestContext {
  mapId: string;
  actorTokenId: string;
  /** What the table's own roll path would send as `secret` (see the head of this file): true or nothing, never false (the server reads a hidden token). */
  secret?: boolean;
  /** The asker is the GM: only then the request may carry a DC or what a passed save does (the server refuses it from a player). */
  gm?: boolean;
}

/**
 * What the attacker's client worked out of the target (SheetRollPopup): the mode the roll menu ended on (the rules' mode
 * in Auto, the player's pick otherwise), cover and an automatic critical hit. An attack the rules fail (a condition) or
 * the map rules out (out of range) is the caller's refusal: no request is built for it.
 */
export interface AttackSituation {
  mode?: RollMode;
  cover?: CoverLevel;
  ignoresCover?: boolean;
  /** A melee hit that is a critical hit by the target's condition (attackAutomation.ts tableAutoCrit). */
  autoCrit?: boolean;
  /** A melee hit that drops the target to 0 hit points knocks it out. */
  knockOut?: boolean;
}

const secretOf = (ctx: RequestContext) => (ctx.secret ? { secret: true as const } : {});
const bonus = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
const refused = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });
const COVER_REFUSAL = 'Total cover: it cannot be targeted';

/** The d20 as the roll menu rolls it in the mode it ended on. */
const d20 = (toHit: number, s: AttackSituation): { expression: string } => ({ expression: applyRollMode(`1d20${bonus(toHit)}`, '', s.mode ?? 'normal', 'FIFTH_EDITION').expression });

/** The request's cover: half or three-quarters only (the server adds its AC); total cover is no attack. */
function coverOf(s: AttackSituation): { cover?: 'half' | 'threeQuarters' } | { reason: string } {
  if (!s.cover) return {};
  const on = coverOnAttack(s.cover, s.ignoresCover === true);
  if (on.blocks) return { reason: COVER_REFUSAL };
  return on.acBonus > 0 ? { cover: s.cover as 'half' | 'threeQuarters' } : {};
}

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
  additionalDamage?: Array<{ label?: string; damageRoll?: string; damageType?: string }>;
  riders?: AttackRider[];
  /** Dice an effect adds to the roll (Bless): the sheet shows them, a request cannot carry them. */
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
}

/** The first damage line a roll can use, as AttacksList picks the one the Attack and damage rule rolls after a hit. */
function firstLine(attack: WeaponAttackInput): { roll: string; label: string | undefined; type: string | undefined } | undefined {
  if (attack.damageRoll && diceExpressionProblem(attack.damageRoll) === null) return { roll: attack.damageRoll, label: undefined, type: attack.damageType };
  return (attack.additionalDamage ?? []).flatMap((e) => (e.damageRoll?.trim() ? [{ roll: e.damageRoll.trim(), label: e.label?.trim() || 'Alternate', type: e.damageType }] : []))
    .find((e) => diceExpressionProblem(e.roll) === null);
}

/** Part counts and lengths the server's schema takes (validators/combatEvent.ts damageParts, expression). */
const PARTS_MAX = 8;
const EXPRESSION_MAX = 200;

/** `spent`: the one-hit riders in the damage; their effects end once the attack hits (the caller's, as attackDamage says). */
export type WeaponBuilt = { ok: true; request: CombatAttackRequest; notCarried: string[]; spent: AttackRider[] } | { ok: false; reason: string };

export function weaponAttackRequest(ctx: RequestContext, targetTokenId: string, attack: WeaponAttackInput, o: WeaponAttackOptions = {}): WeaponBuilt {
  const situation = o.situation ?? {};
  const onOptions = o.options ?? [];
  const toHit = attack.attackBonus + onOptions.reduce((sum, offer) => sum + offer.toHit, 0);
  const roll = d20(toHit, situation);
  const cover = coverOf(situation);
  if ('reason' in cover) return refused(cover.reason);

  const riders = (attack.riders ?? []).filter((r) => r.effectId);
  const optionRiders = onOptions.filter((offer) => offer.damage > 0).map(optionRider);
  const line = firstLine(attack);
  let damage: CombatAttackRequest['damage'];
  let spent: AttackRider[] = [];
  if (line) {
    const withRiders = { name: attack.name, damageRoll: line.roll, damageType: line.type || readDamageType(line.label) || attack.damageType || '', riders: [...riders, ...optionRiders] };
    const rolled = attackDamageRoll(withRiders, { on: o.on, label: line.label });
    if (rolled.damageParts.length > PARTS_MAX || rolled.expression.length > EXPRESSION_MAX) return refused('The damage has more parts than a request takes');
    damage = { expression: rolled.expression, parts: rolled.damageParts, weapon: true };
    spent = rolled.spent;
  }

  const hit = itemHit({ ...o.item, name: attack.name, properties: attack.properties });
  const traits = Object.fromEntries(Object.entries(hit.traits).filter(([, on]) => on));
  const properties = (attack.properties ?? []).filter((p) => p.length > 0 && p.length <= 40).slice(0, 20);
  const notCarried = [
    ...(attack.toHitDice ?? []).map((d) => `${d.label} ${d.dice} is not added to the roll`),
    ...(attack.riders ?? []).filter((r) => !r.effectId && o.on?.[r.name] === true).map((r) => `${r.name} is added from the roll menu, which spends its use`),
  ];
  const request: CombatAttackRequest = {
    kind: 'attack', mapId: ctx.mapId, actorTokenId: ctx.actorTokenId, targetTokenId, roll: { expression: roll.expression },
    ...(damage && { damage }),
    ...(Object.keys(traits).length > 0 && { traits }),
    ...cover, ...situationFields(situation),
    ...(damage && typeof attack.range === 'number' && { weaponAttack: { range: attack.range, ...(properties.length > 0 && { properties }), ...(attack.ability && { ability: attack.ability }) } }),
    ...secretOf(ctx),
  };
  return { ok: true, request, notCarried, spent };
}

// ---------------------------------------------------------------------------
// 2. A creature's stat block action
// ---------------------------------------------------------------------------

const ABILITY_WORDS = ABILITY_KEYS.map((k) => ABILITY_LABELS[k]).join('|');
const SAVE_DC = new RegExp(String.raw`\bDC\s*(\d+)\s+(${ABILITY_WORDS})\s+saving\s+throw`, 'i');
const DICE = String.raw`\d+d\d+(?:\s*[+-]\s*\d+)?`;
/** "7 (1d8 + 3) slashing damage": the dice in the brackets (or bare), then the type word, then "damage". */
const DAMAGE_DICE = new RegExp(String.raw`(${DICE})\s*\)?\s+(?:points\s+of\s+)?([a-z]+)\s+damage`, 'gi');
const DAMAGE_FLAT = /\bHit:\s*(\d+)\s+([a-z]+)\s+damage/i;
const HALF = /\bhalf\s+(?:as\s+much\s+)?damage\b|\bhalf\s+as\s+much\b/i;
const ALTERNATIVE = /,?\s+or\s+\d+\s*\([^)]*\)[^.]*\bif\b/i;
const CONDITION = /\b(?:be|become|becomes|is|are)\s+(blinded|charmed|deafened|frightened|grappled|incapacitated|paralyzed|petrified|poisoned|prone|restrained|stunned|unconscious)\b/i;

/** The typed damage of a text, in order: dice with their type, `[]` where it names none. */
function readDamage(text: string, flatAllowed: boolean): DamageRollPart[] {
  const parts = [...text.matchAll(DAMAGE_DICE)].map((m) => ({ expression: m[1].replace(/\s+/g, ''), type: readDamageType(m[2]) }));
  if (parts.length > 0 || !flatAllowed) return parts;
  const flat = DAMAGE_FLAT.exec(text);
  return flat ? [{ expression: flat[1], type: readDamageType(flat[2]) }] : [];
}

const abilityOf = (word: string): AbilityKey => ABILITY_KEYS.find((k) => ABILITY_LABELS[k].toLowerCase() === word.toLowerCase())!;

/**
 * A stat block action (`{ name, description }`) as one request: an attack where the text names a bonus "to hit", else a
 * save where it names "DC n Ability saving throw". Read from the prose by the SRD 5.1 wording: a hit's damage is the
 * first sentence after "Hit:" up to a "or ... if used with two hands" alternative; "or half as much damage on a
 * successful one" is `onSuccess: 'half'`, any other save with damage `none`. A save is the GM's (`ctx.gm`); an attack may be a player's with a creature they control.
 */
export function creatureActionRequest(ctx: RequestContext, action: { name: string; description: string }, targetTokenIds: readonly string[], situation: AttackSituation = {}): Built<CombatAttackRequest | CombatSaveRequest> {
  const text = action.description ?? '';
  const atk = extractAttackBonus(text);
  const save = SAVE_DC.exec(text);
  if (atk !== null) {
    if (targetTokenIds.length !== 1) return refused('An attack is made on one target');
    const roll = d20(atk, situation);
    const cover = coverOf(situation);
    if ('reason' in cover) return refused(cover.reason);
    const hitText = /\bHit:\s*([^]*)/i.exec(text)?.[1] ?? '';
    // The first sentence, without a "or 8 (1d10 + 3) slashing damage if used with two hands" alternative and without "the target must make a DC 11 ... saving throw, taking ..." (a save of its own).
    const sentence = hitText.split(/\.\s/)[0].split(/,?\s+or\s+\d+\s*\(/i)[0].split(/,?\s+(?:and\s+)?(?:the\s+)?(?:target|creature)\s+must\b/i)[0];
    const parts = readDamage(sentence, true);
    if (parts.length > PARTS_MAX) return refused('The damage has more parts than a request takes');
    if (parts.some((p) => diceExpressionProblem(p.expression) !== null)) return refused('The damage is not dice the server rolls');
    const rider = hitText.slice(sentence.length);
    const notCarried = [
      ...(ALTERNATIVE.test(hitText) ? ['The alternative damage (two hands) is not carried'] : []),
      ...(SAVE_DC.test(rider) ? [`A saving throw after the hit (${SAVE_DC.exec(rider)![0]}) is not carried`] : []),
      ...(CONDITION.test(rider) ? [`What follows the hit (${CONDITION.exec(rider)![1]}) is not carried`] : []),
    ];
    return {
      ok: true, notCarried,
      request: {
        kind: 'attack', mapId: ctx.mapId, actorTokenId: ctx.actorTokenId, targetTokenId: targetTokenIds[0], roll: { expression: roll.expression },
        ...(parts.length > 0 && { damage: { expression: parts.map((p) => p.expression).join('+'), parts } }),
        ...cover, ...situationFields(situation), ...secretOf(ctx),
      },
    };
  }
  if (!save) return refused('The action names neither an attack bonus nor a save');
  // The server refuses a DC and what a passed save does from a player, and a creature has no sheet DC to fall back on.
  if (!ctx.gm) return refused('Only the DM sets a DC');
  if (targetTokenIds.length === 0) return refused('A save needs a target');
  const parts = readDamage(text, false);
  if (parts.length > PARTS_MAX) return refused('The damage has more parts than a request takes');
  const condition = CONDITION.exec(text.slice(save.index));
  return {
    ok: true,
    notCarried: condition ? [`What a failed save does besides damage (${condition[1]}) is not carried`] : [],
    request: {
      kind: 'save', mapId: ctx.mapId, actorTokenId: ctx.actorTokenId, targetTokenIds: [...targetTokenIds], ability: abilityOf(save[2]), dc: Number(save[1]),
      ...(parts.length > 0 && { damage: { expression: parts.map((p) => p.expression).join('+'), parts }, onSuccess: HALF.test(text) ? 'half' as const : 'none' as const }),
      ...secretOf(ctx),
    },
  };
}

// ---------------------------------------------------------------------------
// 3. An opportunity attack
// ---------------------------------------------------------------------------

// None: CombatAttackRequest has no field that marks the actor's reaction (and the strict schema refuses one), so the
// attack is weaponAttackRequest of a melee attack and the reaction is not spent by the server. Decisions in the PR.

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
  /** The GM's DC; ignored for a player (the server reads the sheet's). */
  dc?: number;
}

const ABILITY_BY_WORD: Record<string, AbilityKey> = Object.fromEntries(ABILITY_KEYS.map((k) => [ABILITY_LABELS[k].toLowerCase(), k]));

/**
 * A spell at its targets: one save request for all of them, or one attack request per attack (each ray of a spell of
 * several; the later ones go out in the first one's group, which castWithTargets sets). Never guessed: a spell the
 * request cannot say gives a reason and the sheet's own cast stays.
 */
export function spellRequests(ctx: RequestContext, i: SpellCastInput): BuiltMany {
  const { linked } = i;
  if (!linked) return refused('The spell has no library row to read its mechanics from');
  if (srdSpellVariants(i.spell.name).length > 0) return refused(`${i.spell.name} comes in several effects and the request carries no choice`);
  if (linked.projectiles && !linked.attackType) return refused('Darts that hit by themselves are not a request yet');
  if (linked.missEffect) return refused('What a missed spell attack still deals is not carried');
  if (linked.delayedDamage) return refused('Damage at the end of the next turn is not carried');
  if (linked.hpPool) return refused('A pool of hit points is not a request yet');
  if (!!linked.saveAbility === !!linked.attackType) return refused(linked.saveAbility ? 'A spell with an attack and a save is not carried' : 'The spell makes no attack and asks for no save');
  if (i.targets.length === 0 && !(i.area && linked.saveAbility)) return refused('Pick a target first');

  const level = i.slotLevel ?? i.spell.level;
  const parts = withSpellDamageMods(
    spellDamage({ damage: linked.damage, higherLevel: linked.higherLevel, spellLevel: i.spell.level, slotLevel: i.slotLevel, characterLevel: i.characterLevel }),
    i.sheet, i.mods, { level, school: linked.school ?? i.spell.school, classes: linked.classes, name: i.spell.name },
  );
  if (parts.length > 1) return refused('A spell with several damage entries is not guessed: they may be alternatives');
  const damage = parts.length === 1 ? { expression: parts[0].expression, parts: [{ expression: parts[0].expression, type: readDamageType(parts[0].type) }] } : undefined;
  if (damage && (diceExpressionProblem(damage.expression) !== null || damage.expression.length > EXPRESSION_MAX)) return refused('The damage is not dice the server rolls');
  // A cantrip casts at no slot (the schema takes 1 to 9); a ritual too.
  const spell = { ...(linked.id && { id: linked.id }), name: i.spell.name, ...(i.slotLevel !== null && i.slotLevel >= 1 && { slotLevel: i.slotLevel }) };
  const casting = i.casting ? { casting: i.casting } : {};

  if (linked.saveAbility) {
    if (i.innate && !ctx.gm) return refused('A player\'s DC is the sheet\'s, which is not this spell\'s');
    const request: CombatSaveRequest = {
      kind: 'save', mapId: ctx.mapId, actorTokenId: ctx.actorTokenId, targetTokenIds: [...i.targets], ability: ABILITY_BY_WORD[linked.saveAbility],
      ...(i.area && { area: i.area }), ...(damage && { damage }), ...(ctx.gm && i.dc !== undefined && { dc: i.dc }), spell, ...casting, ...secretOf(ctx),
    };
    return { ok: true, requests: [request], notCarried: [] };
  }

  // Attacks: the first creates the cast, the later ones are sent with its group.
  const rays = linked.projectiles ? linked.projectiles + (linked.projectilesPerSlot ?? 0) * Math.max(0, level - i.spell.level) : 1;
  if (i.targets.length !== rays) return refused(`Name a target for each of the ${rays} attack${rays === 1 ? '' : 's'}`);
  const requests: CombatRequest[] = [];
  for (const targetTokenId of i.targets) {
    const situation = i.situations?.[targetTokenId] ?? {};
    const roll = d20(i.attackBonus, situation);
    const cover = coverOf(situation);
    if ('reason' in cover) return refused(cover.reason);
    requests.push({
      kind: 'attack', mapId: ctx.mapId, actorTokenId: ctx.actorTokenId, targetTokenId, roll: { expression: roll.expression },
      ...(damage && { damage }), ...cover, ...situationFields(situation), spell, ...casting, ...secretOf(ctx),
    });
  }
  return { ok: true, requests, notCarried: [] };
}
