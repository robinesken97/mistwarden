// Added for Mistwarden on 2027-01-02.
/**
 * Whether a player throws a creature's dice themselves, so that no save or check of it is rolled without asking: the campaign
 * rolls at the table (`automation.dice`), or the player has **Roll real dice** on. That switch is each device's own; the page
 * says it with `dice.hand`, and it holds as long as that page is connected.
 */

import { prisma } from '../config/database';
import { readTokens } from '../utils/prisma-json';
import { sheetPlayers, tokenPlayers } from '../utils/standIns';
import type { AuthenticatedFields } from '../websocket/auth';
import { bestEffort, campaignSockets, getSocketInstance } from '../websocket/utils';
import { playersAmong } from './permissions';
import { campaignSettings } from './turnEconomy';

interface Creature { targetCharacterId?: string | null; targetTokenId?: string | null }

/** Whether the dice of this creature are thrown by hand by a player. Never where it is the DM's. One without a sheet has no switch of its own: the campaign's alone. */
export async function throwsRealDice(campaignId: string, { targetCharacterId: characterId, targetTokenId: tokenId }: Creature): Promise<boolean> {
  const atTable = (await campaignSettings(campaignId)).automation.dice === 'table';
  if (!characterId) {
    if (!atTable || !tokenId) return false;
    const token = (await prisma.map.findMany({ where: { campaignId }, select: { tokens: true } })).flatMap((m) => readTokens(m.tokens)).find((t) => t.id === tokenId);
    return token?.type !== 'object' && (await playersAmong(campaignId, tokenPlayers(token))).length > 0;
  }
  const sheet = await prisma.character.findFirst({ where: { id: characterId, campaignId }, select: { id: true, userId: true } });
  const players = sheet ? await playersAmong(campaignId, sheetPlayers(sheet)) : [];
  if (players.length === 0 || atTable) return players.length > 0;
  return (await campaignSockets(getSocketInstance(), campaignId)).some((s) => {
    const { userId, handDice } = s as unknown as AuthenticatedFields;
    return !!userId && players.includes(userId) && handDice?.has(characterId) === true;
  });
}

/** Do what asks a creature's save. Where its player is asked for the number nobody waits for it: the answer may take minutes, and a turn, a move or the next creature goes on. */
export async function goOnWhileAsked(campaignId: string, creature: Creature & { hidden?: boolean }, what: string, work: () => Promise<void>): Promise<void> {
  if (creature.hidden || !(await throwsRealDice(campaignId, creature))) return work();
  void bestEffort(what, work);
}
