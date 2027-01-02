// Added for Mistwarden on 2027-01-01.
/**
 * The DM's rest, offered to each player's character (`time.pass` with `rest`): the time has passed for the table, and what
 * the rest gives back on a sheet is its player's to take.
 *
 * - `rest.offer`: one card a character, to who plays it (its owner, a stand-in). Nobody else is told of it.
 * - The rest itself is the sheet's own (PUT /api/characters/:id with `rest`), with what the table rules say of it. A save
 *   that names the card (`restOffer`) counts only while the card is open; any save with that rest closes it. So two
 *   devices, or the card and the sheet's button, are one rest.
 * - `rest.decline`: "Not now". The character can still rest from its sheet.
 * - `rest.over`: the card is closed, on every device of its players.
 *
 * Who gets one: a player's living characters whose token that player is sent on the map the table is on; with none there, the
 * one of them played last: changed last, by more than the time that passed (services/longRest.ts playedAt). The others rest from
 * their sheets.
 *
 * A rest just taken from the sheet, before the DM passed its time, is that rest: no card is sent for it.
 *
 * shortcut: open cards are kept in memory, as roll requests are (services/rollRequests.ts): a card is gone with a server
 * restart, and the sheet's own button remains. That one was taken is stored with the rest (RestCardTaken), so a save whose
 * answer a restart lost counts once.
 */

import { randomUUID } from 'crypto';
import type { Prisma } from '@prisma/client';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import type { RestKind } from '../utils/rules/tableRules';
import { playsSheet, sheetPlayers } from '../utils/standIns';
import type { AuthenticatedFields } from '../websocket/auth';
import { bestEffort, campaignSockets, getSocketInstance, sendSystemMessage, stillInCampaign } from '../websocket/utils';
import { sheetIsDead } from '../utils/rules/hitPoints';
import { seenBy } from './effects';
import { playedAt } from './longRest';
import { playersAmong } from './permissions';
import { sheetReadByAll } from './sheetHp';

type CampaignSocket = Awaited<ReturnType<typeof campaignSockets>>[number];

/** A card nobody answered is dropped (when next read) after this long: another evening's rest is another card. */
export const OFFER_TTL_MS = 4 * 60 * 60 * 1000;
/** A rest the sheet took this long ago at most is the one the DM passes now. */
export const SAME_REST_MS = 30 * 60 * 1000;

/** One character's card, as its players are sent it (`rest.offer`). */
export interface RestOffer { offerId: string; characterId: string; name: string; rest: RestKind }
export interface HeldOffer extends RestOffer { campaignId: string; at: number }

/** The open card of each character: a newer rest takes the older one's place. */
const offers = new Map<string, HeldOffer>();
/** The last rest each character took from its sheet without a card, until the campaign's time passes. */
const taken = new Map<string, { campaignId: string; rest: RestKind; at: number }>();

const sent = ({ offerId, characterId, name, rest }: HeldOffer): RestOffer => ({ offerId, characterId, name, rest });

function openOffer(characterId: string): HeldOffer | undefined {
  const offer = offers.get(characterId);
  if (offer && Date.now() - offer.at > OFFER_TTL_MS) { offers.delete(characterId); return undefined; }
  return offer;
}

/** Forget a campaign's cards (it is deleted), or every campaign's (a restore replaces them all). */
export function clearRestOffers(campaignId?: string): void {
  for (const map of [offers, taken]) for (const [id, held] of map) if (campaignId === undefined || held.campaignId === campaignId) map.delete(id);
}

/** The campaign's time passed: what a sheet rested before belongs to the time before. */
export function forgetTakenRests(campaignId: string): void {
  for (const [id, held] of taken) if (held.campaignId === campaignId) taken.delete(id);
}

/** Whether the rest the DM passes now is the one this character just took from its sheet. */
export function justRested(campaignId: string, characterId: string, rest: RestKind): boolean {
  const last = taken.get(characterId);
  return last?.campaignId === campaignId && last.rest === rest && Date.now() - last.at <= SAME_REST_MS;
}

/** Run `send` for each player's socket at this table. Never throws. */
async function toPlayers(io: Server, campaignId: string, send: (userId: string, socket: CampaignSocket) => void): Promise<void> {
  await bestEffort('rest cards', async () => {
    for (const s of stillInCampaign(await campaignSockets(io, campaignId), campaignId)) {
      const { role, userId } = s as unknown as AuthenticatedFields;
      if (role === 'PLAYER' && userId) send(userId, s);
    }
  });
}

/** The characters that take the DM's rest, as the head of this file says. */
export async function restingCharacters(campaignId: string): Promise<Array<{ id: string; userId: string; name: string }>> {
  const living = (await prisma.character.findMany({ where: { campaignId, gameSystem: 'FIFTH_EDITION' }, select: { id: true, userId: true, name: true, npc: true, data: true, updatedAt: true } }))
    // Unset where nobody marked it: a player's is a character.
    .filter((c) => c.npc !== true && !sheetIsDead(c.data))
    // The one played last comes first.
    .sort((a, b) => playedAt(b) - playedAt(a));
  const owners = await playersAmong(campaignId, [...new Set(living.map((c) => c.userId))]);
  const seen = await seenBy(campaignId, owners.map((userId) => ({ userId, role: 'PLAYER' })));
  return owners.flatMap((userId) => {
    const own = living.filter((c) => c.userId === userId);
    const there = own.filter((c) => seen.get(userId)?.characterIds.has(c.id));
    return there.length > 0 ? there : own.slice(0, 1);
  });
}

/** Offer the rest the DM has just passed to every player's 5E character. Answers how many cards were sent. */
export async function offerRests(io: Server, campaignId: string, rest: RestKind): Promise<number> {
  const characters = await restingCharacters(campaignId);
  const now = Date.now();
  const offered = characters.flatMap((c): Array<{ offer: HeldOffer; players: string[] }> => {
    if (justRested(campaignId, c.id, rest)) return [];
    const offer: HeldOffer = { offerId: randomUUID(), characterId: c.id, name: c.name, rest, campaignId, at: now };
    offers.set(c.id, offer);
    return [{ offer, players: sheetPlayers(c) }];
  });
  forgetTakenRests(campaignId);
  await toPlayers(io, campaignId, (userId, socket) => {
    // One closed while this was on its way is not opened again.
    for (const { offer, players: of } of offered) if (of.includes(userId) && offers.get(offer.characterId) === offer) socket.emit('rest.offer', sent(offer));
  });
  return offered.length;
}

/** Every card offered since then is closed, on every device: the time they belong to has been taken back (services/travelUndo.ts). */
export async function withdrawRests(io: Server, campaignId: string, since: Date): Promise<void> {
  for (const offer of [...offers.values()].filter((o) => o.campaignId === campaignId && o.at >= since.getTime())) {
    offers.delete(offer.characterId);
    await sayOver(io, offer);
  }
}

/** The open cards of a member's characters, sent again after a reconnect. */
export async function openRestOffers(campaignId: string, role: string | undefined, userId: string | undefined): Promise<RestOffer[]> {
  if (role !== 'PLAYER' || !userId) return [];
  const open = [...offers.keys()].flatMap((id) => openOffer(id) ?? []).filter((o) => o.campaignId === campaignId);
  if (open.length === 0) return [];
  const characters = await prisma.character.findMany({ where: { campaignId, id: { in: open.map((o) => o.characterId) } }, select: { id: true, userId: true } });
  return open.filter((o) => playsSheet(userId, characters.find((c) => c.id === o.characterId)) && offers.get(o.characterId) === o).map(sent);
}

/** One answer whether the card is closed, never was, or is another player's: it tells nothing of others. */
export const NO_REST_OFFERED = 'No rest is offered to that character of yours now';

/** "Not now", for who plays the character. */
export async function declineRest(io: Server, actor: { campaignId: string; userId: string; role?: string }, offerId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const mine = (await openRestOffers(actor.campaignId, actor.role, actor.userId)).find((o) => o.offerId === offerId);
  if (!mine) return { ok: false, error: NO_REST_OFFERED };
  const card = offers.get(mine.characterId);
  // Taken or replaced while this was read: that answer stands.
  if (card?.offerId !== offerId) return { ok: false, error: NO_REST_OFFERED };
  offers.delete(mine.characterId);
  await sayOver(io, card);
  return { ok: true };
}

/**
 * The card a sheet's save names, for this rest of this character: still open, its rest taken with it already, or over (put
 * off, replaced, too old, a restart before it was taken). What is stored is asked first: a card stays open until the save that
 * took it has gone through and its route closes it.
 */
export async function cardState(db: Pick<Prisma.TransactionClient, 'restCardTaken'>, offerId: string, characterId: string, campaignId: string | null, rest: RestKind): Promise<'open' | 'taken' | 'over'> {
  if ((await db.restCardTaken.findUnique({ where: { offerId } }))?.characterId === characterId) return 'taken';
  const offer = openOffer(characterId);
  return offer?.offerId === offerId && offer.campaignId === campaignId && offer.rest === rest ? 'open' : 'over';
}

/** Tell a closed card's players, on every device. */
async function sayOver(io: Server, { campaignId, characterId, offerId }: HeldOffer): Promise<void> {
  const owner = await prisma.character.findUnique({ where: { id: characterId }, select: { id: true, userId: true } });
  const players = owner ? sheetPlayers(owner) : [];
  await toPlayers(io, campaignId, (userId, socket) => { if (players.includes(userId)) socket.emit('rest.over', { offerId, characterId }); });
}

/**
 * A sheet's save is this rest: its open card is stored as taken by that save (`tx`), under the character's row lock, so of two
 * saves that name one card the second finds it taken. The card itself is closed once the save has gone through (closeForRest):
 * one that fails may be tried again. Null where the DM passed no such rest.
 */
export async function storeForRest(tx: Prisma.TransactionClient, campaignId: string, characterId: string, rest: RestKind): Promise<HeldOffer | null> {
  const offer = openOffer(characterId);
  if (offer?.campaignId !== campaignId || offer.rest !== rest) return null;
  await tx.restCardTaken.deleteMany({ where: { characterId, takenAt: { lt: new Date(Date.now() - OFFER_TTL_MS) } } });
  // Taken by the save just before this one, whose route has not closed it yet: this rest has no card.
  const { count } = await tx.restCardTaken.createMany({ data: [{ offerId: offer.offerId, characterId }], skipDuplicates: true });
  return count > 0 ? offer : null;
}

/** That save went through: its card is closed (`card`, storeForRest's), or the rest is kept in mind for the DM's that may follow. */
export function closeForRest(campaignId: string, characterId: string, rest: RestKind, card: HeldOffer | null): void {
  if (!card) taken.set(characterId, { campaignId, rest, at: Date.now() });
  else if (offers.get(characterId) === card) offers.delete(characterId);
}

/** The rest is saved: its card goes from every device, and the log says who rested. Where not every member reads the sheet, nothing is said. Never throws. */
export async function restTaken(campaignId: string, character: { id: string; name: string; userId: string; npc?: boolean | null }, rest: RestKind, card: HeldOffer | null): Promise<void> {
  await bestEffort('rests.taken', async () => {
    if (card) await sayOver(getSocketInstance(), card);
    if (await sheetReadByAll(campaignId, character)) await sendSystemMessage(campaignId, `${character.name} took a ${rest} rest.`, { action: 'rest', characterId: character.id });
  });
}
