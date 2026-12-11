// Added for Mistwarden on 2026-12-11.
/**
 * Moves on a 5E sheet during play: spell slots, concentration, an item's
 * charges, using one up, equipping and attuning. Pure functions over the
 * sheet, as featureUses.ts's are; the sheet saves what they return through
 * the normal character update. A move the sheet cannot make (no slot left,
 * a fourth attunement) throws, with a message the player can be shown.
 */

import type {
  FifthEditionCharacterData,
  FifthEditionConcentration,
  FifthEditionInventoryItem,
  FifthEditionSpellSlot,
} from '@/types/game-systems/fifthEdition';
import { readFeatureUses } from '@/utils/featureEntries';
import { applyHitPointChange } from '@/utils/rules/hitPoints';
import { XP_BY_LEVEL } from '@/utils/characterBuilder';

export { spellCostKind, type SpellCostKind } from '@/utils/rules/fifthEdition';

/** Items attuned at once (SRD 5.1, "Attunement"); the inventory shows the same three. */
export const ATTUNEMENT_MAX = 3;

type Sheet = FifthEditionCharacterData;
type SlotLevel = keyof NonNullable<NonNullable<Sheet['spellcasting']>['slots']>;

const slotOf = (sheet: Pick<Sheet, 'spellcasting'>, level: number): FifthEditionSpellSlot | undefined =>
  sheet.spellcasting?.slots?.[String(level) as SlotLevel];

/** Slots of a level not yet spent; 0 for a level the sheet has none of. */
export function remainingSlots(sheet: Pick<Sheet, 'spellcasting'>, level: number): number {
  const slot = slotOf(sheet, level);
  return slot ? Math.max(0, slot.total - slot.expended) : 0;
}

function withSlots(sheet: Sheet, changed: Record<string, FifthEditionSpellSlot>): Sheet {
  const spellcasting = sheet.spellcasting!;
  return { ...sheet, spellcasting: { ...spellcasting, slots: { ...spellcasting.slots!, ...changed } } };
}

/** The sheet with one slot of the level spent. Throws when none is left. */
export function spendSlot(sheet: Sheet, level: number): Sheet {
  if (remainingSlots(sheet, level) < 1) throw new Error(`No level ${level} spell slot left.`);
  const slot = slotOf(sheet, level)!;
  return withSlots(sheet, { [level]: { ...slot, expended: slot.expended + 1 } });
}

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
export function useItemCharge(sheet: Sheet, index: number, n = 1): Sheet {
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

/** The sheet with the item attuned, or no longer. Throws on attuning a fourth. */
export function toggleAttune(sheet: Sheet, index: number): Sheet {
  const row = item(sheet, index);
  if (!row.attuned && (sheet.inventory ?? []).filter((r) => r.attuned).length >= ATTUNEMENT_MAX) {
    throw new Error(`A character can be attuned to at most ${ATTUNEMENT_MAX} items.`);
  }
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
 */
export function changeHitPoints(sheet: Sheet, kind: 'damage' | 'heal' | 'temp', amount: number): Sheet {
  if (!Number.isInteger(amount) || amount < 1) throw new Error('Enter a whole number of hit points, 1 or more.');
  const { hp, current, temp } = hpOf(sheet);
  if (kind === 'temp') return { ...sheet, hp: { ...hp, current, temporary: Math.max(temp, amount) } };
  const next = applyHitPointChange({ current, max: hp.maximum, temp }, kind === 'damage' ? -amount : amount);
  return { ...sheet, hp: { ...hp, current: next.current, temporary: next.temp } };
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

/** One slot of the level marked used (when `use`) or free again. A level the sheet lacks, or already at its limit, stays. */
export function markSlot(sheet: Sheet, level: number, use: boolean): Sheet {
  if (use) return spendSlot(sheet, level);
  const slot = slotOf(sheet, level);
  if (!slot) throw new Error(`This sheet has no level ${level} spell slots.`);
  return slot.expended > 0 ? withSlots(sheet, { [level]: { ...slot, expended: slot.expended - 1 } }) : sheet;
}

/** What a cast spends. `suggest` asks the player first; `manual` leaves the slot to them. */
export type SlotAutomation = 'auto' | 'suggest' | 'manual';

/** Campaign.automation.slotsOnCast; `auto` where the campaign never set it and for a sheet without a campaign. */
export const slotsOnCastMode = (automation: { slotsOnCast?: SlotAutomation } | null | undefined): SlotAutomation => automation?.slotsOnCast ?? 'auto';

/** The levels a spell can be cast at: its own and above, among the slot levels the sheet has. */
export function castLevels(sheet: Pick<Sheet, 'spellcasting'>, spellLevel: number): Array<{ level: number; left: number }> {
  const levels: Array<{ level: number; left: number }> = [];
  for (let level = Math.max(1, spellLevel); level <= 9; level++) {
    if ((slotOf(sheet, level)?.total ?? 0) > 0) levels.push({ level, left: remainingSlots(sheet, level) });
  }
  return levels.length ? levels : [{ level: Math.max(1, spellLevel), left: 0 }];
}

/** The log line of a cast: "casts Fireball (3rd level)", "casts Detect Magic (ritual)", "casts Light". */
export function castText(name: string, how: { level: number } | 'ritual' | null): string {
  return `casts ${name}${how === 'ritual' ? ' (ritual)' : how ? ` (${levelName(how.level)})` : ''}`;
}

/** The sheet after a cast at `level`: a slot of that level spent, or none when the mode leaves it (or the player declined). */
export function sheetAfterCast(sheet: Sheet, level: number, spend: boolean): Sheet {
  return spend ? spendSlot(sheet, level) : sheet;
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

/** One of the item used up (a potion drunk), the row checked as `toggleItemStatus` checks it. */
export function consumeNamedItem(sheet: Sheet, index: number, name: string): Sheet {
  itemNamed(sheet, index, name);
  return consumeItem(sheet, index);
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

/** One hit die of the pool at `index` spent; throws when there is none left, as the server's `character.hitdice.spend` refuses it. */
export function spendHitDie(sheet: Sheet, index: number): Sheet {
  const pool = sheet.hitDice?.[index];
  if (!pool) throw new Error('No hit dice pool at that position.');
  if (!(typeof pool.remaining === 'number' && pool.remaining > 0)) throw new Error('No hit dice remaining to spend.');
  return { ...sheet, hitDice: sheet.hitDice!.map((entry, at) => (at === index ? { ...entry, remaining: pool.remaining - 1 } : entry)) };
}
