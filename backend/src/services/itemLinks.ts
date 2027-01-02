/**
 * Who sees which Item Library row in a campaign, and the links a 5E sheet
 * holds to the Item and Spell Library.
 *
 * A campaign's members see the instance's items and the campaign's own. A
 * campaign row with a baseItemId overrides that instance row there: the
 * instance row is left out of the campaign's list, and a link to it resolves
 * to the override. A hidden campaign row is shown to the GM, and to a member
 * one of whose characters in the campaign links to it (or to its base); to
 * anyone else it is not there, its id included. This is decided here, on the
 * server, for the list, one item, a sheet save and every sheet sent.
 *
 * An instance row an administrator marked DM only (services/librarySources.ts)
 * is told the campaign's DM as a hidden one and nobody else: the DM shows it
 * as they show any hidden item, by an override that is not hidden. It is in
 * no list of a player's; one held on a sheet they may read answers by its id.
 *
 * A sheet's inventory row links by `libraryItemId`, the row it was given from
 * at its root (an override's base, so the link outlives the override), and
 * `libraryAppliedId`, the row whose fields were copied (the override, where
 * there is one). The same root is the same item: giving it again adds to the
 * quantity.
 */

import type { GameSystem, ItemTemplate, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { toJson } from '../utils/prisma-json';
import { VOUCHES, heldOnReadableSheet, ownSheets } from './heldEntries';
import { campaignLibrary, dmOnlyRule, SERVER, type DmOnlyRule, type DmOnlyTold, type LibraryReader } from './librarySources';
import { nameKey } from '../utils/onePerName';
import { isItemFamily } from '../utils/rules/effects/itemVariants';
import { itemSpellsOf, scrollSpellOf } from '../utils/rules/itemUse';
import { playedBy } from '../utils/standIns';

export type ItemReader = LibraryReader;

/** Every field but the description, which a list leaves out. */
export const ITEM_LIST_SELECT = {
  id: true, name: true, source: true, gameSystem: true, campaignId: true, kind: true, subtype: true, rarity: true,
  requiresAttunement: true, attunementNote: true, costCp: true, weightLb: true, damage: true, properties: true,
  armorClass: true, strengthReq: true, bonus: true, stealthDisadvantage: true, hidden: true, baseItemId: true, updatedAt: true,
  material: true, weaponCategory: true, weaponRange: true, rangeNormal: true, rangeLong: true, damageDice: true, damageType: true,
  hands: true, versatileDie: true, armorCategory: true, baseAc: true, shieldAc: true, effects: true,
} as const satisfies Prisma.ItemTemplateSelect;

/** What the DM only rule reads of a row: its own mark, and for an override its base's. */
const MARK_SELECT = { dmOnly: true, baseItem: { select: { id: true, campaignId: true, source: true, dmOnly: true } } } as const satisfies Prisma.ItemTemplateSelect;
type MarkRow = { id: string; campaignId: string | null; source: string; hidden: boolean; dmOnly?: boolean | null; baseItem?: { id: string; campaignId: string | null; source: string; dmOnly?: boolean | null } | null };

type ListedItem = Prisma.ItemTemplateGetPayload<{ select: typeof ITEM_LIST_SELECT }> & DmOnlyTold;
/** A library item without its stored DM only mark, which no read hands out (config/prismaClient.ts). */
export type LibraryItem = Omit<ItemTemplate, 'dmOnly'>;
type Shown = { id: string; campaignId: string | null; hidden: boolean; baseItemId: string | null };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const rowsOf = (data: unknown, list: 'inventory' | 'spells'): Record<string, unknown>[] => {
  const holder = list === 'spells' ? (isObject(data) ? data.spellcasting : undefined) : data;
  const rows = isObject(holder) ? holder[list] : undefined;
  return Array.isArray(rows) ? rows.filter(isObject) : [];
};
const idsIn = (rows: Record<string, unknown>[], keys: string[]): string[] =>
  rows.flatMap((r) => keys.map((k) => r[k]).filter((v): v is string => typeof v === 'string'));

/** The keys of an inventory row that hold an Item Library id: the row given, the row applied, and a variant's base (itemGive.ts). */
const ITEM_LINK_KEYS = ['libraryItemId', 'libraryAppliedId', 'libraryBaseItemId'];
/** The Item Library ids a sheet's inventory links to. */
export const sheetItemLinks = (data: unknown): string[] => idsIn(rowsOf(data, 'inventory'), ITEM_LINK_KEYS);
const spellIdsOf = (row: Record<string, unknown>): string[] => (Array.isArray(row.itemSpellIds) ? row.itemSpellIds.filter((id): id is string => typeof id === 'string') : []);
/** The Spell Library ids a sheet links to: its spells', and those of DM only spells its items cast (linkItemSpells). */
export const sheetSpellLinks = (data: unknown): string[] =>
  [...idsIn(rowsOf(data, 'spells'), ['librarySpellId', 'libraryAppliedId']), ...rowsOf(data, 'inventory').flatMap(spellIdsOf)];

/** The names of the spells an item casts, or is a scroll of. */
const spellsOfItem = (row: Record<string, unknown>): string[] => {
  const item = { ...row, name: typeof row.name === 'string' ? row.name : '' } as Parameters<typeof itemSpellsOf>[0] & Parameters<typeof scrollSpellOf>[0];
  const scroll = scrollSpellOf(item)?.spell;
  return [...(itemSpellsOf(item)?.spells ?? []).map((s) => s.name), ...(scroll ? [scroll] : [])].map((name) => name.trim().toLowerCase());
};

/**
 * The inventory a DM leaves behind, each new item that casts a DM only spell linked to it (`itemSpellIds`): a name typed on a
 * sheet finds no such spell (services/heldEntries.ts askedSpell), so the DM's gift says which is meant. What was on the sheet
 * before (`had`) is not linked by it, or a player's own words would be. Only a spell no open one shares the name with: that
 * one is meant else.
 */
export async function linkItemSpells<T>(campaignId: string | null, reader: ItemReader, had: readonly unknown[], inventory: readonly T[], db: Prisma.TransactionClient = prisma): Promise<T[]> {
  const sign = (row: unknown) => (isObject(row) ? JSON.stringify([spellsOfItem(row), row.libraryItemId ?? null]) : '');
  const before = new Set(had.map(sign));
  const added = inventory.filter((row) => isObject(row) && spellsOfItem(row).length > 0 && !before.has(sign(row)));
  if (added.length === 0) return [...inventory];
  const rule = await dmOnlyRule(campaignId, reader, db);
  if (!rule.sees) return [...inventory];
  const names = [...new Set(added.flatMap((row) => spellsOfItem(row as Record<string, unknown>)))];
  const rows = await db.spellTemplate.findMany({
    where: { AND: [{ OR: [{ campaignId: null }, ...(campaignId ? [{ campaignId }] : [])] }, { OR: names.map((name) => ({ name: { equals: name, mode: 'insensitive' as const } })) }] },
    select: { id: true, name: true, campaignId: true, source: true, dmOnly: true }, orderBy: [{ source: 'asc' }, { id: 'asc' }],
  });
  const idOf = (name: string) => {
    const named = rows.filter((r) => r.name.toLowerCase() === name);
    return named.length > 0 && named.every(rule.kept) ? [named[0].id] : [];
  };
  return inventory.map((row) => {
    const ids = added.includes(row) ? [...new Set(spellsOfItem(row as Record<string, unknown>).flatMap(idOf))] : [];
    return ids.length > 0 ? { ...row, itemSpellIds: ids } : row;
  });
}

/** The ids the reader's own 5E characters in the campaign link to. */
async function heldItemIds(campaignId: string, userId: string): Promise<Set<string>> {
  const characters = await prisma.character.findMany({ where: { ...playedBy(userId), campaignId, ...VOUCHES }, select: { data: true } });
  return new Set(characters.flatMap((c) => sheetItemLinks(c.data)));
}

/** An item as the reader is sent it: a DM only one hidden in the campaign until its DM shows it, its marks for who sees them alone. */
function toldItem<T extends MarkRow>(row: T, rule: DmOnlyRule, campaignId: string | null): Omit<T, 'dmOnly' | 'baseItem'> & DmOnlyTold {
  const { dmOnly: _mark, baseItem, ...item } = row;
  if (!rule.sees || !rule.is(baseItem ?? row)) return item;
  const hidden = row.campaignId === null ? campaignId !== null : row.hidden;
  return { ...item, hidden, dmOnly: true, shownToPlayers: !hidden };
}

/** Whether a campaign row is shown to a reader holding these ids (null: the GM, shown everything). */
const shownTo = (row: Shown, held: Set<string> | null): boolean =>
  !row.hidden || held === null || held.has(row.id) || (row.baseItemId !== null && held.has(row.baseItemId));

/**
 * The rows a campaign's reader is shown, without descriptions, by name; with
 * campaignId null the instance's alone (routes/items.ts). `listedOnly` leaves
 * out the sources the campaign does not list (services/librarySources.ts):
 * the list route asks for it; the sheet link checks do not, as an item
 * given by id still belongs on a sheet.
 */
export async function campaignItems(campaignId: string | null, reader: ItemReader, listedOnly = false): Promise<Array<ListedItem & { sameAs?: string }>> {
  const scope: Prisma.ItemTemplateWhereInput = campaignId ? { OR: [{ campaignId: null }, { campaignId }] } : { campaignId: null };
  const library = campaignId && listedOnly ? await campaignLibrary(campaignId, SERVER) : null;
  const rule = await dmOnlyRule(campaignId, reader);
  const rows = await prisma.itemTemplate.findMany({
    where: library ? { AND: [scope, library.hidden] } : scope,
    select: { ...ITEM_LIST_SELECT, ...MARK_SELECT },
    orderBy: [{ name: 'asc' }, { source: 'asc' }, { id: 'asc' }],
  });
  const held = reader.isGm || !campaignId ? null : await heldItemIds(campaignId, reader.userId);
  // A DM only row is in no player's list; a link their sheets have already may stay on them.
  const kept = new Set(rule.sees ? [] : rows.filter(rule.kept).map((r) => r.id));
  if (kept.size > 0 && !listedOnly) for (const id of (await ownSheets(campaignId, reader.userId)).flatMap(sheetItemLinks)) kept.delete(id);
  const overridden = new Set(rows.flatMap((r) => (r.campaignId !== null && r.baseItemId !== null ? [r.baseItemId] : [])));
  const shown = rows.filter((r) => (r.campaignId === null ? !overridden.has(r.id) && !kept.has(r.id) : shownTo(r, held))).map((r) => toldItem(r, rule, campaignId));
  if (!listedOnly) return shown;
  // A hidden version of a DM only entry is the DM's alone, as the entry was.
  const standing = rows.filter((r) => !(r.hidden && r.baseItem && rule.is(r.baseItem)));
  return oneGearPerName(shown, standing, held, library?.prefers);
}

/** The kinds of the SRD's plain equipment, which books print again. */
const PLAIN_GEAR = new Set(['gear', 'tool']);

/**
 * The rows with `sameAs` on a piece of gear or a tool that another entry of its name stands for, by that one's id. Of the
 * server's rows of a name, the SRD's, a book's or its own, the fullest is listed: the one with more of price, weight, group,
 * effects and text, then the one with the longer text, then a book's before the SRD's. One of the edition the campaign
 * prefers goes before any other. The others are sent all the same: a sheet's link to one still finds it.
 *
 * The campaign's version of one of them, under its name, stands for all of them. A hidden one keeps the rest from the players
 * too, but for what a character of theirs holds (`held`, null for the DM), and no row they are sent tells of it. A row of the
 * campaign's own and one only the DM is told of stand for none and give way to none.
 * shortcut: the lists alone keep them: a row whose id a player has still answers by it.
 */
async function oneGearPerName(rows: ListedItem[], all: readonly Pick<ListedItem, 'id' | 'name' | 'kind' | 'campaignId' | 'baseItemId' | 'hidden'>[], held: Set<string> | null, prefers: (row: ListedItem) => boolean = () => true): Promise<Array<ListedItem & { sameAs?: string }>> {
  const byName = new Map<string, ListedItem[]>();
  for (const r of rows) {
    if (r.campaignId !== null || !PLAIN_GEAR.has(r.kind) || r.hidden || r.dmOnly) continue;
    byName.set(nameKey(r), [...(byName.get(nameKey(r)) ?? []), r]);
  }
  const sameAs = new Map<string, string>();
  const withheld = new Set<string>();
  const names = new Map(all.map((r) => [r.id, nameKey(r)]));
  const versions = all.filter((r) => r.campaignId !== null && r.baseItemId !== null && PLAIN_GEAR.has(r.kind) && (names.get(r.baseItemId) ?? nameKey(r)) === nameKey(r));
  // One that is shown stands before a hidden one.
  for (const version of [...versions.filter((v) => !v.hidden), ...versions.filter((v) => v.hidden)]) {
    for (const r of byName.get(nameKey(version)) ?? []) {
      if (!version.hidden || !held) sameAs.set(r.id, version.id);
      else if (!held.has(r.id)) withheld.add(r.id);
    }
    byName.delete(nameKey(version));
  }
  const groups = [...byName.values()].filter((group) => group.length > 1);
  if (groups.length === 0 && sameAs.size === 0 && withheld.size === 0) return rows;
  const ids = groups.flat().map((r) => r.id);
  const texts = await prisma.$queryRaw<Array<{ id: string; length: number }>>`SELECT id, length(trim(description))::int AS length FROM "ItemTemplate" WHERE id = ANY(${ids})`;
  const textOf = new Map(texts.map((t) => [t.id, t.length]));
  const rank = (r: ListedItem): number[] => {
    const text = textOf.get(r.id) ?? 0;
    return [prefers(r) ? 1 : 0, [r.costCp !== null, r.weightLb !== null, r.subtype, r.effects, text > 0].filter(Boolean).length, text, r.source === 'srd' ? 0 : 1];
  };
  const fuller = (a: number[], b: number[]) => a.map((n, i) => n - b[i]).find((d) => d !== 0) ?? 0;
  for (const group of groups) {
    const best = group.reduce((a, b) => (fuller(rank(b), rank(a)) > 0 ? b : a));
    for (const r of group) if (r !== best) sameAs.set(r.id, best.id);
  }
  return rows.filter((r) => !withheld.has(r.id)).map((r) => (sameAs.has(r.id) ? { ...r, sameAs: sameAs.get(r.id)! } : r));
}

/**
 * A row with `family` worked out from its name: true for a generic family
 * entry ("Armor, +1, +2, or +3", utils/rules/effects/itemVariants.ts), which
 * is no item of its own (Mistwarden, 2026-12-14).
 */
export const withFamily = <T extends { name: string }>(row: T): T & { family: boolean } => ({ ...row, family: isItemFamily(row.name) });

/** The library list as a reader is shown it: without the family entries, which are given only on a base item (itemGive.ts). */
export const listedItems = <T extends { name: string }>(rows: T[]): Array<T & { family: boolean }> =>
  rows.map(withFamily).filter((r) => !r.family);

/**
 * One row as the campaign's reader sees it: an instance row overridden in
 * the campaign answers as its override. Null for a row that is not there
 * for them: another campaign's, or a hidden one they hold no link to.
 */
export async function campaignItem(campaignId: string | null, reader: ItemReader, itemId: string) {
  const marked = { omit: { dmOnly: false }, include: { baseItem: MARK_SELECT.baseItem } } as const;
  const row = await prisma.itemTemplate.findUnique({ where: { id: itemId }, ...marked });
  if (!row || (row.campaignId !== null && row.campaignId !== campaignId)) return null;
  const shown = row.campaignId === null && campaignId
    ? (await prisma.itemTemplate.findUnique({ where: { campaignId_baseItemId: { campaignId, baseItemId: row.id } }, ...marked })) ?? row
    : row;
  if (shown.hidden && !reader.isGm && (!campaignId || !shownTo(shown, await heldItemIds(campaignId, reader.userId)))) return null;
  const rule = await dmOnlyRule(campaignId, reader);
  if (!rule.sees && rule.kept(shown) && !(await heldOnReadableSheet(campaignId, reader, (sheet) => sheetItemLinks(sheet).includes(shown.id)))) return null;
  return toldItem(shown, rule, campaignId);
}

/** Which of these spells a sheet in the campaign (or in none) may newly link to: those the reader is shown, and a DM only one a sheet of theirs has already. */
async function linkableSpellIds(campaignId: string | null, reader: ItemReader, ids: string[]): Promise<Set<string>> {
  const rows = await prisma.spellTemplate.findMany({
    where: { id: { in: ids }, OR: campaignId ? [{ campaignId: null }, { campaignId }] : [{ campaignId: null }] },
    select: { id: true, campaignId: true, source: true, dmOnly: true },
  });
  const rule = await dmOnlyRule(campaignId, reader);
  const kept = rule.sees ? [] : rows.filter(rule.kept);
  const held = new Set(kept.length ? (await ownSheets(campaignId, reader.userId)).flatMap(sheetSpellLinks) : []);
  return new Set(rows.filter((r) => !kept.includes(r) || held.has(r.id)).map((r) => r.id));
}

/** The ids a sheet in the campaign (or in none) may newly link to: each row shown, and an override's base. */
async function linkableItemIds(campaignId: string | null, reader: ItemReader): Promise<Set<string>> {
  return new Set((await campaignItems(campaignId, reader)).flatMap((r) => (r.baseItemId ? [r.id, r.baseItemId] : [r.id])));
}

export const SHEET_LINK_REFUSAL = 'The sheet links to a library item or spell this character cannot use. Remove the link, or add the item from the library.';

/**
 * Null when every library link a sheet save brings is one the stored sheet
 * already has or one the editor is shown in the character's campaign; the
 * refusal otherwise. A player who could write any id into their sheet could
 * otherwise read a hidden item by linking to it.
 */
export async function refuseUnknownLinks(
  gameSystem: GameSystem | null,
  campaignId: string | null,
  editor: ItemReader,
  incoming: unknown,
  stored: unknown,
): Promise<string | null> {
  if (gameSystem !== 'FIFTH_EDITION') return null;
  const newOnes = (links: string[], had: string[]) => [...new Set(links)].filter((id) => !had.includes(id));
  const items = newOnes(sheetItemLinks(incoming), sheetItemLinks(stored));
  const spells = newOnes(sheetSpellLinks(incoming), sheetSpellLinks(stored));
  if (items.length) {
    const linkable = await linkableItemIds(campaignId, editor);
    if (items.some((id) => !linkable.has(id))) return SHEET_LINK_REFUSAL;
  }
  if (spells.length) {
    const linkable = await linkableSpellIds(campaignId, editor, spells);
    if (spells.some((id) => !linkable.has(id))) return SHEET_LINK_REFUSAL;
  }
  return null;
}

/**
 * A new character's sheet with the library links its creator cannot use
 * taken out (the rows stay): a character file from another campaign or
 * server keeps importing, without links that would mean nothing here.
 */
export async function dropUnknownLinks(gameSystem: GameSystem | null, campaignId: string | null, editor: ItemReader, data: unknown): Promise<unknown> {
  if (gameSystem !== 'FIFTH_EDITION' || !isObject(data)) return data;
  const items = sheetItemLinks(data);
  const spells = sheetSpellLinks(data);
  if (items.length === 0 && spells.length === 0) return data;
  const linkable = items.length ? await linkableItemIds(campaignId, editor) : new Set<string>();
  const spellsFound = spells.length ? await linkableSpellIds(campaignId, editor, spells) : new Set<string>();
  let dropped = false;
  const keep = (row: unknown, keys: string[], known: Set<string>, fields: string[]) => {
    if (!isObject(row) || idsIn([row], keys).every((id) => known.has(id))) return row;
    dropped = true;
    return Object.fromEntries(Object.entries(row).filter(([k]) => !fields.includes(k)));
  };
  const keepSpells = (row: unknown) => {
    if (!isObject(row) || spellIdsOf(row).every((id) => spellsFound.has(id))) return row;
    dropped = true;
    const { itemSpellIds: _ids, ...rest } = row;
    const kept = spellIdsOf(row).filter((id) => spellsFound.has(id));
    return kept.length > 0 ? { ...rest, itemSpellIds: kept } : rest;
  };
  const out: Record<string, unknown> = { ...data };
  if (Array.isArray(data.inventory)) {
    out.inventory = data.inventory.map((r: unknown) => keepSpells(keep(r, ITEM_LINK_KEYS, linkable, [...ITEM_LINK_KEYS, 'librarySyncedAt', 'libraryBonus'])));
  }
  if (isObject(data.spellcasting) && Array.isArray(data.spellcasting.spells)) {
    out.spellcasting = {
      ...data.spellcasting,
      spells: data.spellcasting.spells.map((r: unknown) => keep(r, ['librarySpellId', 'libraryAppliedId'], spellsFound, ['librarySpellId', 'libraryAppliedId', 'librarySyncedAt'])),
    };
  }
  return dropped ? out : data;
}

/**
 * A character going into a campaign keeps only the links its owner can use
 * there: the last campaign's item ids mean nothing in this one, and one could
 * name a hidden item here. A DM only entry of the server it has already it
 * keeps (`isAdmin` lifts that rule alone). Call it inside the transaction that moves it, the
 * row locked.
 */
export async function dropLinksOnMove(tx: Prisma.TransactionClient, characterId: string, campaignId: string, owner: ItemReader): Promise<void> {
  const character = await tx.character.findUnique({ where: { id: characterId }, select: { gameSystem: true, data: true } });
  if (!character) return;
  const kept = await dropUnknownLinks(character.gameSystem, campaignId, { ...owner, isAdmin: true }, character.data);
  if (kept !== character.data) await tx.character.update({ where: { id: characterId }, data: { data: toJson(kept) } });
}

/**
 * How a sheet is sent to each member: null when it links to no hidden row,
 * which is nearly always; otherwise a function giving the sheet for one
 * reader, without the links to the hidden rows that reader is not shown.
 * The rows themselves (name, notes) are the sheet's and stay.
 */
export async function hiddenLinkFilter(campaignId: string | null, data: unknown): Promise<null | ((userId: string) => Promise<unknown>)> {
  const links = sheetItemLinks(data);
  if (!campaignId || links.length === 0) return null;
  const hidden = await prisma.itemTemplate.findMany({
    where: { campaignId, hidden: true, OR: [{ id: { in: links } }, { baseItemId: { in: links } }] },
    select: { id: true, campaignId: true, hidden: true, baseItemId: true },
  });
  if (hidden.length === 0) return null;
  return async (userId: string) => {
    const held = await heldItemIds(campaignId, userId);
    const secret = new Set(hidden.filter((h) => !shownTo(h, held)).flatMap((h) => (h.baseItemId ? [h.id, h.baseItemId] : [h.id])));
    if (secret.size === 0 || !isObject(data) || !Array.isArray(data.inventory)) return data;
    return {
      ...data,
      inventory: data.inventory.map((row: unknown) => {
        if (!isObject(row) || !idsIn([row], ITEM_LINK_KEYS).some((id) => secret.has(id))) return row;
        const { libraryItemId: _i, libraryAppliedId: _a, librarySyncedAt: _s, libraryBaseItemId: _b, libraryBonus: _n, ...rest } = row;
        return rest;
      }),
    };
  };
}

/** The character as a member who is not the GM is sent it, its hidden links taken out. */
export async function withoutHiddenLinks<C extends { data: Prisma.JsonValue }>(campaignId: string | null, character: C, userId: string): Promise<C> {
  const filter = await hiddenLinkFilter(campaignId, character.data);
  return filter ? { ...character, data: (await filter(userId)) as Prisma.JsonValue } : character;
}
