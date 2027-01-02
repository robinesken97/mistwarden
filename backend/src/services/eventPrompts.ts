// Added for Mistwarden on 2026-12-26.
/**
 * Event prompts: the DM lists up to ten moments of their own rules (Campaign.eventPrompts), and the DMs get a card as one
 * happens. A reminder alone: nothing is rolled or applied, and a save or a table a card names is asked for and rolled by the
 * routes there are (`check.request`, POST .../tables/:tableId/roll).
 *
 * The table rule `moralePrompts` (utils/rules/tableRules.ts) adds an entry of its own, Morale check, for a creature no player
 * reads or controls that drops to half its hit points or fewer and stands.
 *
 * Told by the three places hit points change (websocket/handlers/characters.ts, websocket/handlers/damage.ts) and as a turn
 * ends (services/effectClock.ts). Never throws there: a failure is logged and the change stands.
 *
 * The list and the cards are the DMs' alone. The Prisma client leaves the column out of every read (config/prismaClient.ts),
 * so no campaign sent to a player carries it. An entry whose table is gone is read without it.
 *
 * Cards are kept in memory only, the last CARDS_MAX of a campaign, for a DM who joins. More than CARDS_MAX in one go (a
 * Fireball on a crowd) end in one card that counts the rest. The places above do not know which event they belong to, so
 * "in one go" is cards that follow each other within BURST_MS.
 */

import { randomUUID } from 'crypto';
import type { Server } from 'socket.io';
import type { Character, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { extractCharacterHp } from '../utils/characterHp';
import { promptsAfter, type PromptMoment } from '../utils/eventPrompts';
import { readTokens, toJson } from '../utils/prisma-json';
import { tableRulesOf } from '../utils/rules/tableRules';
import { tokenDisplayName } from '../utils/tokenDisplayName';
import { EventPromptListSchema, type EventPrompt, type EventPromptInput } from '../validators/eventPrompts';
import { getState as getCombatState } from '../websocket/initiativeState';
import type { Token } from '../websocket/shared';
import { bestEffort } from '../websocket/utils';
import { toGms } from './itemCurses';
import { optionalPrompts } from './optionalPrompts';
import { sheetReadByAll, sheetReadByPlayers } from './sheetHp';

export const CARDS_MAX = 20;
export const BURST_MS = 1000;

/** Who a card is about. */
export interface PromptedCreature { name: string; characterId?: string; tokenId?: string; mapId?: string }
type Asks = Pick<EventPrompt, 'save' | 'tableId' | 'note'>;

/** `event.prompt`, as the DMs are sent it. The same `id` again takes the earlier card's place. */
export interface EventPromptCard extends Asks {
  id: string;
  /** The labels of every entry the moment called for. */
  labels: string[];
  /** Null on the card that counts the rest. */
  who: PromptedCreature | null;
  /** Where several entries were called for: each with its own; the fields above are then the first of each. */
  entries?: Array<Asks & { label: string }>;
  /** On the card that counts the rest alone: how many cards were not made. */
  more?: number;
  /** The creatures a feature of their summoner would change (services/companions.ts askBoons), which closing the card with `apply` does. */
  boons?: { mapId: string; tokenIds: string[] };
}

// ── The list ──

/** The stored list, none where it cannot be read, each entry without a table that is gone. */
export async function eventPromptsOf(campaignId: string, db: Prisma.TransactionClient | typeof prisma = prisma): Promise<EventPrompt[]> {
  const stored = await db.campaign.findUnique({ where: { id: campaignId }, select: { eventPrompts: true } });
  const parsed = EventPromptListSchema.safeParse(stored?.eventPrompts ?? []);
  if (!parsed.success || parsed.data.length === 0) return [];
  const named = parsed.data.flatMap((p) => p.tableId ?? []);
  const there = new Set(named.length === 0 ? [] : (await db.campaignTable.findMany({ where: { campaignId, id: { in: named } }, select: { id: true } })).map((t) => t.id));
  return withIds(parsed.data).map(({ tableId, ...p }) => (tableId && there.has(tableId) ? { ...p, tableId } : p));
}

/** Each entry with an id, and without an empty note. */
const withIds = (list: readonly EventPromptInput[]): EventPrompt[] => list.map(({ note, ...p }) => ({ ...p, id: p.id ?? randomUUID(), ...(note && { note }) }));

/** Store the whole list. Null where an entry names a table that is not one of this campaign. */
export async function saveEventPrompts(campaignId: string, list: readonly EventPromptInput[]): Promise<EventPrompt[] | null> {
  const prompts = withIds(list);
  return prisma.$transaction(async (tx) => {
    // The lock the campaign's tables are written under (routes/campaignTables.ts): none goes meanwhile.
    await tx.$queryRaw`SELECT id FROM "Campaign" WHERE id = ${campaignId} FOR UPDATE`;
    const named = [...new Set(prompts.flatMap((p) => p.tableId ?? []))];
    if (named.length > 0 && (await tx.campaignTable.count({ where: { campaignId, id: { in: named } } })) !== named.length) return null;
    await tx.campaign.update({ where: { id: campaignId }, data: { eventPrompts: toJson(prompts) }, select: { id: true } });
    return prompts;
  });
}

/** An archive's list for the import's campaign: its tables by their new ids, one the import does not hold left out. An entry that cannot be read, or is one too many, is left out and said (`warn`). */
export function importedEventPrompts(raws: readonly unknown[], newTableIds: ReadonlyMap<string, string>, warn: (text: string) => void): EventPrompt[] {
  const read: EventPromptInput[] = [];
  raws.forEach((raw, i) => {
    const parsed = EventPromptListSchema.safeParse([...read, raw]);
    if (parsed.success) read.push(parsed.data[parsed.data.length - 1]);
    else warn(`Event prompt ${i + 1} of the archive was left out: ${parsed.error.issues[0]?.message ?? 'it could not be read'}.`);
  });
  return withIds(read).map(({ tableId, ...p }) => {
    const table = tableId && newTableIds.get(tableId);
    return table ? { ...p, tableId: table } : p;
  });
}

// ── The cards ──

const held = new Map<string, EventPromptCard[]>();
/** The cards of one go: when the last came, how many were made, and the one that counts the rest. */
const bursts = new Map<string, { at: number; made: number; rest: EventPromptCard | null }>();

/** Forget a campaign's cards (it is deleted), or every campaign's (a restore replaces them all). */
export function clearEventPrompts(campaignId?: string): void {
  for (const map of [held, bursts]) {
    if (campaignId === undefined) map.clear();
    else map.delete(campaignId);
  }
}

/** The cards held for a DM who joins, oldest first; none for anyone else. */
export const openEventPrompts = (campaignId: string, role: string | undefined): readonly EventPromptCard[] => (role === 'GM' ? held.get(campaignId) ?? [] : []);

function cardFor(campaignId: string, prompts: readonly EventPrompt[], who: PromptedCreature): EventPromptCard {
  const now = Date.now();
  const last = bursts.get(campaignId);
  const burst = last && now - last.at <= BURST_MS ? last : { at: now, made: 0, rest: null };
  burst.at = now;
  bursts.set(campaignId, burst);
  const cards = held.get(campaignId) ?? [];
  let card: EventPromptCard;
  if (burst.made < CARDS_MAX) {
    burst.made++;
    const asks = prompts.map(({ label, save, tableId, note }) => ({ label, ...(save && { save }), ...(tableId && { tableId }), ...(note && { note }) }));
    const first = <K extends keyof Asks>(key: K) => asks.find((a) => a[key] !== undefined)?.[key];
    const [save, tableId, note] = [first('save'), first('tableId'), first('note')];
    card = {
      id: randomUUID(), labels: prompts.map((p) => p.label), who,
      ...(save && { save }), ...(tableId && { tableId }), ...(note && { note }), ...(asks.length > 1 && { entries: asks }),
    };
  } else {
    card = { id: burst.rest?.id ?? randomUUID(), labels: [], who: null, more: (burst.rest?.more ?? 0) + 1 };
    burst.rest = card;
  }
  held.set(campaignId, [...cards.filter((c) => c.id !== card.id), card].slice(-CARDS_MAX));
  return card;
}

async function remind(io: Server, campaignId: string, prompts: readonly EventPrompt[], who: PromptedCreature): Promise<void> {
  if (prompts.length === 0) return;
  const card = cardFor(campaignId, prompts, who);
  await toGms(io, campaignId, (s) => s.emit('event.prompt', card));
}

/** One card for creatures that arrived together. */
export async function remindOfBoons(io: Server, campaignId: string, asked: Pick<EventPromptCard, 'labels' | 'who' | 'note' | 'boons'>): Promise<void> {
  const card: EventPromptCard = { id: randomUUID(), ...asked };
  held.set(campaignId, [...(held.get(campaignId) ?? []), card].slice(-CARDS_MAX));
  await toGms(io, campaignId, (s) => s.emit('event.prompt', card));
}

/** What the open card `id` asks to give; undefined for another card, or none. */
export const boonsAsked = (campaignId: string, id: string): EventPromptCard['boons'] => held.get(campaignId)?.find((c) => c.id === id)?.boons;

/** A DM is done with a card: it goes from every DM's page, one no longer held here too. */
export async function closeEventPrompt(io: Server, campaignId: string, id: string): Promise<void> {
  const cards = held.get(campaignId);
  if (cards) held.set(campaignId, cards.filter((c) => c.id !== id));
  await toGms(io, campaignId, (s) => s.emit('event.prompt.close', { id }));
}

// ── The moments ──

type HitPointChange = Omit<Extract<PromptMoment, { kind: 'hitPoints' }>, 'kind' | 'who'>;
type Sheet = Pick<Character, 'id' | 'name' | 'userId' | 'npc'>;

/** A sheet every member reads is a character; any other, the DM's NPC, a creature. */
const kindOf = async (campaignId: string, sheet: Sheet): Promise<PromptMoment['who']> => ((await sheetReadByAll(campaignId, sheet)) ? 'character' : 'creature');

/** The entry the table rule `moralePrompts` adds. */
const MORALE: EventPrompt = { id: 'morale', label: 'Morale check', when: 'half', who: 'creatures', save: { ability: 'wis', dc: 10 }, note: 'On a failure it flees or gives up.', on: true };

/** The DM's list, with the morale check where the table plays it. */
async function hitPromptsOf(campaignId: string): Promise<EventPrompt[]> {
  const list = await eventPromptsOf(campaignId);
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { rules: true } });
  return tableRulesOf(campaign?.rules).moralePrompts ? [...list, MORALE] : list;
}

/** What a change of hit points calls for. No morale check for one that fell, or that a player controls (`led`). */
const afterHit = (prompts: readonly EventPrompt[], who: PromptMoment['who'], change: HitPointChange, led = false): EventPrompt[] =>
  promptsAfter(prompts, { kind: 'hitPoints', who, ...change }).filter((p) => p !== MORALE || (change.after > 0 && !led));

/** A character's own hit points changed. */
export const promptCharacterHit = (io: Server, campaignId: string, sheet: Sheet, change: HitPointChange): Promise<void> => bestEffort('event.prompt', async () => {
  const prompts = await hitPromptsOf(campaignId);
  const who = await kindOf(campaignId, sheet);
  const led = prompts.includes(MORALE) && (await sheetReadByPlayers(campaignId, sheet));
  const called = prompts.length > 0 ? afterHit(prompts, who, change, led) : [];
  // The house rules' cards, for a character (services/optionalPrompts.ts).
  if (who === 'character') called.push(...(await optionalPrompts(campaignId, change)));
  await remind(io, campaignId, called, { characterId: sheet.id, name: sheet.name });
});

/** A card of a house rule about one character (services/optionalPrompts.ts), the DMs' alone. */
export const promptAbout = (io: Server, campaignId: string, prompt: EventPrompt, sheet: Pick<Character, 'id' | 'name'>): Promise<void> => remind(io, campaignId, [prompt], { characterId: sheet.id, name: sheet.name });

/** The hit points of a token without a sheet changed. */
export const promptTokenHit = (io: Server, campaignId: string, mapId: string, token: Pick<Token, 'id' | 'name' | 'controlledBy'>, change: HitPointChange): Promise<void> => bestEffort('event.prompt', async () => {
  await remind(io, campaignId, afterHit(await hitPromptsOf(campaignId), 'creature', change, !!token.controlledBy?.length), { tokenId: token.id, mapId, name: tokenDisplayName(token as Token) });
});

/** A critical hit of a combat event whose damage came to nothing (immunity): no hit points change, so none of the places above tells it. */
export const promptBluntedCritical = (io: Server, campaignId: string, mapId: string, token: Token): Promise<void> => bestEffort('event.prompt', async () => {
  const change = { before: 0, after: 0, max: 0, damage: 0, critical: true };
  const sheet = token.characterId ? await prisma.character.findFirst({ where: { id: token.characterId, campaignId }, select: { id: true, name: true, userId: true, npc: true } }) : null;
  await (sheet ? promptCharacterHit(io, campaignId, sheet, change) : promptTokenHit(io, campaignId, mapId, token, change));
});

/** The turn of this combatant ended. None for one that keeps no hit points. */
export const promptTurnEnd = (io: Server, campaignId: string, tokenId: string | null): Promise<void> => bestEffort('event.prompt', async () => {
  const mapId = tokenId && getCombatState(campaignId).combatants.find((c) => c.tokenId === tokenId)?.mapId;
  if (!mapId) return;
  const prompts = (await eventPromptsOf(campaignId)).filter((p) => p.when === 'turnEnd');
  if (prompts.length === 0) return;
  const map = await prisma.map.findFirst({ where: { id: mapId, campaignId }, select: { tokens: true } });
  const token = map && readTokens(map.tokens).find((t) => t.id === tokenId);
  if (!token) return;
  const sheet = token.characterId ? await prisma.character.findFirst({ where: { id: token.characterId, campaignId }, select: { id: true, name: true, userId: true, npc: true, gameSystem: true, data: true } }) : null;
  const keeps = sheet ? extractCharacterHp(sheet.gameSystem, sheet.data as Record<string, unknown>) !== null : (token.hp?.max ?? 0) > 0;
  if (!keeps) return;
  const who = sheet ? await kindOf(campaignId, sheet) : 'creature';
  await remind(io, campaignId, promptsAfter(prompts, { kind: 'turnEnd', who }), { tokenId: token.id, mapId, name: tokenDisplayName(token as Token), ...(sheet && { characterId: sheet.id }) });
});
