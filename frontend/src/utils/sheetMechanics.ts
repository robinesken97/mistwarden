// Added for Mistwarden on 2026-12-11.
/**
 * Moves on a 5E sheet during play: spell slots, concentration, an item's
 * charges, using one up, equipping and attuning. Pure functions over the
 * sheet, as featureUses.ts's are; the sheet saves what they return through
 * the normal character update. A move the sheet cannot make (no slot left,
 * a fourth attunement) throws, with a message the player can be shown.
 */

import { sameValue } from './reapplyEdits';
import type {
  FifthEditionActiveEffect,
  FifthEditionCharacterData,
  FifthEditionConcentration,
  FifthEditionInventoryItem,
  FifthEditionRiderUse,
  FifthEditionSpellSlot,
} from '@/types/game-systems/fifthEdition';
import { sameSpell } from '@/utils/rules/castingTime';
import { deathSavesAfterHitPoints, deathSavesMode, stabilize, type DeathSaveChange } from '@/utils/rules/hitPoints';
import { collectSheetFeatures, readFeatureUses } from '@/utils/featureEntries';
import { FIFTH_EDITION_ACTIVE_EFFECTS_MAX, SHEET_LIST_MAX } from '@/constants/sheetLimits';
import { listChangeAllowed, listFullMessage } from '@/components/character-sheets/ListLimitNote';
import { applyHitPointChange, DEAD_NOT_HEALED, diedOfExhaustion, effectiveMaxHitPoints, sheetIsDead } from '@/utils/rules/hitPoints';
import { damageThroughBuffers } from '@/utils/rules/effects/buffers';
import { collectModifiers, defendedDamage, hpMaxBonus, innateSpells, metamagicTotal, sheetModifiers, sorceryPayer, type DamageType, type DefenseResult, type Effect, type HitTraits, type Metamagic } from '@/utils/rules/effects';
import { sheetAfterCost, spendInnate } from '@/utils/innateSpells';
import type { CastRequest } from '@/components/character-sheets/fifth-edition/sheetLive';
import { XP_BY_LEVEL } from '@/utils/characterBuilder';
import { attunementFullReason, curseBroken, curseBrokenReason, overAttuned, secondCopyAttuned, secondCopyReason } from '@/utils/rules/itemUse';
import { withFeatureTempHp } from '@/utils/rules/effects/featureTempHp';
import { INCAPACITATED } from '@/utils/rules/effects/states';
import { switchableStates } from '@/utils/rules/effects/evaluate';
import type { WeaponMark } from '@/utils/rules/effects/model';
import { isRaging } from '@/utils/rules/effects/turn';
import { canEquip } from '@/utils/libraryRows';
import type { CombatState } from '@/types';
import type { ItemSummary } from '@/types/items';

import {
  equipPlaces, equipSlotUse, fifthEditionArmorClass, fifthEditionAttunementMax, fifthEditionSpeed, handsFilled, rowName, rowWeapon, sheetClassLevel, takeOffRows, takenOffRow,
  type EffectiveStat, type EquipPlaces, type EquipTakeOff, type ExhaustionRule,
} from '@/utils/rules/fifthEdition';
import { baseFeatureName, formulaValue, hitDieHealing, restHooks, revival, revivalPenaltyModifiers, revivalPenaltyNote, revivedSheet } from '@/utils/rules/effects';

export { spellCostKind, type SpellCostKind, type EquipPlaces, equipConflicts, equipPlaces, equipSlotsMode, equipSlotUse, equipSlotWarnings, rowWeapon, unproficientArmor } from '@/utils/rules/fifthEdition';

type Sheet = FifthEditionCharacterData;
type SlotLevel = keyof NonNullable<NonNullable<Sheet['spellcasting']>['slots']>;

/** The patch that takes the held spell this cast is off its turn (readied and let go, or cast over turns, done or not), or null. */
export function heldPatch(economy: CombatState['combatants'][number]['economy'], spell: { id?: string; name: string }, ritual: boolean): { readied: null } | { casting: null } | null {
  const { readied: held, casting: under } = economy ?? {};
  if (held?.released && held.spell && sameSpell(held.spell, spell)) return { readied: null };
  // One not done yet goes too: the spell was cast without waiting for it.
  return under && sameSpell(under.spell, spell) && !!under.spell.ritual === ritual ? { casting: null } : null;
}

/** A pool of slots: a spell level's, or the pact slots kept apart (`spellcasting.pactSlots`). */
export type SlotPool = number | 'pact';

const slotOf = (sheet: Pick<Sheet, 'spellcasting'>, pool: SlotPool): FifthEditionSpellSlot | undefined =>
  pool === 'pact' ? sheet.spellcasting?.pactSlots : sheet.spellcasting?.slots?.[String(pool) as SlotLevel];

/** Slots of a level (or the pact slots) not yet spent; 0 for a pool the sheet has none of. */
export function remainingSlots(sheet: Pick<Sheet, 'spellcasting'>, pool: SlotPool): number {
  const slot = slotOf(sheet, pool);
  return slot ? Math.max(0, slot.total - slot.expended) : 0;
}

function withSlots(sheet: Sheet, changed: Record<string, FifthEditionSpellSlot>): Sheet {
  const spellcasting = sheet.spellcasting!;
  return { ...sheet, spellcasting: { ...spellcasting, slots: { ...spellcasting.slots!, ...changed } } };
}

function withPool(sheet: Sheet, pool: SlotPool, expended: number): Sheet {
  if (pool !== 'pact') return withSlots(sheet, { [pool]: { ...slotOf(sheet, pool)!, expended } });
  return { ...sheet, spellcasting: { ...sheet.spellcasting!, pactSlots: { ...sheet.spellcasting!.pactSlots!, expended } } };
}

const poolName = (pool: SlotPool) => (pool === 'pact' ? 'pact' : `level ${pool}`);

/** The sheet with one slot of the level (or one pact slot) spent. Throws when none is left. */
export function spendSlot(sheet: Sheet, pool: SlotPool): Sheet {
  if (remainingSlots(sheet, pool) < 1) throw new Error(`No ${poolName(pool)} spell slot left.`);
  return withPool(sheet, pool, slotOf(sheet, pool)!.expended + 1);
}

/** The pact slots where they are of `level` and one is left: a cast at that level spends one of them first, as they come back on a short rest. */
const pactAt = (sheet: Pick<Sheet, 'spellcasting'>, level: number) => sheet.spellcasting?.pactSlots?.level === level;

/**
 * The sheet with one spent slot back for each level listed, as Arcane
 * Recovery gives them: `[1, 1, 2]` is two of 1st level and one of 2nd. A
 * level with none spent stays as it is.
 */
export function restoreSlots(sheet: Sheet, levels: readonly number[]): Sheet {
  const changed: Record<string, FifthEditionSpellSlot> = {};
  for (const level of levels) {
    const slot = changed[level] ?? slotOf(sheet, level);
    if (slot && slot.expended > 0) changed[level] = { ...slot, expended: slot.expended - 1 };
  }
  return Object.keys(changed).length ? withSlots(sheet, changed) : sheet;
}

/**
 * The sheet with no concentration, and the one it held. Effects that last
 * while the character concentrates end with it.
 */
export function endConcentration(sheet: Sheet): { sheet: Sheet; dropped: FifthEditionConcentration | null } {
  const dropped = sheet.concentration ?? null;
  if (!dropped) return { sheet, dropped };
  const out: Sheet = { ...sheet, concentration: null };
  if (sheet.activeEffects) out.activeEffects = sheet.activeEffects.filter((e) => e.until !== 'concentration');
  return { sheet: out, dropped };
}

/** The sheet with the oldest concentration save owed taken off (rolled or dismissed); as it was when none is owed. */
export function dropConcentrationSave(sheet: Sheet): Sheet {
  const held = sheet.concentration;
  if (!held?.pendingSaves?.length) return sheet;
  return { ...sheet, concentration: { ...held, pendingSaves: held.pendingSaves.slice(1) } };
}

/** The sheet concentrating on the spell, and the concentration it dropped for it (or null). */
export function startConcentration(sheet: Sheet, spell: FifthEditionConcentration): { sheet: Sheet; dropped: FifthEditionConcentration | null } {
  const ended = endConcentration(sheet);
  return { sheet: { ...ended.sheet, concentration: spell }, dropped: ended.dropped };
}

function item(sheet: Sheet, index: number): FifthEditionInventoryItem {
  const row = sheet.inventory?.[index];
  if (!row) throw new Error('The inventory changed meanwhile. Open the sheet again.');
  return row;
}

const withItem = (sheet: Sheet, index: number, row: FifthEditionInventoryItem): Sheet =>
  ({ ...sheet, inventory: sheet.inventory!.map((r, i) => (i === index ? row : r)) });

/** The sheet with `n` of the item's charges spent. Throws for an item without charges, or with fewer than `n` left. */
export function spendItemCharge(sheet: Sheet, index: number, n = 1): Sheet {
  const row = item(sheet, index);
  const uses = readFeatureUses(row.charges);
  if (!uses || !row.charges) throw new Error(`${row.name} has no charges.`);
  if (!Number.isInteger(n) || n < 1) throw new Error('Spend one charge or more.');
  if (uses.max - uses.used < n) throw new Error(`${row.name} has ${uses.max - uses.used} ${uses.max - uses.used === 1 ? 'charge' : 'charges'} left.`);
  return withItem(sheet, index, { ...row, charges: { ...row.charges, used: uses.used + n } });
}

/** `overrule`: the DM's own move, which no curse and no limit holds. `applied`: the table's effects on the creature, which may raise the attunement limit. */
export interface OverruleOptions { overrule?: boolean; applied?: readonly Effect[] }
/** `seen`: the row as the player had it before them (itemNamed). */
export interface RowOptions extends OverruleOptions { seen?: RowSeen }

/** Refuses a move that breaks free of a curse the sheet shows, as the server refuses its save (backend routes/characters.ts), unless the DM overrules. */
function curseKept(before: Sheet, after: Sheet, overrule = false): Sheet {
  const name = overrule ? null : curseBroken(before.inventory, after.inventory);
  if (name !== null) throw new Error(curseBrokenReason(name));
  return after;
}

/** Refuses a move that attunes a second copy of an item, or one item more than the limit (SRD 5.1, Attunement), or ends one a curse binds, unless the DM overrules; what the sheet held already stays. */
function attunementAllowed(before: Sheet, after: Sheet, { overrule = false, applied }: OverruleOptions): Sheet {
  if (overrule) return after;
  const copy = secondCopyAttuned(before.inventory, after.inventory);
  if (copy !== null) throw new Error(secondCopyReason(copy));
  const max = fifthEditionAttunementMax(after, collectModifiers({ sheet: after, applied }));
  if (overAttuned(before.inventory, after.inventory, max)) throw new Error(attunementFullReason(max));
  return curseKept(before, after);
}

/** The sheet with the item attuned, or no longer. Refused as attunementAllowed says. */
export function toggleAttune(sheet: Sheet, index: number, options: OverruleOptions = {}): Sheet {
  const row = item(sheet, index);
  return attunementAllowed(sheet, withItem(sheet, index, { ...row, attuned: !row.attuned }), options);
}

/** The sheet with one of the item used up: the quantity one less, the row gone at none. */
export function consumeItem(sheet: Sheet, index: number, { overrule }: OverruleOptions = {}): Sheet {
  const row = item(sheet, index);
  const left = (row.quantity ?? 1) - 1;
  if (left > 0) return withItem(sheet, index, { ...row, quantity: left });
  return curseKept(sheet, withoutItem(sheet, index), overrule);
}

/** The sheet without one inventory row. Stored attacks name their row by its place: those past it move down with it, and one made from the row itself stays as a row typed by hand. */
export function withoutItem<T extends { inventory?: Sheet['inventory']; attacks?: Sheet['attacks'] }>(sheet: T, index: number): T {
  const inventory = (sheet.inventory ?? []).filter((_, i) => i !== index);
  if (!sheet.attacks) return { ...sheet, inventory };
  const attacks = sheet.attacks.map((attack) => {
    const from = attack.derivedFrom?.inventoryIndex;
    if (from === undefined || from < index) return attack;
    if (from > index) return { ...attack, derivedFrom: { ...attack.derivedFrom, inventoryIndex: from - 1 } };
    const { derivedFrom: _, ...typed } = attack;
    return typed;
  });
  return { ...sheet, inventory, attacks };
}

/** A row taken off the sheet, checked by its name. */
export function removeItem(sheet: Sheet, index: number, name: string, { overrule, seen }: RowOptions = {}): Sheet {
  itemNamed(sheet, index, name, seen);
  return curseKept(sheet, withoutItem(sheet, index), overrule);
}

/**
 * A row edited: only what differs between the row as it was opened (`was`) and as it was left is laid over the row as
 * stored now, so that someone else's change to another field stays (the same field: the last one wins). The row is found
 * by its place and old name; attuning and curses as every other move.
 */
export function changeItem(sheet: Sheet, index: number, was: FifthEditionInventoryItem, edited: FifthEditionInventoryItem, options: RowOptions = {}): Sheet {
  const next: Record<string, unknown> = { ...itemNamed(sheet, index, was.name, options.seen ?? { row: was, twice: false }) };
  const before: Record<string, unknown> = { ...was };
  const after: Record<string, unknown> = { ...edited };
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (JSON.stringify(before[key]) === JSON.stringify(after[key])) continue;
    if (after[key] === undefined) delete next[key];
    else next[key] = after[key];
  }
  return attunementAllowed(sheet, withItem(sheet, index, next as unknown as FifthEditionInventoryItem), options);
}

/** Rows added, or counted up, by `add`, within the rows a sheet may hold. */
export function addItems(sheet: Sheet, add: (inventory: FifthEditionInventoryItem[]) => FifthEditionInventoryItem[]): Sheet {
  const before = sheet.inventory ?? [];
  const inventory = add(before);
  if (!listChangeAllowed(inventory.length, before.length)) throw new Error(listFullMessage(SHEET_LIST_MAX));
  return { ...sheet, inventory };
}

/** The sheet with the item equipped, or taken off; in no hand of its choosing either way (rules/fifthEdition.ts equipPlaces). */
export function toggleEquip(sheet: Sheet, index: number, { overrule }: OverruleOptions = {}): Sheet {
  const row = item(sheet, index);
  return curseKept(sheet, withItem(sheet, index, { ...takenOffRow(row), equipped: !row.equipped }), overrule);
}

// ── Slice 2a: the moves a player makes by tapping (Mistwarden, 2026-12-11) ──

/** "3rd level": a spell or slot level as the sheet writes it. */
export const levelName = (level: number) => `${level}${['th', 'st', 'nd', 'rd'][level] ?? 'th'} level`;

const hpOf = (sheet: Sheet) => {
  const hp = sheet.hp;
  if (!hp || typeof hp.maximum !== 'number') throw new Error('This sheet keeps no hit points.');
  return { hp, current: typeof hp.current === 'number' ? hp.current : hp.maximum, temp: Math.max(0, hp.temporary ?? 0) };
};

/**
 * Damage, healing or temporary hit points of `amount`, applied to the sheet
 * as it is now, never to a number read earlier: damage takes temporary hit
 * points first, healing stops at the maximum and never restores temporary
 * ones, and temporary hit points never add together (the higher is kept).
 * Same rules as the server's roster buttons (utils/rules/hitPoints.ts).
 * With `buffers`, damage first meets the sheet's buffer pools (Arcane Ward,
 * effects/buffers.ts), which the sheet then shows as spent.
 * The maximum is the one the effects in force read (Aid: +5): the sheet's own
 * and `applied`, the table's on the creature, less what exhaustion 4 takes by the campaign's `rule`. The stored maximum stays.
 * Healing a dead sheet throws: it stays dead (sheetIsDead), unless it is the GM's (`mayRevive`).
 */
export function changeHitPoints(sheet: Sheet, kind: 'damage' | 'heal' | 'temp', amount: number, buffers = false, applied?: readonly Effect[], rule?: ExhaustionRule, mayRevive = false): Sheet {
  if (!Number.isInteger(amount) || amount < 1) throw new Error('Enter a whole number of hit points, 1 or more.');
  if (kind === 'heal' && !mayRevive && sheetIsDead(sheet)) throw new Error(DEAD_NOT_HEALED);
  const { hp, current, temp } = hpOf(sheet);
  if (kind === 'temp') return { ...sheet, hp: { ...hp, current, temporary: Math.max(temp, amount) } };
  const warded = kind === 'damage' && buffers ? damageThroughBuffers(sheet, amount) : null;
  const delta = warded ? -warded.damage : kind === 'damage' ? -amount : amount;
  const max = effectiveMaxHitPoints(hp.maximum, hpMaxBonus(sheet, collectModifiers({ sheet, applied }), rule));
  // A sheet stored above the maximum in force (exhaustion 4) counts from that maximum: the points above it are gone, not a cushion.
  const next = applyHitPointChange({ current: Math.min(current, max), max, temp }, delta);
  return { ...(warded?.data ?? sheet), hp: { ...hp, current: next.current, temporary: next.temp } };
}

/**
 * What a hit is of: its damage type, and whether it is magical (a Stoneskin
 * does not hold against it). `applied` are the table's effects in force on
 * the creature (the sheet only knows its own). Without a type the damage is
 * as it is: nothing says what the creature resists.
 */
export interface DamageAgainst extends HitTraits { type: DamageType | null | undefined; applied?: readonly Effect[]; /** The campaign's exhaustion rule, for the maximum. */ rule?: ExhaustionRule; /** The GM's change: healing may bring a dead character back. */ mayRevive?: boolean }

/** Armor Class or speed typed by hand: it stays as typed until the sheet is told to follow again (followSheet). */
export function typeStat(sheet: Sheet, stat: 'armorClass' | 'speed', value: number): Sheet {
  const { number, mode, min } = DERIVED_STATS.find((d) => d.number === stat)!;
  if (!Number.isInteger(value) || value < min) throw new Error(`Enter a whole number, ${min} or more.`);
  return { ...sheet, [mode]: 'manual', [number]: value };
}

/** `amount` of damage after the sheet's defenses against the hit (rules/effects/res.ts); the amount itself where the hit names no type. */
export function damageAfterSheetDefenses(sheet: Sheet, amount: number, against: DamageAgainst | undefined): DefenseResult {
  return defendedDamage(sheet, against?.applied, amount, against?.type, against);
}

/** The sheet with a new hit point maximum (1 or more); the current hit points never stay above it. */
export function setMaxHitPoints(sheet: Sheet, maximum: number, bonus = 0): Sheet {
  if (!Number.isInteger(maximum) || maximum < 1) throw new Error('The maximum is a whole number, 1 or more.');
  const { hp, current } = hpOf(sheet);
  return { ...sheet, hp: { ...hp, maximum, current: Math.min(current, maximum + bonus) } };
}

/** A death save pip tapped: the one at `index` (0 to 2) marks every pip up to it, or, when it is the last one marked, clears it. */
export function toggleDeathSave(sheet: Sheet, kind: 'successes' | 'failures', index: number): Sheet {
  const saves = sheet.deathSaves ?? { successes: 0, failures: 0 };
  const count = saves[kind];
  return { ...sheet, deathSaves: { ...saves, [kind]: index + 1 === count ? index : index + 1 } };
}

/**
 * `changeHitPoints` with the death save rules (utils/rules/hitPoints.ts), as
 * the campaign's `deathSaves` mode applies them: `auto` stores the counters
 * the change gives, `suggest` leaves them and returns the proposal in
 * `deathSave`, `manual` leaves them. `critical` is a critical hit at 0 hit
 * points (two failures); only the caller can tell one.
 */
export function changeHitPointsWithDeathSaves(
  sheet: Sheet,
  kind: 'damage' | 'heal' | 'temp',
  amount: number,
  automation: unknown,
  critical = false,
  against?: DamageAgainst,
): { sheet: Sheet; deathSave: DeathSaveChange | null; defense: DefenseResult | null } {
  // `manual` effects (the Table preset) leave a buffer pool to the player's hand, and the defenses too: they are only said.
  const buffers = (automation as { effects?: unknown } | null | undefined)?.effects !== 'manual';
  const defense = kind === 'damage' && against?.type ? damageAfterSheetDefenses(sheet, amount, against) : null;
  const said = defense?.level ? defense : null;
  const dealt = said && buffers ? said.amount : amount;
  // Damage the defenses took whole is no hit: no hit points lost, no death save, nothing for the buffer pools.
  if (said && dealt < 1) return { sheet, deathSave: null, defense: said };
  const changed = changeHitPoints(sheet, kind, dealt, buffers, against?.applied, against?.rule, against?.mayRevive);
  if (kind === 'temp') return { sheet: changed, deathSave: null, defense: null };
  const before = hpOf(sheet);
  const warded = kind === 'damage' && buffers ? damageThroughBuffers(sheet, dealt).absorbed : 0;
  const damageThrough = kind === 'damage' ? dealt - warded - (before.temp - hpOf(changed).temp) : 0;
  const deathSave = deathSavesAfterHitPoints(
    { before: before.current, after: hpOf(changed).current, damageThrough }, sheet.deathSaves, deathSavesMode(automation), critical,
  );
  return { sheet: deathSave?.applied ? { ...changed, deathSaves: deathSave.proposed } : changed, deathSave, defense: said };
}

/** One slot of the level (or one pact slot) marked used (when `use`) or free again. A pool the sheet lacks, or already at its limit, stays. */
export function markSlot(sheet: Sheet, pool: SlotPool, use: boolean): Sheet {
  if (use) return spendSlot(sheet, pool);
  const slot = slotOf(sheet, pool);
  if (!slot) throw new Error(`This sheet has no ${poolName(pool)} spell slots.`);
  return slot.expended > 0 ? withPool(sheet, pool, slot.expended - 1) : sheet;
}

/** What a cast spends. `suggest` asks the player first; `manual` leaves the slot to them. */
export type SlotAutomation = 'auto' | 'suggest' | 'manual';

/** Campaign.automation.slotsOnCast; `auto` where the campaign never set it and for a sheet without a campaign. */
export const slotsOnCastMode = (automation: { slotsOnCast?: SlotAutomation } | null | undefined): SlotAutomation => automation?.slotsOnCast ?? 'auto';

/**
 * Campaign.automation.ammoCharges (ammunition and charges): `auto` where the campaign never set it (the Rules tab's
 * default, the owner's decision of 14.12.) and for a sheet without a campaign. The page spends as cast does: auto always,
 * suggest when the player said yes, manual never (the player counts by hand).
 */
export const ammoChargesMode = (automation: { ammoCharges?: SlotAutomation } | null | undefined): SlotAutomation => automation?.ammoCharges ?? 'auto';

/**
 * What using an item with charges does under the ammunition and charges rule, the same for one-tap Use and a wand's
 * Spend charges die: auto spends them (`spend`), suggest asks first (`ask`: Spend or Just roll), manual only rolls (`roll`).
 */
export const chargeSpendChoice = (mode: SlotAutomation): 'spend' | 'ask' | 'roll' => (mode === 'auto' ? 'spend' : mode === 'suggest' ? 'ask' : 'roll');

/** Why this sheet's creature can take no action now, as the server refuses it (turnEconomy.ts incapacitatedRefusal), or undefined. */
export const unableToAct = (data: { hp?: { current?: unknown }; exhaustionLevel?: unknown; conditions?: string[] }): string | undefined =>
  (typeof data.hp?.current === 'number' && data.hp.current <= 0 ? 'At 0 hit points' : diedOfExhaustion(data.exhaustionLevel) ? 'Dead'
    : data.conditions?.find((c) => INCAPACITATED.includes(c.toLowerCase())));

/** The line under a charged item's use, with the rule's tile (AutomationHint ammoCharges). */
export const chargesHint = (mode: SlotAutomation): string =>
  (mode === 'auto' ? 'The app takes the charges off.' : mode === 'suggest' ? 'The app asks before it takes the charges off.' : 'You count the charges by hand.');

/** Campaign.automation.effectClock (durations, rests and passed time); `auto` where the campaign never set it and for a sheet without a campaign. */
export const effectClockMode = (automation: { effectClock?: SlotAutomation } | null | undefined): SlotAutomation => automation?.effectClock ?? 'auto';

/**
 * The levels a spell can be cast at: its own and above, among the slot levels
 * the sheet has, the pact slots counted at their level (either kind casts the
 * other's spells: SRD 5.1 and 5.2, "Multiclassing", Pact Magic). A level
 * above the spells the character has is an upcast, offered all the same.
 */
export function castLevels(sheet: Pick<Sheet, 'spellcasting'>, spellLevel: number): Array<{ level: number; left: number }> {
  const levels: Array<{ level: number; left: number }> = [];
  for (let level = Math.max(1, spellLevel); level <= 9; level++) {
    const pact = pactAt(sheet, level) && (sheet.spellcasting!.pactSlots!.total ?? 0) > 0;
    if ((slotOf(sheet, level)?.total ?? 0) > 0 || pact) levels.push({ level, left: remainingSlots(sheet, level) + (pact ? remainingSlots(sheet, 'pact') : 0) });
  }
  return levels.length ? levels : [{ level: Math.max(1, spellLevel), left: 0 }];
}

/** A row of the menu that asks for a slot: `pool` where the sheet has both kinds of slot, so the choice has to name one. */
export interface CastSlot { level: number; left: number; pool?: SlotPool; /** The sheet has pact slots alone: they need no row beside another, their count names them. */ pactOnly?: true }

/**
 * The slots a menu offers for a spell of `spellLevel`, lowest first. A sheet with ordinary and pact slots has the pact slots as a row of their
 * own under their level's; with one kind only the levels stand as castLevels gives them. A level with nothing left is left out unless `all`
 * (slots kept by hand); of a level with both kinds the empty one stays, for the menu to show it off.
 */
export function castSlots(sheet: Pick<Sheet, 'spellcasting'>, spellLevel: number, all: boolean): CastSlot[] {
  const levels = castLevels(sheet, spellLevel).filter(({ left }) => all || left > 0);
  const both = (sheet.spellcasting?.pactSlots?.total ?? 0) > 0 && Object.values(sheet.spellcasting?.slots ?? {}).some((slot) => (slot?.total ?? 0) > 0);
  if (!both) return levels.map((slot) => (pactAt(sheet, slot.level) && slot.left > 0 ? { ...slot, pactOnly: true } : slot));
  const rows = levels.flatMap(({ level }): CastSlot[] => [
    ...((slotOf(sheet, level)?.total ?? 0) > 0 ? [{ level, left: remainingSlots(sheet, level), pool: level }] : []),
    ...(pactAt(sheet, level) ? [{ level, left: remainingSlots(sheet, 'pact'), pool: 'pact' as const }] : []),
  ]);
  return rows.length ? rows : levels;
}

/** "3rd level", for a pact slot beside ordinary ones "Pact, 3rd level". */
export const castSlotName = ({ level, pool }: Pick<CastSlot, 'level' | 'pool'>) => (pool === 'pact' ? `Pact, ${levelName(level)}` : levelName(level));

/** The slot goes from the pact slots: chosen so, or the first to go where the sheet has no other kind at the level. */
export const spendsPact = (sheet: Pick<Sheet, 'spellcasting'>, { level, pool }: Pick<CastSlot, 'level' | 'pool'>) =>
  (pool === undefined ? pactAt(sheet, level) && remainingSlots(sheet, 'pact') > 0 : pool === 'pact');

/**
 * The log line of a cast: "casts Fireball (3rd level)", "casts Detect Magic (ritual, 10 minutes longer)", "casts Light"; with the roll it made:
 * "casts Fireball (4th level) · 9d6 = 31"; with its casting options (rules/effects/castingOptions.ts): "casts Fireball (3rd level, Careful Spell)".
 */
export function castText(name: string, how: { level: number } | { source: string; level?: number } | 'ritual' | null, roll?: string | null, options: readonly string[] = []): string {
  // A spell a feature gives without a slot says the feature: "casts Hellish Rebuke (2nd level, Infernal Legacy)".
  const head = how === 'ritual' ? ['ritual, 10 minutes longer'] : !how ? [] : 'source' in how ? [how.level ? levelName(how.level) : null, how.source] : [levelName(how.level)];
  const parts = [...head, ...options].filter(Boolean);
  return `casts ${name}${parts.length ? ` (${parts.join(', ')})` : ''}${roll ? ` · ${roll}` : ''}`;
}

/** The sheet after a cast's Metamagic is spent from its sorcery points (Font of Magic's pool); throws where too few are left. */
export function sheetAfterMetamagic(sheet: Sheet, options: readonly Metamagic[], spellLevel: number): Sheet {
  if (options.length === 0) return sheet;
  const amount = metamagicTotal(options, spellLevel);
  return sheetAfterCost(sheet, sorceryPayer(sheet, amount), amount);
}

/**
 * The sheet after a cast at `level`: a slot of `pool` spent where the player chose one, else a pact slot of that level where one is left, else a
 * slot of that level; none when the mode leaves it (or the player declined).
 */
export function sheetAfterCast(sheet: Sheet, level: number, spend: boolean, pool?: SlotPool): Sheet {
  if (!spend) return sheet;
  return spendSlot(sheet, spendsPact(sheet, { level, pool }) ? 'pact' : level);
}

/** The sheet after all a cast spends of it: an innate spell's use or cost (and the pact slot it takes) or the slot, and Metamagic's sorcery points. Throws where it cannot pay. */
export function sheetAfterSpend(sheet: Sheet, { spend, innate, slotLevel, spellLevel, slotPool, metamagic = [] }: Pick<CastRequest, 'spend' | 'innate' | 'slotLevel' | 'spellLevel' | 'slotPool' | 'metamagic'>): Sheet {
  if (!spend) return sheet;
  const given = innate && innateSpells(sheet).find((s) => s.key === innate.key);
  const spent = innate ? spendInnate(given?.pactSlot ? spendSlot(sheet, given.pactSlot) : sheet, innate.key) : slotLevel !== null ? sheetAfterCast(sheet, slotLevel, true, slotPool) : sheet;
  return sheetAfterMetamagic(spent, metamagic, slotLevel ?? spellLevel);
}

/** What a cast does to the slot in each automation mode: spends it, asks first, or leaves it. */
export const spendsOnCast = (mode: SlotAutomation): 'spend' | 'ask' | 'leave' => (mode === 'auto' ? 'spend' : mode === 'suggest' ? 'ask' : 'leave');

// --- What damage rolls used of the sheet's feature riders (Mistwarden, 2026-12-22) ---

/** A use as a damage roll hands it over: `spend` the slot level it takes, none where the slot stays; `pool` which kind, where the player chose. */
export type RiderSpend = FifthEditionRiderUse & { spend?: number; pool?: SlotPool };
/** Its two strikes share the `riderUses` marks where nothing is sent to the server. */
export const FLURRY = 'Flurry of Blows';
/** The sheet keeps the last ones only (the backend's limit, fifthEdition.schema.ts riderUses). */
const RIDER_USES_MAX = 20;

/** The uses written to the sheet and their slots spent, each use once by its `id` (a lost answer and a second try spend nothing twice). Throws where the slot is gone. */
export function recordRiderUses(sheet: Sheet, uses: readonly RiderSpend[]): Sheet {
  return uses.reduce((out, { spend, pool, ...use }) => {
    if ((out.riderUses ?? []).some((u) => u.id === use.id)) return out;
    const spent = spend === undefined ? out : sheetAfterCast(out, spend, true, pool);
    return { ...spent, riderUses: [...(spent.riderUses ?? []), use].slice(-RIDER_USES_MAX) };
  }, sheet);
}

/** The turn a once-per-turn use counts in: the fight's turn now where the character fights in it, else null (reset by hand). */
export const riderTurn = (combat: Pick<CombatState, 'active' | 'turnId' | 'lairStop' | 'combatants'>, characterId: string | null | undefined): string | null =>
  combat.active && !!characterId && combat.combatants.some((c) => c.characterId === characterId) ? combat.lairStop?.ofTurn ?? combat.turnId ?? null : null;

/** SRD 5.1: "once on each of your turns", not once on every turn (Sneak Attack, Colossus Slayer). By name: sheets hold copies of the rider. */
export const ownTurnRider = (name: string): boolean => /^(divine strike|foe slayer)\b/i.test(name);

/** Whether the rider was used in this turn, in whatever order (a hit may be answered after a later turn's); null, outside a fight: whether its last use was. */
export function riderUsed(sheet: Pick<Sheet, 'riderUses'>, name: string, turn: string | null): boolean {
  const uses = (sheet.riderUses ?? []).filter((u) => u.name === name);
  if (turn !== null) return uses.some((u) => u.turn === turn);
  return uses.length > 0 && !uses[uses.length - 1].turn;
}

/** One use taken back within its turn, and the slot of `pool` it spent given back (real dice: the switch spends, so it gives back). */
export function takeBackRiderUse(sheet: Sheet, id: string, pool?: SlotPool): Sheet {
  if (!sheet.riderUses?.some((u) => u.id === id)) return sheet;
  const out = { ...sheet, riderUses: sheet.riderUses.filter((u) => u.id !== id) };
  return pool === undefined ? out : markSlot(out, pool, false);
}

/** The rider's uses of this turn taken back. */
export const resetRiderUse = (sheet: Sheet, name: string, turn: string | null): Sheet =>
  ({ ...sheet, riderUses: (sheet.riderUses ?? []).filter((u) => u.name !== name || (u.turn ?? null) !== turn) });

/** A row as it stood when its window, menu or select opened, and whether its name stood in the inventory more than once then. */
export interface RowSeen { row: FifthEditionInventoryItem; twice: boolean }

const heldTwice = (inventory: readonly FifthEditionInventoryItem[], name: string) => inventory.filter((row) => row.name === name).length > 1;

/** The row at `index` as it stands in `inventory` now, to be found again later; undefined where there is none. */
export const seenRow = (inventory: readonly FifthEditionInventoryItem[] | undefined, index: number): RowSeen | undefined =>
  (inventory?.[index] ? { row: inventory[index], twice: heldTwice(inventory, inventory[index].name) } : undefined);

/** `seen` as the last argument of a change, only where the row shown now is another than when the question was asked. */
export const rowThen = (seen: RowSeen | undefined, now: FifthEditionInventoryItem): [RowSeen] | [] => (seen && seen.row !== now ? [seen] : []);

/**
 * The item row at `index`, checked to be the one the player tapped; the inventory may have changed since. A name held once,
 * then and now, tells the row, whatever changed on it. One held more than once does not: with `seen` the row has to be as it was.
 */
function itemNamed(sheet: Sheet, index: number, name: string, seen?: RowSeen): FifthEditionInventoryItem {
  const row = item(sheet, index);
  const unsure = !!seen && (seen.twice || heldTwice(sheet.inventory!, name)) && !sameValue(row, seen.row);
  if (row.name !== name || unsure) throw new Error('The inventory changed meanwhile. Open the sheet again.');
  return row;
}

/** What a pick leaves too many of: the rows to take off, and a versatile weapon held in both hands that goes to one (`oneHand`). */
export interface EquipConflict { reason: string; takeOff: EquipTakeOff[]; oneHand?: EquipTakeOff }
const names = (conflict: EquipConflict) => {
  const all = conflict.takeOff.map((t) => t.name);
  return all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}` : all[0];
};

/** What the Auto rule says it did: "Shield taken off: Greatsword needs both hands". */
export const takenOffLine = (conflict: EquipConflict) =>
  `${[conflict.takeOff.length && `${names(conflict)} taken off`, conflict.oneHand && `${conflict.oneHand.name} held in one hand`].filter(Boolean).join(' and ')}: ${conflict.reason}`;

// ── The equipment places (Mistwarden, 2026-12-15): what a pick in one of them does. Each sets, never flips: applied again after a 409 it changes nothing more. ──

/** An inventory row as the player saw it; a pick checks all of it (itemNamed). */
export interface ItemRef { index: number; name: string; seen?: RowSeen }
export type Hand = 'main' | 'off';
/** The item picked for a hand; `grip` is the hands a versatile weapon is held in. */
export type HandPick = ItemRef & { grip?: 1 | 2 };
/** `makeRoom`: what no longer fits comes off too (the Auto rule, and Suggest's yes); without it everything stays and equipSlotWarnings says so. */
export interface PickOptions extends OverruleOptions { makeRoom?: boolean }

/** Neither worn on the body nor held: its place is the attuned or the worn one. */
const slotless = (row: FifthEditionInventoryItem) => { const use = equipSlotUse(row); return !use.body && use.hands === 0; };

/** An armor place: `pick` on and `from`, what was in it, off; null empties it. With room made, every other body armor comes off too. */
export function pickArmor(sheet: Sheet, from: ItemRef | null, pick: ItemRef | null, { makeRoom = false, overrule }: PickOptions = {}): Sheet {
  if (from) itemNamed(sheet, from.index, from.name, from.seen);
  if (pick) itemNamed(sheet, pick.index, pick.name, pick.seen);
  const worn = equipPlaces(sheet.inventory ?? []).armor;
  return curseKept(sheet, {
    ...sheet,
    inventory: (sheet.inventory ?? []).map((row, i) => {
      if (i === pick?.index) return { ...row, equipped: true };
      return worn.includes(i) && (i === from?.index || (makeRoom && pick)) ? takenOffRow(row) : row;
    }),
  }, overrule);
}

/** The inventory with `pick` in the hand and what was there off, the other hand's item stored with its own so it stays there. Nothing else comes off. */
function withHandPick(inventory: readonly FifthEditionInventoryItem[], asked: Hand, pick: HandPick | null): FifthEditionInventoryItem[] {
  const places = equipPlaces(inventory);
  let hand = asked;
  let picked: FifthEditionInventoryItem | null = null;
  if (pick) {
    const row = inventory[pick.index];
    const weapon = rowWeapon(row);
    // The off hand holds a versatile weapon in one hand, whatever its grip was.
    const hands = asked === 'off' && weapon?.versatile ? 1 : (weapon && pick.grip) || row.hands;
    picked = { ...row, equipped: true, ...(hands && { hands }) };
    const both = equipSlotUse(picked).hands === 2;
    // What needs both hands is the main hand's, wherever it was picked.
    if (both) hand = 'main';
    const inOther = places[hand === 'main' ? 'off' : 'main'] === pick.index;
    picked.hand = inOther && !both && (row.quantity ?? 1) >= 2 ? 'each' : hand;
  }
  const other = hand === 'main' ? 'off' : 'main';
  return inventory.map((row, i) => {
    if (picked && i === pick!.index) return picked;
    if (i === places[other]) return { ...row, hand: other };
    if (i === places[hand]) return takenOffRow(row);
    // Past the hands: no claim on one, so it never takes the hand from the pick.
    return places.moreHeld.includes(i) ? { ...takenOffRow(row), equipped: true } : row;
  });
}

/** Both hands' items stored with the hand they are in, one that slid into a free hand too, so the next pick finds them there. */
function withHandsKept(inventory: readonly FifthEditionInventoryItem[]): FifthEditionInventoryItem[] {
  const { main, off } = equipPlaces(inventory);
  return inventory.map((row, i) => (i === main ? { ...row, hand: i === off ? 'each' : 'main' } : i === off ? { ...row, hand: 'off' } : row));
}

/**
 * A hand: `pick` in it, and what was there off; null empties it. One item in
 * the other hand moves, one of two or more (`quantity`) is then in each. The
 * other hand's item stays in its hand. `from` is what the player saw in the
 * hand: give it when emptying one, as an item held past the hands takes the
 * free one and would come off next.
 */
export function pickHand(sheet: Sheet, hand: Hand, pick: HandPick | null, { from, makeRoom = false, overrule }: PickOptions & { from?: ItemRef | null } = {}): Sheet {
  const inventory = sheet.inventory ?? [];
  if (from) itemNamed(sheet, from.index, from.name, from.seen);
  if (!pick) {
    const at = equipPlaces(inventory)[hand];
    return at === null || (from && from.index !== at) ? sheet : curseKept(sheet, { ...sheet, inventory: withHandsKept(withHandPick(inventory, hand, null)) }, overrule);
  }
  const row = itemNamed(sheet, pick.index, pick.name, pick.seen);
  if (equipSlotUse(row).hands === 0) throw new Error(`${row.name} is not held in a hand.`);
  const conflict = makeRoom ? handConflict(inventory, hand, pick) : null;
  const held = takeOffRows(withHandPick(inventory, hand, pick), conflict?.takeOff ?? []);
  return curseKept(sheet, { ...sheet, inventory: withHandsKept(held.map((r, i) => (i === conflict?.oneHand?.index ? { ...r, hands: 1 } : r))) }, overrule);
}

/**
 * What a pick in a hand leaves too many of, past the item it replaces: the
 * other hand's item stays where there is a hand for it, a versatile weapon in
 * both hands goes to one, and the rest is to come off. Null where it fits.
 */
export function handConflict(inventory: readonly FifthEditionInventoryItem[], hand: Hand, pick: HandPick | null): EquipConflict | null {
  if (!pick || inventory[pick.index]?.name !== pick.name) return null;
  const held = withHandPick(inventory, hand, pick);
  const { main, off, moreHeld } = equipPlaces(held);
  const takes = handsFilled(held[pick.index]);
  let free = 2 - takes;
  const takeOff: EquipTakeOff[] = [];
  let oneHand: EquipTakeOff | undefined;
  for (const index of new Set([main, off, ...moreHeld])) {
    if (index === null || index === pick.index) continue;
    const filled = handsFilled(held[index]);
    const row = { index, name: rowName(held[index]) };
    if (filled <= free) free -= filled;
    else if (free > 0 && rowWeapon(held[index])?.versatile) { oneHand = row; free -= 1; }
    else takeOff.push(row);
  }
  if (!takeOff.length && !oneHand) return null;
  return { reason: `${rowName(held[pick.index])} needs ${takes === 2 ? 'both hands' : 'a free hand'}`, takeOff, ...(oneHand && { oneHand }) };
}

/** An item held past the two hands, taken off. */
export function takeOffHeld(sheet: Sheet, held: ItemRef, { overrule }: OverruleOptions = {}): Sheet {
  return curseKept(sheet, withItem(sheet, held.index, takenOffRow(itemNamed(sheet, held.index, held.name, held.seen))), overrule);
}

/**
 * An attuned place: `pick` attuned and `from`, what was in it, no longer;
 * null empties it. An item that is neither armor nor held is put on and taken
 * off with it. Throws for one that needs no attunement, and for what
 * attunementAllowed refuses unless the DM overrules.
 */
export function pickAttuned(sheet: Sheet, from: ItemRef | null, pick: ItemRef | null, options: OverruleOptions = {}): Sheet {
  let out = sheet;
  if (from) {
    const row = itemNamed(sheet, from.index, from.name, from.seen);
    if (row.attuned && from.index !== pick?.index) out = withItem(out, from.index, { ...(slotless(row) ? takenOffRow(row) : row), attuned: false });
  }
  if (pick) {
    const row = itemNamed(sheet, pick.index, pick.name, pick.seen);
    if (!row.requiresAttunement && !row.attuned) throw new Error(`${row.name} needs no attunement.`);
    out = withItem(out, pick.index, { ...row, attuned: true, ...(slotless(row) && { equipped: true }) });
  }
  return attunementAllowed(sheet, out, options);
}

/** A worn place: `pick` on and `from`, what was in it, off; null empties it. Attunement is not touched. */
export function pickWorn(sheet: Sheet, from: ItemRef | null, pick: ItemRef | null, { overrule }: OverruleOptions = {}): Sheet {
  let out = sheet;
  if (from) {
    const row = itemNamed(sheet, from.index, from.name, from.seen);
    if (from.index !== pick?.index && equipPlaces(sheet.inventory ?? []).worn.includes(from.index)) out = withItem(out, from.index, takenOffRow(row));
  }
  return curseKept(sheet, pick ? withItem(out, pick.index, { ...itemNamed(sheet, pick.index, pick.name, pick.seen), equipped: true }) : out, overrule);
}

/** One entry of a place's menu; `grip` on a versatile weapon in the main hand, which is there once for each. */
export type PlaceOption = HandPick;

/**
 * What a place's menu offers, in inventory order: the rows that fit it and
 * can be equipped (libraryRows.ts canEquip, which reads the linked library
 * item of each row and the sheet's attacks), and always what is in it. `own`
 * is the row in this one of several like places (armor, attuned, worn,
 * moreHeld); without it, the free place. What another like place holds is
 * left out; a hand offers the other one's item, which moves.
 */
export function placeOptions(
  inventory: readonly FifthEditionInventoryItem[], place: keyof EquipPlaces,
  { own = null, linked = [], attacks = [] }: { own?: number | null; linked?: ReadonlyArray<ItemSummary | null | undefined>; attacks?: ReadonlyArray<{ name: string }> } = {},
): PlaceOption[] {
  const places = equipPlaces(inventory);
  const holds = place === 'main' || place === 'off' ? places[place] : own;
  const key = (name: string) => name.trim().toLowerCase();
  const equips = (row: FifthEditionInventoryItem, index: number) => canEquip(row, linked[index], attacks.some((a) => key(a.name) === key(row.name)));
  // Both grips: a versatile weapon, and any other one-handed weapon a sheet holds in two (its row has no other way back to one).
  const grips = (row: FifthEditionInventoryItem) => { const weapon = rowWeapon(row); return !!weapon && (weapon.versatile || (row.hands === 2 && !weapon.twoHanded)); };
  const fits = (row: FifthEditionInventoryItem, index: number): boolean => {
    const use = equipSlotUse(row);
    switch (place) {
      case 'armor': return use.body && !places.armor.includes(index) && equips(row, index);
      case 'main': return use.hands > 0 && !!rowWeapon(row) && equips(row, index);
      case 'off': return (use.hands === 1 || !!rowWeapon(row)?.versatile) && (index !== places.main || (row.quantity ?? 1) >= 2) && equips(row, index);
      case 'attuned': return !!row.requiresAttunement && !row.attuned;
      case 'worn': return slotless(row) && !places.worn.includes(index) && !(row.equipped && row.attuned) && equips(row, index);
      default: return false;
    }
  };
  return inventory.flatMap((row, index): PlaceOption[] => {
    if (index !== holds && !fits(row, index)) return [];
    const option = { index, name: row.name };
    return place === 'main' && grips(row) ? [{ ...option, grip: 1 }, { ...option, grip: 2 }] : [option];
  });
}

/**
 * The spell at `index` set prepared or not, checked to be the one the player
 * tapped (the list may have changed since). Set, not flipped, so a save that
 * is applied again after a 409 cannot undo itself. A cantrip is never
 * prepared, and an always-prepared spell is not the player's to change.
 */
export function setPrepared(sheet: Sheet, index: number, name: string, on: boolean): Sheet {
  const spells = sheet.spellcasting?.spells ?? [];
  const row = spells[index];
  if (!row || row.name !== name) throw new Error('The spell list changed meanwhile. Open the sheet again.');
  if (row.level === 0) throw new Error('A cantrip is never prepared.');
  if (row.alwaysPrepared || row.prepared === on) return sheet;
  return { ...sheet, spellcasting: { ...sheet.spellcasting, spells: spells.map((spell, i) => (i === index ? { ...spell, prepared: on } : spell)) } };
}

/** One of the item used up (a potion drunk), the row checked by its name. */
export function consumeNamedItem(sheet: Sheet, index: number, name: string, options: RowOptions = {}): Sheet {
  itemNamed(sheet, index, name, options.seen);
  return consumeItem(sheet, index, options);
}

/** The weapons this sheet's features name, which the inventory marks: the pact weapon (Pact of the Blade), the paladin's Sacred Weapon, the one a feature lets its wielder choose. */
export function weaponMarksOf(sheet: Sheet): WeaponMark[] {
  return [
    ...(collectSheetFeatures(sheet).some((f) => baseFeatureName(f.name) === 'pact of the blade') ? ['pactWeapon' as const] : []),
    ...(switchableStates(sheet).some((s) => s.key === 'sacred-weapon') ? ['sacredWeapon' as const] : []),
    ...(sheetModifiers(sheet).some(({ modifier: m }) => 'onWeapon' in m && m.onWeapon === 'chosenWeapon') ? ['chosenWeapon' as const] : []),
  ];
}

/** The weapon in row `index` marked for a feature, or its mark taken off; a mark set is taken off every other row. */
export function markWeapon(sheet: Sheet, index: number, name: string, mark: WeaponMark, on: boolean): Sheet {
  itemNamed(sheet, index, name);
  return { ...sheet, inventory: (sheet.inventory ?? []).map((row, i) => {
    const { [mark]: _was, ...rest } = row;
    return on && i === index ? { ...rest, [mark]: true as const } : rest;
  }) };
}

/** An item's quantity set from its row's quantity select (Mistwarden, p12): a whole number, at least one; the row checked by its name. */
export function setItemQuantity(sheet: Sheet, index: number, name: string, quantity: number, seen?: RowSeen): Sheet {
  const row = itemNamed(sheet, index, name, seen);
  if (!Number.isInteger(quantity) || quantity < 1) throw new Error('Enter a whole number of at least one.');
  return row.quantity === quantity ? sheet : withItem(sheet, index, { ...row, quantity });
}

/** One piece of ammunition fired by hand: one fewer in its row, one more to search for later (item.ammo.recover brings half back). The row stays at none. */
export function fireAmmunition(sheet: Sheet, index: number, name: string, { overrule, seen }: RowOptions = {}): Sheet {
  const row = itemNamed(sheet, index, name, seen);
  const quantity = row.quantity ?? 1;
  if (quantity < 1) throw new Error(`No ${name} left.`);
  return curseKept(sheet, withItem(sheet, index, { ...row, quantity: quantity - 1, ammoSpent: (row.ammoSpent ?? 0) + 1 }), overrule);
}

/** A coin count changed by `delta`, never below none. */
export function changeCoins(sheet: Sheet, coin: keyof NonNullable<Sheet['currency']>, delta: number): Sheet {
  if (!Number.isInteger(delta)) throw new Error('Enter a whole number of coins.');
  const currency = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0, ...sheet.currency };
  return { ...sheet, currency: { ...currency, [coin]: Math.max(0, currency[coin] + delta) } };
}

/** Each coin in copper pieces (SRD 5.1, "Coinage": 10 cp = 1 sp, 5 sp = 1 ep, 2 ep = 1 gp, 10 gp = 1 pp). Each divides the next. */
export const COIN_VALUE = { cp: 1, sp: 10, ep: 50, gp: 100, pp: 1000 } as const;

/**
 * What changing `amount` coins of `from` into `to` comes to, at no fee: `got` coins of `to` for `given` of `from`.
 * Only whole coins: what would buy no whole one is not given.
 */
export function coinExchange(from: keyof typeof COIN_VALUE, to: keyof typeof COIN_VALUE, amount: number): { given: number; got: number } {
  const got = from === to || amount <= 0 ? 0 : Math.floor((Math.floor(amount) * COIN_VALUE[from]) / COIN_VALUE[to]);
  return { got, given: Math.ceil((got * COIN_VALUE[to]) / COIN_VALUE[from]) };
}

/** Coins changed into another kind. */
export function exchangeCoins(sheet: Sheet, from: keyof typeof COIN_VALUE, to: keyof typeof COIN_VALUE, amount: number): Sheet {
  const { given, got } = coinExchange(from, to, amount);
  if (got < 1) throw new Error('That buys no whole coin.');
  if (given > (sheet.currency?.[from] ?? 0)) throw new Error('Not enough coins.');
  return changeCoins(changeCoins(sheet, from, -given), to, got);
}

/** A condition put on or taken off, matched without regard to case. */
export function toggleCondition(sheet: Sheet, condition: string): Sheet {
  const held = sheet.conditions ?? [];
  const has = held.some((c) => c.toLowerCase() === condition.toLowerCase());
  return { ...sheet, conditions: has ? held.filter((c) => c.toLowerCase() !== condition.toLowerCase()) : [...held, condition] };
}

/** Exhaustion changed by `delta`, kept between 0 and 6. */
export function changeExhaustion(sheet: Sheet, delta: number): Sheet {
  return { ...sheet, exhaustionLevel: Math.min(6, Math.max(0, (sheet.exhaustionLevel ?? 0) + delta)) };
}

/** The XP a level needs (SRD 5.1, Character Advancement); null at 20 and for a level out of range. */
export const nextLevelXp = (level: number): number | null => (Number.isInteger(level) && level >= 1 && level < XP_BY_LEVEL.length ? XP_BY_LEVEL[level] : null);

/** XP as the app writes numbers: up to four digits together, from five a point between the thousands. */
export const xpText = (n: number): string => (n >= 10000 ? n.toLocaleString('de-DE') : String(n));

/** Whether the experience points have reached the next level; false at the top level. */
export function xpReachesNextLevel(sheet: Sheet): boolean {
  const next = nextLevelXp(sheet.level);
  return next !== null && (sheet.experiencePoints ?? 0) >= next;
}

/** Experience points awarded: added to what the sheet holds now. */
export function awardXp(sheet: Sheet, amount: number): Sheet {
  if (!Number.isInteger(amount) || amount < 1) throw new Error('Award a whole number of XP, 1 or more.');
  return { ...sheet, experiencePoints: (sheet.experiencePoints ?? 0) + amount };
}

/** An award taken back: off what the sheet holds now, never below 0. */
export function takeBackXp(sheet: Sheet, amount: number): Sheet {
  return { ...sheet, experiencePoints: Math.max(0, (sheet.experiencePoints ?? 0) - amount) };
}

/**
 * One hit die of the pool at `index` spent and its roll's `total` healed, off the table (the play
 * page with no table to roll at; at one the server rolls and heals, character.hitdice.spend):
 * at least 0, raised by the sheet's `hitDie` rest hooks (hitDieHealing), never past the maximum
 * and never below where the hit points stand (an effect of the table may hold them above it).
 * Throws as spendHitDie does, and for a dead sheet as changeHitPoints does: the die is not spent.
 */
export function spendHitDieAndHeal(sheet: Sheet, index: number, total: number, rule?: ExhaustionRule, mayRevive = false): Sheet {
  if (!mayRevive && sheetIsDead(sheet)) throw new Error(DEAD_NOT_HEALED);
  const spent = spendHitDie(sheet, index);
  const hp = spent.hp;
  if (!hp || typeof hp.maximum !== 'number') return spent;
  const current = typeof hp.current === 'number' ? hp.current : hp.maximum;
  // Off a table only the sheet's own effects count toward the maximum (Aid: +5).
  const max = effectiveMaxHitPoints(hp.maximum, hpMaxBonus(sheet, collectModifiers({ sheet }), rule));
  return { ...spent, hp: { ...hp, current: Math.max(current, Math.min(max, current + hitDieHealing(sheet, Math.max(0, total)))) } };
}

/** One hit die of the pool at `index` spent; throws when there is none left, as the server's `character.hitdice.spend` refuses it. */
export function spendHitDie(sheet: Sheet, index: number): Sheet {
  const pool = sheet.hitDice?.[index];
  if (!pool) throw new Error('No hit dice pool at that position.');
  if (!(typeof pool.remaining === 'number' && pool.remaining > 0)) throw new Error('No hit dice remaining to spend.');
  return { ...sheet, hitDice: sheet.hitDice!.map((entry, at) => (at === index ? { ...entry, remaining: pool.remaining - 1 } : entry)) };
}

// ── Slice 2b: charges used, concentration, effects, Arcane Recovery (Mistwarden, 2026-12-11) ──

/** An item's charges as its row says them: "5 / 7 charges"; null for an item without. */
export function chargesLine(row: Pick<FifthEditionInventoryItem, 'charges'>): string | null {
  const uses = readFeatureUses(row.charges);
  return uses ? `${uses.max - uses.used} / ${uses.max} charges` : null;
}

/** The item's charges set to `used` spent (0 to its maximum), by hand; the row checked by its name. Throws for an item without charges. */
export function setItemCharges(sheet: Sheet, index: number, name: string, used: number, seen?: RowSeen): Sheet {
  const row = itemNamed(sheet, index, name, seen);
  const uses = readFeatureUses(row.charges);
  if (!uses || !row.charges) throw new Error(`${row.name} has no charges.`);
  if (!Number.isInteger(used)) throw new Error('Charges spent is a whole number.');
  return withItem(sheet, index, { ...row, charges: { ...row.charges, used: Math.min(uses.max, Math.max(0, used)) } });
}

/** The charges spent of the item at `index`; 0 where it keeps none (or the row is gone). */
export function itemChargesUsed(sheet: Sheet, index: number): number {
  return readFeatureUses(sheet.inventory?.[index]?.charges)?.used ?? 0;
}

/** `n` charges (default one) of the item at `index` spent, the row checked by its name. */
export function spendNamedItemCharge(sheet: Sheet, index: number, name: string, n = 1, seen?: RowSeen): Sheet {
  itemNamed(sheet, index, name, seen);
  return spendItemCharge(sheet, index, n);
}

/** Dice and a flat part, added up: "3d4+3" and "2d4+2" are "5d4+5". Null for a roll these few terms cannot hold. */
function diceTerms(expression: string): { dice: Map<number, number>; flat: number } | null {
  const text = expression.replace(/\s+/g, '');
  const terms = text.match(/[+-]?(\d+d\d+|\d+)/g);
  if (!terms || terms.join('') !== text) return null;
  const dice = new Map<number, number>();
  let flat = 0;
  for (const term of terms) {
    const sign = term.startsWith('-') ? -1 : 1;
    const [count, sides] = term.replace(/^[+-]/, '').split('d').map(Number);
    if (sides === undefined) flat += sign * count;
    else if (sign < 0) return null;
    else dice.set(sides, (dice.get(sides) ?? 0) + count);
  }
  return { dice, flat };
}

/**
 * What using an item with `n` charges rolls: its `useRoll`, and
 * `useRollPerCharge` once for each charge past the first (SRD 5.1 Wand of
 * Magic Missiles: 1 charge "3d4+3", 3 charges "5d4+5"). One charge, or an
 * item without a per-charge roll, rolls `useRoll` as it is; null without one.
 */
export function chargedUseRoll(row: Pick<FifthEditionInventoryItem, 'useRoll' | 'useRollPerCharge'>, n = 1): string | null {
  if (!row.useRoll) return null;
  if (n <= 1 || !row.useRollPerCharge) return row.useRoll;
  const base = diceTerms(row.useRoll);
  const more = diceTerms(row.useRollPerCharge);
  if (!base || !more) return [row.useRoll, ...Array<string>(n - 1).fill(row.useRollPerCharge)].join('+');
  for (const [sides, count] of more.dice) base.dice.set(sides, (base.dice.get(sides) ?? 0) + count * (n - 1));
  const flat = base.flat + more.flat * (n - 1);
  const parts = [...[...base.dice].sort(([a], [b]) => b - a).map(([sides, count]) => `${count}d${sides}`), ...(flat ? [String(flat)] : [])];
  return parts.join('+').replace('+-', '-') || '0';
}

/** What a campaign's concentration rule does; `suggest` where it never set it (the Rules tab's default). */
export const concentrationMode = (automation: { concentration?: SlotAutomation } | null | undefined): SlotAutomation => automation?.concentration ?? 'suggest';

/** The Constitution save that keeps concentration after damage (SRD 5.1): 10, or half the damage if more. */
export const concentrationSaveDc = (damage: number): number => Math.max(10, Math.floor(damage / 2));

/** Whether the sheet concentrates on this spell, whatever it is named there: `id` the library's row it is linked to. */
export const concentratesOn = (held: FifthEditionConcentration | null | undefined, spell: { id?: string | null; name: string }): boolean =>
  !!held && sameSpell({ id: held.librarySpellId, name: held.spell }, spell);

/** What a cast does to concentration in each mode: `auto` ends the old and starts the new, `suggest` asks before ending one held, `manual` leaves it. */
export function concentrationOnCast(mode: SlotAutomation, held: FifthEditionConcentration | null | undefined, spell: string): 'start' | 'ask' | 'leave' {
  if (mode === 'manual') return 'leave';
  if (mode === 'auto' || !held || held.spell === spell) return 'start';
  return 'ask';
}

/** What ends an effect the player adds by hand. */
export type HandEffectUntil = 'short' | 'long' | 'manual';

const UNTIL_WORDS: Record<NonNullable<FifthEditionActiveEffect['until']>, string> = {
  short: 'Until a short rest', long: 'Until a long rest', dawn: 'Until dawn', concentration: 'While concentrating', manual: 'Until ended',
};
/** "Until a long rest"; "Until ended" for an effect that names none. */
export const effectUntil = (effect: Pick<FifthEditionActiveEffect, 'until'>): string => UNTIL_WORDS[effect.until ?? 'manual'];

/**
 * What an effect added by name gives the Armor Class, where the sheet knows it
 * (SRD 5.1, Mage Armor: the base AC becomes 13 + Dexterity). An effect that
 * carries its own `acBase` or `acBonus` is left as it is.
 */
const KNOWN_EFFECTS: Record<string, Pick<FifthEditionActiveEffect, 'acBase' | 'acBonus'>> = {
  'mage armor': { acBase: 13 },
};

/**
 * The sheet with the effect added. Throws on an empty name or a full list. A Rage put on a sheet not
 * raging yet takes the temporary hit points its features give as a rage starts (featureTempHp.ts), the
 * higher of those and what it holds, and ends the concentration held where `concentration` (the campaign's
 * concentrationMode) is `auto`: "you can't cast [spells] or concentrate on them while raging" (SRD 5.1).
 * `applied`: the table's effects in force, for hit points that wait for a state one of them carries.
 */
export function addEffect(
  sheet: Sheet, effect: FifthEditionActiveEffect, rollDie: (sides: number) => number = (sides) => 1 + Math.floor(Math.random() * sides),
  concentration: SlotAutomation = 'suggest', applied?: readonly Effect[],
): Sheet {
  if (!effect.name.trim()) throw new Error('Give the effect a name.');
  const held = sheet.activeEffects ?? [];
  if (held.length >= FIFTH_EDITION_ACTIVE_EFFECTS_MAX) throw new Error(`A sheet keeps at most ${FIFTH_EDITION_ACTIVE_EFFECTS_MAX} effects.`);
  const name = effect.name.trim();
  const known = effect.acBase === undefined && effect.acBonus === undefined ? KNOWN_EFFECTS[name.toLowerCase()] : undefined;
  // The revival spells' penalty by name (Raise Dead, Resurrection): it fades with long rests, so it never ends by `until`.
  const penalty = revival(name)?.penalty;
  const revived = penalty && !effect.modifiers ? { until: 'manual' as const, note: revivalPenaltyNote(penalty), modifiers: revivalPenaltyModifiers(penalty), fades: true as const } : null;
  // A state's condition (Empty Body: invisible) is ticked with it, unless the sheet has it already.
  const gives = !effect.modifiers ? switchableStates(sheet).find((s) => s.name.toLowerCase() === name.toLowerCase())?.effect.modifiers.find((m) => m.kind === 'condition') : undefined;
  const ticked = gives?.kind === 'condition' && !(sheet.conditions ?? []).some((c) => c.toLowerCase() === gives.condition) ? gives.condition : undefined;
  const added: Sheet = {
    ...sheet, activeEffects: [...held, { ...known, ...effect, ...revived, name, ...(ticked && { gaveCondition: ticked }) }],
    ...(ticked && { conditions: [...(sheet.conditions ?? []), ticked] }),
  };
  if (isRaging(sheet) || !isRaging(added)) return added;
  const raging = withFeatureTempHp(added, 'rageStart', rollDie, applied).sheet;
  return concentration === 'auto' ? endConcentration(raging).sheet : raging;
}

/** The sheet without the effect; one already gone (ended elsewhere meanwhile) is no error. */
export function endEffect(sheet: Sheet, id: string): Sheet {
  return withoutEffects(sheet, (e) => e.id === id);
}

/** The sheet without the active effects `ends` names, and without the conditions they ticked that no effect left ticked too. */
export function withoutEffects(sheet: Sheet, ends: (effect: FifthEditionActiveEffect) => boolean): Sheet {
  const held = sheet.activeEffects ?? [];
  const kept = held.filter((e) => !ends(e));
  const over = new Set(held.filter((e) => ends(e) && e.gaveCondition && !kept.some((k) => k.gaveCondition === e.gaveCondition)).map((e) => e.gaveCondition as string));
  return { ...sheet, activeEffects: kept, ...(over.size > 0 && { conditions: (sheet.conditions ?? []).filter((c) => !over.has(c.toLowerCase())) }) };
}

/**
 * A dying sheet made stable (a successful DC 10 Medicine check, Spare the Dying): both counters start over
 * and the sheet reads stable. The sheet as it was where it is not dying (not at 0 hit points, dead or stable already).
 */
export function stabilizeSheet(sheet: Sheet): Sheet {
  if (sheet.hp?.current !== 0) return sheet;
  const change = stabilize(sheet.deathSaves);
  return change ? { ...sheet, deathSaves: change.proposed } : sheet;
}

/**
 * The sheet after an SRD revival spell (Revivify, Raise Dead, Resurrection, True Resurrection): the hit points it gives,
 * death saves cleared, and the penalty of Raise Dead and Resurrection as one effect that fades with long rests.
 * A penalty already held is replaced only by a bigger one. Throws for a spell that revives nothing.
 */
export function reviveSheet(sheet: Sheet, spell: string, id: string, rule?: ExhaustionRule): Sheet {
  const r = revival(spell);
  if (!r) throw new Error(`${spell} does not bring a creature back from the dead.`);
  const { hp } = hpOf(sheet);
  const revived: Sheet = { ...sheet, hp: { ...hp, current: r.hp === 'full' ? effectiveMaxHitPoints(hp.maximum, hpMaxBonus(sheet, collectModifiers({ sheet }), rule)) : Math.min(1, hp.maximum) }, deathSaves: { successes: 0, failures: 0 } };
  return revivedSheet(revived, spell, id, r.penalty);
}

/** The highest slot level Arcane Recovery gives back (SRD 5.1, Wizard); a slots hook (effects/rest.ts) sets its own. */
export const ARCANE_RECOVERY_MAX_LEVEL = 5;

/** The wizard levels of a sheet: from its class levels, else its class line; 0 for none. */
export const wizardLevel = (sheet: Pick<Sheet, 'classes' | 'class' | 'level'>): number => sheetClassLevel(sheet, 'wizard');

/** The slot levels Arcane Recovery (or Natural Recovery) restores in all: half the class level, rounded up. */
export const arcaneRecoveryBudget = (level: number): number => Math.ceil(Math.max(0, level) / 2);

/**
 * The features that give spent slots back by an action, once until a long
 * rest: the sheet's `slots` hooks (effects/rest.ts), listed on the sheet.
 * SRD 5.1: Wizard, Arcane Recovery; Druid, Circle of the Land, Natural
 * Recovery (slot levels adding up to half the class level rounded up, none
 * above 5th); Warlock, Eldritch Master (every Pact Magic slot). The first
 * listed wins, one not used up before one that is.
 */
function recoveryFeature(sheet: Sheet): { name: string; budget: number; maxLevel: number; only?: 'pact'; at: number } | null {
  const features = collectSheetFeatures(sheet);
  const found = restHooks(sheet, 'slots').flatMap(({ name, hook }) => {
    const at = features.findIndex((f) => baseFeatureName(f.name) === baseFeatureName(name));
    if (at < 0) return [];
    const budget = hook.budget === 'all' ? Infinity : formulaValue(hook.budget, sheet);
    return budget >= 1 ? [{ name, budget, maxLevel: hook.maxLevel, ...(hook.only && { only: hook.only }), at, used: !!features[at].uses && features[at].uses!.used >= features[at].uses!.max }] : [];
  });
  return found.find((f) => !f.used) ?? found[0] ?? null;
}

/**
 * Arcane Recovery (or Natural Recovery, Eldritch Master) on a sheet: its
 * name, what it can give back, and whether it is used up until the long
 * rest. Null for a sheet that lists none with its class. A feature that gives
 * back all (Eldritch Master) has the spent slots' levels as its budget.
 */
export function arcaneRecovery(sheet: Sheet): { name: string; budget: number; used: boolean; spent: Array<{ pool: SlotPool; level: number; expended: number }> } | null {
  const feature = recoveryFeature(sheet);
  if (!feature) return null;
  const uses = collectSheetFeatures(sheet)[feature.at].uses;
  const pact = sheet.spellcasting?.pactSlots;
  // Pact slots are spell slots too (the SRD's recovery text excludes none), spent apart and listed after the levels.
  const spent = [
    ...(feature.only === 'pact' ? [] : Object.entries(sheet.spellcasting?.slots ?? {})
      .map(([key, slot]) => ({ pool: Number(key) as SlotPool, level: Number(key), expended: slot?.expended ?? 0 }))
      .sort((a, b) => a.level - b.level)),
    ...(pact ? [{ pool: 'pact' as const, level: pact.level, expended: pact.expended }] : []),
  ].filter((s) => s.level <= feature.maxLevel && s.expended > 0);
  const budget = Number.isFinite(feature.budget) ? feature.budget : spent.reduce((sum, s) => sum + s.level * s.expended, 0);
  return { name: feature.name, budget, used: !!uses && uses.used >= uses.max, spent };
}

/**
 * The sheet with one slot back for each pool listed ([1, 1, 2]: two 1st, one
 * 2nd; 'pact' a pact slot, counted at its level) and the feature's use marked, in one move. Throws when the levels are
 * none, add up to more than half the class level rounded up, include a
 * level above 5th or more slots than are spent, or the feature is used up.
 * A feature that keeps no uses gets one use a long rest.
 */
export function recoverSlots(sheet: Sheet, pools: readonly SlotPool[]): Sheet {
  const state = arcaneRecovery(sheet);
  if (!state) throw new Error('This sheet has no Arcane Recovery or Natural Recovery.');
  if (state.used) throw new Error(`${state.name} is used until the next long rest.`);
  if (pools.length === 0) throw new Error('Choose at least one slot to recover.');
  const levels = pools.map((p) => (p === 'pact' ? sheet.spellcasting?.pactSlots?.level ?? 0 : p));
  const { maxLevel, at } = recoveryFeature(sheet)!;
  if (levels.some((l) => !Number.isInteger(l) || l < 1 || l > maxLevel)) throw new Error(`${state.name} gives back slots of ${maxLevel === 5 ? '5th level or lower' : `level ${maxLevel} or lower`}.`);
  if (levels.reduce((sum, l) => sum + l, 0) > state.budget) throw new Error(`${state.name} gives back at most ${state.budget} slot levels in all.`);
  for (const { pool, level, expended } of state.spent) {
    if (pools.filter((p) => p === pool).length > expended) throw new Error(`Only ${expended} ${pool === 'pact' ? 'pact' : `level ${level}`} ${expended === 1 ? 'slot is' : 'slots are'} spent.`);
  }
  if (pools.some((p) => !state.spent.some((s) => s.pool === p))) throw new Error('Choose slots that are spent.');
  const features = collectSheetFeatures(sheet);
  const uses = features[at].uses ?? { max: 1, used: 0, recharge: 'long' as const };
  const pact = pools.filter((p) => p === 'pact').length;
  const standard = restoreSlots(sheet, pools.filter((p): p is number => p !== 'pact'));
  const out = pact ? withPool(standard, 'pact', slotOf(standard, 'pact')!.expended - pact) : { ...standard };
  out.featuresAndTraits = features.map((f, i) => (i === at ? { ...f, uses: { ...uses, used: uses.used + 1 } } : f));
  delete (out as unknown as Record<string, unknown>).features;
  return out;
}

// ── Armor Class and speed that follow the sheet (Mistwarden, 2026-12-12) ──

const DERIVED_STATS = [
  { number: 'armorClass', mode: 'acMode', read: fifthEditionArmorClass, min: 1 },
  { number: 'speed', mode: 'speedMode', read: fifthEditionSpeed, min: 0 },
] as const;

/**
 * The sheet after a change, with each number that follows the sheet (its mode
 * says `computed`) worked out again: Armor Class and speed written in step
 * with armor worn or taken off, so exports and the roster read what the sheet
 * shows. A number typed by hand, and any number on a sheet saved before the
 * modes existed, stays as it is. Only ever applied to a change being saved,
 * never on opening a sheet.
 */
export function settleDerivedStats(after: Sheet): Sheet {
  let out = after;
  for (const { number, mode, read, min } of DERIVED_STATS) {
    if (after[mode] !== 'computed') continue;
    const now = read(after);
    if (!now.computed) continue;
    const total = Math.max(min, now.computed.total);
    if (after[number] !== total) out = { ...out, [number]: total };
  }
  return out;
}

/** The sheet with Armor Class or speed following the sheet again: the typed number is dropped for the one worked out. Throws where nothing can be worked out, or armor in use has no armor data. */
export function followSheet(sheet: Sheet, stat: 'armorClass' | 'speed'): Sheet {
  const { number, mode, read, min } = DERIVED_STATS.find((d) => d.number === stat)!;
  const { computed, incomplete } = read(sheet) as EffectiveStat;
  if (!computed) throw new Error('This sheet keeps no base speed to work it out from.');
  if (incomplete) throw new Error('Armor in use has no armor data. Set it in the editor first.');
  return { ...sheet, [mode]: 'computed', [number]: Math.max(min, computed.total) };
}
