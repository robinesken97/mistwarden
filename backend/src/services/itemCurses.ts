// Added for Mistwarden on 2026-12-25.
/**
 * Curses on a 5E character's items (SRD 5.1). One nobody knows of but the DM lies in ItemSecret: in the `trueRow.curse` of an
 * unidentified item (services/itemSecrets.ts), else as an entry of its own, kind `curse`, found by its row's name and library
 * item. It becomes the row's `curse`, which everyone who reads the sheet sees, when its owner attunes the item or puts it on
 * (`revealOn`), or when the DM says so. What a shown curse does to a save is in utils/rules/itemUse.ts.
 *
 * - An unrevealed curse leaves no trace a player could find: setting, changing or removing one writes nothing to the
 *   character (its `updatedAt` would move, and the player's next save would answer 409), and no save is refused for it.
 * - Rows have no id. Where two rows could be meant, nothing is revealed and the DM is told (`item.curse.notice`), as when the
 *   last row an entry could mean is gone: the entry stays, and would be taken for a later item of that name.
 * - Remove Curse: "If the object is a cursed magic item, its curse remains, but the spell breaks its owner's attunement to
 *   the object so it can be removed or discarded." So a lifted curse stays on the row, and binds again once attuned again.
 * - Outside a campaign there is no DM to lift a curse, so its owner's save is judged as the DM's is.
 */

import type { Character, ItemSecret, Prisma } from '@prisma/client';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { toJson } from '../utils/prisma-json';
import { holdCharacter } from '../utils/memberCharacters';
import { curseBroken, itemKey, withStoredCurses, type RowCurse } from '../utils/rules/itemUse';
import { withStoredLore } from '../utils/rules/itemLore';
import { CurseRefSchema, GiveCursedSchema, LiftCurseSchema, RevealCurseSchema, SetCurseSchema, type Curse, type CurseRef, type GiftCurse } from '../validators/itemSecrets';
import { issueMessages } from '../validators/issueMessages';
import type { AuthenticatedFields } from '../websocket/auth';
import { bestEffort, campaignSockets, getSocketInstance } from '../websocket/utils';
import { changeInventory, characterRefusal, cursedAsIs, outcome, plannedGift, sheetInventory, type Refusal } from './itemGive';
import { srdCurse } from './srdCurses';
import { playsSheet } from '../utils/standIns';

type Row = Record<string, unknown>;
type Tx = Prisma.TransactionClient;

const rec = (v: unknown): Row => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : {});
const rowsOf = (sheet: unknown): Row[] => { const { inventory } = rec(sheet); return Array.isArray(inventory) ? inventory.map(rec) : []; };
const invalid = (error: Parameters<typeof issueMessages>[0]) => outcome(400, 'Validation Error', issueMessages(error));

export const CURSE_NOT_FOUND = 'No such curse on this character';
export const ROW_HAS_ANOTHER_NAME = 'The inventory changed: the row at that place has another name now. Load the list again.';
export const NAME_THE_ENTRY = 'Several rows or entries have this name: say which entry is meant with secretId';
export const SHOWS_A_CURSE = 'The item shows a curse already: change that one, by its row';
export const SHOWS_NO_CURSE = 'The item shows no curse that binds';

// ── An entry's curse ──

/** The curse an entry holds, whatever its kind; null for none. */
export function curseOf(secret: Pick<ItemSecret, 'trueRow'>): Curse | null {
  const curse = rec(rec(secret.trueRow).curse);
  return typeof curse.text === 'string' ? (curse as unknown as Curse) : null;
}

/** The curse as a row shows it: when it shows itself is no longer a question. */
export const shownCurse = ({ text, bindsAttunement, bindsWearing }: Curse): RowCurse => ({ text, bindsAttunement, bindsWearing });

/** Every entry but a lore's (services/itemLore.ts), which goes by rules of its own. */
const NOT_LORE = { kind: { not: 'lore' } };

/** Whether an entry may be about a row: a curse's by name and library item, an unidentified item's by the name alone (its row links to what it looks like). */
function means(secret: ItemSecret, row: Row): boolean {
  if (typeof row.name !== 'string') return false;
  const link = secret.kind === 'curse' ? rec(secret.trueRow).libraryItemId : undefined;
  return itemKey(row.name, secret.kind === 'curse' ? row.libraryItemId : undefined) === itemKey(secret.visibleName, link);
}

/** Whether an entry's curse may be this row's: one that shows a curse has its own. */
const hides = (secret: ItemSecret, row: Row): boolean => !row.curse && means(secret, row);

/** An entry for the curse of a row that is not unidentified. */
export const addCurse = (tx: Tx, campaignId: string, characterId: string, row: Row, curse: Curse) => tx.itemSecret.create({
  data: {
    campaignId, characterId, kind: 'curse', visibleName: String(row.name),
    trueRow: toJson({ curse, ...(typeof row.libraryItemId === 'string' && { libraryItemId: row.libraryItemId }) }),
  },
});

/** The curse taken off its entry: an unidentified item stays one. */
async function dropCurse(tx: Tx, secret: ItemSecret): Promise<void> {
  if (secret.kind === 'curse') { await tx.itemSecret.delete({ where: { id: secret.id } }); return; }
  const { curse: _gone, ...trueRow } = rec(secret.trueRow);
  await tx.itemSecret.update({ where: { id: secret.id }, data: { trueRow: toJson(trueRow) } });
}

/** A curse entry as the DM's list shows it, with the rows it may be about now. */
export const curseView = (secret: ItemSecret, inventory: readonly Row[]) => ({
  id: secret.id, kind: secret.kind, visibleName: secret.visibleName, curse: curseOf(secret),
  rows: inventory.flatMap((row, inventoryIndex) => (means(secret, rec(row)) ? [{ inventoryIndex, quantity: rec(row).quantity ?? null }] : [])),
});

/**
 * The curse entry of a row about to be made unidentified, taken out of the table; null for none. Of several rows of the
 * item it is moved only when every one of them has an entry, as nothing tells which row is meant.
 */
export async function takeCurseOf(tx: Tx, campaignId: string, characterId: string, inventory: readonly Row[], row: Row): Promise<Curse | null> {
  const entries = (await tx.itemSecret.findMany({ where: { campaignId, characterId, kind: 'curse' }, orderBy: { createdAt: 'asc' } })).filter((s) => means(s, row));
  if (!entries.length || entries.length < inventory.filter((r) => hides(entries[0], rec(r))).length) return null;
  await dropCurse(tx, entries[0]);
  return curseOf(entries[0]);
}

/** The entries that would be taken for one of the rows just given, for the DM's answer: left over from an item that is gone, or of one just like it. */
export async function entriesTakenFor(campaignId: string, characterId: string, rows: readonly unknown[], except?: string) {
  const entries = await prisma.itemSecret.findMany({ where: { campaignId, characterId, ...NOT_LORE, ...(except && { id: { not: except } }) }, orderBy: { createdAt: 'asc' } });
  return entries.filter((s) => rows.some((row) => means(s, rec(row)))).map(({ id, kind, visibleName }) => ({ id, kind, visibleName }));
}

// ── Setting, changing, removing (the DM) ──

/** An item from the library with a curse its player does not know of: always a row of its own. */
export async function giveCursed(campaignId: string, characterId: string, input: unknown) {
  const parsed = GiveCursedSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const refusal = await characterRefusal(campaignId, characterId);
  if (refusal) return refusal;
  const planned = await plannedGift(campaignId, parsed.data);
  if ('status' in planned) return planned;
  if (srdCurse(planned.itemName)) return outcome(400, 'Validation Error', cursedAsIs(planned.calledName));
  return changeInventory(campaignId, characterId, async (inventory, tx) => {
    inventory.push(planned.row);
    const secret = await addCurse(tx, campaignId, characterId, planned.row, parsed.data.curse);
    return { body: { message: 'Item given', added: true, quantity: planned.row.quantity, secret: curseView(secret, inventory) } };
  });
}

/** The curse a gift given unidentified has: what the DM wrote, a cursed SRD item's own (services/srdCurses.ts) for what they left out; null for none, or the refusal of one without a text. */
export function curseOfGift(itemName: string, asked: GiftCurse): Curse | null | Refusal {
  if (asked === false) return null;
  const own = srdCurse(itemName);
  if (!asked) return own;
  const text = asked.text ?? own?.text;
  if (!text) return outcome(400, 'Validation Error', 'curse.text: the item has no curse of its own, so write what this one says');
  return { bindsAttunement: false, bindsWearing: false, revealOn: 'attune', ...own, ...asked, text };
}

/**
 * The name of a row's item in the library, for what goes by it (srdCurses.ts): of the four cursed SRD items the one its link
 * leads to, whatever the row or a campaign's version is called; else the row's own, without the base it names.
 */
export async function libraryNameOf(tx: Tx, row: Row): Promise<string> {
  const ids = [row.libraryItemId, row.libraryAppliedId].filter((id): id is string => typeof id === 'string');
  const linked = ids.length ? await tx.itemTemplate.findMany({ where: { id: { in: ids } }, select: { name: true } }) : [];
  return linked.find(({ name }) => srdCurse(name))?.name ?? String(row.name).replace(/\s*\([^()]*\)\s*$/, '');
}

/** What a change of a curse did: `character` only where the sheet's own row was written. */
type CurseBody = { message: string; revealed: boolean; id?: string; curse?: unknown };
type CurseChange = Refusal | { status: 200; body: CurseBody } | Awaited<ReturnType<typeof changeInventory<CurseBody>>>;

/**
 * Change the curse `ref` names. A curse the row shows is changed on the sheet (`shown`), as any gift is. An unrevealed one is
 * changed in its entry (`hidden`: the entry, or none yet) with the character's row held and nothing written to it.
 */
async function changeCurse(
  campaignId: string, characterId: string, ref: CurseRef,
  shown: (row: Row) => { row: Row; body: CurseBody },
  hidden: (tx: Tx, entry: ItemSecret | null, row: Row | null) => Promise<Refusal | { status: 200; body: CurseBody }>,
  /** A leftover entry, every row of its name showing a curse of its own, may be changed too: to remove it. */
  leftover = false,
): Promise<CurseChange> {
  const refusal = await characterRefusal(campaignId, characterId);
  if (refusal) return refusal;
  const done = await prisma.$transaction(async (tx) => {
    const held = await holdCharacter(tx, characterId);
    if (held?.campaignId !== campaignId) return outcome(404, 'Not Found', 'Character not found');
    const { inventory } = sheetInventory((await tx.character.findUniqueOrThrow({ where: { id: characterId }, select: { data: true } })).data);
    const entries = await tx.itemSecret.findMany({ where: { campaignId, characterId, ...NOT_LORE }, orderBy: { createdAt: 'asc' } });
    if ('secretId' in ref) {
      const entry = entries.find((s) => s.id === ref.secretId);
      if (!entry) return outcome(404, 'Not Found', CURSE_NOT_FOUND);
      const theirs = inventory.map(rec).filter((r) => means(entry, r));
      if (!leftover && theirs.length > 0 && theirs.every((r) => r.curse)) return outcome(409, 'Conflict', SHOWS_A_CURSE);
      return hidden(tx, entry, null);
    }
    const row = rec(inventory[ref.inventoryIndex]);
    if (row.name !== ref.expectedName) return outcome(409, 'Conflict', ROW_HAS_ANOTHER_NAME);
    if (row.curse) return 'shown' as const;
    const own = entries.filter((s) => means(s, row));
    if (own.length > 1 || (own.length === 1 && inventory.filter((r) => hides(own[0], rec(r))).length > 1)) return outcome(409, 'Conflict', NAME_THE_ENTRY);
    return hidden(tx, own[0] ?? null, row);
  });
  if (done !== 'shown' || 'secretId' in ref) return done as Exclude<typeof done, 'shown'>;
  return changeInventory<CurseBody>(campaignId, characterId, (inventory) => {
    const row = rec(inventory[ref.inventoryIndex]);
    if (row.name !== ref.expectedName || !row.curse) return outcome(409, 'Conflict', ROW_HAS_ANOTHER_NAME);
    const changed = shown(row);
    inventory[ref.inventoryIndex] = changed.row;
    return { body: changed.body };
  });
}

/** Set or change an item's curse. */
export async function setCurse(campaignId: string, characterId: string, input: unknown): Promise<CurseChange> {
  const parsed = SetCurseSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { curse, ...ref } = parsed.data;
  return changeCurse(campaignId, characterId, ref,
    (row) => {
      const next = { ...shownCurse(curse), ...((row.curse as RowCurse).lifted && { lifted: true as const }) };
      return { row: { ...row, curse: next }, body: { message: 'Curse set', revealed: true, curse: next } };
    },
    async (tx, entry, row) => {
      const saved = entry
        ? await tx.itemSecret.update({ where: { id: entry.id }, data: { trueRow: toJson({ ...rec(entry.trueRow), curse }) } })
        : await addCurse(tx, campaignId, characterId, row!, curse);
      return { status: 200, body: { message: 'Curse set', revealed: false, id: saved.id, curse } };
    });
}

/** Take an item's curse away for good, shown or not. */
export async function removeCurse(campaignId: string, characterId: string, input: unknown): Promise<CurseChange> {
  const parsed = CurseRefSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  return changeCurse(campaignId, characterId, parsed.data,
    ({ curse: _gone, ...row }) => ({ row, body: { message: 'Curse removed', revealed: true } }),
    async (tx, entry) => {
      if (!entry || !curseOf(entry)) return outcome(404, 'Not Found', CURSE_NOT_FOUND);
      await dropCurse(tx, entry);
      return { status: 200, body: { message: 'Curse removed', revealed: false } };
    }, true);
}

/** The DM reveals a curse on the row they name. */
export async function revealCurse(campaignId: string, characterId: string, input: unknown) {
  const parsed = RevealCurseSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { secretId, inventoryIndex, expectedName } = parsed.data;
  const refusal = await characterRefusal(campaignId, characterId);
  if (refusal) return refusal;
  return changeInventory(campaignId, characterId, async (inventory, tx) => {
    const secret = await tx.itemSecret.findFirst({ where: { id: secretId, campaignId, characterId } });
    const curse = secret && curseOf(secret);
    if (!curse) return outcome(409, 'Conflict', CURSE_NOT_FOUND);
    const row = rec(inventory[inventoryIndex]);
    if (row.name !== expectedName) return outcome(409, 'Conflict', ROW_HAS_ANOTHER_NAME);
    if (row.curse) return outcome(409, 'Conflict', SHOWS_A_CURSE);
    inventory[inventoryIndex] = { ...row, curse: shownCurse(curse) };
    await dropCurse(tx, secret);
    return { body: { message: 'Curse revealed', inventoryIndex, name: expectedName, curse: shownCurse(curse) } };
  });
}

/** Remove Curse: the attunement ends, an item the curse kept on comes off, and the curse stays with the item. */
export async function liftCurse(campaignId: string, characterId: string, input: unknown) {
  const parsed = LiftCurseSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { inventoryIndex, expectedName } = parsed.data;
  const refusal = await characterRefusal(campaignId, characterId);
  if (refusal) return refusal;
  return changeInventory(campaignId, characterId, (inventory) => {
    const row = rec(inventory[inventoryIndex]);
    if (row.name !== expectedName) return outcome(409, 'Conflict', ROW_HAS_ANOTHER_NAME);
    const curse = row.curse as RowCurse | undefined;
    if (!curse || curse.lifted) return outcome(409, 'Conflict', SHOWS_NO_CURSE);
    const { hand, ...rest } = row;
    const off = curse.bindsWearing && row.equipped === true;
    inventory[inventoryIndex] = { ...rest, ...(hand !== undefined && !off && { hand }), ...(off && { equipped: false }), attuned: false, curse: { ...curse, lifted: true } };
    return { body: { message: 'Curse lifted', inventoryIndex, name: expectedName } };
  });
}

// ── A save of the sheet ──

/** `unclear`: a curse may have shown itself; `gone`: the last row it could be on has another name now; `laidDown`: its item was taken off, given away or used up. */
type Why = 'unclear' | 'gone' | 'laidDown';

type Told =
  | { event: 'revealed'; payload: { inventoryIndex: number; name: string; curse: RowCurse } }
  | { event: 'notice'; payload: { name: string; secretId: string; revealOn: Curse['revealOn']; why: Why } };

export interface CursesOnSave {
  /** The item a shown curse holds and the save would give up: refuse it. */
  broken: string | null;
  /** The rows to store. */
  inventory: Row[];
  /** Takes the entries of the curses revealed out of the table: in the transaction, once the sheet is written. */
  written: (tx: Tx) => Promise<void>;
  /** To tell after the commit (tellCurses). */
  told: Told[];
}

/** Whether fewer of these rows are worn, or at hand at all, than were: one was taken off, given away or used up. */
const laidDown = (was: readonly Row[], now: readonly Row[]): boolean =>
  [(r: Row) => r.equipped === true, (r: Row) => r.quantity !== 0].some((held) => now.filter(held).length < was.filter(held).length);

/**
 * What curses make of a save of a 5E sheet, the character's row locked: `before` is the sheet stored now. `dm`: the save is
 * the DM's; `owner`: the character's owner's, who alone reveals a curse by what they do.
 */
export async function cursesOnSave(
  tx: Tx, { campaignId, characterId, dm, owner }: { campaignId: string | null; characterId: string; dm: boolean; owner: boolean }, before: unknown, after: unknown,
): Promise<CursesOnSave> {
  const [had, sent] = [rowsOf(before), rowsOf(after)];
  const free = dm || campaignId === null;
  const inventory = withStoredCurses(had, free ? sent : withStoredLore(had, sent), free);
  const told: Told[] = [];
  const revealed: ItemSecret[] = [];
  const broken = free ? null : curseBroken(had, sent);
  const entries = campaignId && owner && broken === null ? (await tx.itemSecret.findMany({ where: { campaignId, characterId }, orderBy: { createdAt: 'asc' } })).filter(curseOf) : [];
  for (const secret of entries) {
    const curse = curseOf(secret)!;
    const on = (row: Row | undefined) => row?.[curse.revealOn === 'equip' ? 'equipped' : 'attuned'] === true;
    const was = had.filter((row) => hides(secret, row));
    const now = inventory.flatMap((row, index) => (hides(secret, row) ? [{ row, index }] : []));
    const notice = (why: Why) => told.push({ event: 'notice', payload: { name: secret.visibleName, secretId: secret.id, revealOn: curse.revealOn, why } });
    // No row left it could be on: given away where the sheet has fewer rows, else renamed. Only the DM can say now which item has it.
    if (was.length > 0 && now.length === 0) { notice(sent.length < had.length ? 'laidDown' : 'gone'); continue; }
    if (!dm && laidDown(was, now.map(({ row }) => row))) notice('laidDown');
    if (curse.revealOn === 'dm') continue;
    const [wasOn, nowOn] = [was.filter(on).length, now.filter(({ row }) => on(row)).length];
    if (!(nowOn > wasOn || (was.length === now.length && now.some(({ row }, i) => on(row) && !on(was[i]))))) continue;
    const one = was.length === 1 && now.length === 1 && entries.filter((other) => means(other, now[0].row)).length === 1;
    if (!one) { notice('unclear'); continue; }
    const { row, index } = now[0];
    inventory[index] = { ...row, curse: shownCurse(curse) };
    revealed.push(secret);
    told.push({ event: 'revealed', payload: { inventoryIndex: index, name: String(row.name), curse: shownCurse(curse) } });
  }
  return { broken, inventory, told, written: async (writing) => { for (const secret of revealed) await dropCurse(writing, secret); } };
}

// ── Telling ──

/** To the DMs' sockets in the campaign, and with `sheet` to its players' too. */
export async function toGms(io: Server, campaignId: string, send: (socket: { emit: (event: string, data: unknown) => unknown }) => void, sheet?: { id: string; userId: string }): Promise<void> {
  for (const s of await campaignSockets(io, campaignId)) {
    const { role, userId } = s as unknown as AuthenticatedFields;
    if (role === 'GM' || playsSheet(userId, sheet)) send(s);
  }
}

/** `item.curse.revealed` to the DMs and the character's owner; `item.curse.notice` to the DMs alone: a curse may have shown itself (`unclear`), its last row is gone (`gone`), or its item was laid down (`laidDown`). */
export async function tellCurses(campaignId: string, character: Pick<Character, 'id' | 'name' | 'userId'>, told: readonly Told[]): Promise<void> {
  const whose = { characterId: character.id, characterName: character.name };
  for (const { event, payload } of told) {
    if (event === 'revealed') await bestEffort('item.curse.revealed', () => toGms(getSocketInstance(), campaignId, (s) => s.emit('item.curse.revealed', { ...whose, ...payload }), character));
    else await bestEffort('item.curse.notice', () => toGms(getSocketInstance(), campaignId, (s) => s.emit('item.curse.notice', { ...whose, ...payload })));
  }
}
