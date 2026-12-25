// Added for Mistwarden on 2026-12-18 (C4).
/**
 * Spending what a 5E character's inventory holds, on the server, by the rules
 * of utils/rules/itemUse.ts (SRD 5.1):
 *
 * - `item.ammo.spend`: one attack with a weapon that has the ammunition
 *   property fires a piece, from the row named or the one the rules pick;
 *   none left is a warning, not a refusal. The roll is not made here: the
 *   attack roll's own path calls this once per attack.
 * - `item.ammo.recover`: the minute's search after the battle, half of what
 *   each row fired since its last recovery back.
 * - `item.charges.cast`: a spell cast from a wand or staff, its charges
 *   spent; answered with the level, and the save DC, attack bonus and
 *   ability modifier the item or the wielder gives.
 * - `item.scroll.read`: a Spell Scroll read; above what the reader can cast,
 *   the ability check is rolled here and logged as any roll. Cast or failed,
 *   the scroll is used up.
 *
 * The campaign's `automation.ammoCharges` decides for ammunition and charges
 * as it does for the sheet's Use (frontend sheetMechanics chargeSpendChoice):
 * `auto` (its default) spends, `suggest` spends unless the client says
 * `spend: false` (the player was asked), `manual` never does and only answers.
 * A scroll is used up whatever the rule says: reading it is what uses it.
 *
 * Every change is made under the character's row lock, read afresh, and goes
 * out as `character.updated`. Who may (checked by websocket/handlers/itemUse.ts):
 * the GM, or the character's owner; never a spectator.
 *
 * shortcut: the scroll's check is rolled before the scroll is taken under the lock, so two reads of the last one at once roll twice; the second is refused after its roll is logged.
 */

import type { Server } from 'socket.io';
import type { Character, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { toJson } from '../utils/prisma-json';
import { emitCharacterUpdated } from '../websocket/utils';
import { rollForMember } from './dice';
import { sheetReadByAll } from './sheetHp';
import { visibleFrom } from './spellLibrary';
import { fifthEditionSpellAttackBonus, fifthEditionSpellSaveDC, formatModifier, slotChips, spellcastingAbilityModifier } from '../utils/rules/fifthEdition';
import { withBestSpellAbility } from '../utils/rules/spellAbility';
import {
  itemSpellCast, onClassList, readScroll, recoverAmmunition, scrollSpellOf, scrollUsedUp, spendAmmunition, spendItemCharges, chargesOf, useUpOne,
  type AmmoRecovered, type ItemCast, type ScrollReading, type UseRow,
} from '../utils/rules/itemUse';
import type { AmmoSpend, ChargesCast, ScrollRead } from '../validators/itemUse';

export type Outcome<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string };
const refuse = (error: string) => ({ ok: false as const, error });

/** Who acts: a member's socket. */
export interface ItemActor { campaignId: string; userId: string; role: string | undefined }

type Sheet = Record<string, unknown> & { inventory?: UseRow[] };
const sheetOf = (data: Prisma.JsonValue): Sheet => (data && typeof data === 'object' && !Array.isArray(data) ? (data as Sheet) : {});
const inventoryOf = (sheet: Sheet): UseRow[] => (Array.isArray(sheet.inventory) ? sheet.inventory : []);

/** The `ammoCharges` mode: `auto` where the campaign never set it, as the Rules tab's default is. */
async function ammoChargesMode(campaignId: string): Promise<'auto' | 'suggest' | 'manual'> {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { automation: true } });
  const automation = campaign?.automation as Record<string, unknown> | null | undefined;
  const mode = automation && typeof automation === 'object' ? automation.ammoCharges : undefined;
  return mode === 'suggest' || mode === 'manual' ? mode : 'auto';
}
const spends = (mode: 'auto' | 'suggest' | 'manual', spend: boolean | undefined) => mode === 'auto' || (mode === 'suggest' && spend !== false);

/**
 * Change the sheet under the row's lock: `change` reads the fresh sheet and returns the new inventory (null to write
 * nothing) with its answer, or a refusal. Written changes go out as `character.updated`.
 */
async function changeInventory<T extends object>(actor: ItemActor, character: Character, change: (sheet: Sheet) => Outcome<T & { inventory: UseRow[] | null }>): Promise<Outcome<T>> {
  const outcome = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${character.id} FOR UPDATE`;
    const fresh = await tx.character.findUnique({ where: { id: character.id }, select: { data: true } });
    if (!fresh) return refuse('Character not found');
    const sheet = sheetOf(fresh.data);
    const done = change(sheet);
    if (!done.ok) return done;
    const { inventory, ...answer } = done;
    const updated = inventory ? await tx.character.update({ where: { id: character.id }, data: { data: toJson({ ...sheet, inventory }) } }) : null;
    return { ok: true as const, answer: answer as unknown as T, updated };
  });
  if (!outcome.ok) return outcome;
  if (outcome.updated) await emitCharacterUpdated(actor.campaignId, outcome.updated, { characterId: character.id, userId: actor.userId, tokensChanged: false });
  return { ok: true, ...outcome.answer };
}

/** The row at `index`, checked against the name the client sent where it sent one. */
function rowAt(inventory: readonly UseRow[], index: number, name: string | undefined): Outcome<{ row: UseRow }> {
  const row = inventory[index];
  if (!row) return refuse('No item at that place in the inventory');
  if (name !== undefined && row.name !== name) return refuse('The inventory changed: open the sheet again');
  return { ok: true, row };
}

/** What `item.ammo.spend` answers. */
export interface AmmoAnswer { spent: boolean; ammoIndex: number | null; ammoName: string | null; left: number; warning?: string }

export async function spendAmmo(actor: ItemActor, character: Character, data: AmmoSpend): Promise<Outcome<AmmoAnswer>> {
  const spending = spends(await ammoChargesMode(actor.campaignId), data.spend);
  return changeInventory<AmmoAnswer>(actor, character, (sheet) => {
    const inventory = inventoryOf(sheet);
    const weapon = rowAt(inventory, data.weaponIndex, data.weaponName);
    if (!weapon.ok) return weapon;
    const shot = spendAmmunition(inventory, data.weaponIndex, data.ammoIndex);
    if (!shot.ok) return shot;
    const row = shot.index !== null ? inventory[shot.index]! : null;
    const warning = shot.warning ? { warning: shot.warning } : {};
    // Nothing spent: only a warning that none is left holds (not "the last of them").
    if (shot.index === null) return { ok: true, inventory: null, spent: false, ammoIndex: null, ammoName: null, left: 0, ...warning };
    if (!spending) return { ok: true, inventory: null, spent: false, ammoIndex: shot.index, ammoName: row!.name, left: shot.left + 1 };
    return { ok: true, inventory: shot.inventory, spent: true, ammoIndex: shot.index, ammoName: row!.name, left: shot.left, ...warning };
  });
}

export async function recoverAmmo(actor: ItemActor, character: Character): Promise<Outcome<{ recovered: AmmoRecovered[] }>> {
  return changeInventory<{ recovered: AmmoRecovered[] }>(actor, character, (sheet) => {
    const { inventory, recovered } = recoverAmmunition(inventoryOf(sheet));
    return { ok: true, inventory: recovered.length ? inventory : null, recovered };
  });
}

/** What `item.charges.cast` answers: the cast, whether charges were spent, what is left, and whether the item's text asks for a d20 now. */
export type CastAnswer = ItemCast & { spent: boolean; left: number | null; lastChargeD20: boolean; warning?: string };

export async function castFromItem(actor: ItemActor, character: Character, data: ChargesCast): Promise<Outcome<CastAnswer>> {
  const spending = spends(await ammoChargesMode(actor.campaignId), data.spend);
  return changeInventory<CastAnswer>(actor, character, (sheet) => {
    const inventory = inventoryOf(sheet);
    const at = rowAt(inventory, data.itemIndex, data.itemName);
    if (!at.ok) return at;
    const row = at.row;
    const caster = withBestSpellAbility(sheet);
    const wielder = { saveDc: fifthEditionSpellSaveDC(caster), attackBonus: fifthEditionSpellAttackBonus(caster), abilityModifier: spellcastingAbilityModifier(caster) };
    const cast = itemSpellCast(row, data.spell, wielder, data.charges);
    if (!cast.ok) return cast;
    const { ok: _ok, ...made } = cast;
    // SRD 5.1, Attunement: an item that needs it gives none of its magic to a creature not attuned to it; said, the table decides.
    const warning = (row as { requiresAttunement?: boolean; attuned?: boolean }).requiresAttunement && !(row as { attuned?: boolean }).attuned
      ? { warning: `${row.name} needs attunement, and is not attuned` } : {};
    const charges = chargesOf(row);
    if (!spending || made.charges === 0) {
      return { ok: true, inventory: null, ...made, spent: false, left: charges ? Math.max(0, charges.max - charges.used) : null, lastChargeD20: false, ...warning };
    }
    const spent = spendItemCharges(row, made.charges);
    if (!spent.ok) return spent;
    const next = inventory.map((r, i) => (i === data.itemIndex ? spent.row : r));
    return { ok: true, inventory: next, ...made, spent: true, left: spent.left, lastChargeD20: spent.lastChargeD20, ...warning };
  });
}

/** What `item.scroll.read` answers: the reading, the spell and its level, the check where one was rolled, and whether the scroll is gone. */
export type ScrollAnswer = ScrollReading & { spell: string; level: number; usedUp: boolean; check?: { total: number; dc: number }; warning?: string };

/** The classes a sheet's reader has: each of `classes`, else the words of `class` ("Fighter / Wizard 3"). */
export function readerClasses(sheet: Record<string, unknown>): string[] {
  const listed = Array.isArray(sheet.classes) ? sheet.classes.map((c) => (c && typeof c === 'object' ? (c as { name?: unknown }).name : null)).filter((n): n is string => typeof n === 'string') : [];
  if (listed.length) return listed;
  return typeof sheet.class === 'string' ? sheet.class.split(/[/,&+]|\band\b/i).map((s) => s.replace(/\d+/g, '').trim()).filter(Boolean) : [];
}

/** The highest spell slot level a sheet holds, pact slots included; 0 for none. */
export const highestSlotLevel = (sheet: unknown): number => slotChips(sheet).reduce((max, chip) => Math.max(max, chip.level), 0);

/** A spell by its name as the campaign's members see the library: the campaign's own, then the instance's, then the SRD's. */
async function librarySpell(campaignId: string, name: string): Promise<{ level: number; classes: string[] } | null> {
  const rows = await prisma.spellTemplate.findMany({
    where: { AND: [visibleFrom(campaignId), { name: { equals: name.trim(), mode: 'insensitive' } }] },
    select: { level: true, classes: true, campaignId: true, source: true, id: true },
    orderBy: [{ source: 'asc' }, { id: 'asc' }],
  });
  const rank = (r: (typeof rows)[number]) => (r.campaignId ? 0 : r.source !== 'srd' ? 1 : 2);
  return [...rows].sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

export async function readSpellScroll(io: Server, actor: ItemActor, character: Character, data: ScrollRead, rollerSocket?: { emit(event: string, data: unknown): unknown }): Promise<Outcome<ScrollAnswer>> {
  const sheet = sheetOf(character.data);
  const at = rowAt(inventoryOf(sheet), data.itemIndex, data.itemName);
  if (!at.ok) return at;
  const scroll = scrollSpellOf(at.row);
  if (!scroll) return refuse(`${at.row.name} is no Spell Scroll`);
  if (!scroll.spell) return refuse('The scroll names no spell: name its spell first');
  const spellName = scroll.spell;
  const library = await librarySpell(actor.campaignId, spellName);
  const level = scroll.level ?? library?.level ?? null;
  if (level === null) return refuse(`The level of ${spellName} is not known: add it to the scroll or the Spell Library`);

  // On the reader's class list: the library's lists say; the GM's word wins, and decides where the library says nothing.
  const listed = library ? onClassList(library.classes, readerClasses(sheet)) : null;
  const gmWord = actor.role === 'GM' ? data.onClassList : undefined;
  const onList = gmWord ?? listed ?? data.onClassList ?? true;
  const warning = gmWord === undefined && listed === null ? { warning: `The library does not say which class lists hold ${spellName}: read as on the reader's` } : {};
  const input = { level, onClassList: onList, highestSlot: highestSlotLevel(sheet) };
  let reading = readScroll(input);
  let check: { total: number; dc: number } | undefined;
  if (reading.outcome === 'check') {
    const dc = reading.dc;
    const d20 = data.mode === 'advantage' ? '2d20kh1' : data.mode === 'disadvantage' ? '2d20kl1' : '1d20';
    // Filed as the page files its rolls. The GM's from a sheet not everybody reads (an NPC's: the spell and the DC are the
    // GM's) is secret whether the page asked for it or not; a player's own companion's names it to who may know it (`sheetId`).
    const gmsAlone = actor.role === 'GM' && !(await sheetReadByAll(actor.campaignId, character));
    const filed = { characterName: character.name, ...data.roll, sheetId: character.id, ...(gmsAlone && { secret: true }) };
    const rolled = await rollForMember(io, actor, {
      ...filed,
      expression: `${d20}${formatModifier(spellcastingAbilityModifier(withBestSpellAbility(sheet)))}`,
      purpose: `Spell Scroll (${spellName}): spellcasting ability check`,
      kind: 'check',
      label: `Spell Scroll · DC ${dc}`,
    }, rollerSocket);
    if (!rolled.ok) return refuse(rolled.error);
    check = { total: rolled.roll.result, dc };
    reading = readScroll({ ...input, check: check.total });
  }
  const base = { ...reading, spell: spellName, level, ...(check && { check }), ...warning };
  if (!scrollUsedUp(reading)) return { ok: true, ...base, usedUp: false };
  return changeInventory<ScrollAnswer>(actor, character, (fresh) => {
    const inventory = inventoryOf(fresh);
    const still = rowAt(inventory, data.itemIndex, at.row.name);
    if (!still.ok) return refuse('The scroll was used or moved meanwhile');
    return { ok: true, inventory: useUpOne(inventory, data.itemIndex), ...base, usedUp: true };
  });
}
