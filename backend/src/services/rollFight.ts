// Added for Mistwarden on 2026-12-22.
/**
 * What a roll made while a fight runs keeps of that fight: the round, whose turn it is and the token that rolled. Read by
 * the server as the roll is made, never taken from the client, and stored in the roll's `breakdown` with who is told
 * what, so the history says what the live copy said, whatever is hidden, shown or renamed later (utils/logVisibility.ts
 * rollFactsSentTo sends it). A member who joins later is on no list and reads the round alone.
 *
 * Whose turn it is goes out as the turn order names it (services/initiative.ts tokensForOrder): the map the table is
 * showing and the role filter, sight left out. The token that rolled goes only to who the map sends it by name, as the
 * roll's own name does (services/dice.ts namedToOf): the order lists a creature in the dark too, and its id on a roll by
 * an "Unknown creature" would say which one that is.
 */

import { prisma } from '../config/database';
import { getState } from '../websocket/initiativeState';
import { readTokens } from '../utils/prisma-json';
import { filterTokensByRole, getSpiritVisibilityBatch } from '../utils/spirit-layer';
import { tokenDisplayName, tokenPublicName, UNKNOWN_CREATURE } from '../utils/tokenDisplayName';
import type { StoredFight } from '../utils/logVisibility';
import { seenBy } from './effects';
import { asHidden, fogCoverOf, FOG_SELECT, partyKnown } from './fogCover';
import { playsToken } from '../utils/standIns';

/** The fight at this moment, copied: a passing turn changes the state in place. */
export interface FightMoment {
  round: number;
  turn: { tokenId: string; mapId: string } | null;
  combatants: Array<{ tokenId: string; characterId: string | null }>;
}

export function fightMoment(campaignId: string): FightMoment | null {
  const state = getState(campaignId);
  if (!state.active) return null;
  const acting = state.combatants.find((c) => c.tokenId === state.currentTokenId);
  return {
    round: state.round,
    turn: acting ? { tokenId: acting.tokenId, mapId: acting.mapId } : null,
    combatants: state.combatants.map((c) => ({ tokenId: c.tokenId, characterId: c.characterId })),
  };
}

/** Who rolled: the token named with the roll (one its roller may name), else the one combatant of the character it was made for. */
export interface FightRoller {
  userId: string;
  tokenId?: string;
  characterId?: string | null;
  /** Who the map sends `tokenId` by name (services/dice.ts namedToOf), where the roll has read it: the map is not read again. */
  namedTo?: string[];
}

export async function storedFight(campaignId: string, moment: FightMoment, by: FightRoller): Promise<StoredFight> {
  const own = by.characterId ? moment.combatants.filter((c) => c.characterId === by.characterId) : [];
  const rolled = by.tokenId ?? (own.length === 1 ? own[0].tokenId : undefined);
  const [campaign, members, turnMap] = await Promise.all([
    prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMap: { select: { id: true, tokens: true, ...FOG_SELECT } } } }),
    prisma.campaignMembership.findMany({ where: { campaignId, role: { not: 'GM' } }, select: { userId: true, role: true } }),
    moment.turn ? prisma.map.findFirst({ where: { id: moment.turn.mapId, campaignId }, select: { id: true, tokens: true, ...FOG_SELECT } }) : null,
  ]);

  // One the painted fog keeps from every player reads as hidden.
  const acting = (turnMap ? await asHidden(campaignId, turnMap, readTokens(turnMap.tokens)) : []).find((t) => t.id === moment.turn?.tokenId);
  const toldTurn: Record<string, string> = {};
  if (acting && turnMap?.id === campaign?.currentMap?.id) {
    const [spirits, cover] = await Promise.all([getSpiritVisibilityBatch(campaignId, members.map((m) => m.userId)), fogCoverOf(campaignId, turnMap)]);
    for (const m of members) {
      const [sent] = filterTokensByRole(partyKnown(cover), [acting], m.role, spirits.get(m.userId) ?? false, m.userId);
      if (sent) toldTurn[m.userId] = tokenDisplayName(sent);
    }
  }

  const token = (campaign?.currentMap ? await asHidden(campaignId, campaign.currentMap, readTokens(campaign.currentMap.tokens)) : []).find((t) => t.id === rolled);
  const toldToken = new Set<string>(by.tokenId ? [by.userId] : []);
  if (token) {
    const seen = by.namedTo ? null : await seenBy(campaignId, members);
    const named = (userId: string) => (by.namedTo ? by.namedTo.includes(userId) : !!seen?.get(userId)?.tokenIds.has(token.id));
    const inPublic = tokenPublicName(token) !== UNKNOWN_CREATURE;
    for (const m of members) if ((inPublic || playsToken(m.userId, token)) && named(m.userId)) toldToken.add(m.userId);
  }

  const name = acting && tokenPublicName(acting);
  return {
    round: moment.round,
    turn: acting && name ? { tokenId: acting.id, name, ...(name !== acting.name && acting.name && { realName: acting.name }) } : null,
    toldTurn,
    ...(rolled && { tokenId: rolled, toldToken: [...toldToken] }),
  };
}
