// Added for Mistwarden on 2026-12-26.
/**
 * Items their player does not know yet. The sheet holds only what the player may know: a row with the name and notes the
 * DM wrote, and no library link, rarity, price, charges, attunement, bonus or effects but those the instance maps to the
 * name the player reads, as on any row of that name. What the item truly is lies in ItemSecret,
 * which this file and itemCurses.ts alone read, for the DM alone. So no payload has anything to leave out, and the player's own browser
 * works out attacks and armor from what the player knows.
 *
 * - Given from the library (`giveUnidentified`), always as a row of its own, or put over a row the sheet has
 *   (`makeUnidentified`). `looksLike`, a non-magic library item, fills the visible row, so an unidentified +1 longsword
 *   hits as a longsword; the row links to that plain item.
 * - A row has no id, so an ItemSecret finds its row by name. The player may rename, sell or delete it, and nothing here is
 *   told or changed by that: the DM's list then says "row not found".
 * - Identify writes the true row in place, under the character's row lock. How it was identified (SRD 5.1: the Identify
 *   spell, a short rest with the item) is told by the DM and judged by nobody; it only words the chat line.
 *
 * An option of a feature put into items (rules/effects/imbue.ts): one in the true row goes on counting for its feature
 * (`hiddenRows`), and one put into the visible row stays when the item is identified.
 *
 * `trueRow` never goes into services/itemLinks.ts: a hidden library item stays unreadable for the player until Identify
 * writes its link onto the sheet.
 *
 * shortcut: rows of the same name are alike to everyone, so an ordinary gift of exactly the visible name and link adds to
 * the unidentified row; keeping it apart would tell the player. The list shows `givenQuantity` beside each row's own.
 */

import type { Character, ItemSecret, Prisma } from '@prisma/client';
import type { LibraryItem } from './itemLinks';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import logger from '../utils/logger';
import { toJson } from '../utils/prisma-json';
import { formatModifier } from '../utils/rules/fifthEdition';
import type { RowCurse } from '../utils/rules/itemUse';
import { weaponBonus } from '../utils/rules/effects/attacks';
import { isBaseDependent, itemFamilyOf } from '../utils/rules/effects/itemVariants';
import { withImbuedOf } from '../utils/rules/effects/imbue';
import { readEffects } from '../utils/rules/effects/model';
import { withItemEffects, type MappingRow } from '../utils/rules/effects/resync';
import { itemMappingKey, SRD_FEATURES } from '../utils/rules/effects/srdFeatures';
import {
  GiveUnidentifiedSchema, IdentifySchema, MakeUnidentifiedSchema, type Curse, type IdentifyAsk, type IdentifyWay, type Unidentified,
} from '../validators/itemSecrets';
import { issueMessages } from '../validators/issueMessages';
import { bestEffort, getSocketInstance } from '../websocket/utils';
import { sendChatMessage } from './chat';
import { changeInventory, characterRefusal, inventoryRowFrom, outcome, plannedGift, sheetInventory, summary, type Refusal } from './itemGive';
import { addCurse, curseOf, curseOfGift, curseView, libraryNameOf, shownCurse, takeCurseOf, toGms } from './itemCurses';
import { followLore, loreView } from './itemLore';
import { mappingRows } from './featureMappings';
import { LORE_FIELDS } from '../utils/rules/itemLore';
import { gmItem } from './itemLibrary';
import { sheetReadByAll } from './sheetHp';
import { identifyTellsCurse } from './srdCurses';

type Row = Record<string, unknown>;

const rec = (v: unknown): Row => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : {});
const text = (v: unknown): string => (typeof v === 'string' ? v : '');

export const ROW_NOT_FOUND = 'row not found';
export const ROW_CHANGED = 'The inventory changed: the row at that place has another name now. Load the list again.';
export const ALREADY_IDENTIFIED = 'This item is identified already, or its entry was deleted';
export const NAME_THE_STACK = 'The row holds more than one: send its whole quantity to make all of them unidentified';
export const NOT_PLAIN = 'looksLike takes a non-magic item of the library';
export const TYPED_BY_HAND = 'its numbers were typed by hand, check them';
export const CURSE_IS_KNOWN = 'The item shows a curse: remove the curse first';
export const PLAYER_HAD_SEEN = 'The player had seen this item before';

// ── What the DM is shown ──

/** What the true item would do and does not while its player does not know it: "+1 not counted". */
function notCounted(row: Row): string[] {
  const armor = rec(row.armor);
  const name = text(row.name);
  const bonus = typeof armor.bonus === 'number' ? armor.bonus : weaponBonus(name, { bonus: typeof row.bonus === 'number' ? row.bonus : null });
  return [
    ...(bonus ? [`${formatModifier(bonus)} not counted`] : []),
    ...(readEffects(row.effects) || SRD_FEATURES[itemMappingKey(name)] || row.acBonus ? ['effects not counted'] : []),
    ...(row.charges ? ['charges not counted'] : []),
  ];
}

/** An entry as the DM reads it, with the rows of the sheet now that carry its visible name. */
function viewOf(secret: ItemSecret, inventory: readonly Row[]) {
  const trueRow = rec(secret.trueRow);
  const rows = inventory.flatMap((row, inventoryIndex) => (rec(row).name === secret.visibleName ? [{ inventoryIndex, quantity: row.quantity ?? null }] : []));
  return {
    id: secret.id,
    kind: secret.kind,
    visibleName: secret.visibleName,
    /** "+1 Longsword, uncommon" */
    trueName: [trueRow.name, trueRow.rarity].filter(Boolean).join(', '),
    trueRow,
    givenQuantity: trueRow.quantity ?? null,
    notCounted: notCounted(trueRow),
    rows,
    ...(rows.length === 0 && { note: ROW_NOT_FOUND }),
    createdAt: secret.createdAt.toISOString(),
  };
}
export type ItemSecretView = ReturnType<typeof viewOf>;

/** The attack rows on the sheet that were made from the item at `index` and keep their own numbers (rules/effects/attacks.ts). */
const typedAttacks = (sheet: Row, index: number) =>
  (Array.isArray(sheet.attacks) ? sheet.attacks : []).map(rec)
    .filter((row) => rec(row.derivedFrom).inventoryIndex === index)
    .map((row) => ({ name: text(row.name), note: TYPED_BY_HAND }));

/** The DM's list of a character's entries in this campaign, oldest first. */
export async function listItemSecrets(campaignId: string, characterId: string) {
  const refusal = await characterRefusal(campaignId, characterId);
  if (refusal) return refusal;
  const [character, secrets] = await Promise.all([
    prisma.character.findUniqueOrThrow({ where: { id: characterId }, select: { data: true } }),
    prisma.itemSecret.findMany({ where: { campaignId, characterId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
  ]);
  const { inventory } = sheetInventory(character.data);
  const [lore, others] = [secrets.filter((s) => s.kind === 'lore'), secrets.filter((s) => s.kind !== 'lore')];
  return { status: 200, body: {
    secrets: others.map((s) => (s.kind === 'curse' ? curseView(s, inventory) : viewOf(s, inventory))),
    ...(lore.length > 0 && { lore: lore.map((s) => loreView(s, inventory)) }),
  } } as const;
}

// ── Giving ──

/** The non-magic library item the row is to look like; null where the DM named none. */
async function plainItem(campaignId: string, looksLike: string | undefined): Promise<{ plain: LibraryItem | null } | Refusal> {
  if (!looksLike) return { plain: null };
  const plain = await gmItem(campaignId, looksLike);
  if (!plain) return outcome(404, 'Not Found', 'The item it looks like was not found');
  if (plain.rarity || plain.requiresAttunement || weaponBonus(plain.name, plain) || itemFamilyOf(plain.name) || isBaseDependent(plain)) {
    return outcome(400, 'Validation Error', NOT_PLAIN);
  }
  return { plain };
}

/** What stands on the sheet instead of the true row: the DM's words on the plain item it looks like, or on nothing but a weight. */
function visibleRow({ name, notes }: Unidentified, plain: LibraryItem | null, trueRow: Row, mappings: readonly MappingRow[]): Row {
  const { quantity: _one, ...looks } = plain
    ? inventoryRowFrom(plain, 1) as Row
    : { ...kept(trueRow, ['weight']), equippable: trueRow.equippable === true, equipped: false } as Row;
  // A row may hold no quantity at all: then neither does the one in its place.
  return withItemEffects({ ...looks, name, ...kept(trueRow, ['quantity']), ...(notes && { notes }) }, mappings);
}

const addSecret = (tx: Prisma.TransactionClient, campaignId: string, characterId: string, visibleName: string, trueRow: Row) =>
  tx.itemSecret.create({ data: { campaignId, characterId, kind: 'unidentified', visibleName, trueRow: toJson(trueRow) } });

/** Give a library item unidentified: always a row of its own. */
export async function giveUnidentified(campaignId: string, characterId: string, input: unknown) {
  const parsed = GiveUnidentifiedSchema.safeParse(input);
  if (!parsed.success) return outcome(400, 'Validation Error', issueMessages(parsed.error));
  const refusal = await characterRefusal(campaignId, characterId);
  if (refusal) return refusal;
  const planned = await plannedGift(campaignId, parsed.data);
  if ('status' in planned) return planned;
  const curse = curseOfGift(planned.itemName, parsed.data.unidentified.curse ?? parsed.data.curse);
  if (curse && 'status' in curse) return curse;
  const looks = await plainItem(campaignId, parsed.data.unidentified.looksLike);
  if ('status' in looks) return looks;
  const mappings = await mappingRows();

  return changeInventory(campaignId, characterId, async (inventory, tx) => {
    inventory.push(visibleRow(parsed.data.unidentified, looks.plain, planned.row, mappings));
    const secret = await addSecret(tx, campaignId, characterId, parsed.data.unidentified.name, { ...planned.row, ...(curse && { curse }) });
    return { body: { message: 'Item given', added: true, quantity: planned.row.quantity, secret: viewOf(secret, inventory) } };
  });
}

/** Put a row the sheet has behind a visible one. Its player had seen it, which the answer says. */
export async function makeUnidentified(campaignId: string, characterId: string, input: unknown) {
  const parsed = MakeUnidentifiedSchema.safeParse(input);
  if (!parsed.success) return outcome(400, 'Validation Error', issueMessages(parsed.error));
  const { inventoryIndex, expectedName, quantity, unidentified } = parsed.data;
  const refusal = await characterRefusal(campaignId, characterId);
  if (refusal) return refusal;
  const looks = await plainItem(campaignId, unidentified.looksLike);
  if ('status' in looks) return looks;
  const mappings = await mappingRows();

  return changeInventory(campaignId, characterId, async (inventory, tx, sheet) => {
    const row = inventory[inventoryIndex];
    if (rec(row).name !== expectedName) return outcome(409, 'Conflict', ROW_CHANGED);
    if (row.curse) return outcome(400, 'Validation Error', CURSE_IS_KNOWN);
    const held = typeof row.quantity === 'number' ? row.quantity : 1;
    if (quantity === undefined ? held > 1 : quantity !== held) return outcome(400, 'Validation Error', NAME_THE_STACK);
    // As many entries as rows of this name: this row is one of them, and hiding it again would lose what it truly is.
    const entries = await tx.itemSecret.count({ where: { campaignId, characterId, kind: 'unidentified', visibleName: expectedName } });
    if (entries >= inventory.filter((r) => rec(r).name === expectedName).length) return outcome(409, 'Conflict', 'This item is unidentified already');
    // What the DM says now; else the hidden curse it has; else, as with a gift, the one a cursed SRD item comes with.
    const itemName = await libraryNameOf(tx, row);
    const said = unidentified.curse === undefined ? null : curseOfGift(itemName, unidentified.curse);
    if (said && 'status' in said) return said;
    const hidden = await takeCurseOf(tx, campaignId, characterId, inventory, row);
    const curse = unidentified.curse === undefined ? hidden ?? curseOfGift(itemName, undefined) as Curse | null : said;
    await followLore(tx, campaignId, characterId, inventory, row, inventoryIndex, () => {
      inventory[inventoryIndex] = { ...visibleRow(unidentified, looks.plain, row, mappings), ...kept(row, ['equipped', 'hand']) };
    });
    const secret = await addSecret(tx, campaignId, characterId, unidentified.name, { ...row, ...(curse && { curse }) });
    return { body: { message: PLAYER_HAD_SEEN, playerHadSeen: true, secret: viewOf(secret, inventory), typedAttacks: typedAttacks(sheet, inventoryIndex) } };
  });
}

/** The fields of a row that it has. */
const kept = (row: Row, fields: readonly string[]): Row => Object.fromEntries(fields.filter((f) => row[f] !== undefined).map((f) => [f, row[f]]));

// ── Identifying ──

/** Both notes, neither lost: the sheet's after the item's own, which are not repeated where the sheet's start with them. */
const joinedNotes = (own: string, onSheet: string): string => (onSheet.startsWith(own) ? onSheet : [own, onSheet].filter(Boolean).join('\n'));

/**
 * The sheet's notes without the summary a stand-in's row was made with (itemGive.ts): "1d8 slashing; Versatile (1d10)" is
 * wrong on what turns out to be a greatsword. Worked out from the row's own fields, and from its library item, whose Armor
 * Class text the row does not hold.
 */
async function notesWithoutSummary(tx: Prisma.TransactionClient, row: Row): Promise<string> {
  const notes = text(row.notes);
  const id = text(row.libraryAppliedId);
  const plain = id ? await tx.itemTemplate.findUnique({ where: { id } }) : null;
  const own = summary({ kind: text(row.kind), damage: text(row.damage), properties: Array.isArray(row.properties) ? row.properties.map(text) : [], armorClass: null });
  const made = [own, plain ? summary(plain) : ''].find((made) => made && (notes === made || notes.startsWith(`${made}\n`)));
  return made ? notes.slice(made.length).trimStart() : notes;
}

/**
 * The true row in place of the visible one: the player's quantity, notes and how they hold it stay, and a curse it shows.
 * Attunement starts anew, unless that curse holds it.
 */
function identifiedRow(trueRow: Row, onSheet: Row, sheetNotes: string, curse: RowCurse | undefined): Row {
  const notes = joinedNotes(text(trueRow.notes), sheetNotes);
  const { quantity: _given, equipped: _worn, ...item } = trueRow;
  const bound = !!curse && curse.bindsAttunement && !curse.lifted && onSheet.attuned === true;
  // An option its player put into it meanwhile stays in it, in the place of one it held before.
  const known = withImbuedOf(item, onSheet);
  return { ...known, ...kept(onSheet, ['quantity', 'equipped', 'hand', 'hands', 'ammoSpent', ...LORE_FIELDS]), ...(notes && { notes }), attuned: bound, ...(curse && { curse }) };
}

/**
 * Identify: the true row onto the sheet and the entry gone, both or neither. A second one at the same time finds no entry: 409.
 * A curse its player does not know of is told with it (`curseToo`) or stays the DM's, as an entry of its own; the answer says
 * so to the DM either way.
 */
export async function identifyItem(campaignId: string, characterId: string, secretId: string, input: unknown) {
  const parsed = IdentifySchema.safeParse(input);
  if (!parsed.success) return outcome(400, 'Validation Error', issueMessages(parsed.error));
  const asked = parsed.data;
  const refusal = await characterRefusal(campaignId, characterId);
  if (refusal) return refusal;
  const mappings = await mappingRows();

  return changeInventory(campaignId, characterId, async (inventory, tx, sheet) => {
    const own = { id: secretId, campaignId, characterId, kind: 'unidentified' };
    const secret = await tx.itemSecret.findFirst({ where: own });
    if (!secret) return outcome(409, 'Conflict', ALREADY_IDENTIFIED);
    const { curse: _hidden, ...known } = rec(secret.trueRow);
    // Mapped since it was given: its effects come with its name.
    const trueRow = withItemEffects(known, mappings);
    const hidden = curseOf(secret);
    const index = 'inventoryIndex' in asked ? asked.inventoryIndex : inventory.length;
    const onSheet = 'inventoryIndex' in asked ? rec(inventory[index]) : null;
    if ('inventoryIndex' in asked && onSheet?.name !== asked.expectedName) return outcome(409, 'Conflict', ROW_CHANGED);
    const shown = onSheet?.curse as RowCurse | undefined;
    const curse = shown ?? (hidden && (asked.curseToo ?? identifyTellsCurse(await libraryNameOf(tx, trueRow), asked.how)) ? shownCurse(hidden) : undefined);
    const sheetNotes = onSheet ? await notesWithoutSummary(tx, onSheet) : '';
    await followLore(tx, campaignId, characterId, inventory, onSheet ?? { name: secret.visibleName }, index, () => {
      inventory[index] = onSheet
        ? identifiedRow(trueRow, onSheet, sheetNotes, curse)
        : { ...trueRow, equipped: false, attuned: false, ...(curse && { curse }) };
    });
    await tx.itemSecret.deleteMany({ where: own });
    if (hidden && !curse) await addCurse(tx, campaignId, characterId, trueRow, hidden);
    return {
      body: {
        message: 'Item identified', how: asked.how, visibleName: secret.visibleName, inventoryIndex: index, item: inventory[index],
        typedAttacks: onSheet ? typedAttacks(sheet, index) : [],
        ...((curse || hidden) && { curse: { ...(curse ?? hidden!), revealed: !!curse } }),
      },
    };
  });
}

// ── Options of a feature in items (rules/effects/imbue.ts) ──

/** The true rows behind a character's unidentified items, for the count of options that are in items: one hidden by the DM still holds its own. */
export const hiddenRows = async (db: Prisma.TransactionClient | typeof prisma, campaignId: string | null, characterId: string): Promise<Array<{ id: string; row: Row }>> =>
  (campaignId ? await db.itemSecret.findMany({ where: { campaignId, characterId, kind: 'unidentified' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }) : []).map((s) => ({ id: s.id, row: rec(s.trueRow) }));

/** A true row that lost its option, or had it moved. */
export const writeHiddenRow = async (tx: Prisma.TransactionClient, id: string, row: Row): Promise<void> => {
  await tx.itemSecret.update({ where: { id }, data: { trueRow: toJson(row) } });
};

/** Forget what an item truly is; the sheet's row stays as the player knows it. */
export async function deleteItemSecret(campaignId: string, characterId: string, secretId: string): Promise<boolean> {
  return (await prisma.itemSecret.deleteMany({ where: { id: secretId, campaignId, characterId } })).count > 0;
}

/**
 * A character entering a campaign leaves behind what other campaigns' DMs kept about its items, as it does the GM's Notes
 * (utils/gmNotes.ts clearGmNotes). What this campaign's DM kept stays: it is back. Inside the transaction that moves it.
 */
export async function dropItemSecretsOfOthers(tx: Prisma.TransactionClient, characterId: string, campaignId: string): Promise<void> {
  await tx.itemSecret.deleteMany({ where: { characterId, campaignId: { not: campaignId } } });
}

// ── Telling ──

const WAY_TOLD: Record<IdentifyWay, string> = {
  dm: '', spell: ' with the Identify spell', rest: ' over a short rest', attuned: ' by attuning to it',
};

/** The chat line of an identified item, said for the sheet: to everyone where every member reads the sheet, else to the DMs alone. Null when sent, else why not. */
export async function tellIdentified(campaignId: string, userId: string, character: Pick<Character, 'id' | 'userId' | 'npc'>, told: { how: IdentifyWay; visibleName: string; trueName: string }): Promise<string | null> {
  const secret = !(await sheetReadByAll(campaignId, character));
  const sent = await sendChatMessage(getSocketInstance(), { campaignId, userId, role: 'GM' }, {
    content: `learns what "${told.visibleName}" is${WAY_TOLD[told.how]}: ${told.trueName}.`, type: 'GM', sheet: { characterId: character.id, secret },
  });
  return sent.ok ? null : sent.error;
}

/** The questions the DMs were sent (`item.identify.asked`), by when, oldest first. In memory: after a restart an item can be asked about again. */
const openQuestions = new Map<string, { at: number; about: string }>();
/** How long an item is not asked about again. Short: the DM's page shows a question for some seconds and keeps none. */
const QUESTION_TTL_MS = 30 * 1000;
const aboutSheet = (campaignId: string, characterId: string): string => JSON.stringify([campaignId, characterId]);
/** Forget every open question (tests). */
export const clearItemQuestions = (): void => openQuestions.clear();

/** `item.secrets.changed`: a DM's open list of this character's entries is out of date. What was asked about its items is answered by the change. */
export const tellSecretsChanged = (campaignId: string, characterId: string): Promise<void> => {
  for (const [key, { about }] of openQuestions) if (about === aboutSheet(campaignId, characterId)) openQuestions.delete(key);
  return bestEffort('item.secrets.changed', () => toGms(getSocketInstance(), campaignId, (s) => s.emit('item.secrets.changed', { characterId })));
};

/**
 * `item.identify.ask`: the DMs are sent a card (`item.identify.asked`), with the entries that carry the row's name; none
 * says it is an ordinary item. The player is answered the same either way, before anything is looked up, and also where the
 * question about that item is open already: then no second card goes out.
 */
export function askToIdentify(io: Server, campaignId: string, userId: string, character: Pick<Character, 'id' | 'name' | 'data'>, asked: IdentifyAsk): { ok: true; asked: true } | { ok: false; error: string } {
  const { inventory } = sheetInventory(character.data);
  if (rec(inventory[asked.inventoryIndex]).name !== asked.name) return { ok: false, error: 'The inventory changed: open the sheet again' };
  const about = aboutSheet(campaignId, character.id);
  const key = JSON.stringify([about, asked.name]);
  const now = Date.now();
  for (const [old, { at }] of openQuestions) {
    if (now - at < QUESTION_TTL_MS) break;
    openQuestions.delete(old);
  }
  if (openQuestions.has(key)) return { ok: true, asked: true };
  const question = { at: now, about };
  openQuestions.set(key, question);
  // No DM was sent it: it is not open, and may be asked again.
  const unasked = () => { if (openQuestions.get(key) === question) openQuestions.delete(key); };
  void (async () => {
    const secrets = await prisma.itemSecret.findMany({ where: { campaignId, characterId: character.id, kind: 'unidentified', visibleName: asked.name }, select: { id: true }, orderBy: { createdAt: 'asc' } });
    const card = { characterId: character.id, characterName: character.name, userId, inventoryIndex: asked.inventoryIndex, name: asked.name, secretIds: secrets.map((s) => s.id) };
    let sent = false;
    await toGms(io, campaignId, (s) => { s.emit('item.identify.asked', card); sent = true; });
    if (!sent) unasked();
  })().catch((error) => { unasked(); logger.warn('item.identify.asked not sent', { err: error }); });
  return { ok: true, asked: true };
}
