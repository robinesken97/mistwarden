// Added for Mistwarden on 2027-01-01.
/**
 * Players asked to roll initiative, before a fight starts.
 *
 * Who was asked is a list in the order's own state (`asked`, websocket/initiativeState.ts), so it is stored with it and a restart keeps it.
 * What is open is worked out from it each time, and nothing has to close an ask: one is open while its combatant is in the order without
 * a value, its player has not rolled, and the fight has not started. So a roll, a value the DM rolled or typed, the start and the end each close it.
 *
 * - `initiative.ask`, to each player: their own creatures that still have to roll, all of them each time; an empty list closes the card. Only
 *   creatures that player's copy of the order lists, so one hidden from its own player is not named.
 * - `initiative.missing`, to the GMs: everyone asked who has not rolled.
 *
 * Both go out with the order itself (services/initiative.ts sendInitiativeState), after it, each to a socket only when it changed
 * for that socket; `initiative.request_state`, which a page sends on load and after a reconnect, is answered with what is open.
 */

import { prisma } from '../config/database';
import { playsToken, tokenPlayers } from '../utils/standIns';
import { playerHasRolled, type CombatState } from '../websocket/initiativeState';
import type { Token } from '../websocket/shared';

/** `initiative.ask`: what the player answers with `initiative.roll { tokenId, mapId }` for each. */
export interface InitiativeAsk { tokens: Array<{ tokenId: string; mapId: string; /** What is added to its d20, for real dice; nothing else of a stat block is sent. Left out where nothing is rolled (a fixed score). */ bonus?: number }> }

/** `initiative.missing`: to the GMs alone. `userIds`: who may roll for it, online or not; empty where nobody can now (the token was hidden, or given to nobody). */
export interface InitiativeMissing { tokens: Array<{ tokenId: string; mapId: string; name: string; userIds: string[] }> }

interface Reader { id?: string; userId?: string; role?: string }

/** Whether a player can be asked for a token: somebody plays it, and it is on their map. */
const reachable = (token: Token): boolean => token.visible !== false && tokenPlayers(token).length > 0;

/** Of these tokens of the map the table is on, the ids of those a player of the campaign can roll for. */
export async function playedTokens(campaignId: string, tokens: readonly Token[]): Promise<Set<string>> {
  const users = [...new Set(tokens.flatMap(tokenPlayers))];
  if (users.length === 0) return new Set();
  const members = await prisma.campaignMembership.findMany({ where: { campaignId, role: 'PLAYER', userId: { in: users } }, select: { userId: true } });
  const players = new Set(members.map((m) => m.userId));
  return new Set(tokens.filter((t) => reachable(t) && tokenPlayers(t).some((id) => players.has(id))).map((t) => t.id));
}

/** The combatants asked for that have not rolled. */
export const openAsks = (campaignId: string, state: CombatState) =>
  state.active || !state.asked ? [] : state.combatants.filter((c) => c.initiative === null && state.asked!.includes(c.tokenId) && !playerHasRolled(campaignId, c.tokenId));

/** What each socket was told last, by campaign, as text; a socket not in it has nothing open. */
const told = new Map<string, Map<string, string>>();

/** A socket is gone; none named, every one's (tests). */
export function forgetAsksTold(socketId?: string): void {
  if (socketId === undefined) return told.clear();
  for (const [campaignId, sockets] of told) if (sockets.delete(socketId) && sockets.size === 0) told.delete(campaignId);
}

/** Whether a socket is to be told this: it is news to it, or it asked (`asking`) and something is open. */
function isNews(campaignId: string, reader: Reader, tokens: readonly unknown[], asking: boolean): boolean {
  const sockets = told.get(campaignId);
  const before = reader.id === undefined ? undefined : sockets?.get(reader.id);
  const now = tokens.length > 0 ? JSON.stringify(tokens) : undefined;
  if (reader.id !== undefined) {
    if (now !== undefined) told.set(campaignId, (sockets ?? new Map<string, string>()).set(reader.id, now));
    else if (sockets?.delete(reader.id) && sockets.size === 0) told.delete(campaignId);
  }
  return now !== before || (asking && now !== undefined);
}

/** Tell a player which of their creatures still have to roll. `sent`: the tokens their order lists; `bonusOf`: what each adds to its d20. */
export function tellAsks(campaignId: string, reader: Reader & { emit(event: 'initiative.ask', ask: InitiativeAsk): unknown }, state: CombatState, sent: readonly Token[], asking: boolean, bonusOf: (tokenId: string) => number | undefined = () => undefined): void {
  const own = new Set(reader.role === 'PLAYER' ? sent.filter((t) => playsToken(reader.userId, t)).map((t) => t.id) : []);
  const tokens = openAsks(campaignId, state).filter((c) => own.has(c.tokenId)).map(({ tokenId, mapId }) => ({ tokenId, mapId, bonus: bonusOf(tokenId) }));
  if (isNews(campaignId, reader, tokens, asking)) reader.emit('initiative.ask', { tokens });
}

/** Tell a GM who has not rolled yet. `tokens`: the combatants' as they are now. */
export function tellMissing(campaignId: string, reader: Reader & { emit(event: 'initiative.missing', missing: InitiativeMissing): unknown }, state: CombatState, tokens: readonly Token[], currentMapId: string | null, asking: boolean): void {
  const byId = new Map(tokens.map((t) => [t.id, t]));
  const missing = openAsks(campaignId, state).map(({ tokenId, mapId, name }) => {
    const token = byId.get(tokenId);
    return { tokenId, mapId, name: token?.name ?? name, userIds: token && mapId === currentMapId && reachable(token) ? tokenPlayers(token) : [] };
  });
  if (isNews(campaignId, reader, missing, asking)) reader.emit('initiative.missing', { tokens: missing });
}
