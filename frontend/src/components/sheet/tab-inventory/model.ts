// Added for Mistwarden on 2026-12-23.
/** What the Inventory tab works out from the rows: its groups, a row's facts, and the places a row can go to. */

import type { FifthEditionInventoryItem as InventoryItem } from '@/types/game-systems';
import type { ItemSummary } from '@/types/items';
import { equipKindOf } from '@/utils/equipChange';
import type { EquipChange } from '@/utils/rules/equipCosts';
import type { WeaponMark } from '@/utils/rules/effects/model';
import { libraryWeaponStats, magicNameBonus, rowWeaponStats, srdWeaponByName } from '@/utils/rules/effects/attacks';
import { collectModifiers, statTerms } from '@/utils/rules/effects';
import { equipPlaces, equipSlotUse, rowWeapon, srdArmorByName, type EquipPlaces } from '@/utils/rules/fifthEdition';
import { placeOptions, type EquipConflict, type HandPick, type ItemRef } from '@/utils/sheetMechanics';
import { canEquip, inventoryFacts, inventoryParts } from '@/utils/libraryRows';
import { itemMeta, type MetaPart } from '@/utils/libraryRowContent';
import { readFeatureUses } from '@/utils/featureEntries';

type Linked = ItemSummary | null | undefined;
type Attacks = ReadonlyArray<{ name: string }>;

export type GroupId = 'held' | 'attuned' | 'carried';

/**
 * The tab's three groups as inventory indexes: what is on the body and in the hands, what is attuned (a held or worn
 * one stands in both, as the old sheet's places show it), and the rest.
 */
export function groupRows(inventory: readonly InventoryItem[]): Record<GroupId, number[]> {
  const places = equipPlaces(inventory);
  const held = [...new Set([places.main, places.off, ...places.armor, ...places.moreHeld, ...places.worn].filter((i): i is number => i !== null))];
  const used = new Set([...held, ...places.attuned]);
  return { held, attuned: places.attuned, carried: inventory.map((_, i) => i).filter((i) => !used.has(i)) };
}

export const pounds = (lb: number) => `${Number(lb.toFixed(2))} lb`;
export const rowWeight = (row: InventoryItem) => (row.weight || 0) * (row.quantity ?? 1);

/** The weapon behind a row: its link's, its own data, else the SRD table's by name; undefined for anything else. */
export function weaponOf(row: InventoryItem, linked: Linked) {
  return rowWeapon(row) ? (linked && libraryWeaponStats(linked)) || rowWeaponStats(row) || srdWeaponByName(row.name) : undefined;
}

/**
 * The one fact of an item beside its place: a weapon's dice (`both`: held in two hands, a versatile one's larger die), an AC, what else
 * it adds to the Armor Class, else the last fact or the kind of its inventory line.
 */
export function placeFact(row: InventoryItem, linked: Linked, both = false): MetaPart | undefined {
  const facts = inventoryFacts(row, linked ?? null);
  const weapon = weaponOf(row, linked);
  if (weapon) return { text: (both && weapon.versatile) || facts.damageDice || weapon.damage, damageType: facts.damageType ?? weapon.damageType };
  const use = equipSlotUse(row);
  const byName = !facts.armor && (use.body || use.hands > 0) ? srdArmorByName(row.name.replace(/^\s*\+[1-3]\s+/, '')) : undefined;
  const armor = facts.armor ?? (byName && { ...byName, bonus: magicNameBonus(row.name) });
  if (armor) {
    const ac = armor.base + (armor.bonus ?? 0);
    return { text: armor.kind === 'shield' ? `+${ac} AC` : `AC ${ac}` };
  }
  const ac = statTerms(['ac'], collectModifiers({ sheet: { inventory: [{ ...row, equipped: true, attuned: true }] } }), {}).reduce((sum, term) => sum + term.amount, 0);
  if (ac) return { text: `${ac > 0 ? '+' : ''}${ac} AC` };
  return itemMeta({ ...facts, attunement: null }).slice(-1)[0];
}

const DICE = /^\d*d\d+(\s*[+-]\s*\d+)?$/;
const nameKey = (name: string) => name.trim().toLowerCase();

/** The sheet's own attack of an item's name. */
export const attackNamed = <T extends { name: string }>(attacks: readonly T[], name: string): T | undefined => attacks.find((a) => nameKey(a.name) === nameKey(name));

/**
 * A weapon's facts as the opened row says them; null for anything else. The sheet's own attack of the same name carries the
 * modifier, on the larger die too.
 */
export function weaponFacts(row: InventoryItem, linked: Linked, attacks: ReadonlyArray<{ name: string; damageRoll?: string }>) {
  const weapon = weaponOf(row, linked);
  if (!weapon) return null;
  const fact = placeFact(row, linked);
  const roll = attackNamed(attacks, row.name)?.damageRoll?.trim();
  const damage = roll && DICE.test(roll) ? roll : fact?.text;
  const bonus = /\s*[+-]\s*\d+$/.exec(damage ?? '')?.[0] ?? '';
  return { damage, damageType: fact?.damageType, versatile: weapon.versatile ? `${weapon.versatile}${bonus}` : undefined, properties: weapon.properties };
}

/** An item's Armor Class value where its one fact is one: "16", "+2". */
export const armorClassOf = (fact: MetaPart | undefined): string | undefined => (fact && /^AC | AC$/.test(fact.text) ? fact.text.replace(/^AC | AC$/g, '') : undefined);

/** A wand, rod or staff is not worn: what `equipped` switches on it is its effects, so it is in use or not. */
const CHARGED_KINDS = new Set(['wand', 'rod', 'staff']);

/** Whether an attuned item is worn, held or in use as well. */
export function attunedState(row: InventoryItem, linked: Linked): string {
  if (equipSlotUse(row).hands > 0) return row.equipped ? 'Held' : 'Not held';
  if (CHARGED_KINDS.has(linked?.kind ?? row.kind ?? '')) return row.equipped ? 'In use' : 'Not in use';
  return row.equipped ? 'Worn' : 'Not worn';
}

/** "7 of 7 charges": the charges left, as the sketch writes them. */
export function chargesLeft(row: InventoryItem): string | undefined {
  const charges = readFeatureUses(row.charges);
  return charges ? `${charges.max - charges.used} of ${charges.max} charges` : undefined;
}

/**
 * A row's second line. `open` drops what the opened facts repeat (the charges). The weight is said only where the
 * campaign tracks it; where neither weight nor a fact of play is there, the kind's line stands (utils/libraryRows).
 */
export function rowParts(group: GroupId, inventory: readonly InventoryItem[], index: number, linked: Linked, { showWeight, open }: { showWeight: boolean; open: boolean }): MetaPart[] {
  const row = inventory[index];
  const places = equipPlaces(inventory);
  // An opened row drops what its facts and its Place repeat. A charged item's facts are its charges, so its weight stays here (the sketch's wand).
  const weight = (!open || row.charges) && showWeight && row.weight ? { text: pounds(rowWeight(row)) } : undefined;
  const fact = placeFact(row, linked, equipSlotUse(row).hands === 2);
  if (group === 'attuned') return [{ text: attunedState(row, linked) }, ...(fact ? [fact] : [])];
  const charges = open ? undefined : chargesLeft(row);
  if (group === 'held') {
    const inHand = places.main === index ? (places.off === index ? 'Each hand' : 'Main hand') : places.off === index ? 'Off hand' : places.moreHeld.includes(index) ? 'Also held' : undefined;
    const says = !open && inHand && `${inHand}${inHand === 'Main hand' && row.hands === 2 && rowWeapon(row)?.versatile ? ', 2 hands' : ''}`;
    return [
      ...(says ? [{ text: says }] : []),
      ...(!open && row.requiresAttunement && !row.attuned ? [{ text: 'Not attuned' }] : []),
      ...(charges ? [{ text: charges }] : []),
      // A weapon's dice stand on the Sheet tab's attacks and in the opened row.
      ...(!open && fact && !weaponOf(row, linked) && !charges ? [fact] : []),
      ...(weight ? [weight] : []),
    ];
  }
  if (charges) return [{ text: charges }];
  const own = [...(row.useRoll ? [{ text: row.useRoll }] : []), ...(weight ? [weight] : [])];
  return own.length ? own : inventoryParts(row, linked ?? null);
}

/** A row's quantity stands at its end where there are several, or the thing is counted at all: not a single weapon, armor or charged item. */
export function quantityInRow(row: InventoryItem, linked: Linked, attacks: Attacks = []): boolean {
  const key = (name: string) => name.trim().toLowerCase();
  if ((row.quantity ?? 1) !== 1) return true;
  return !row.charges && !row.requiresAttunement && !canEquip(row, linked, attacks.some((a) => key(a.name) === key(row.name)));
}

/** One entry of an opened row's Place select: where it puts the row, what it replaces there. `pick` null takes it off. */
export interface Spot {
  value: string;
  label: string;
  place: keyof EquipPlaces;
  from: ItemRef | null;
  pick: HandPick | null;
}

/**
 * The places the row at `index` can be in, the one it is in (`current`), and "Not held" or "Not worn". What fits a place
 * is the old places' rule (sheetMechanics placeOptions); the entries are empty where the row goes nowhere.
 */
export function spotsOf(inventory: readonly InventoryItem[], index: number, linked: Linked[] = [], attacks: Attacks = []): { spots: Spot[]; current: string } {
  const places = equipPlaces(inventory);
  const row = inventory[index];
  const own: ItemRef = { index, name: row.name };
  const at = (i: number | null | undefined): ItemRef | null => (i === null || i === undefined ? null : { index: i, name: inventory[i].name });
  const spots: Spot[] = [];
  let current = 'none';
  let currentPlace: keyof EquipPlaces | null = null;
  const inPlace = (place: keyof EquipPlaces) => (place === 'main' || place === 'off' ? places[place] === index : places[place].includes(index));
  for (const place of ['main', 'off', 'armor', 'worn'] as const) {
    const listed = place === 'armor' || place === 'worn';
    const options = placeOptions(inventory, place, { own: listed && inPlace(place) ? index : null, linked, attacks }).filter((o) => o.index === index);
    // A row in each hand stands in the main one.
    const here = inPlace(place) && currentPlace === null;
    for (const { grip } of options) {
      const value = grip === 2 ? `${place}:2` : place;
      const label = place === 'main' ? `Main hand${grip === 2 ? ', 2 hands' : ''}` : place === 'off' ? 'Off hand' : 'Worn';
      // A new armor replaces the one worn; a hand's pick, what the hand holds; a worn thing replaces nothing.
      const from = inPlace(place) ? own : place === 'main' || place === 'off' ? at(places[place]) : place === 'armor' ? at(places.armor[0]) : null;
      spots.push({ value, label, place, from, pick: { ...own, ...(grip && { grip }) } });
      if (here && (grip === 2) === (equipSlotUse(row).hands === 2)) { current = value; currentPlace = place; }
    }
    if (here && currentPlace === null && options.length) { current = options[0].grip === 2 ? `${place}:2` : place; currentPlace = place; }
  }
  if (places.moreHeld.includes(index)) {
    spots.push({ value: 'moreHeld', label: 'Also held', place: 'moreHeld', from: own, pick: own });
    current = 'moreHeld';
    currentPlace = 'moreHeld';
  }
  if (!spots.length) return { spots, current };
  const off = equipSlotUse(row).hands > 0 ? 'Not held' : 'Not worn';
  spots.push({ value: 'none', label: off, place: currentPlace ?? 'worn', from: currentPlace ? own : null, pick: null });
  return { spots, current };
}

/** The kinds of change a pick can make, for the cost the menu's foot says. */
export function footKinds(spots: readonly Spot[], inventory: readonly InventoryItem[]): EquipChange[] {
  const rows = new Set(spots.flatMap((s) => [s.from?.index, s.pick?.index]).filter((i): i is number => i !== undefined));
  return [...rows].map((i) => equipKindOf(inventory[i]));
}

/**
 * "Taking off the Shield costs an action.": what a pick's take-off costs now, read off the sheet's own foot line for those
 * kinds (utils/equipChange equipFootLine); undefined where it takes nothing off or costs nothing.
 */
export function takeOffCost(inventory: readonly InventoryItem[], conflict: EquipConflict | null, foot?: (changes: readonly EquipChange[]) => string | undefined): string | undefined {
  if (!conflict?.takeOff.length) return undefined;
  const cost = /costs (a bonus action|an action)/.exec(foot?.(conflict.takeOff.map((t) => equipKindOf(inventory[t.index]))) ?? '')?.[1];
  return cost && `Taking off the ${conflict.takeOff.map((t) => t.name).join(' and ')} costs ${cost}.`;
}

export const MARK_NAMES: Record<WeaponMark, string> = { pactWeapon: 'Pact weapon', sacredWeapon: 'Sacred Weapon', chosenWeapon: 'Chosen weapon' };
/** Whether a row can be the weapon a feature names: a weapon, and for the pact weapon a melee one (SRD 5.1, Pact of the Blade). */
export function canCarryMark(item: InventoryItem, linked: Linked, mark: WeaponMark): boolean {
  const stats = (linked ? libraryWeaponStats(linked) : undefined) ?? rowWeaponStats(item) ?? srdWeaponByName(item.name);
  return !!stats && (mark !== 'pactWeapon' || !stats.ranged);
}
