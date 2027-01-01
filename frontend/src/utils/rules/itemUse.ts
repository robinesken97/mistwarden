// Added for Mistwarden on 2026-12-18 (C4).
/**
 * Using up what a 5E inventory holds (SRD 5.1): the ammunition a ranged
 * attack fires, the charges an item spends to cast a spell, and a Spell
 * Scroll read. Pure functions over inventory rows; the server spends with
 * them (services/itemUse.ts: item.ammo.spend, item.ammo.recover,
 * item.charges.cast, item.scroll.read, item.use).
 *
 * ---------------------------------------------------------------------------
 * DUPLICATED FILE — it exists in
 *   backend/src/utils/rules/itemUse.ts
 *   frontend/src/utils/rules/itemUse.ts
 * byte for byte. backend/src/utils/rules/__tests__/itemUse.test.ts compares
 * the two.
 * ---------------------------------------------------------------------------
 *
 * Rules (SRD 5.1):
 * - Weapon Properties, Ammunition: each attack with the weapon expends one
 *   piece; at the end of the battle half the expended ammunition is
 *   recovered by taking a minute to search the battlefield.
 * - Magic Items, Activating an Item, Spells: a spell cast from an item is
 *   cast at its lowest level and spends no slot, unless the item says
 *   otherwise; an item that uses the wielder's spellcasting ability uses
 *   theirs, +0 for a creature without one, the proficiency bonus applying.
 * - Each wand's and staff's own text: the spells, their charges, the save DC
 *   (the item's, or the wielder's).
 * - Spell Scroll: cast only from a scroll whose spell is on the reader's class
 *   list; one of a higher level than the reader can normally cast asks for an
 *   ability check with the spellcasting ability, DC 10 + the spell's level,
 *   and a failure takes the spell off the scroll; cast or failed, the scroll
 *   is gone. The spell's level gives its save DC and attack bonus.
 * - Adventuring Gear (rules/gearRules.ts): a healer's kit's use stabilizes a
 *   creature at 0 hit points without a check, ten uses a kit; antitoxin gives
 *   advantage on saving throws against poison for 1 hour; basic poison coats
 *   one slashing or piercing weapon or up to three pieces of ammunition for
 *   1 minute.
 * - Manuals and Tomes (six): 48 hours of study over at most 6 days raise a
 *   score and its maximum by 2, and the book loses its magic for a century.
 *   The study and the century are the table's; the book is used up.
 * - Attunement: a creature can't attune to more than one copy of an item.
 *
 * shortcut: which ammunition a weapon fires is read off the names (a bow arrows, a crossbow bolts, a sling bullets, a blowgun needles); the SRD names the pairs only in its item names. A weapon of another name takes any ammunition row, the first that has some.
 * shortcut: half the expended ammunition is rounded down; the SRD sections read state no rounding for it.
 */

import { srdWeaponByName } from './effects/attacks';
import { srdChargedItem } from './effects/chargedItems';
import { sheetTotalLevel } from './effects/formula';
import { readEffects, type Effect } from './effects/model';
import { SRD_FEATURES, itemMappingKey } from './effects/srdFeatures';
import { SRD_SPELL_NAMES } from './effects/srdSpellNames';
import { SRD_POTION_ROLLS } from './effects/chargedItems';
import { ANTITOXIN, CLIMBERS_KIT_FT, GEAR_BONDS, GEAR_LIGHTS, gearKey, GEAR_VIALS, HEALERS_KIT_USES, isBasicPoison, lightSquares, type GearLight } from './gearRules';
import { abilityModifier, sheetAbilityScore, type FifthEditionAbilityName } from './fifthEdition';
import { withScoreBonus, type ScorePartsField } from './scoreParts';
import { withStoredTotals } from './storedTotals';
import { deathSaveStatus, makesDeathSave, sheetIsDead, stabilize, type DeathSaves } from './hitPoints';

/** What these rules read of an inventory row (validators/game-systems/fifthEdition.schema.ts inventoryItemSchema). */
export interface UseRow {
  name: string;
  quantity?: number;
  /** Shots fired since it was last reloaded (the house rule `firearms`). */
  shotsFired?: number;
  kind?: string;
  subtype?: string;
  properties?: readonly string[];
  bonus?: number;
  libraryBonus?: number;
  rarity?: string;
  consumable?: boolean;
  /** What using it rolls, and whether that is healing (a potion's "2d4+2"). */
  useRoll?: string;
  heals?: boolean;
  charges?: { max: number; used: number; recharge: string; rechargeRoll?: string };
  /** Ammunition fired from this row since its last recovery. */
  ammoSpent?: number;
  /** The spells the item casts, where its row names its own (an item not in SRD_ITEM_SPELLS). */
  itemSpells?: ItemSpellList;
  /** A Spell Scroll's spell, where its row names it. */
  scroll?: { spell: string; level?: number };
  /** What the item does, as its row holds it; an injury poison's is what it does on a weapon. */
  effects?: unknown;
}

export type UseOutcome<T extends object> = ({ ok: true } & T) | { ok: false; error: string };

const lower = (s: string) => s.trim().toLowerCase();
/** A row's count: an unset quantity is one. */
export const quantityOf = (row: Pick<UseRow, 'quantity'>): number => (typeof row.quantity === 'number' && Number.isFinite(row.quantity) ? Math.max(0, Math.floor(row.quantity)) : 1);

// ---------------------------------------------------------------------------
// Ammunition
// ---------------------------------------------------------------------------

/** The four kinds of ammunition of the SRD's Adventuring Gear. */
export type AmmoKind = 'arrow' | 'bolt' | 'bullet' | 'needle';
export const AMMO_KIND_NAMES: Readonly<Record<AmmoKind, string>> = { arrow: 'arrows', bolt: 'crossbow bolts', bullet: 'sling bullets', needle: 'blowgun needles' };

/** Whether a weapon row has the ammunition property ("Ammunition (range 80/320)"). */
export const usesAmmunition = (row: Pick<UseRow, 'properties'>): boolean => (row.properties ?? []).some((p) => /^\s*ammunition\b/i.test(p));

/** The ammunition a weapon fires, by its name ("+1 Longbow", "Light Crossbow"); null where the name names no SRD ranged weapon. */
export function weaponAmmoKind(row: Pick<UseRow, 'name'>): AmmoKind | null {
  const name = lower(row.name);
  if (/crossbow/.test(name)) return 'bolt';
  if (/\b(short|long)?bow\b/.test(name)) return 'arrow';
  if (/\bsling\b/.test(name)) return 'bullet';
  if (/\bblowgun\b/.test(name)) return 'needle';
  return null;
}

/**
 * The kind of ammunition a row holds, or null for a row that is none: "Arrows", "+1 Crossbow bolts", "Arrow of Slaying"
 * by its name (not "Arrow-Catching Shield"); a row whose subtype says ammunition by a kind's word anywhere in its name.
 */
export function ammoKindOf(row: Pick<UseRow, 'name' | 'subtype'>): AmmoKind | null {
  const name = lower(row.name).replace(/^\+\d+\s+/, '');
  const lead = /^(arrows?|(crossbow )?bolts?|(sling )?bullets?|(blowgun )?needles?)(?![\w-])/.exec(name);
  const word = lead ? lead[1] : /\bammunition\b/i.test(row.subtype ?? '') ? name : null;
  if (!word) return null;
  if (/\barrows?\b/.test(word)) return 'arrow';
  if (/\bbolts?\b/.test(word)) return 'bolt';
  if (/\bbullets?\b/.test(word)) return 'bullet';
  if (/\bneedles?\b/.test(word)) return 'needle';
  return null;
}

/** A magic row (a bonus or a rarity, or a name typed by hand that says so: "+1 Arrows", "Arrow of Slaying"), fired only when picked. */
export const isMagic = (row: UseRow) => !!row.bonus || !!row.libraryBonus || (!!row.rarity && row.rarity !== 'common') || /(^|\s|\()\+\d|\bof slaying\b/i.test(row.name ?? '');

/**
 * The weapon the sheet's attack `attack` is made with, where it fires ammunition; null for any other attack. Its row of the
 * inventory is the attack row's (`derivedFrom`), else the one of its name ("Hand Crossbow (Off-hand)"); an attack with
 * none is read by itself. `properties`: the attack's, as a request names them.
 */
export function ammoWeapon(sheet: unknown, attack: string, properties: readonly string[] = []): UseRow | null {
  const data = (sheet ?? {}) as { inventory?: unknown; attacks?: unknown };
  const inventory = (Array.isArray(data.inventory) ? data.inventory : []) as Array<UseRow | null>;
  const stored = ((Array.isArray(data.attacks) ? data.attacks : []) as Array<{ name?: unknown; properties?: unknown; derivedFrom?: { inventoryIndex?: unknown } } | null>)
    .find((a) => typeof a?.name === 'string' && lower(a.name) === lower(attack));
  const from = stored?.derivedFrom?.inventoryIndex;
  const row = (typeof from === 'number' ? inventory[from] : undefined)
    ?? inventory.find((r) => typeof r?.name === 'string' && (lower(r.name) === lower(attack) || lower(attack).startsWith(`${lower(r.name)} (`)));
  const name = row?.name ?? attack;
  const listed = [properties, stored?.properties, row?.properties, srdWeaponByName(name.replace(/ \([^)]*\)$/, ''))?.properties]
    .flatMap((list) => (Array.isArray(list) ? list.filter((p): p is string => typeof p === 'string') : []));
  const weapon = { name, properties: listed };
  return usesAmmunition(weapon) ? weapon : null;
}

/** What firing a weapon once takes, and from where. */
export interface AmmoSpend {
  /** The ammunition row spent from; null when none was left (nothing is spent). */
  index: number | null;
  /** The inventory after the shot: the row one fewer and one more expended; the inventory itself where nothing was spent. */
  inventory: UseRow[];
  /** Pieces left in the row. */
  left: number;
  warning?: string;
}

/**
 * One attack with `at` (a weapon's place in the inventory, or ammoWeapon's answer) fires one piece of ammunition (SRD 5.1, Ammunition). The row is `chosen`
 * where the caller names one, else the first plain row of the kind the weapon fires that has some, then the first magic
 * one. None left is no refusal: nothing is spent and the answer warns, as the table decides (the sheet's limits are soft).
 * A row at none stays in the list, so half its pieces can come back (recoverAmmunition).
 */
export function spendAmmunition(inventory: readonly UseRow[], at: number | UseRow, chosen?: number | null): UseOutcome<AmmoSpend> {
  const weapon = typeof at === 'number' ? inventory[at] : at;
  if (!weapon) return { ok: false, error: 'No item at that place in the inventory' };
  if (!usesAmmunition(weapon)) return { ok: false, error: `${weapon.name} does not fire ammunition` };
  const kind = weaponAmmoKind(weapon);
  const wanted = kind ? AMMO_KIND_NAMES[kind] : 'ammunition';
  let index: number | null = null;
  if (chosen !== undefined && chosen !== null) {
    const row = inventory[chosen];
    const rowKind = row ? ammoKindOf(row) : null;
    if (!row || !rowKind) return { ok: false, error: 'That item is no ammunition' };
    if (kind && rowKind !== kind) return { ok: false, error: `${weapon.name} fires ${wanted}, not ${AMMO_KIND_NAMES[rowKind]}` };
    if (quantityOf(row) === 0) return { ok: true, index: null, inventory: [...inventory], left: 0, warning: `No ${row.name} left` };
    index = chosen;
  } else {
    const fits = inventory.map((row, i) => ({ row, i })).filter(({ row }) => quantityOf(row) > 0 && (kind ? ammoKindOf(row) === kind : ammoKindOf(row) !== null));
    const pick = fits.find(({ row }) => !isMagic(row)) ?? fits[0];
    if (!pick) return { ok: true, index: null, inventory: [...inventory], left: 0, warning: `No ${wanted} left for ${weapon.name}` };
    index = pick.i;
  }
  const row = inventory[index]!;
  const left = quantityOf(row) - 1;
  const spent = (typeof row.ammoSpent === 'number' && row.ammoSpent > 0 ? Math.floor(row.ammoSpent) : 0) + 1;
  const next = inventory.map((r, i) => (i === index ? { ...r, quantity: left, ammoSpent: spent } : r));
  return { ok: true, index, inventory: next, left, ...(left === 0 && { warning: `That was the last of the ${row.name}` }) };
}

/** What a search after the battle brought back, row by row. */
export interface AmmoRecovered { index: number; name: string; count: number }

/**
 * A minute's search after the battle (SRD 5.1, Ammunition): each row gets back half the pieces fired from it since its
 * last recovery (rounded down), and its count of pieces fired starts over. The inventory itself where none was fired.
 */
export function recoverAmmunition(inventory: readonly UseRow[]): { inventory: UseRow[]; recovered: AmmoRecovered[] } {
  const recovered: AmmoRecovered[] = [];
  const next = inventory.map((row, index) => {
    if (typeof row.ammoSpent !== 'number' || row.ammoSpent <= 0) return row;
    const count = Math.floor(row.ammoSpent / 2);
    recovered.push({ index, name: row.name, count });
    const { ammoSpent: _spent, ...rest } = row;
    return { ...rest, quantity: quantityOf(row) + count };
  });
  return { inventory: recovered.length ? next : [...inventory], recovered };
}

// ---------------------------------------------------------------------------
// Items that cast spells
// ---------------------------------------------------------------------------

/** A spell an item casts: its level for `charges` charges; `perCharge`, one level higher for each charge more, up to `maxLevel` (9 where unset). */
export interface ItemSpell { name: string; level: number; charges: number; perCharge?: true; maxLevel?: number }

/**
 * The spells of an item, and whose numbers they use: `item`, the save DC (and attack bonus) the item's text gives, none
 * where it gives none; `wielder`, the spell save DC, spell attack bonus and spellcasting ability modifier of who casts.
 */
export interface ItemSpellList { spells: readonly ItemSpell[]; from: 'item' | 'wielder'; saveDc?: number; attackBonus?: number }

const spell = (name: string, level: number, charges: number, more?: { perCharge?: true; maxLevel?: number }): ItemSpell => ({ name, level, charges, ...more });

/**
 * SRD 5.1 wands and staffs that cast spells, by name in lower case: each spell at the level its charges cast it (the
 * spell's own level where the text names none). Their charges are in effects/chargedItems.ts. Left out, as their
 * effects are no spell cast: Wand of Fear, Wand of Paralysis, Wand of Wonder.
 */
export const SRD_ITEM_SPELLS: Readonly<Record<string, ItemSpellList>> = {
  'wand of magic missiles': { from: 'item', spells: [spell('Magic Missile', 1, 1, { perCharge: true })] },
  'wand of fireballs': { from: 'item', saveDc: 15, spells: [spell('Fireball', 3, 1, { perCharge: true })] },
  'wand of lightning bolts': { from: 'item', saveDc: 15, spells: [spell('Lightning Bolt', 3, 1, { perCharge: true })] },
  'wand of web': { from: 'item', saveDc: 15, spells: [spell('Web', 2, 1)] },
  'wand of magic detection': { from: 'item', spells: [spell('Detect Magic', 1, 1)] },
  'wand of polymorph': { from: 'item', saveDc: 15, spells: [spell('Polymorph', 4, 1)] },
  'wand of binding': { from: 'item', saveDc: 17, spells: [spell('Hold Monster', 5, 5), spell('Hold Person', 2, 2)] },
  'staff of healing': { from: 'wielder', spells: [spell('Cure Wounds', 1, 1, { perCharge: true, maxLevel: 4 }), spell('Lesser Restoration', 2, 2), spell('Mass Cure Wounds', 5, 5)] },
  'staff of fire': { from: 'wielder', spells: [spell('Burning Hands', 1, 1), spell('Fireball', 3, 3), spell('Wall of Fire', 4, 4)] },
  'staff of frost': { from: 'wielder', spells: [spell('Cone of Cold', 5, 5), spell('Fog Cloud', 1, 1), spell('Ice Storm', 4, 4), spell('Wall of Ice', 6, 4)] },
  'staff of charming': { from: 'wielder', spells: [spell('Charm Person', 1, 1), spell('Command', 1, 1), spell('Comprehend Languages', 1, 1)] },
  'staff of swarming insects': { from: 'wielder', spells: [spell('Giant Insect', 4, 4), spell('Insect Plague', 5, 5)] },
  'staff of the woodlands': {
    from: 'wielder',
    spells: [
      spell('Animal Friendship', 1, 1), spell('Awaken', 5, 5), spell('Barkskin', 2, 2), spell('Locate Animals or Plants', 2, 2),
      spell('Speak with Animals', 1, 1), spell('Speak with Plants', 3, 3), spell('Wall of Thorns', 6, 6), spell('Pass without Trace', 2, 0),
    ],
  },
  'staff of power': {
    from: 'wielder',
    spells: [
      spell('Cone of Cold', 5, 5), spell('Fireball', 5, 5), spell('Globe of Invulnerability', 6, 6), spell('Hold Monster', 5, 5), spell('Levitate', 2, 2),
      spell('Lightning Bolt', 5, 5), spell('Magic Missile', 1, 1), spell('Ray of Enfeeblement', 2, 1), spell('Wall of Force', 5, 5),
    ],
  },
  'staff of the magi': {
    from: 'wielder',
    spells: [
      spell('Conjure Elemental', 5, 7), spell('Dispel Magic', 3, 3), spell('Fireball', 7, 7), spell('Flaming Sphere', 2, 2), spell('Ice Storm', 4, 4),
      spell('Invisibility', 2, 2), spell('Knock', 2, 2), spell('Lightning Bolt', 7, 7), spell('Passwall', 5, 5), spell('Plane Shift', 7, 7),
      spell('Telekinesis', 5, 5), spell('Wall of Fire', 4, 4), spell('Web', 2, 2),
      spell('Arcane Lock', 2, 0), spell('Detect Magic', 1, 0), spell('Enlarge/Reduce', 2, 0), spell('Light', 0, 0), spell('Mage Hand', 0, 0),
      spell('Protection from Evil and Good', 1, 0),
    ],
  },
};

/** SRD 5.1 items whose text asks for a d20 when the last charge is spent (and what a 1 or a 20 does: the item's text). */
export const SRD_LAST_CHARGE_D20: ReadonlySet<string> = new Set([
  'wand of magic missiles', 'wand of fireballs', 'wand of lightning bolts', 'wand of web', 'wand of paralysis', 'wand of polymorph', 'wand of binding',
  'wand of fear', 'wand of wonder', 'wand of enemy detection', 'staff of healing', 'staff of fire', 'staff of frost', 'staff of charming',
  'staff of swarming insects', 'staff of the woodlands', 'staff of power', 'staff of the magi', 'staff of striking',
]);

/** The spells an item casts: its row's own list, else the SRD's by its name; undefined for an item that casts none. */
export const itemSpellsOf = (row: Pick<UseRow, 'name' | 'itemSpells'>): ItemSpellList | undefined => row.itemSpells ?? SRD_ITEM_SPELLS[lower(row.name)];

/** The wielder's numbers, as the sheet works them out (rules/fifthEdition.ts): a creature without a spellcasting ability has +0 and its proficiency bonus. */
export interface WielderNumbers { saveDc: number; attackBonus: number; abilityModifier: number }

/** A spell cast from an item: at what level, for how many charges, with whose numbers. */
export interface ItemCast {
  spell: string;
  level: number;
  charges: number;
  from: 'item' | 'wielder';
  saveDc?: number;
  attackBonus?: number;
  /** The wielder's spellcasting ability modifier, where the item uses it (a Staff of Healing's Cure Wounds). */
  abilityModifier?: number;
}

/**
 * Casting `spellName` from the item: `charges` where the caller names how many (only a spell that grows with charges takes
 * more than its cost), else its cost. Refused for a spell the item does not cast, too few charges for it, or a level past
 * the spell's limit. Charges are spent by spendItemCharges.
 */
export function itemSpellCast(row: Pick<UseRow, 'name' | 'itemSpells'>, spellName: string, wielder: WielderNumbers, charges?: number): UseOutcome<ItemCast> {
  const list = itemSpellsOf(row);
  if (!list) return { ok: false, error: `${row.name} casts no spells` };
  const found = list.spells.find((s) => lower(s.name) === lower(spellName));
  if (!found) return { ok: false, error: `${row.name} does not cast ${spellName}` };
  const n = charges ?? found.charges;
  if (!Number.isInteger(n) || n < 0) return { ok: false, error: 'Charges are a whole number' };
  let level = found.level;
  if (found.perCharge) {
    if (n < found.charges) return { ok: false, error: `${found.name} takes at least ${found.charges} charge${found.charges === 1 ? '' : 's'}` };
    level = found.level + (n - found.charges);
    const max = found.maxLevel ?? 9;
    if (level > max) return { ok: false, error: `${row.name} casts ${found.name} at level ${max} at most` };
  } else if (n !== found.charges) {
    return { ok: false, error: `${found.name} takes ${found.charges} charge${found.charges === 1 ? '' : 's'}` };
  }
  const numbers = list.from === 'wielder'
    ? { saveDc: wielder.saveDc, attackBonus: wielder.attackBonus, abilityModifier: wielder.abilityModifier }
    : { ...(list.saveDc !== undefined && { saveDc: list.saveDc }), ...(list.attackBonus !== undefined && { attackBonus: list.attackBonus }) };
  return { ok: true, spell: found.name, level, charges: n, from: list.from, ...numbers };
}

/** A row's charges as stored, else (none stored) the SRD's full charges for its name (effects/chargedItems.ts; a healer's kit's ten uses); undefined for an item without. */
export function chargesOf(row: Pick<UseRow, 'name' | 'charges'>): UseRow['charges'] | undefined {
  if (row.charges && Number.isInteger(row.charges.max) && Number.isInteger(row.charges.used)) return row.charges;
  if (usedGearOf(row) === 'healersKit') return { max: HEALERS_KIT_USES, used: 0, recharge: 'none' };
  const srd = srdChargedItem(row.name);
  return srd ? { ...srd.charges, used: 0 } : undefined;
}

/** The row after spending charges, what is left, and whether its text asks for a d20 now (its last charge spent). */
export interface ChargeSpend<R> { row: R; left: number; lastChargeD20: boolean }

/** Spends `n` charges of the row (none for `n` 0); refused for a row without charges or with fewer than `n` left, as the sheet's Spend refuses. */
export function spendItemCharges<R extends Pick<UseRow, 'name' | 'charges'>>(row: R, n: number): UseOutcome<ChargeSpend<R>> {
  if (!Number.isInteger(n) || n < 0) return { ok: false, error: 'Charges are a whole number' };
  const charges = chargesOf(row);
  if (!charges) return { ok: false, error: `${row.name} has no charges` };
  const left = Math.max(0, charges.max - charges.used);
  if (left < n) return { ok: false, error: `${row.name} has ${left} charge${left === 1 ? '' : 's'} left` };
  if (n === 0) return { ok: true, row, left, lastChargeD20: false };
  const after = left - n;
  return { ok: true, row: { ...row, charges: { ...charges, used: charges.used + n } }, left: after, lastChargeD20: after === 0 && SRD_LAST_CHARGE_D20.has(lower(row.name)) };
}

// ---------------------------------------------------------------------------
// Spell Scroll
// ---------------------------------------------------------------------------

/** The Spell Scroll table: save DC and attack bonus by the spell's level, cantrip first. */
export const SPELL_SCROLL_NUMBERS: ReadonlyArray<{ saveDc: number; attackBonus: number }> = [
  { saveDc: 13, attackBonus: 5 }, { saveDc: 13, attackBonus: 5 }, { saveDc: 13, attackBonus: 5 },
  { saveDc: 15, attackBonus: 7 }, { saveDc: 15, attackBonus: 7 },
  { saveDc: 17, attackBonus: 9 }, { saveDc: 17, attackBonus: 9 },
  { saveDc: 18, attackBonus: 10 }, { saveDc: 18, attackBonus: 10 },
  { saveDc: 19, attackBonus: 11 },
];

/** The straight apostrophe the Spell Library writes: a name typed on a tablet has the curly one. */
const straight = (name: string) => name.replace(/\u2019/g, "'");

/** A level as an item's text writes it: "Cantrip", "3rd level", "Level 3", "3"; null for none. */
export function levelWord(text: string | undefined): number | null {
  const t = lower(text ?? '');
  if (/\bcantrip\b/.test(t)) return 0;
  const m = /\b([1-9])(?:st|nd|rd|th)?[- ]level\b/.exec(t) ?? /\blevel\s*([1-9])\b/.exec(t) ?? /^([1-9])$/.exec(t);
  return m ? Number(m[1]) : null;
}

/**
 * A Spell Scroll's spell: the row's own (`scroll`), else read off its name, "Spell Scroll (Fireball)" or "Spell Scroll:
 * Fireball", with the level its subtype or the name's brackets give ("Level 3", "3rd Level"). Null for a row that is no
 * Spell Scroll; a null spell for a blank one ("Spell Scroll (1st Level)"), a null level where none is written.
 */
export function scrollSpellOf(row: Pick<UseRow, 'name' | 'subtype' | 'scroll' | 'charges'>): { spell: string | null; level: number | null } | null {
  if (row.scroll) return { spell: row.scroll.spell, level: row.scroll.level ?? null };
  // "Scroll of Fireball" is one too where the rest names a spell; a Scroll of Protection is another magic item.
  const of = /^\s*scroll of\s+(.+?)\s*(?:\(\s*(.+?)\s*\))?\s*$/i.exec(row.name);
  // An item with charges is used again and again (a homebrew "Scroll of Sending"): none either.
  if (of && !chargesOf(row) && SRD_SPELL_NAMES.has(lower(straight(of[1])))) return { spell: straight(of[1]), level: levelWord(row.subtype) ?? levelWord(of[2]) };
  const m = /^\s*spell scroll\b\s*(?:\(\s*(.+?)\s*\)|[:\u2013\u2014-]\s*(.+?))?\s*$/i.exec(row.name);
  if (!m) return null;
  const inner = m[1] ?? m[2] ?? '';
  const innerLevel = levelWord(inner);
  const spellName = innerLevel !== null && /^(cantrip|[1-9](st|nd|rd|th)?[- ]level|level\s*[1-9])$/i.test(inner) ? null : inner || null;
  return { spell: spellName && straight(spellName), level: levelWord(row.subtype) ?? innerLevel };
}

/** What reading a Spell Scroll comes to. */
export type ScrollReading =
  /** Not on the reader's class list: the scroll is unintelligible and stays. */
  | { outcome: 'unintelligible' }
  /** Above what the reader can cast: an ability check with the spellcasting ability against `dc` decides. */
  | { outcome: 'check'; dc: number }
  /** Cast, with the scroll's numbers; the scroll is gone. */
  | { outcome: 'cast'; saveDc: number; attackBonus: number }
  /** The check failed: the spell is gone from the scroll with no other effect, and the scroll with it. */
  | { outcome: 'failed'; dc: number };

/**
 * Reading a scroll of a level-`level` spell (0 a cantrip) by a reader whose highest spell slot is `highestSlot` (0 for
 * none). `check` is the ability check's total, once rolled. A scroll is used up on `cast` and `failed` alone.
 */
export function readScroll(input: { level: number; onClassList: boolean; highestSlot: number; check?: number }): ScrollReading {
  const level = Math.min(9, Math.max(0, Math.floor(input.level)));
  if (!input.onClassList) return { outcome: 'unintelligible' };
  const cast = { outcome: 'cast' as const, ...SPELL_SCROLL_NUMBERS[level]! };
  if (level === 0 || level <= input.highestSlot) return cast;
  const dc = 10 + level;
  if (input.check === undefined) return { outcome: 'check', dc };
  return input.check >= dc ? cast : { outcome: 'failed', dc };
}

/** Whether a scroll's reading uses it up. */
export const scrollUsedUp = (reading: ScrollReading): boolean => reading.outcome === 'cast' || reading.outcome === 'failed';

/** The inventory with one of the row at `index` used up: one fewer, the row gone at none (as the sheet's Use does). */
export function useUpOne(inventory: readonly UseRow[], index: number): UseRow[] {
  const row = inventory[index];
  if (!row) return [...inventory];
  const left = quantityOf(row) - 1;
  return left > 0 ? inventory.map((r, i) => (i === index ? { ...r, quantity: left } : r)) : inventory.filter((_, i) => i !== index);
}

/**
 * A sheet's attacks once the inventory row at `index` is gone. A stored attack names its row by its place
 * (`derivedFrom.inventoryIndex`): one of a later row moves down with it, and the gone row's own loses its link and keeps its
 * numbers, as a row typed by hand. Any other attack is the same object. For every step that takes a row out of an inventory.
 */
export function attacksWithoutRow<T>(attacks: readonly T[], index: number): T[] {
  return attacks.map((attack) => {
    const from = (attack as { derivedFrom?: { inventoryIndex?: unknown } } | null)?.derivedFrom;
    if (typeof from?.inventoryIndex !== 'number' || from.inventoryIndex < index) return attack;
    if (from.inventoryIndex > index) return { ...attack, derivedFrom: { ...from, inventoryIndex: from.inventoryIndex - 1 } };
    const { derivedFrom: _gone, ...typed } = attack as T & { derivedFrom?: unknown };
    return typed as T;
  });
}

/** Whether `spellClasses` (a library spell's lists, "Wizard") names one of the reader's classes; null where the spell names none, so it cannot be told. */
export function onClassList(spellClasses: readonly string[], readerClasses: readonly string[]): boolean | null {
  if (!spellClasses.length) return null;
  const mine = new Set(readerClasses.map(lower).filter(Boolean));
  return spellClasses.some((c) => mine.has(lower(c)));
}

// ---------------------------------------------------------------------------
// Adventuring gear used: the healer's kit, antitoxin and basic poison; what a flask leaves
// ---------------------------------------------------------------------------

/** The gear `item.use` knows. */
export type UsedGear = 'healersKit' | 'antitoxin' | 'poison' | 'huntingTrap' | 'climbersKit' | 'hoodedLantern' | GearRestraint;
/** The gear that binds a creature. */
export type GearRestraint = 'manacles' | 'rope' | 'chain';
export const isRestraint = (gear: UsedGear | null): gear is GearRestraint => gear === 'manacles' || gear === 'rope' || gear === 'chain';
const USED_GEAR: ReadonlyMap<string, UsedGear> = new Map([
  ["healer's kit", 'healersKit'], ['antitoxin', 'antitoxin'], ['hunting trap', 'huntingTrap'], ["climber's kit", 'climbersKit'],
  ['hooded lantern', 'hoodedLantern'], ['lantern, hooded', 'hoodedLantern'], ['manacles', 'manacles'], ['chain', 'chain'], ['rope', 'rope'], ['hempen rope', 'rope'], ['silk rope', 'rope'], ['rope, hempen', 'rope'], ['rope, silk', 'rope'],
]);

/**
 * What binding a creature puts on it: restrained until it gets free (services/escape.ts), by the item's DC (rope and chain
 * burst with Strength; manacles are slipped with Dexterity or broken with Strength, the better of the two).
 */
export function restraintEffect(gear: GearRestraint): Effect {
  const name = { manacles: 'Manacles', rope: 'Rope', chain: 'Chain' }[gear];
  return {
    name,
    source: { kind: 'item', name },
    modifiers: [{ kind: 'condition', condition: 'restrained' }],
    duration: { until: 'manual' },
    escape: gear === 'manacles' ? { dc: GEAR_BONDS.manacles.escape.dc, ofSave: true } : { dc: GEAR_BONDS[gear].burst.dc, ability: 'str', ofSave: true },
    tone: 'harmful',
  };
}

/** How a hooded lantern is left: burning, its hood down (dim light 5 feet), or out. */
export const LANTERN_MODES = ['lit', 'hooded', 'out'] as const;
export type LanternMode = (typeof LANTERN_MODES)[number];

/** The light the token of who holds a hooded lantern carries, in grid squares as the map keeps it. */
export function lanternLight(mode: LanternMode, feetPerSquare: number): { brightRadius: number; dimRadius: number; color: string; enabled: boolean } {
  const lantern = GEAR_LIGHTS.hoodedLantern;
  const { bright, dim } = lightSquares(mode === 'hooded' ? lantern.hoodDown : lantern, feetPerSquare > 0 ? feetPerSquare : 5);
  return { brightRadius: bright, dimRadius: Math.max(0.5, dim), color: '#ffcc66', enabled: mode !== 'out' };
}

/** What a hand-carried light that is used up is: itself, or the oil it burns. */
export type BurningGear = 'candle' | 'torch' | 'lamp';
/** By name, with the word the burning light goes by (rules/gearRules.ts carriedGearLight). */
export const BURNING_GEAR: Readonly<Record<BurningGear, string>> = { candle: 'Candle', torch: 'Torch', lamp: 'Lamp' };
/** Which of them a row is, by its name; null for any other, the lanterns too. */
export const burningGearOf = (row: Pick<UseRow, 'name'>): BurningGear | null => {
  const key = gearKey(row.name).replace(/^torches$/, 'torch').replace(/s$/, '');
  return Object.keys(BURNING_GEAR).includes(key) ? (key as BurningGear) : null;
};

/** The light the token of who holds it carries, in grid squares as the map keeps it. */
export function burningLight(gear: BurningGear, lit: boolean, feetPerSquare: number): { brightRadius: number; dimRadius: number; color: string; enabled: boolean } {
  const light: GearLight = GEAR_LIGHTS[gear];
  const { bright, dim } = lightSquares(light, feetPerSquare > 0 ? feetPerSquare : 5);
  return { brightRadius: bright, dimRadius: Math.max(0.5, dim), color: '#ffcc66', enabled: lit };
}

/** What the healing potion of this row rolls: its own roll, else the SRD's by its name; null for a row that is none. */
export function healingPotionOf(row: Pick<UseRow, 'name' | 'useRoll' | 'heals' | 'charges'>): string | null {
  const srd = SRD_POTION_ROLLS[lower(row.name)];
  if (srd) return row.useRoll?.trim() || srd;
  return row.heals && !row.charges && /\b(potion|elixir)\b/i.test(row.name) ? row.useRoll?.trim() || null : null;
}

/** What an anchored climber's kit puts on who wears it. */
export const CLIMBERS_KIT_EFFECT = {
  name: "Climber's Kit",
  source: { kind: 'item', name: "Climber's Kit" },
  modifiers: [],
  duration: { until: 'manual' },
  hooks: [{ at: 'turnStart', of: 'target', action: { prompt: `Anchored by a climber's kit: you fall no more than ${CLIMBERS_KIT_FT} feet, and climb no further than that from the anchor. End this to undo the anchor` } }],
  tone: 'beneficial',
} satisfies Effect;

/** Which of them a row is, by its name ("Healer's Kit", "Antitoxin (vial)"), a poison by what it does; null for any other. */
export const usedGearOf = (row: Pick<UseRow, 'name' | 'effects'>): UsedGear | null => USED_GEAR.get(gearKey(row.name)) ?? (poisonOf(row) ? 'poison' : null);

/** The ability each of the SRD's Manuals and Tomes raises. */
const ABILITY_BOOKS: ReadonlyMap<string, FifthEditionAbilityName> = new Map([
  ['manual of bodily health', 'constitution'], ['manual of gainful exercise', 'strength'], ['manual of quickness of action', 'dexterity'],
  ['tome of clear thought', 'intelligence'], ['tome of leadership and influence', 'charisma'], ['tome of understanding', 'wisdom'],
]);
export const BOOK_RAISE = 2;
/** The highest score a sheet holds (validators/game-systems/fifthEdition.schema.ts abilityScoreSchema). */
export const SCORE_MAX = 30;
const TOTAL_FIELDS = ['stats', 'savingThrows', 'skills', 'passivePerception', 'initiative', 'spellcasting'] as const;
/** The ability a Manual or Tome raises, by the row's name; null for any other item. */
export const abilityBookOf = (row: Pick<UseRow, 'name'>): FifthEditionAbilityName | null => ABILITY_BOOKS.get(gearKey(row.name)) ?? null;

/**
 * What a Manual or Tome read makes of a sheet: the stored score 2 higher, past its usual maximum of 20, and the totals stored
 * beside it (storedTotals.ts). `sheet` in the answer holds the fields that change. Constitution takes the hit
 * points of every level along, as a level-up does: the maximum by the stored score, on which what an item in use adds stands
 * (evaluate.ts hpMaxTerms), the current ones by the score as it counts, and none for the dead. Refused at the sheet's limit.
 * With `source`, the book's name, the raise is noted among the score's parts (scoreParts.ts).
 */
export function readAbilityBook(sheet: object, ability: FifthEditionAbilityName, source?: string): UseOutcome<{ score: number; sheet: object }> {
  const { stats, hp } = sheet as { stats?: Record<string, { score?: unknown } | undefined>; hp?: { current?: unknown; maximum?: unknown } };
  const before = stats?.[ability]?.score;
  if (typeof before !== 'number') return { ok: false, error: `The sheet has no ${ability} score` };
  if (before >= SCORE_MAX) return { ok: false, error: `The ${ability} score is ${before} already, the most a sheet holds` };
  const score = Math.min(SCORE_MAX, before + BOOK_RAISE);
  const raised = { ...stats, [ability]: { ...stats![ability], score, modifier: abilityModifier(score) } };
  const totals = withStoredTotals(sheet, { ...sheet, stats: raised }) as Record<string, unknown>;
  const changed = {
    ...Object.fromEntries(TOTAL_FIELDS.filter((field) => totals[field] !== undefined).map((field) => [field, totals[field]])),
    ...(source && { scoreParts: withScoreBonus((sheet as { scoreParts?: ScorePartsField }).scoreParts, ability, before, { kind: 'item', source, amount: score - before }) }),
  };
  if (ability !== 'constitution' || typeof hp?.current !== 'number' || typeof hp.maximum !== 'number') return { ok: true, score, sheet: changed };
  const level = sheetTotalLevel(sheet);
  const counts = (of: object, stored: number) => abilityModifier(sheetAbilityScore(of, ability, stored));
  const gained = (counts({ ...sheet, stats: raised }, score) - counts(sheet, before)) * level;
  const maximum = hp.maximum + (abilityModifier(score) - abilityModifier(before)) * level;
  return { ok: true, score, sheet: { ...changed, hp: { ...hp, maximum, current: hp.current + (sheetIsDead(sheet) ? 0 : gained) } } };
}

/** What is left to use in the row: a kit's uses, those of its unopened kits too, else its pieces. */
export const gearLeft = (row: UseRow): number => {
  const [pieces, charges] = [quantityOf(row), usedGearOf(row) === 'healersKit' ? chargesOf(row) : undefined];
  return charges && pieces > 0 ? Math.max(0, charges.max - charges.used) + (pieces - 1) * charges.max : pieces;
};

/** The row with its next kit opened where the open one is empty and another is there. */
const withKitOpen = (row: UseRow): UseRow => {
  const charges = chargesOf(row);
  return charges && charges.used >= charges.max && quantityOf(row) > 1 ? { ...row, quantity: quantityOf(row) - 1, charges: { ...charges, used: 0 } } : row;
};

/** useUpOne by a name the browser's lint does not take for a React hook. */
const takeOne = useUpOne;

/**
 * The inventory with one use of the gear at `index` taken: a use of a healer's kit (written as charges on a row that kept
 * none; the next kit of the row is opened as soon as one is empty, and the last stays, empty), or one piece (useUpOne). Refused where none is left.
 */
export function spendGear(inventory: readonly UseRow[], index: number): UseOutcome<{ inventory: UseRow[]; left: number }> {
  const row = inventory[index];
  if (!row) return { ok: false, error: 'No item at that place in the inventory' };
  if (quantityOf(row) === 0) return { ok: false, error: `No ${row.name} left` };
  if (usedGearOf(row) !== 'healersKit') return { ok: true, inventory: takeOne(inventory, index), left: quantityOf(row) - 1 };
  const spent = spendItemCharges(withKitOpen(row), 1);
  if (!spent.ok) return spent;
  const next = withKitOpen(spent.row);
  return { ok: true, inventory: inventory.map((r, i) => (i === index ? next : r)), left: gearLeft(next) };
}

/** What a healer's kit does for a sheet: the counters of a creature made stable, or why it does nothing. */
export type KitHelp = { helps: true; deathSaves: DeathSaves } | { helps: false; why: 'noDeathSaves' | 'dead' | 'stable' | 'hasHitPoints' };

/** SRD 5.1, Healer's Kit: a creature that has 0 hit points is stabilized, no Wisdom (Medicine) check needed. */
export function healersKitOn(stored: unknown): KitHelp {
  const sheet = stored as { hp?: { current?: unknown; maximum?: unknown; form?: unknown }; deathSaves?: DeathSaves; exhaustionLevel?: unknown } | null;
  if (typeof sheet?.hp?.maximum !== 'number') return { helps: false, why: 'noDeathSaves' };
  const change = makesDeathSave(sheet.hp, sheet.deathSaves, sheet.exhaustionLevel) ? stabilize(sheet.deathSaves) : null;
  if (change) return { helps: true, deathSaves: change.proposed };
  // At 0 hit points and not helped: dead or stable already. Above them the counters say nothing.
  if (!makesDeathSave(sheet.hp, undefined)) return { helps: false, why: 'hasHitPoints' };
  return { helps: false, why: deathSaveStatus(sheet.deathSaves, sheet.exhaustionLevel).dead ? 'dead' : 'stable' };
}

/** What antitoxin puts on who drinks it: an hour of 6-second rounds. */
export const ANTITOXIN_EFFECT = {
  name: 'Antitoxin',
  source: { kind: 'item', name: 'Antitoxin' },
  modifiers: [{ kind: 'roll', on: { kind: 'save' }, mode: 'adv', when: ['vsPoison'] }],
  duration: { rounds: ANTITOXIN.hours * 600 },
  tone: 'beneficial',
} satisfies Effect;

const VIALS = GEAR_VIALS;
/** What alchemist's fire leaves on who it hits: fire at the start of each of its turns, until it is put out. */
export const BURNING_EFFECT = {
  name: "Alchemist's Fire",
  source: { kind: 'item', name: "Alchemist's Fire" },
  modifiers: [],
  duration: { until: 'manual' },
  hooks: [
    { at: 'turnStart', of: 'target', action: { damage: { count: 1, sides: 4 }, type: VIALS.alchemistsFire.damage.type } },
    { at: 'turnStart', of: 'target', action: { prompt: `Alchemist's Fire: you may use your action for a DC ${VIALS.alchemistsFire.extinguish.dc} Dexterity check. On a success the flames are out` } },
  ],
  tone: 'harmful',
} satisfies Effect;

/** What oil leaves on who it hits, until it dries. The server adds its damage to a hit or a save of a combat event alone (services/thrownFlasks.ts). */
export const OILED_EFFECT = {
  name: 'Covered in Oil',
  source: { kind: 'item', name: 'Oil' },
  modifiers: [],
  duration: { rounds: VIALS.oil.covered.minutes * 10 },
  hooks: [{ at: 'turnStart', of: 'target', action: { prompt: `Covered in Oil: the next fire damage deals ${VIALS.oil.covered.amount} more. For fire from an area, a burning or by hand, the DM adds it and ends this` } }],
  tone: 'harmful',
} satisfies Effect;

/** The injury poison a row is: the effect it has, or the SRD's its name is built in with. Null for any other item. */
export function poisonOf(row: Pick<UseRow, 'name' | 'effects'>): Effect | null {
  const key = isBasicPoison(row.name) ? 'item:*:basic poison' : itemMappingKey(row.name);
  const effects = readEffects(row.effects) ?? SRD_FEATURES[key]?.effects;
  return effects?.find((e) => !e.off && !!e.trigger?.coats) ?? null;
}

/** What a coat is called: with the pieces of ammunition left where it is on some. */
export const coatName = (poison: string, weapon: string, pieces?: number): string => (pieces === undefined ? `${poison}: ${weapon}` : `${poison}: ${pieces} of ${weapon}`).slice(0, 200);

/**
 * What the poison of `vial` puts on who coats `row` with it: a hit with that weapon, or with one that fires that ammunition, asks a
 * save or does what the poison does. Why not, for an item it does not go on: only a slashing or piercing weapon, or ammunition of
 * any kind. A weapon that shoots is none: its ammunition is coated, as many pieces as a dose covers.
 */
export function coatEffect(vial: Pick<UseRow, 'name' | 'effects'>, row: UseRow, damageType: string | undefined): UseOutcome<{ effect: Effect }> {
  const poison = poisonOf(vial);
  const basic = isBasicPoison(vial.name);
  const says = basic ? 'Basic poison' : vial.name;
  if (!poison) return { ok: false, error: `${vial.name} is no poison for a weapon` };
  const ammo = ammoKindOf(row);
  if (!ammo && (weaponAmmoKind(row) || usesAmmunition(row))) return { ok: false, error: `${says} goes on the ammunition, not on ${row.name}` };
  if (!ammo && damageType !== 'slashing' && damageType !== 'piercing') return { ok: false, error: `${says} coats a slashing or piercing weapon or ammunition, not ${row.name}` };
  const { coats, ...does } = poison.trigger!;
  const { minutes, pieces } = coats!;
  const covered = ammo ? Math.min(pieces, quantityOf(row)) : undefined;
  const uses = covered ?? (minutes === undefined ? 1 : undefined);
  const name = basic ? 'Basic Poison' : vial.name.slice(0, 150);
  return {
    ok: true,
    effect: {
      name: coatName(name, row.name, covered),
      source: { kind: 'item', name },
      modifiers: [],
      duration: minutes === undefined ? { until: 'manual' } : { rounds: minutes * 10 },
      trigger: { ...does, weapon: row.name, ...(uses !== undefined && { uses }) },
      tone: 'beneficial',
    },
  };
}

// ---------------------------------------------------------------------------
// Attunement
// ---------------------------------------------------------------------------

/** What tells one item from another: its name, however it is spaced, quoted or capitalised, and its library item where it is linked. */
const plainName = (name: string): string => straight(name).trim().replace(/\s+/g, ' ');
export const itemKey = (name: string, libraryItemId: unknown): string => `${typeof libraryItemId === 'string' ? libraryItemId : ''}:${lower(plainName(name))}`;

/** A curse on an inventory row that shows it. `lifted`: Remove Curse freed its owner, and it binds again with the next attunement (or once worn, where that binds). */
export interface RowCurse { text: string; bindsAttunement: boolean; bindsWearing: boolean; lifted?: true }
/** The fields of a row that attunement and curses read. */
interface HeldRow { name?: unknown; quantity?: unknown; attuned?: unknown; equipped?: unknown; libraryItemId?: unknown; curse?: RowCurse }

/** The rows with a name, each with its place, its name and what tells its item from another. */
const heldRows = (inventory: unknown): Array<{ index: number; row: HeldRow; name: string; item: string }> => (Array.isArray(inventory) ? inventory : [])
  .flatMap((row: HeldRow | null, index) => (typeof row?.name === 'string' ? [{ index, row, name: plainName(row.name), item: itemKey(row.name, row.libraryItemId) }] : []));

/**
 * The attuned rows, each with what tells one item from another: its name, and its library item where it is linked (one
 * library entry can hold several items by name, "Ioun Stone (Agility)" and "Ioun Stone (Strength)").
 */
const attunedRows = (inventory: unknown): Array<{ name: string; item: string }> => heldRows(inventory)
  .flatMap(({ row, name, item }) => (row.attuned === true ? [{ name, item }] : []));

/**
 * SRD 5.1, Attunement: "a creature can't attune to more than one copy of an item". The name of an item `after` attunes one
 * copy more of than `before` did, a second or later one; null for none. Two copies `before` held already are left alone.
 *
 * shortcut: a row linked to the library and one typed by hand are never copies, nor is a renamed one; the table says so.
 */
export function secondCopyAttuned(before: unknown, after: unknown): string | null {
  const [had, has] = [attunedRows(before), attunedRows(after)];
  const count = (rows: typeof had, item: string) => rows.filter((r) => r.item === item).length;
  return has.find(({ item }) => count(has, item) > Math.max(1, count(had, item)))?.name ?? null;
}

/** Why a second copy is refused. */
export const secondCopyReason = (name: string): string => `Already attuned to ${name}: a creature can't attune to more than one copy of an item. The DM may allow it. Outside a campaign, tick Attuned in the sheet's editor.`;

/** Whether `after` attunes more items than `max` and more than `before` did (SRD 5.1: "no more than three magic items at a time"). More than that stored before stay. */
export function overAttuned(before: unknown, after: unknown, max: number): boolean {
  const count = attunedRows(after).length;
  return count > max && count > attunedRows(before).length;
}

/** Why one more attunement is refused. */
export const attunementFullReason = (max: number): string => `Attuned to ${max} ${max === 1 ? 'item' : 'items'} already: end an attunement first. The DM may allow it. Outside a campaign, tick Attuned in the sheet's editor.`;

// ---------------------------------------------------------------------------
// Curses
// ---------------------------------------------------------------------------

/** Whether the row's curse holds its owner now: attuned where it binds the attunement, worn where it binds the wearing, and not lifted. */
export const curseBinds = (row: HeldRow): boolean => !!row.curse && !row.curse.lifted
  && ((row.curse.bindsAttunement && row.attuned === true) || (row.curse.bindsWearing && row.equipped === true));

/**
 * Each row of `before` that shows a curse, with the row of `after` it became: one of the same item (itemKey), or null. Of
 * several the one that names the curse, else the one most like it: rows have no id. Those that bind choose first.
 */
function cursedRows(before: unknown, after: unknown): Array<{ was: HeldRow; name: string; item: string; now: { index: number; row: HeldRow } | null }> {
  const [had, has] = [heldRows(before), heldRows(after)];
  const place = (rows: typeof had, one: (typeof had)[number]) => rows.filter((r) => r.item === one.item).indexOf(one);
  const taken = new Set<number>();
  return had.filter(({ row }) => row.curse).sort((a, b) => Number(curseBinds(b.row)) - Number(curseBinds(a.row))).map((was) => {
    const like = (r: (typeof has)[number]) => (r.row.curse ? 8 : 0) + ((r.row.attuned === true) === (was.row.attuned === true) ? 4 : 0)
      + ((r.row.equipped === true) === (was.row.equipped === true) ? 2 : 0) + (place(has, r) === place(had, was) ? 1 : 0);
    const now = has.filter((r) => r.item === was.item && !taken.has(r.index)).sort((a, b) => like(b) - like(a))[0] ?? null;
    if (now) taken.add(now.index);
    return { was: was.row, name: was.name, item: was.item, now };
  });
}

/**
 * The name of an item whose curse `after` breaks free of, null for none: one that binds is no longer attuned, taken off, at
 * quantity 0, renamed or gone. Only a curse the row shows is judged; refusing for another would tell of it.
 */
export function curseBroken(before: unknown, after: unknown): string | null {
  return cursedRows(before, after).find(({ was, now }) => curseBinds(was) && (!now
    || (was.curse!.bindsAttunement && was.attuned === true && now.row.attuned !== true)
    || (was.curse!.bindsWearing && was.equipped === true && now.row.equipped !== true)
    || (was.quantity !== 0 && now.row.quantity === 0)))?.name ?? null;
}

/** Why a cursed item stays. */
export const curseBrokenReason = (name: string): string => `${name} is cursed: it cannot be given up until the curse is lifted. The DM may do it.`;

/**
 * The rows of `after` with the curses `before` shows. A player's rows keep the stored ones, whatever they name: a row of the
 * same item keeps its curse, one split off a cursed stack has it too, and any other names none. One attuned again (or worn,
 * where that binds) after the curse was lifted is bound anew. The DM's rows (`dm`) keep what they name, and one that names
 * none the stored one.
 */
export function withStoredCurses<T>(before: unknown, after: readonly T[], dm: boolean): T[] {
  const curses = new Map<number, RowCurse>();
  const pairs = cursedRows(before, after);
  for (const { was, now } of pairs) {
    if (!now) continue;
    const { lifted, ...curse } = was.curse!;
    const bound = (curse.bindsAttunement && was.attuned !== true && now.row.attuned === true) || (curse.bindsWearing && was.equipped !== true && now.row.equipped === true);
    curses.set(now.index, lifted && !(bound && !dm) ? { ...curse, lifted } : curse);
  }
  if (!dm) {
    const had = heldRows(before);
    for (const { index, row, item } of heldRows(after)) {
      const same = had.filter((r) => r.item === item);
      if (curses.has(index) || same.length === 0 || !same.every((r) => r.row.curse)) continue;
      const { lifted, ...curse } = same[0].row.curse!;
      const bound = (curse.bindsAttunement && row.attuned === true) || (curse.bindsWearing && row.equipped === true);
      curses.set(index, lifted && !bound ? { ...curse, lifted } : curse);
    }
  }
  return after.map((row, index) => {
    const named = (row as HeldRow | null)?.curse;
    const curse = dm && named ? named : curses.get(index);
    if (!named && !curse) return row;
    const { curse: _sent, ...rest } = row as HeldRow;
    return { ...rest, ...(curse && { curse }) } as T;
  });
}
