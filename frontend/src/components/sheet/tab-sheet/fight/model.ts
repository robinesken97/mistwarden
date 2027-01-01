// Added for Mistwarden on 2026-12-23.
/** What the sheet tab's attacks derive. */

import { creatureGlyph } from './creatureGlyph';
import sword from './sword.svg?url';
import spear from '@/assets/library-icons/choice-barbed-spear.svg?url';
import { carriedGlyph, classPicture, itemSymbol } from '@/utils/libraryRowContent';
import type { ItemSummary } from '@/types/items';
import type { FifthEditionAttack, FifthEditionCharacterData, FifthEditionInventoryItem } from '@/types/game-systems/fifthEdition';
import type { EffectView } from '@/types/effects';
import { TWO_HANDED_LINE, twoHandedMelee, typedDamage, type WeaponAttackInput } from '@/utils/combatRequests';
import { typedWeaponAttack } from '@/components/character-sheets/fifth-edition/components/attackParts';
import { diceExpressionProblem } from '@/utils/diceExpression';
import type { RiderOption } from '@/utils/featureBlocks';
import { castSlots, spendsOnCast, type CastSlot, type SlotPool } from '@/utils/sheetMechanics';
import { riderDamage, type RiderNeed } from '@/utils/rules/fifthEdition';
import { OFF_HAND, RIDER_OFF_NO_TARGET, UNARMED_STRIKE, attackIgnores, attackReach, longerReach, sneakWeaponOf, readDamageType, type AttackOptionOffer, type AttackRider, type DerivedAttack, type SourcedModifier } from '@/utils/rules/effects';
import { attackFacts, sweepParts } from '@/utils/sheetAttacks';
import { effectLeft, timeSpan } from '@/utils/effectView';
import { ROUNDS_PER_DAY } from '@/utils/rules/effects/chance';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';

export const HELD = 'Hidden, not counted in open rolls.';

/** SheetRow's bold plus between two dice groups (SheetRow.tsx PLUS), for the dice lines that stand outside a row. */
export const PLUS = '[&_[data-plus-gap]]:[word-spacing:calc(.25rem-.276em)] [&_[data-plus-in]]:font-bold [&_[data-plus-in]]:text-ink [&_[data-plus-in]]:[word-spacing:normal]';

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** A signed number with a true minus sign, for UI text ("−5 to hit"). */
const signed = (n: number) => (n < 0 ? `\u2212${-n}` : `+${n}`);

export const isUnarmed = (name: string) => name.trim().toLowerCase() === UNARMED_STRIKE.toLowerCase();

/** The weapons first, Unarmed Strike last; where the player's own rows put it among others, their order stands. */
export function attackOrder<T>(rows: readonly T[], nameOf: (row: T) => string, stored: ReadonlyArray<{ name: string }>): T[] {
  if (stored.length > 1 && stored.some((a) => isUnarmed(a.name))) return [...rows];
  return [...rows].sort((a, b) => Number(isUnarmed(nameOf(a))) - Number(isUnarmed(nameOf(b))));
}

/** What a weapon's to-hit roll carries besides its dice, for its row and its Opportunity Attack: reach, Sneak Attack, what it ignores. */
export function weaponRoll(attack: Pick<FifthEditionAttack, 'range' | 'properties'> & Partial<Pick<FifthEditionAttack, 'damageType'>>, worked: DerivedAttack | undefined, mods: readonly SourcedModifier[], ownTurn: boolean) {
  const asOption = { range: attack.range, properties: attack.properties, ability: worked?.ability, proficient: worked?.proficient, damageType: attack.damageType, whenThrown: worked?.whenThrown };
  const ignore = attackIgnores(asOption, mods).map((i) => i.ignore);
  const reach = attackReach(asOption);
  return { asOption, attrs: { ...reach, ...(reach.reach !== undefined && { reach: reach.reach + longerReach(mods, ownTurn) }), sneakWeapon: sneakWeaponOf(asOption, !!worked), ...(ignore.length && { ignore }) } };
}

export const isMelee = (attack: { range?: number | null }) => attack.range == null || attack.range <= 10;

/**
 * The row's second line: reach or range, then the properties. A thrown melee weapon says its throw alone, as the sketch
 * draws the javelin: its reach stands in the opened row. `longer`: how many feet farther a melee attack reaches by a feature.
 */
export function attackLine(attack: { range?: number | null; properties?: readonly string[] }, longer = 0): string[] {
  // "Bonus action" is the mark on the row's ring, not a word of its line.
  const { distance, properties } = attackFacts(longer && isMelee(attack) ? (attack.range ?? 5) + longer : attack.range, (attack.properties ?? []).filter((p) => p !== 'bonus action'));
  const rest = properties.map(capital);
  const thrown = rest.findIndex((p) => /^thrown \d/i.test(p));
  if (thrown >= 0 && isMelee(attack)) return [rest[thrown], ...rest.filter((_, i) => i !== thrown)];
  return [...(distance ? [`${isMelee(attack) ? 'Melee' : 'Ranged'} ${distance}`] : []), ...rest];
}

/** The attack's glyph: a sword or a spear by name as the sheet's sketch draws them, else its item's, else a weapon's by name; an unarmed strike the monk's fist; a creature's bite and claws their own, its Multiattack the crossed swords. */
export function attackGlyph(name: string, index: number | undefined, inventory: readonly FifthEditionInventoryItem[], linked: ReadonlyArray<ItemSummary | null> | undefined, properties?: readonly string[]): string {
  const named = (item: FifthEditionInventoryItem) => item.name.trim().toLowerCase() === name.trim().toLowerCase();
  const found = index ?? inventory.findIndex((item) => named(item) && item.equipped);
  const at = found >= 0 ? found : inventory.findIndex(named);
  // A carried item is no creature's attack, whatever it is called ("Horn Bow").
  const own = at >= 0 ? undefined : creatureGlyph(name);
  if (own) return own;
  if (/^multiattack\b/i.test(name)) return classPicture({ name: 'fighter' })!;
  // A carried item shows what the Inventory shows. A row that says no kind (typed, unlinked) would show its bag: before
  // an attack it is a weapon, drawn by its name.
  if (linked?.[at]?.kind ?? inventory[at]?.kind) return carriedGlyph(inventory[at]!, linked?.[at]);
  if (/sword\b|scimitar|rapier/i.test(name)) return sword;
  if (/javelin|spear\b/i.test(name)) return spear;
  return isUnarmed(name) ? classPicture({ name: 'monk' })! : itemSymbol('weapon', { name, properties }).src!;
}

export interface DamageLine { roll: string; label?: string; type?: string }

/** The attack's damage lines: its own, then the named ones (two-handed, thrown, extra dice). */
export function damageLines(attack: Pick<FifthEditionAttack, 'damageRoll' | 'damageType' | 'additionalDamage'>): DamageLine[] {
  return [
    ...(attack.damageRoll ? [typedDamage(attack.damageRoll, attack.damageType)] : []),
    ...(attack.additionalDamage ?? []).filter((e) => e.damageRoll?.trim()).map((e) => ({ label: e.label?.trim() || 'Alternate', ...typedDamage(e.damageRoll!, e.damageType) })),
  ];
}

/** The line the Attack and damage rule rolls after a hit: the first the dice can roll. */
export const firstRollable = (lines: readonly DamageLine[]): DamageLine | undefined => lines.find((l) => diceExpressionProblem(l.roll) === null);

/** Great Weapon Fighting: a two-handed weapon, a versatile one's Two-handed line, or its main line where it is held in both hands. */
export function twoHanded(attack: { range?: number | null; properties?: string[] }, worked: Pick<DerivedAttack, 'oneHandedDamageRoll'> | undefined, label: string | undefined): boolean {
  const both = (attack.properties ?? []).some((p) => /^two-handed/i.test(p)) || (label ? TWO_HANDED_LINE.test(label) : worked?.oneHandedDamageRoll !== undefined);
  return twoHandedMelee({ range: attack.range, properties: attack.properties, hands: both ? 2 : 1 }, {});
}

// --- Riders that Add puts on the next damage roll (Sneak Attack, Divine Smite) ---

/** A rider on the next roll: `id` names the use, so that a save tried again spends nothing twice; `level` and `spend` the slot a smite takes. */
export interface Pick_ { name: string; id: string; level?: number; spend?: boolean; /** Which kind of slot, where the sheet has both. */ pool?: SlotPool; versus?: boolean; /** Taken back; kept for its id (the slot may be spent already). */ undone?: boolean; /** Real dice: the turn its switch spent it in. */ turn?: string | null }

type Live = Pick<SheetLive, 'recordRiders' | 'slotsOnCast'>;

const NEED_WORDS: Record<RiderNeed, string> = { hurt: 'on a hurt target', surprised: 'on a surprised target', firstTurn: 'on your first turn', ownTurn: 'on your turn', marked: 'on the creature you named' };

/** What the rider adds to this roll: a smite's dice by its slot's level and the target's type. */
export const riderAdds = (option: RiderOption, sheet: FifthEditionCharacterData | undefined, level: number | undefined, targetType: string | undefined, versus?: boolean) =>
  riderDamage(option.name, option.rider, sheet, { slotLevel: level ?? option.slotLevel ?? option.rider.slot?.fromLevel, targetType, versus });

/** Whether a slot of `level` adds what the one below it does (Divine Smite at its most): the window then says so. */
export function riderSameAsBelow(option: RiderOption, sheet: FifthEditionCharacterData | undefined, level: number, targetType: string | undefined, versus?: boolean): boolean {
  if (level <= (option.rider.slot?.fromLevel ?? level)) return false;
  const [at, below] = [level, level - 1].map((l) => riderAdds(option, sheet, l, targetType, versus));
  return 'expression' in at! && 'expression' in below! && at.expression === below.expression;
}

export interface RiderState {
  /** Off when nothing can be picked: no slot left, used this turn, not the own turn. */
  on: boolean;
  noSlot: boolean;
  /** The slot levels to choose from; null where the sheet cannot say (no live, no slot). */
  levels: CastSlot[] | null;
  /** The level of the pick, else the one Add would take. */
  level?: number;
  /** "+2d8" as it goes on the roll, and its type. */
  dice: string | null;
  type: DerivedAttack['damageType'] | null;
  /** Its slot is saved already: the roll was refused, or its answer got lost. */
  spent: boolean;
  /** The line under the name, in yellow where it says why the switch is off. */
  fact?: string;
  warning?: string;
}

export function riderState(option: RiderOption, { sheet, live, targetType, pick, spentPick, used }: {
  sheet?: FifthEditionCharacterData; live?: Live; targetType?: string; pick?: Pick_; spentPick?: Pick_; used: string | null;
}): RiderState {
  const { slot } = option.rider;
  const mode = spendsOnCast(live?.slotsOnCast ?? 'auto');
  // Where the roll spends, the levels with a slot left; by hand every level the sheet has.
  const levels = slot && sheet && live?.recordRiders ? castSlots(sheet, slot.fromLevel, mode === 'leave') : null;
  const noSlot = !!slot && !spentPick && (levels ? levels.length === 0 : option.slotLevel === undefined);
  const kept = pick ?? spentPick;
  const level = kept?.level ?? levels?.[0]?.level ?? option.slotLevel;
  const adds = riderAdds(option, sheet, level, targetType, kept?.versus);
  const spent = !!kept?.spend && !!sheet?.riderUses?.some((u) => u.id === kept.id);
  const warning = used ?? (noSlot && !pick ? 'No slot left' : undefined);
  const left = !pick && !spentPick && !used && levels?.length ? levels.reduce((sum, l) => sum + l.left, 0) : undefined;
  return {
    on: !!pick && !used,
    noSlot,
    levels,
    level,
    dice: 'expression' in adds ? adds.expression.replace(/^\+/, '') : null,
    type: 'expression' in adds ? adds.type ?? null : null,
    spent,
    warning,
    fact: warning ?? (spent ? 'Slot already spent' : option.rider.oncePer === 'turn' ? ['Once per turn', ...(option.rider.needs ?? []).map((n) => NEED_WORDS[n])].join(', ') : left !== undefined ? `${left} slot${left === 1 ? '' : 's'} left` : undefined),
  };
}

/** What a damage roll's picks use of the sheet: once a turn, and the slot a smite spends. */
export function riderSpends(added: ReadonlyArray<{ option: RiderOption; pick: Pick_ }>, turnKey: string | null) {
  return added.flatMap(({ option, pick }) => {
    const spend = pick.spend ? pick.level : undefined;
    const once = option.rider.oncePer === 'turn';
    return once || spend !== undefined ? [{ id: pick.id, name: option.name, ...(once && turnKey !== null && { turn: turnKey }), ...(spend !== undefined && { spend, ...(pick.pool !== undefined && { pool: pick.pool }) }) }] : [];
  });
}

/**
 * What the turn is told of a row: the off-hand row takes the bonus action, by what it is and not by its name. The other
 * bonus attacks (Martial Arts, Flurry of Blows, Frenzy) have no row of their own on the sheet.
 */
export const bonusOf = (derived: Pick<DerivedAttack, 'derivedFrom'> | undefined) => (derived?.derivedFrom.feature === OFF_HAND ? 'offHand' as const : undefined);

// --- A running spell's rider ---

export const lacksMark = (rider: AttackRider, view: EffectView | undefined) => !!rider.reasonOff && !rider.markTargetId && !view?.marked;

/** How long the rider's effect still runs, as the mock says it: "8 rounds", "58 min". */
function riderTime(view: EffectView | undefined): string | undefined {
  if (!view) return undefined;
  const r = view.remainingRounds;
  if (r === null) return effectLeft(view);
  return r > 10 && r < ROUNDS_PER_DAY ? `${Math.ceil(r / 10)} min` : timeSpan(r);
}

/** The running rider's line: in yellow why it is off, else the marked creature or the time left. */
export function riderFact(rider: AttackRider, view: EffectView | undefined, { on, held, refused, markName }: { on: boolean; held: boolean; refused?: string | null; markName?: string }): { text?: string; warning: boolean } {
  const off = held ? HELD : refused
    ?? (lacksMark(rider, view) && rider.reasonOff !== RIDER_OFF_NO_TARGET ? (on ? 'On, no mark yet' : 'No mark yet') : !on && !view?.marked ? rider.reasonOff : undefined);
  if (off) return { text: off, warning: true };
  return { text: view?.marked ? 'Marked.' : markName ?? riderTime(view), warning: false };
}

/** What an option does while on; in yellow, after it, why it is off. */
export function optionParts(offer: Pick<AttackOptionOffer, 'toHit' | 'damage' | 'reckless' | 'sweep' | 'forgo'>): string[] {
  return [
    ...(offer.toHit ? [`${signed(offer.toHit)} to hit`] : []),
    ...(offer.damage ? [`${signed(offer.damage)} damage`] : []),
    ...(offer.reckless ? ['Advantage', 'Attacks on you too', 'Until your next turn'] : []),
    ...(offer.sweep ? sweepParts(offer.sweep) : []),
    ...(offer.forgo ? ['Gives up advantage', 'One more attack on the target', 'Once per turn'] : []),
  ];
}

/** An attack row as it is shown. `damageParts`: a transformation's attack only, every part of its damage, the first being `damageRoll` (rules/transform.ts formAttacks); never stored. */
export type ShownAttack = Omit<FifthEditionAttack, 'mode'> & { damageParts?: Array<{ expression: string; type: string | null }> };

/** What an attack row sends to a target: the first damage it can roll, and the weapon's properties and ability. */
export function weaponInput(attack: ShownAttack, derived: DerivedAttack | undefined, riders: readonly AttackRider[]): WeaponAttackInput {
  const line = firstRollable(damageLines(attack));
  return {
    name: attack.name, attackBonus: attack.attackBonus, range: attack.range ?? undefined, riders: [...riders],
    ...(line && { damageRoll: line.roll, damageType: line.type || readDamageType(line.label) || attack.damageType || undefined, hands: twoHanded(attack, derived, line.label) ? 2 as const : 1 as const }),
    properties: derived?.properties ?? typedWeaponAttack(attack.name)?.properties, ability: derived?.ability,
    additionalDamage: attack.additionalDamage, damageParts: attack.damageParts, oneHandedDamageRoll: derived?.oneHandedDamageRoll, whenThrown: derived?.whenThrown,
  };
}
