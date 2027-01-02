// Added for Mistwarden on 2027-01-02.
/**
 * Riding in a fight (SRD 5.1, Mounted Combat; 5E alone). Who rides what is the token's (`mountedOn`, utils/mounts.ts); here is what
 * that means for the rules. Staying in the saddle is services/unseating.ts.
 *
 * - **Who may be a mount:** "a willing creature that is at least one size larger than you". A player can name only a creature
 *   they control, which is its will; one no larger is refused. The DM seats anyone on anything.
 * - **The cost:** half the walking speed to get on or off, once a turn, on the rider's own turn and while the feet are counted
 *   (services/movement.ts reserveRide). A player's mount stands within 5 feet; who gets off in a fight comes to stand beside it.
 *   `economy.set` `undo: { ride: true }` takes it back while the rider has not moved on.
 * - **How the mount acts** (the rider's `mountActs`): `withRider`, a controlled mount, or `alone`, an independent one. Set as the rider
 *   gets on, and read so where it is missing: a creature with a sheet or an Intelligence of 6 or more acts alone, any other with its rider
 *   (utils/mounts.ts actsByNature). The DM changes it, and a player who controls the mount.
 * - **A controlled mount** acts on its rider's turn: the rider's move is then counted on the mount's own speed, and a player may take
 *   only Dash, Disengage and Dodge with it (the DM is told). "The initiative of a controlled mount changes to match yours": it joins the
 *   order where it is not in it, stands right before its rider there, and its own turn passes by itself, so that what ends or begins with a
 *   turn of its own (Dodge, an effect's rounds) still does, just as its rider's turn starts. Getting on gives it a fresh turn: "it can move and act
 *   even on the turn that you mount it".
 * - **An independent mount** "retains its place in the initiative order" and moves on its own turn. Dragged on its rider's turn it counts nothing.
 */

import type { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { readTokens, toJson } from '../utils/prisma-json';
import { withMapsLocked } from '../utils/mapTokens';
import { ledMount, mount, mountRefusal, placesBeside, riderLeading } from '../utils/mounts';
import { GRID_FRAME_SELECT } from '../validators/maps';
import { economyOf, freshEconomy, getState, setState, type CombatantEntry, type CombatState, type TurnEconomy } from '../websocket/initiativeState';
import { broadcastMapData, type Token } from '../websocket/shared';
import { getSocketInstance } from '../websocket/utils';
import { frameOf } from './areaZones';
import { seenBy } from './effects';
import { tellGms } from './falls';
import { bodyWalls, segmentCrosses } from './forcedMove';
import { tokenCentre } from '../utils/tokenCentre';
import { tokenDisplayName } from '../utils/tokenDisplayName';
import { changeEconomy, mapTokens, SIZE_ORDER, sizeOf, type Outcome } from './turnEconomy';

/** What a controlled mount can do on its turn. */
const LED_ACTIONS: ReadonlySet<string> = new Set(['dash', 'disengage', 'dodge', 'standUp']);
export const LED_ONLY = 'A controlled mount can only Dash, Disengage or Dodge';
export const NO_LARGER = 'A mount must be at least one size larger than its rider';

const refuse = (error: string) => ({ ok: false as const, error });

/** Whether the campaign plays by these rules: in any other game system a mount is a coupling of two tokens and no more. */
export async function ridesByRules(campaignId: string, db: Prisma.TransactionClient = prisma): Promise<boolean> {
  const campaign = await db.campaign.findUnique({ where: { id: campaignId }, select: { gameSystem: true } });
  return (campaign?.gameSystem ?? 'FIFTH_EDITION') === 'FIFTH_EDITION';
}

/** Why a player cannot seat the one on the other by size, or null. */
export async function tooSmall(campaignId: string, mapId: string, riderId: string, mountId: string): Promise<string | null> {
  const map = await mapTokens(campaignId, mapId, true);
  const [rider, mounted] = [riderId, mountId].map((id) => map?.tokens.find((t) => t.id === id));
  if (!map || !rider || !mounted) return null;
  const [own, under] = await Promise.all([sizeOf(campaignId, rider, mounted, map), sizeOf(campaignId, mounted, rider, map)]);
  return own && under && SIZE_ORDER.indexOf(under) <= SIZE_ORDER.indexOf(own) ? NO_LARGER : null;
}

/** Whether this creature is a mount that its rider leads in the fight: then it has no turn of its own. */
export const isLed = (tokens: readonly Token[], state: Pick<CombatState, 'combatants'>, tokenId: string | null): boolean => {
  const rider = tokenId ? riderLeading(tokens, tokenId) : undefined;
  return !!rider && state.combatants.some((c) => c.tokenId === rider.id);
};

/** Why a creature may not do this now because its rider leads it, or null. */
export async function ledRefusal(campaignId: string, mapId: string, tokenId: string, action: string): Promise<string | null> {
  const state = getState(campaignId);
  if (!state.active || LED_ACTIONS.has(action) || !(await ridesByRules(campaignId))) return null;
  return isLed((await mapTokens(campaignId, mapId, true))?.tokens ?? [], state, tokenId) ? LED_ONLY : null;
}

/** The tokens of every map of the fight, as stored. */
async function fightTokens(campaignId: string, state: CombatState): Promise<Token[]> {
  const maps = await prisma.map.findMany({ where: { campaignId, id: { in: [...new Set(state.combatants.map((c) => c.mapId))] } }, select: { tokens: true } });
  return maps.flatMap((m) => readTokens(m.tokens));
}

/** The mounts led by a rider of the fight, by token id. One read, for the pass of a turn (services/initiative.ts). */
export async function ledMounts(campaignId: string): Promise<Set<string>> {
  const state = getState(campaignId);
  if (!state.combatants.length || !(await ridesByRules(campaignId))) return new Set();
  const tokens = await fightTokens(campaignId, state);
  return new Set(state.combatants.filter((c) => isLed(tokens, state, c.tokenId)).map((c) => c.tokenId));
}

const entryFor = (token: Token, mapId: string, initiative: number | null): CombatantEntry => ({
  tokenId: token.id, mapId, name: token.name, imageUrl: token.imageUrl || '', initiative, hp: token.characterId ? null : token.hp ?? null,
  type: token.type ?? 'npc', disposition: token.disposition ?? null, characterId: token.characterId ?? null, economy: freshEconomy(),
});

/**
 * Put every led mount right before its rider in the order, with the rider's initiative; one that is not in the order joins it.
 * `fresh`: this one was just mounted. The one whose turn it is stays where it stands. False where nothing changed.
 */
export async function seatInOrder(campaignId: string, fresh?: string): Promise<boolean> {
  if (!getState(campaignId).combatants.length || !(await ridesByRules(campaignId))) return false;
  const tokens = await fightTokens(campaignId, getState(campaignId));
  // From here on nothing waits: the order is changed as it is now.
  const state = getState(campaignId);
  let order = [...state.combatants];
  let changed = false;
  for (const { tokenId } of state.combatants) {
    const mounted = ledMount(tokens, tokenId);
    const rider = order.find((c) => c.tokenId === tokenId)!;
    if (!mounted || (state.active && state.currentTokenId === mounted.id)) continue;
    const held = order.find((c) => c.tokenId === mounted.id);
    const entry = held ? { ...held, initiative: rider.initiative } : entryFor(mounted, rider.mapId, rider.initiative);
    if (fresh === mounted.id) entry.economy = { ...freshEconomy(), reaction: held ? economyOf(held).reaction : false };
    const others = order.filter((c) => c.tokenId !== mounted.id);
    const at = others.indexOf(rider);
    const next = [...others.slice(0, at), entry, ...others.slice(at)];
    if (fresh !== mounted.id && held && held.initiative === rider.initiative && order.indexOf(held) === order.indexOf(rider) - 1) continue;
    order = next;
    changed = true;
  }
  if (changed) setState(campaignId, Object.assign(state, { combatants: order }));
  return changed;
}

/** The tokens that some player who is sent this one is not sent. Read before the map is locked. */
export async function unseenTokens(campaignId: string, tokenId: string, tokens: readonly Token[]): Promise<ReadonlySet<string>> {
  const players = await prisma.campaignMembership.findMany({ where: { campaignId, role: { not: 'GM' } }, select: { userId: true, role: true } });
  const watching = [...(await seenBy(campaignId, players)).values()].filter((s) => s.sent.has(tokenId));
  return new Set(tokens.filter((t) => watching.some((s) => !s.sent.has(t.id))).map((t) => t.id));
}

/**
 * Where a rider that leaves this mount comes to stand: the nearest free place within 5 feet that no wall is before; where there is none it
 * stays where it is. Chosen as the players see the map: a creature of `unseen` takes no place, or the rider's way round it would tell of it. `met`
 * are those it comes to stand with, for the DM (tellMet).
 */
export async function placeBeside(tx: Prisma.TransactionClient, campaignId: string, mapId: string, tokens: readonly Token[], rider: Token, mounted: Token, unseen: ReadonlySet<string>): Promise<{ position: { x: number; y: number }; met: Token[] }> {
  const map = await tx.map.findFirst({ where: { id: mapId, campaignId }, select: { wallSegments: true, feetPerSquare: true, ...GRID_FRAME_SELECT, campaign: { select: { gameSystem: true } } } });
  if (!map) return { position: rider.position, met: [] };
  const frame = { ...frameOf(map, map.campaign.gameSystem), wallSegments: map.wallSegments };
  const walls = await bodyWalls(mapId, frame, map.campaign.gameSystem);
  const others = tokens.filter((t) => t.id !== rider.id && t.id !== mounted.id && t.mountedOn !== mounted.id && t.type !== 'object' && t.layer === rider.layer);
  const from = tokenCentre(mounted, frame);
  const free = (taken: readonly Token[]) => placesBeside(rider, mounted, taken, map).filter((position) => { const to = tokenCentre({ ...rider, position }, frame); return !walls.some((w) => segmentCrosses(from, to, w)); });
  const [position] = free(others.filter((t) => !unseen.has(t.id)));
  if (!position) return { position: rider.position, met: [] };
  const taken = (by: Token) => !free([by]).some((p) => p.x === position.x && p.y === position.y);
  return { position, met: others.filter((t) => unseen.has(t.id) && taken(t)) };
}

/** Tell the DMs whom a rider came to stand with that not every player sees. */
export async function tellMet(campaignId: string, rider: Token, met: readonly Token[]): Promise<void> {
  if (met.length > 0) await tellGms(campaignId, 'Mount', `${tokenDisplayName(rider)} gets off in the space of ${met.map(tokenDisplayName).join(' and ')}, which not every player sees.`, rider.id);
}

/** The order after a rider got on, got off or changed how its mount acts. */
export async function afterRide(campaignId: string, mountedId?: string): Promise<void> {
  if (getState(campaignId).active) await seatInOrder(campaignId, mountedId);
}

/** Take back the getting on or off of this turn: as it was before, with the feet. Refused once the rider or its mount has moved on. */
export async function takeBackRide(campaignId: string, token: Token, mapId: string): Promise<Outcome<{ economy: TurnEconomy }>> {
  const entry = getState(campaignId).combatants.find((c) => c.tokenId === token.id);
  const rode = entry && economyOf(entry).rode;
  if (!rode) return refuse('Already taken back.');
  const written = await withMapsLocked([mapId], async (tx) => {
    const tokens = readTokens((await tx.map.findFirst({ where: { id: mapId, campaignId }, select: { tokens: true } }))?.tokens ?? null);
    const own = tokens.find((t) => t.id === token.id);
    if (!own || own.position.x !== rode.to.x || own.position.y !== rode.to.y) return refuse('It has moved on since.');
    const back = rode.from ? tokens.find((t) => t.id === rode.from) : undefined;
    const alone = tokens.map((t) => (t.id === own.id ? { ...t, mountedOn: null, position: rode.at } : t));
    const refusal = rode.from ? mountRefusal(alone, { ...own, mountedOn: null }, back) : null;
    if (refusal || (back && (back.position.x !== rode.at.x || back.position.y !== rode.at.y))) return refuse('The mount has moved on since.');
    const row = await tx.map.update({ where: { id: mapId }, data: { tokens: toJson(back ? mount(alone, own.id, back.id) : alone) } });
    return { ok: true as const, row };
  });
  if (!written.ok) return written;
  const done = changeEconomy(campaignId, token.id, ({ rode: _rode, ...e }) => ({ ...e, movementFt: Math.max(0, e.movementFt - rode.feet) }));
  await broadcastMapData(getSocketInstance(), campaignId, written.row);
  await afterRide(campaignId);
  return done;
}
