// Added for Mistwarden on 2026-12-11.
/**
 * Moves on a 5E sheet during play: spell slots, concentration, an item's
 * charges, using one up, equipping and attuning. Pure functions over the
 * sheet, as featureUses.ts's are; the sheet saves what they return through
 * the normal character update. A move the sheet cannot make (no slot left,
 * a fourth attunement) throws, with a message the player can be shown.
 */

import type {
  FifthEditionActiveEffect,
  FifthEditionCharacterData,
  FifthEditionConcentration,
  FifthEditionInventoryItem,
  FifthEditionSpellSlot,
} from '@/types/game-systems/fifthEdition';
import { deathSavesAfterHitPoints, deathSavesMode, stabilize, type DeathSaveChange } from '@/utils/rules/hitPoints';
import { collectSheetFeatures, readFeatureUses } from '@/utils/featureEntries';
import { FIFTH_EDITION_ACTIVE_EFFECTS_MAX } from '@/constants/sheetLimits';
import { applyHitPointChange, effectiveMaxHitPoints } from '@/utils/rules/hitPoints';
import { damageThroughBuffers } from '@/utils/rules/effects/buffers';
import { collectModifiers, defendedDamage, hpMaxBonus, type DamageType, type DefenseResult, type Effect, type HitTraits } from '@/utils/rules/effects';
import { XP_BY_LEVEL } from '@/utils/characterBuilder';
import { withFeatureTempHp } from '@/utils/rules/effects/featureTempHp';
import { isRaging } from '@/utils/rules/effects/turn';

import { equipConflicts, fifthEditionArmorClass, fifthEditionSpeed, takeOffRows, type EffectiveStat } from '@/utils/rules/fifthEdition';
import { baseFeatureName, formulaValue, hitDieHealing, restHooks, revival, revivalPenaltyModifiers, revivalPenaltyNote, revivalPenaltyOf, REVIVAL_PENALTY_NAME } from '@/utils/rules/effects';

export { spellCostKind, type SpellCostKind, equipConflicts, equipSlotsMode, equipSlotUse, equipSlotWarnings, rowWeapon, unproficientArmor } from '@/utils/rules/fifthEdition';

/** Items attuned at once (SRD 5.1, "Attunement"); the inventory shows the same three. */
export const ATTUNEMENT_MAX = 3;

type Sheet = FifthEditionCharacterData;
type SlotLevel = keyof NonNullable<NonNullable<Sheet['spellcasting']>['slots']>;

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
  if (uses.max - uses.used < n) throw new Error(`${row.name} has ${uses.max - uses.used} charge(s) left.`);
  return withItem(sheet, index, { ...row, charges: { ...row.charges, used: uses.used + n } });
}

/** The sheet with one of the item used up: the quantity one less, the row gone at none. */
export function consumeItem(sheet: Sheet, index: number): Sheet {
  const row = item(sheet, index);
  const left = (row.quantity ?? 1) - 1;
  if (left > 0) return withItem(sheet, index, { ...row, quantity: left });
  return { ...sheet, inventory: sheet.inventory!.filter((_, i) => i !== index) };
}

/** The sheet with the item equipped, or taken off. */
export function toggleEquip(sheet: Sheet, index: number): Sheet {
  const row = item(sheet, index);
  return withItem(sheet, index, { ...row, equipped: !row.equipped });
}

/** The sheet with the item attuned, or no longer. Past ATTUNEMENT_MAX is the table's call: the sheet warns, nothing refuses. */
export function toggleAttune(sheet: Sheet, index: number): Sheet {
  const row = item(sheet, index);
  return withItem(sheet, index, { ...row, attuned: !row.attuned });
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
 * and `applied`, the table's on the creature. The stored maximum stays.
 */
export function changeHitPoints(sheet: Sheet, kind: 'damage' | 'heal' | 'temp', amount: number, buffers = false, applied?: readonly Effect[]): Sheet {
  if (!Number.isInteger(amount) || amount < 1) throw new Error('Enter a whole number of hit points, 1 or more.');
  const { hp, current, temp } = hpOf(sheet);
  if (kind === 'temp') return { ...sheet, hp: { ...hp, current, temporary: Math.max(temp, amount) } };
  const warded = kind === 'damage' && buffers ? damageThroughBuffers(sheet, amount) : null;
  const delta = warded ? -warded.damage : kind === 'damage' ? -amount : amount;
  const next = applyHitPointChange({ current, max: effectiveMaxHitPoints(hp.maximum, hpMaxBonus(sheet, collectModifiers({ sheet, applied }))), temp }, delta);
  return { ...(warded?.data ?? sheet), hp: { ...hp, current: next.current, temporary: next.temp } };
}

/**
 * What a hit is of: its damage type, and whether it is magical (a Stoneskin
 * does not hold against it). `applied` are the table's effects in force on
 * the creature (the sheet only knows its own). Without a type the damage is
 * as it is: nothing says what the creature resists.
 */
export interface DamageAgainst extends HitTraits { type: DamageType | null | undefined; applied?: readonly Effect[] }

/** `amount` of damage after the sheet's defenses against the hit (rules/effects/res.ts); the amount itself where the hit names no type. */
export function damageAfterSheetDefenses(sheet: Sheet, amount: number, against: DamageAgainst | undefined): DefenseResult {
  return defendedDamage(sheet, against?.applied, amount, against?.type, against);
}

/** The sheet with a new hit point maximum (1 or more); the current hit points never stay above it. */
export function setMaxHitPoints(sheet: Sheet, maximum: number): Sheet {
  if (!Number.isInteger(maximum) || maximum < 1) throw new Error('The maximum is a whole number, 1 or more.');
  const { hp, current } = hpOf(sheet);
  return { ...sheet, hp: { ...hp, maximum, current: Math.min(current, maximum) } };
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
  const changed = changeHitPoints(sheet, kind, dealt, buffers, against?.applied);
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

/** The log line of a cast: "casts Fireball (3rd level)", "casts Detect Magic (ritual)", "casts Light"; with the roll it made: "casts Fireball (4th level) · 9d6 = 31". */
export function castText(name: string, how: { level: number } | 'ritual' | null, roll?: string | null): string {
  return `casts ${name}${how === 'ritual' ? ' (ritual)' : how ? ` (${levelName(how.level)})` : ''}${roll ? ` · ${roll}` : ''}`;
}

/** The sheet after a cast at `level`: a pact slot of that level spent where one is left, else a slot of that level, or none when the mode leaves it (or the player declined). */
export function sheetAfterCast(sheet: Sheet, level: number, spend: boolean): Sheet {
  if (!spend) return sheet;
  return spendSlot(sheet, pactAt(sheet, level) && remainingSlots(sheet, 'pact') > 0 ? 'pact' : level);
}

/** What a cast does to the slot in each automation mode: spends it, asks first, or leaves it. */
export const spendsOnCast = (mode: SlotAutomation): 'spend' | 'ask' | 'leave' => (mode === 'auto' ? 'spend' : mode === 'suggest' ? 'ask' : 'leave');

/** The item row at `index`, checked to be the one the player tapped; the inventory may have changed since. */
function itemNamed(sheet: Sheet, index: number, name: string): FifthEditionInventoryItem {
  const row = item(sheet, index);
  if (row.name !== name) throw new Error('The inventory changed meanwhile. Open the sheet again.');
  return row;
}

/**
 * An item's two independent states: Equip, and, for an item that needs it,
 * Attune. One tap changes one of them and never the other (attuning does not
 * equip, taking it off does not end the attunement). Throws on a fourth attunement.
 */
export function toggleItemStatus(sheet: Sheet, index: number, name: string, kind: 'equip' | 'attune'): Sheet {
  const row = itemNamed(sheet, index, name);
  if (kind === 'equip') return toggleEquip(sheet, index);
  if (!row.requiresAttunement && !row.attuned) throw new Error(`${row.name} needs no attunement.`);
  return toggleAttune(sheet, index);
}

/**
 * The item equipped, and the rows the Equipment slots rule says no longer fit
 * taken off (rules/fifthEdition.ts equipConflicts): the Auto rule's tap, and
 * Suggest's Take off. Taking an item off is toggleEquip's.
 */
export function equipTakingOff(sheet: Sheet, index: number, name: string): Sheet {
  const row = itemNamed(sheet, index, name);
  const conflict = row.equipped ? null : equipConflicts(sheet.inventory ?? [], index);
  const equipped = toggleEquip(sheet, index);
  return conflict ? { ...equipped, inventory: takeOffRows(equipped.inventory ?? [], conflict.takeOff) } : equipped;
}

type EquipConflict = NonNullable<ReturnType<typeof equipConflicts>>;
const names = (conflict: EquipConflict) => {
  const all = conflict.takeOff.map((t) => t.name);
  return all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}` : all[0];
};

/** What the Auto rule says it did: "Shield taken off: Greatsword needs both hands". */
export const takenOffLine = (conflict: EquipConflict) => `${names(conflict)} taken off: ${conflict.reason}`;

/** What Suggest asks: "Greatsword needs both hands. Take off the Shield?" */
export const takeOffQuestion = (conflict: EquipConflict) => `${conflict.reason[0].toUpperCase()}${conflict.reason.slice(1)}. Take off the ${names(conflict)}?`;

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

/** One of the item used up (a potion drunk), the row checked as `toggleItemStatus` checks it. */
export function consumeNamedItem(sheet: Sheet, index: number, name: string): Sheet {
  itemNamed(sheet, index, name);
  return consumeItem(sheet, index);
}

/** An item's quantity set from its row's quantity select (Mistwarden, p12): a whole number, at least one; the row checked as `toggleItemStatus` checks it. */
export function setItemQuantity(sheet: Sheet, index: number, name: string, quantity: number): Sheet {
  const row = itemNamed(sheet, index, name);
  if (!Number.isInteger(quantity) || quantity < 1) throw new Error('Enter a whole number of at least one.');
  return row.quantity === quantity ? sheet : withItem(sheet, index, { ...row, quantity });
}

/** The hands a weapon is held in, from its row's Two-handed switch (rules/fifthEdition.ts equipSlotUse); the row checked as `toggleItemStatus` checks it. */
export function setItemHands(sheet: Sheet, index: number, name: string, hands: 1 | 2): Sheet {
  const row = itemNamed(sheet, index, name);
  return row.hands === hands ? sheet : withItem(sheet, index, { ...row, hands });
}

/** A coin count changed by `delta`, never below none. */
export function changeCoins(sheet: Sheet, coin: keyof NonNullable<Sheet['currency']>, delta: number): Sheet {
  if (!Number.isInteger(delta)) throw new Error('Enter a whole number of coins.');
  const currency = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0, ...sheet.currency };
  return { ...sheet, currency: { ...currency, [coin]: Math.max(0, currency[coin] + delta) } };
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

/**
 * One hit die of the pool at `index` spent and its roll's `total` healed, off the table (the play
 * page with no table to roll at; at one the server rolls and heals, character.hitdice.spend):
 * at least 0, raised by the sheet's `hitDie` rest hooks (hitDieHealing), never past the maximum.
 * Throws as spendHitDie does.
 */
export function spendHitDieAndHeal(sheet: Sheet, index: number, total: number): Sheet {
  const spent = spendHitDie(sheet, index);
  const hp = spent.hp;
  if (!hp || typeof hp.maximum !== 'number') return spent;
  const current = typeof hp.current === 'number' ? hp.current : hp.maximum;
  // Off a table only the sheet's own effects count toward the maximum (Aid: +5).
  const max = effectiveMaxHitPoints(hp.maximum, hpMaxBonus(sheet, collectModifiers({ sheet })));
  return { ...spent, hp: { ...hp, current: Math.min(max, current + hitDieHealing(sheet, Math.max(0, total))) } };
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

/** The item's charges set to `used` spent (0 to its maximum), by hand; the row checked as `toggleItemStatus` checks it. Throws for an item without charges. */
export function setItemCharges(sheet: Sheet, index: number, name: string, used: number): Sheet {
  const row = itemNamed(sheet, index, name);
  const uses = readFeatureUses(row.charges);
  if (!uses || !row.charges) throw new Error(`${row.name} has no charges.`);
  if (!Number.isInteger(used)) throw new Error('Charges spent is a whole number.');
  return withItem(sheet, index, { ...row, charges: { ...row.charges, used: Math.min(uses.max, Math.max(0, used)) } });
}

/** The charges spent of the item at `index`; 0 where it keeps none (or the row is gone). */
export function itemChargesUsed(sheet: Sheet, index: number): number {
  return readFeatureUses(sheet.inventory?.[index]?.charges)?.used ?? 0;
}

/** `n` charges (default one) of the item at `index` spent, the row checked as `toggleItemStatus` checks it. */
export function spendNamedItemCharge(sheet: Sheet, index: number, name: string, n = 1): Sheet {
  itemNamed(sheet, index, name);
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

/** What a cast does to concentration in each mode: `auto` ends the old and starts the new, `suggest` asks before ending one held, `manual` leaves it. */
export function concentrationOnCast(mode: SlotAutomation, held: FifthEditionConcentration | null | undefined, spell: string): 'start' | 'ask' | 'leave' {
  if (mode === 'manual') return 'leave';
  if (mode === 'auto' || !held || held.spell === spell) return 'start';
  return 'ask';
}

/** What ends an effect the player adds by hand. */
export type HandEffectUntil = 'short' | 'long' | 'manual';

const UNTIL_WORDS: Record<NonNullable<FifthEditionActiveEffect['until']>, string> = {
  short: 'until a short rest', long: 'until a long rest', dawn: 'until dawn', concentration: 'while concentrating', manual: 'until ended',
};
/** "until a long rest"; "until ended" for an effect that names none. */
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
 * higher of those and what it holds.
 */
export function addEffect(sheet: Sheet, effect: FifthEditionActiveEffect, rollDie: (sides: number) => number = (sides) => 1 + Math.floor(Math.random() * sides)): Sheet {
  if (!effect.name.trim()) throw new Error('Give the effect a name.');
  const held = sheet.activeEffects ?? [];
  if (held.length >= FIFTH_EDITION_ACTIVE_EFFECTS_MAX) throw new Error(`A sheet keeps at most ${FIFTH_EDITION_ACTIVE_EFFECTS_MAX} effects.`);
  const name = effect.name.trim();
  const known = effect.acBase === undefined && effect.acBonus === undefined ? KNOWN_EFFECTS[name.toLowerCase()] : undefined;
  // The revival spells' penalty by name (Raise Dead, Resurrection): it fades with long rests, so it never ends by `until`.
  const penalty = revival(name)?.penalty;
  const revived = penalty && !effect.modifiers ? { until: 'manual' as const, note: revivalPenaltyNote(penalty), modifiers: revivalPenaltyModifiers(penalty), fades: true as const } : null;
  const added: Sheet = { ...sheet, activeEffects: [...held, { ...known, ...effect, ...revived, name }] };
  return !isRaging(sheet) && isRaging(added) ? withFeatureTempHp(added, 'rageStart', rollDie).sheet : added;
}

/** The sheet without the effect; one already gone (ended elsewhere meanwhile) is no error. */
export function endEffect(sheet: Sheet, id: string): Sheet {
  return { ...sheet, activeEffects: (sheet.activeEffects ?? []).filter((e) => e.id !== id) };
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
export function reviveSheet(sheet: Sheet, spell: string, id: string): Sheet {
  const r = revival(spell);
  if (!r) throw new Error(`${spell} does not bring a creature back from the dead.`);
  const { hp } = hpOf(sheet);
  const revived: Sheet = { ...sheet, hp: { ...hp, current: r.hp === 'full' ? hp.maximum : Math.min(1, hp.maximum) }, deathSaves: { successes: 0, failures: 0 } };
  if (!r.penalty) return revived;
  const held = (revived.activeEffects ?? []).find((e) => e.fades);
  if (held && revivalPenaltyOf(held.modifiers) >= r.penalty) return revived;
  const rest = (revived.activeEffects ?? []).filter((e) => e !== held);
  return { ...revived, activeEffects: [...rest, { id, name: REVIVAL_PENALTY_NAME, source: spell, until: 'manual', note: revivalPenaltyNote(r.penalty), modifiers: revivalPenaltyModifiers(r.penalty), fades: true }] };
}

/** The highest slot level Arcane Recovery gives back (SRD 5.1, Wizard); a slots hook (effects/rest.ts) sets its own. */
export const ARCANE_RECOVERY_MAX_LEVEL = 5;

/** The levels a sheet has in a class: from its class levels, else its one class line; 0 for none. */
function classLevelOf(sheet: Pick<Sheet, 'classes' | 'class' | 'level'>, className: string): number {
  const classes = (sheet.classes ?? []).filter((c) => c?.name);
  if (classes.length) return classes.filter((c) => c.name.trim().toLowerCase() === className).reduce((sum, c) => sum + c.level, 0);
  return new RegExp(`^\\s*${className}\\b`, 'i').test(sheet.class ?? '') ? sheet.level ?? 0 : 0;
}

/** The wizard levels of a sheet: from its class levels, else its one class line; 0 for none. */
export const wizardLevel = (sheet: Pick<Sheet, 'classes' | 'class' | 'level'>): number => classLevelOf(sheet, 'wizard');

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
    if (pools.filter((p) => p === pool).length > expended) throw new Error(`Only ${expended} ${pool === 'pact' ? 'pact' : `level ${level}`} slot(s) are spent.`);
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
