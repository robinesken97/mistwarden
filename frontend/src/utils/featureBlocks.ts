// Added for Mistwarden on 2026-12-12.
/**
 * A 5E sheet's feature building blocks (rules/fifthEdition.ts) as the sheet
 * and the roll menu use them: a pool spent in any amount, the dice a feature
 * grants and the dice the sheet was granted, the extra d20 a feature's use
 * buys, and the damage riders offered on a damage roll.
 *
 * Pure functions over the sheet. A pool and a rider's spell slot are the
 * owner's own sheet, saved through the normal character update
 * (useSheetActions saveSheet); a granted die and a feature's use spent on a
 * roll are the server's to spend (`dice.roll` with `grantedDie` or
 * `extraD20`, `character.die.grant`), so a die is never spent twice.
 */

import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { CombatState, DiceRollEvent, Token } from '@/types';
import { collectSheetFeatures, readFeatureUses, type FeatureEntry, type FeatureRecharge } from '@/utils/featureEntries';
import {
  extraD20Expression,
  grantDieSides,
  grantedDieFits,
  grantedDieText,
  poolMaximum,
  poolRemaining,
  readFeaturePool,
  readGrantedDice,
  restoreToPool,
  riderDamage,
  setPoolRemaining,
  slotEditionOf,
  srdRider,
  spendFromPool,
  type DamageRider,
  type DieDo,
  type GrantedDie,
  type PoolChange,
  type RerollRollKind,
  type RiderDamage,
  type RiderNeed,
} from '@/utils/rules/fifthEdition';
import { castLevels, sheetAfterCast, spendSlot, type SlotPool } from '@/utils/sheetMechanics';
import { MISS_HITS, NO_DISADVANTAGE, dieAmount, dieChoices, dieChoiceText, rerollText } from '@/utils/rules/effects/dice';
import { holds, sheetStates, sheetTags } from '@/utils/rules/effects/evaluate';
import { foeOfState, isStateTag, settleStates, statesHold } from '@/utils/rules/effects/states';
import type { Effect } from '@/utils/rules/effects/model';
import { attackFits, baseFeatureName, canSneakAttack, countsForWeapon, markedWeapons, UNARMED_STRIKE, type DerivedAttack } from '@/utils/rules/effects';
import type { EffectView } from '@/types/effects';
import { FORETOLD_D20 } from '@/utils/foretold';
import { aheadRule } from '@/utils/featureUseBlocks';
import { rollKindLabel } from '@/utils/rollKinds';
import { SPELL_SLOTS_MAX } from '@/constants/sheetLimits';

type Sheet = FifthEditionCharacterData;

/** A feature with its place in the sheet's list (collectSheetFeatures), which every change names it by. */
interface Placed {
  index: number;
  name: string;
}

// --- Pools -----------------------------------------------------------------

/** A pool as the sheet shows it: its maximum on this sheet, what is left, and whether the maximum was typed. */
export interface PoolView extends Placed {
  max: number;
  remaining: number;
  used: number;
  typed: boolean;
  recharge: FeatureRecharge;
}

/** The sheet's pools, in the order of its features. */
export function sheetPools(sheet: Sheet): PoolView[] {
  return collectSheetFeatures(sheet).flatMap((f, index) => {
    const pool = readFeaturePool(f.pool);
    if (!pool) return [];
    return [{ index, name: f.name, max: poolMaximum(pool, sheet), remaining: poolRemaining(pool, sheet), used: pool.used, typed: typeof pool.max === 'number', recharge: pool.recharge }];
  });
}

/** What a tap does to a pool: spend some, give some back, or set what is left by hand. */
export type PoolEdit = { spend: number } | { restore: number } | { remaining: number } | { max: number };

/**
 * The sheet with feature `index`'s pool changed, and a warning where it went
 * past a limit (kept: limits are soft). `{ max }` types the maximum by hand
 * in place of its formula. Throws when that feature is no longer there by
 * `name`, so a tap never lands on another feature after the sheet changed.
 */
export function changeFeaturePool(sheet: Sheet, index: number, name: string, edit: PoolEdit): { sheet: Sheet; warning?: string } {
  const features = collectSheetFeatures(sheet);
  const pool = readFeaturePool(features[index]?.pool);
  if (!pool || features[index].name !== name) throw new Error('The features changed meanwhile. Open the sheet again.');
  const change: PoolChange =
    'spend' in edit ? spendFromPool(pool, edit.spend, sheet)
      : 'restore' in edit ? restoreToPool(pool, edit.restore)
        : 'remaining' in edit ? setPoolRemaining(pool, edit.remaining, sheet)
          : { pool: { ...pool, max: Math.max(0, Math.floor(edit.max)) } };
  const out = { ...sheet, featuresAndTraits: features.map((f, i) => (i === index ? { ...f, pool: change.pool } : f)) };
  delete (out as Record<string, unknown>).features;
  return change.warning ? { sheet: out, warning: change.warning } : { sheet: out };
}

// --- Granted dice ----------------------------------------------------------

/** A feature that grants a die: its size now, and the uses it has left (undefined where it counts none). */
export interface GrantOption extends Placed {
  die: number | undefined;
  usesLeft: number | undefined;
}

/** The sheet's features that grant a die, for the "give" menu; `die` undefined below the level the formula starts at. */
export function grantOptions(sheet: Sheet): GrantOption[] {
  return collectSheetFeatures(sheet).flatMap((f, index) => {
    if (!f.grant) return [];
    const uses = readFeatureUses(f.uses);
    return [{ index, name: f.name, die: grantDieSides(f.grant, sheet), usesLeft: uses ? uses.max - uses.used : undefined }];
  });
}

/** A die granted to the sheet, at the index a roll spends it by. */
export type HeldDie = GrantedDie & { index: number };

/** The dice granted to the sheet, each with the index a roll spends it by. */
export const heldGrantedDice = (sheet: Sheet): HeldDie[] => readGrantedDice(sheet).map((d, index) => ({ ...d, index }));

/** What `dice.roll` carries to add granted die `index` to a roll of `characterId`'s and spend it. */
export function grantedDieFields(characterId: string, die: HeldDie, alone = false): Pick<DiceRollEvent, 'grantedDie'> {
  return { grantedDie: { characterId, index: die.index, die: die.die, from: die.from, featureName: die.featureName, ...(alone && { alone: true as const }) } };
}

// --- Rerolls and the extra d20 ---------------------------------------------

/** A feature with an extra d20 to spend on a roll of this kind, and its uses left. */
export interface ExtraD20Option extends Placed {
  usesLeft: number;
}

/** The features whose use rolls an extra d20 on a roll of `kind`, with a use left. */
export function extraD20Options(sheet: Sheet, kind: RerollRollKind): ExtraD20Option[] {
  return collectSheetFeatures(sheet).flatMap((f, index) => {
    const uses = readFeatureUses(f.uses);
    if (f.reroll?.type !== 'extraD20' || !f.reroll.on.includes(kind) || !uses || uses.used >= uses.max) return [];
    return [{ index, name: f.name, usesLeft: uses.max - uses.used }];
  });
}

/** The names of the features whose reroll rules the server applies to a roll of `kind` (for a note under the roll button); one for a damage type alone depends on the roll, so it is left out. */
export function rerollNotes(sheet: Sheet, kind: RerollRollKind, weapon = false): string[] {
  return collectSheetFeatures(sheet).flatMap((f) =>
    f.reroll?.type === 'reroll' && f.reroll.on.includes(kind) && (kind !== 'damage' || (!f.reroll.damageType && !f.reroll.spellOnly && (!f.reroll.weaponOnly || weapon))) ? [f.name] : []
  );
}

// --- What the roll menu offers to spend on a roll ----------------------------

/** The roll kind a dice action or a granted die is matched on, read off a roll's purpose ("Athletics Check"): an initiative roll is a check; none for any other kind. */
export function dieRollKind(purpose: string): RerollRollKind | null {
  if (/^initiative(\s|\(|$)/i.test(purpose.trim())) return 'check';
  const { kind } = rollKindLabel({ purpose });
  const mapped = kind === 'initiative' ? 'check' : kind;
  return mapped === 'attack' || mapped === 'check' || mapped === 'save' || mapped === 'damage' ? mapped : null;
}

/** What a roll-menu row spends, as the host's roll needs it. */
export type DieUse =
  | { type: 'die'; index: number; name: string; do: DieDo; sides?: number; /** How many times it takes its number, where it may more than once. */ picks?: number }
  | { type: 'granted'; die: HeldDie }
  | { type: 'extraD20'; index: number; name: string }
  | { type: 'ahead'; id: string };

/** A row the roll menu lists under its modes: what it does to the roll, and what it spends. */
export interface DieRow {
  key: string;
  label: string;
  use: DieUse;
  /** A die rolled already: its sides, what it showed, and the head its rows stand under. */
  rolled?: { sides: number; value: number; group: string };
  /** On a granted die: the words of the button that gives it up unrolled. */
  drop?: string;
}

const left = (n: number | undefined) => (n === undefined ? '' : `, ${n} left`);

/**
 * The rows the roll menu lists for a roll of `kind` whose Normal expression is
 * `expression`, in this order: the sheet's own dice actions that can be used
 * now (a die to add, or a d20 that counts as 20 on a plain d20 test), the dice
 * granted to the sheet that fit the roll, the extra d20 of a feature with a
 * use left, and (only at the table, where the server makes the roll) the dice a feature rolled ahead that are for this roll. A die another creature's roll gets (`whose: 'other'`) is no row.
 */
export function dieRows(sheet: Sheet, kind: RerollRollKind | null, expression: string, atTable = true): DieRow[] {
  if (!kind) return [];
  const plainD20 = FORETOLD_D20.test(expression.trim());
  const actions = dieChoices(sheet, kind, 'own').flatMap((c): DieRow[] => {
    if (c.problem || (c.action.do === 'set20' && !plainD20) || (c.action.do === 'reroll' && extraD20Expression(expression) === null)) return [];
    if (c.picks) {
      return Array.from({ length: c.picks }, (_, i) => i + 1).map((picks) => ({ key: `die-${c.index}-${picks}`, label: `Add ${dieAmount(c, picks)} (${c.name}${left(c.left)})`, use: { type: 'die', index: c.index, name: c.name, do: c.action.do, picks } }));
    }
    const text = c.action.do === 'hit' ? MISS_HITS : c.action.do === 'straight' ? NO_DISADVANTAGE : c.action.do === 'set20' ? 'The d20 counts as 20' : c.action.do === 'reroll' ? rerollText(c.action) : `${c.action.do === 'add' ? 'Add' : 'Subtract'} ${dieAmount(c)}`;
    return [{ key: `die-${c.index}`, label: `${text} (${c.name}${left(c.left)})`, use: { type: 'die', index: c.index, name: c.name, do: c.action.do, sides: c.sides } }];
  });
  const granted = heldGrantedDice(sheet).filter((d) => grantedDieFits(d, kind)).map((d): DieRow => ({
    key: `granted-${d.index}`, label: `Add ${grantedDieText(d).replace('+', ' + ')} (${d.featureName} from ${d.from})`, use: { type: 'granted', die: d }, drop: `Remove the ${grantedDieText(d)} (${d.featureName} from ${d.from})`,
  }));
  const extra = extraD20Expression(expression) !== null && kind !== 'damage'
    ? extraD20Options(sheet, kind).map((o): DieRow => ({ key: `extra-${o.index}`, label: `Extra d20 (${o.name}, ${o.usesLeft} left)`, use: { type: 'extraD20', index: o.index, name: o.name } }))
    : [];
  const ahead = (atTable ? sheet.aheadDice ?? [] : []).flatMap((d): DieRow[] => {
    const rule = aheadRule(sheet, d);
    if (!rule || (rule.on && !rule.on.includes(kind)) || (rule.does === 'replace' && !plainD20)) return [];
    const text = { add: `Add ${d.value}`, subtract: `Subtract ${d.value}`, replace: `Use ${d.value} as the d20` }[rule.does];
    return [{ key: `ahead-${d.id}`, label: `${text}`, rolled: { sides: d.sides, value: d.value, group: `${d.feature}, rolled ahead` }, use: { type: 'ahead', id: d.id } }];
  });
  return [...actions, ...granted, ...extra, ...ahead];
}

/**
 * What the sheet can add to a roll of `kind`, as lines for a note where the table spends nothing by itself: its own dice actions
 * ("Dark One's Own Luck: Add d10 to the roll (1 left)"), the dice granted to it that fit the roll, and an extra d20 for a d20 test.
 */
export function dieHints(sheet: Sheet, kind: RerollRollKind | null): string[] {
  if (!kind) return [];
  const actions = dieChoices(sheet, kind, 'own').flatMap((c) => (c.problem ? [] : [`${c.name}: ${dieChoiceText(c)}${c.left === undefined ? '' : ` (${c.left} left)`}`]));
  const granted = heldGrantedDice(sheet).filter((d) => grantedDieFits(d, kind)).map((d) => `${d.featureName} from ${d.from}: Add ${grantedDieText(d)} to the roll`);
  const extra = kind === 'damage' ? [] : extraD20Options(sheet, kind).map((o) => `${o.name}: Roll an extra d20 (${o.usesLeft} left)`);
  return [...actions, ...granted, ...extra];
}

// --- Damage riders ---------------------------------------------------------

/** A rider the roll menu offers on a damage roll, with what it adds at the default slot, or why it cannot be added. */
export interface RiderOption extends Placed {
  rider: DamageRider;
  /** The lowest slot level with a slot left, for a rider that spends one; undefined when none is left or it spends none. */
  slotLevel?: number;
  /** The spell slot levels with a slot left that the rider may spend. */
  slotLevels: number[];
  damage: RiderDamage | { problem: string };
  /** Offered once a turn, and already added this turn. */
  usedThisTurn: boolean;
  /** The creature the state it waits for names, for its need `marked` (effects/states.ts foeOfState). */
  mark?: string;
}

/**
 * The sheet's damage riders for the roll menu. `usedThisTurn` names the
 * features already added this turn (the menu keeps that), and `targetType`
 * the target's creature type where it is known. A rider that spends a slot is
 * worked out at its lowest slot with one left; with none left it shows why.
 * One whose sheet tags do not hold (Rage in heavy armor), or whose state is off, is not offered: `applied` are the table's
 * effects on the character, which switch a state on as the sheet's own active effects do.
 */
export function damageRiderOptions(sheet: Sheet, options: { usedThisTurn?: readonly string[]; targetType?: string; applied?: readonly Effect[] } = {}): RiderOption[] {
  const tags = sheetTags(sheet);
  const states = sheetStates(sheet, options.applied);
  return collectSheetFeatures(sheet).flatMap(({ rider: stored, ...feature }: FeatureEntry, index) => {
    const settled = stored && settleStates(srdRider(feature.name, stored), states);
    // On from the start only while its state is on (Rage), else a switch as any other.
    const always = settled && isStateTag(settled.always) ? (statesHold([settled.always], states) || undefined) : settled?.always;
    const f = { ...feature, rider: settled && { ...settled, always } };
    if (!f.rider || !holds(f.rider.when, tags)) return [];
    // Pact slots count at their level, as a cast spends them.
    const slotLevels = f.rider.slot ? castLevels(sheet, f.rider.slot.fromLevel).filter((l) => l.left > 0).map((l) => l.level) : [];
    const slotLevel = slotLevels[0];
    const damage = f.rider.slot && slotLevel === undefined
      ? { problem: `${f.name} needs a spell slot, and none is left` }
      : riderDamage(f.name, f.rider, sheet, { slotLevel, targetType: options.targetType });
    const usedThisTurn = f.rider.oncePer === 'turn' && (options.usedThisTurn ?? []).includes(f.name);
    const mark = stored && foeOfState(srdRider(feature.name, stored).when, options.applied);
    return [{ index, name: f.name, rider: f.rider, ...(mark && { mark }), ...(slotLevel !== undefined && { slotLevel }), slotLevels, damage, usedThisTurn }];
  });
}

/**
 * An attack's picks with the riders that are on from the start (`always`: Improved Divine Smite) added, for `options` its
 * attack allows. A pick by hand, one taken off included, stands; the same list where nothing is added.
 */
export function alwaysPicks<P extends { name: string; id: string }>(picks: P[], options: ReadonlyArray<Pick<RiderOption, 'name' | 'rider'>>): P[] {
  const added = options.filter((o) => o.rider.always && !picks.some((p) => p.name === o.name)).map((o) => ({ name: o.name, id: `always:${o.name}` }) as P);
  return added.length ? [...picks, ...added] : picks;
}

/** Whether what a rider asks of the hit (fifthEdition.ts RIDER_NEEDS) holds on this target, as far as the viewer is sent it; null where that does not say. */
export function riderNeedHolds(need: RiderNeed, target: Pick<Token, 'id' | 'characterId' | 'hp' | 'down'> | null | undefined, combat: CombatState, characterId: string, mark?: string): boolean | null {
  switch (need) {
    case 'hurt': {
      if (target?.down) return true;
      const hp = target?.hp;
      return typeof hp?.current === 'number' && typeof hp.max === 'number' ? hp.current < hp.max : null;
    }
    case 'surprised': return target && combat.active ? combat.combatants.some((c) => c.tokenId === target.id && !!c.surprised) : null;
    case 'marked': return target ? !!mark && (mark === target.id || mark === target.characterId) : null;
    default: return combat.active ? (need === 'ownTurn' || combat.round === 1) && combat.combatants.some((c) => c.tokenId === combat.currentTokenId && c.characterId === characterId) : null;
  }
}

/** The class features the sheet lists whose dice the damage roll's menu adds (Sneak Attack): never in a row's number. A smite without a slot left stays, to say so. */
export const menuRiders = (sheet?: FifthEditionCharacterData, /** The table's effects on it: a state one of them carries (Rage). */ applied: readonly EffectView[] = []) => (sheet ? damageRiderOptions(sheet, { applied: applied.filter((v) => !v.pending && !v.effect.off).map((v) => v.effect) }).filter((o) => 'expression' in o.damage || o.rider.slot) : []);

/**
 * The class features the roll menu adds that this weapon allows: one switch each under the weapon. SRD 5.1: Sneak Attack needs a
 * finesse or a ranged weapon, Divine Smite and Improved Divine Smite a melee weapon (a thrown one's row is its melee attack; an unarmed strike is no weapon),
 * Rage a melee weapon attack made with Strength. By the base name, so "Sneak Attack (2d6)" is Sneak Attack.
 */
export const addableRiders = (a: Pick<DerivedAttack, 'name' | 'properties' | 'range' | 'riders' | 'ability'> & Partial<Pick<DerivedAttack, 'derivedFrom'>>, sheet?: FifthEditionCharacterData, applied?: readonly EffectView[]) => menuRiders(sheet, applied).filter((o, i, all) => {
  const name = baseFeatureName(o.name);
  // A feature the sheet lists twice adds its dice once.
  return all.findIndex((x) => baseFeatureName(x.name) === name) === i && countsForWeapon(o.rider.onWeapon, a.derivedFrom?.inventoryIndex, markedWeapons(sheet)) && (name !== 'sneak attack' || canSneakAttack(a)) && (!name.endsWith('divine smite') || (attackFits(a, 'melee') && a.name !== UNARMED_STRIKE)) && (name !== 'rage' || attackFits(a, 'strengthMelee'));
});

/** The parts of the riders that are on by themselves at this attack (Improved Divine Smite; Rage while it is on), as attackDamageRoll takes them. */
export const standingRiders = (attack: Parameters<typeof addableRiders>[0], sheet?: Sheet, applied?: readonly EffectView[]) =>
  addableRiders(attack, sheet, applied).flatMap(({ name, rider, damage }) => (rider.always && 'expression' in damage ? [{ label: name, expression: damage.expression.slice(1), type: damage.type ?? null }] : []));

/**
 * A damage roll with riders added: the expression, the purpose naming them
 * ("Longsword Damage + Sneak Attack + Divine Smite (2nd-level slot)"), and
 * the sheet with the slots they spend spent, for the caller to save. Throws
 * when a slot of that level is no longer left (spent meanwhile), so the roll
 * is not made with a slot the sheet does not have.
 */
export function withRiders(sheet: Sheet, expression: string, purpose: string, riders: readonly RiderDamage[]): { expression: string; purpose: string; sheet: Sheet } {
  let out = sheet;
  for (const r of riders) if (r.slotLevel !== undefined) out = sheetAfterCast(out, r.slotLevel, true);
  return {
    expression: `${expression.trim()}${riders.map((r) => r.expression).join('')}`,
    purpose: [purpose, ...riders.map((r) => r.label)].join(' + '),
    sheet: out,
  };
}

// --- Sorcery points and spell slots (Mistwarden, 2026-12-12) ----------------

/**
 * SRD 5.1 and 5.2, Sorcerer, Font of Magic, Creating Spell Slots: the sorcery
 * point cost of a slot of 1st to 5th level (the same in both), and, in SRD 5.2
 * only, the sorcerer level each needs.
 */
export const CREATED_SLOT_COST: readonly number[] = [2, 3, 5, 6, 7];
export const CREATED_SLOT_MIN_LEVEL_2024: readonly number[] = [2, 3, 5, 7, 9];

type CreatedLevel = '1' | '2' | '3' | '4' | '5';

/** The pool feature by its place and name, as changeFeaturePool checks it. */
function poolAt(sheet: Sheet, index: number, name: string) {
  const feature = collectSheetFeatures(sheet)[index];
  const pool = readFeaturePool(feature?.pool);
  if (!pool || feature.name !== name) throw new Error('The features changed meanwhile. Open the sheet again.');
  return pool;
}

const sorcererLevel = (sheet: Sheet) => (sheet.classes ?? []).filter((c) => /^sorcerer$/i.test(c.name?.trim() ?? '')).reduce((sum, c) => sum + c.level, 0);

/**
 * Sorcery points made into one spell slot of `level` (1st to 5th): the cost
 * spent from the pool at `index` (named `name`), the slot added to that
 * level's total and recorded in `spellcasting.createdSlots`, which a long rest
 * takes away again. Throws when too few points are left, and under 2024 below
 * the sorcerer level the slot needs.
 */
export function createSlotFromPoints(sheet: Sheet, index: number, name: string, level: number, edition?: string): Sheet {
  if (!Number.isInteger(level) || level < 1 || level > 5) throw new Error('A created spell slot is of 1st to 5th level.');
  const cost = CREATED_SLOT_COST[level - 1];
  if (slotEditionOf(edition) === '2024' && sorcererLevel(sheet) < CREATED_SLOT_MIN_LEVEL_2024[level - 1]) throw new Error(`A level ${level} slot needs Sorcerer level ${CREATED_SLOT_MIN_LEVEL_2024[level - 1]}.`);
  if (poolRemaining(poolAt(sheet, index, name), sheet) < cost) throw new Error(`A level ${level} slot costs ${cost} ${name.toLowerCase()}.`);
  const key = String(level) as CreatedLevel;
  const slot = sheet.spellcasting?.slots?.[key] ?? { total: 0, expended: 0 };
  if (slot.total >= SPELL_SLOTS_MAX) throw new Error(`Level ${level} holds no more than ${SPELL_SLOTS_MAX} slots.`);
  const spent = changeFeaturePool(sheet, index, name, { spend: cost }).sheet;
  const slots = { ...Object.fromEntries(['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((l) => [l, { total: 0, expended: 0 }])), ...spent.spellcasting?.slots };
  const created = spent.spellcasting?.createdSlots ?? {};
  return {
    ...spent,
    spellcasting: {
      ...spent.spellcasting,
      slots: { ...slots, [key]: { ...slot, total: slot.total + 1 } } as NonNullable<NonNullable<Sheet['spellcasting']>['slots']>,
      createdSlots: { ...created, [key]: (created[key] ?? 0) + 1 },
    },
  };
}

/**
 * A spell slot made into sorcery points: one slot of the level (or a pact
 * slot) spent, and as many points as its level given back to the pool, never
 * past its maximum. Throws when no slot is left, or the pool is full.
 */
export function slotToPoints(sheet: Sheet, index: number, name: string, slot: SlotPool): Sheet {
  const pool = poolAt(sheet, index, name);
  if (pool.used === 0) throw new Error(`${name} are full.`);
  const level = slot === 'pact' ? sheet.spellcasting?.pactSlots?.level ?? 0 : slot;
  return changeFeaturePool(spendSlot(sheet, slot), index, name, { restore: level }).sheet;
}

/**
 * Created slots vanishing on a long rest (Font of Magic): each level's total
 * less the slots created, the used count held to it, and the record gone.
 * takeRest calls it on every long rest.
 */
export function vanishCreatedSlots(sheet: Sheet): { sheet: Sheet; vanished: number } {
  const created = sheet.spellcasting?.createdSlots;
  if (!created) return { sheet, vanished: 0 };
  const slots = { ...sheet.spellcasting!.slots! };
  let vanished = 0;
  for (const [key, n] of Object.entries(created) as Array<[CreatedLevel, number]>) {
    const slot = slots[key];
    if (!slot || !n) continue;
    const total = Math.max(0, slot.total - n);
    vanished += slot.total - total;
    slots[key] = { total, expended: Math.min(slot.expended, total) };
  }
  const { createdSlots: _gone, ...spellcasting } = sheet.spellcasting!;
  return { sheet: { ...sheet, spellcasting: { ...spellcasting, slots } }, vanished };
}
