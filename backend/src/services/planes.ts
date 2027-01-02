// Added for Mistwarden on 2027-01-02.
/**
 * A creature on another plane (SRD 5.1, Blink and Etherealness): an effect with `knack: ethereal` takes each token of its creature
 * out of the world while it lasts, a `blink` hook from the end of one turn to the start of the next.
 *
 * Out of the world is the spirit layer (utils/spirit-layer.ts), so what players know of it follows what they are sent: to those who
 * do not see that layer the creature is gone, from the map, the order and every list, and nothing reaches it there but what is on
 * that layer too. The token keeps `away`: the effect that took it, and how far it sees into the world it left (60 feet). The server's alone.
 *
 * It comes back when the effect ends by any path, or the DM puts the token back on the map's layer by hand, to where it stands, or
 * the nearest free place. Blink brings it back within 10 feet of where it left. Etherealness deals 2 force damage for each foot it
 * is moved aside. With `automation.effects` manual nothing crosses: the DM is told.
 */

import type { Server } from 'socket.io';
import type { ActiveEffect } from '@prisma/client';
import { prisma } from '../config/database';
import { readTokens, toJson } from '../utils/prisma-json';
import { meets, nearestFreePlace } from '../utils/freePlace';
import { withMapsLocked } from '../utils/mapTokens';
import { uncouple } from '../utils/mounts';
import { sightLineBlocked } from '../utils/raycasting';
import { cellCentre, hexDistance, isHexGrid, type GridFrame } from '../utils/tokenCentre';
import { readEffects, type Effect } from '../utils/rules/effects/model';
import { hiddenByInvisibility } from '../utils/tokenMask';
import { tokenDisplayName } from '../utils/tokenDisplayName';
import type { WallSegment } from '../types/walls';
import { broadcastMapData, type Token } from '../websocket/shared';
import { bestEffort, getSocketInstance } from '../websocket/utils';
import type { Side } from '../utils/rules/effects/aura';
import { tellGms } from './falls';
import { sidesForSight } from './sides';
import { onTokenMoved, type TokenMovedEvent } from './tokenMoved';
// Cycles (each reaches this file), used at call time only.
import { frameOf, syncZones } from './areaZones';
import { campaignEffectsMode, resendEffects } from './effects';
import { resendInitiativeState } from './initiative';
import { dealTo } from './spellResults';

/** "You can see and hear the plane you originated from ... up to a range of 60 feet." */
const SEES_FT = 60;
/** Blink: "an unoccupied space ... within 10 feet of the space you vanished from." */
const BLINK_FT = 10;

type Row = Pick<ActiveEffect, 'id' | 'campaignId' | 'targetCharacterId' | 'targetTokenId' | 'sourceCharacterId' | 'effect'>;
const effectOf = (row: Pick<ActiveEffect, 'effect'>): Effect | undefined => readEffects([row.effect])?.[0];
const ethereal = (effect: Effect | undefined): boolean => !!effect && !effect.off && effect.modifiers.some((m) => m.kind === 'knack' && m.does === 'ethereal');
const blinks = (effect: Effect | undefined): boolean => !!effect?.hooks?.some((h) => 'blink' in h.action);
/** Whether an effect took a token to another plane: it is in the world no more. Not one a field without magic hides (antimagic.ts). */
export const isAway = (token: Pick<Token, 'layer' | 'away'>): boolean => token.layer === 'spirit' && !!token.away;

/** Whether an effect takes its creature to another plane, now or at a turn. */
export const crosses = (row: Pick<ActiveEffect, 'effect'>): boolean => { const effect = effectOf(row); return ethereal(effect) || blinks(effect); };

const isOf = (row: Row) => (t: Token): boolean => (row.targetCharacterId ? t.characterId === row.targetCharacterId : t.id === row.targetTokenId);

/** Everyone gets the map, the order and the effects as they may see them now. */
async function tellAll(io: Server, campaignId: string, mapIds: readonly string[]): Promise<void> {
  for (const id of mapIds) {
    await broadcastMapData(io, campaignId, { id });
    // Who is away is in none of the world's zones, and who is back is in those it stands in.
    await syncZones(io, campaignId, id);
  }
  await resendInitiativeState(io, campaignId);
  await resendEffects(campaignId, io);
}

/** Take the creature of an effect out of the world; whether any token went. */
export async function goAway(io: Server, row: Row): Promise<boolean> {
  const mine = isOf(row);
  const maps = (await prisma.map.findMany({ where: { campaignId: row.campaignId }, select: { id: true, tokens: true } })).filter((m) => readTokens(m.tokens).some((t) => mine(t) && t.layer !== 'spirit'));
  if (maps.length === 0) return false;
  await withMapsLocked(maps.map((m) => m.id), async (tx) => {
    for (const { id } of maps) {
      const map = await tx.map.findUnique({ where: { id }, select: { tokens: true, feetPerSquare: true } });
      if (!map) continue;
      let tokens = readTokens(map.tokens);
      for (const t of tokens.filter((k) => mine(k) && k.layer !== 'spirit')) tokens = uncouple(tokens, t.id);
      await tx.map.update({ where: { id }, data: { tokens: toJson(tokens.map((t) => (mine(t) && t.layer !== 'spirit'
        ? { ...t, layer: 'spirit' as const, away: { by: row.id, sees: SEES_FT / (map.feetPerSquare || 5), from: t.position } } : t))) } });
    }
  });
  await tellAll(io, row.campaignId, maps.map((m) => m.id));
  return true;
}

/** Bring back every token an effect took; where each came out. `blink`: no farther than 10 feet from where it left. `undone`: on its own side of every wall, as the DM took the effect back. */
export async function comeBack(io: Server, row: Row, blink = false, undone = false): Promise<Array<{ token: Token; movedFt: number }>> {
  const campaign = await prisma.campaign.findUnique({ where: { id: row.campaignId }, select: { gameSystem: true, rules: true } });
  const taken = (t: Token) => t.away?.by === row.id;
  const maps = (await prisma.map.findMany({ where: { campaignId: row.campaignId }, select: { id: true, tokens: true } })).filter((m) => readTokens(m.tokens).some(taken));
  if (maps.length === 0) return [];
  const shared: Array<[Token, ...Token[]]> = [];
  const back = await withMapsLocked(maps.map((m) => m.id), async (tx) => {
    const came: Array<{ token: Token; movedFt: number }> = [];
    for (const { id } of maps) {
      const map = await tx.map.findUnique({ where: { id } });
      if (!map) continue;
      const frame = frameOf(map, campaign?.gameSystem, campaign?.rules);
      let tokens = readTokens(map.tokens);
      const sides = await sidesForSight(async () => row.campaignId, tokens, tx);
      for (const t of tokens.filter(taken)) {
        const { away, ...rest } = t;
        // Put back by hand already: it stands where the DM left it.
        const put = t.layer === 'spirit' ? placeFor(t, tokens, frame, (map.wallSegments ?? []) as unknown as WallSegment[], sides, blink ? away!.from : undefined, !undone) : t.position;
        const token: Token = { ...rest, layer: 'token', position: put };
        if (t.layer === 'spirit') came.push({ token, movedFt: stepsBetween(t.position, put, frame) * (map.feetPerSquare || 5) });
        tokens = tokens.map((k) => (k.id === t.id ? token : k));
        const on = t.layer === 'spirit' ? standingOn(token, tokens, frame) : [];
        if (on.length > 0) shared.push([token, ...on]);
      }
      await tx.map.update({ where: { id }, data: { tokens: toJson(tokens) } });
    }
    return came;
  });
  await tellAll(io, row.campaignId, maps.map((m) => m.id));
  for (const together of shared) await tellShared(row.campaignId, effectOf(row)?.name ?? 'Plane', together);
  return back;
}

type Spot = { x: number; y: number };
const stepsBetween = (a: Spot, b: Spot, frame: GridFrame): number => (isHexGrid(frame) ? hexDistance(a, b, frame) : Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)));

/** The creatures in the world that stand where this one does. */
const inWorld = (t: Token) => (o: Token): boolean => o.id !== t.id && o.type !== 'object' && o.layer !== 'spirit';
export const standingOn = (t: Token, tokens: readonly Token[], frame: GridFrame): Token[] => tokens.filter((o) => inWorld(t)(o) && meets(t, o, isHexGrid(frame)));

/** One came back onto the place of a creature the players do not see, or no place was free: for the DMs alone, as it names both. */
export const tellShared = (campaignId: string, name: string, [token, ...on]: readonly [Token, ...Token[]]): Promise<void> =>
  tellGms(campaignId, name, `${name}: ${[token, ...on.slice(0, -1)].map(tokenDisplayName).join(', ')} and ${tokenDisplayName(on[on.length - 1])} stand on the same place now. Move one of them, or leave it.`, token.id);

/** Where a token comes back. A creature the players do not see, hidden by the DM or invisible to them (`sides`: sides.ts sidesForSight), takes no space here: the place beside it would tell of it. */
export function placeFor(t: Token, tokens: readonly Token[], frame: GridFrame & { feetPerSquare?: number | null }, walls: WallSegment[], sides: ReadonlyMap<string, Side>, left?: Spot, beyond = true): Spot {
  const others = tokens.filter((o) => inWorld(t)(o) && o.visible !== false && !hiddenByInvisibility(o, sides));
  const reach = BLINK_FT / (frame.feetPerSquare || 5);
  // It wandered farther than the spell lets it come back: from where it vanished, then.
  const from = left && stepsBetween(left, t.position, frame) > reach ? left : t.position;
  const centre = cellCentre(from, frame);
  const walled = (to: Spot) => sightLineBlocked(centre, cellCentre(to, frame), walls);
  return nearestFreePlace({ position: from, size: t.size }, others, frame, walled, left ? reach : undefined, beyond);
}

/** Effects that came into force: those that take their creature away do it now. */
export const startPlanes = (io: Server, campaignId: string, ids: readonly string[]): Promise<void> => bestEffort('effects.planes', async () => {
  if (ids.length === 0) return;
  const rows = (await prisma.activeEffect.findMany({ where: { campaignId, id: { in: [...ids] }, pending: false } })).filter((r) => ethereal(effectOf(r)));
  for (const row of rows) {
    const { name } = effectOf(row)!;
    if ((await campaignEffectsMode(campaignId)) === 'manual') await tellGms(campaignId, name, `${name}: its creature is on the Ethereal Plane. Move its token to the spirit layer by hand.`, row.targetTokenId ?? undefined);
    else await goAway(io, row);
  }
});

/** Effects that ended: whom they took comes back. `undone`: the DM took them back (services/takeBack.ts), so nobody is hurt by it. */
export const endPlanes = (rows: ReadonlyArray<Row & { pending: boolean }>, undone = false): Promise<void> => bestEffort('effects.planes.end', async () => {
  for (const row of rows.filter((r) => !r.pending && crosses(r))) {
    const effect = effectOf(row)!;
    const io = getSocketInstance();
    for (const { token, movedFt } of await comeBack(io, row, !ethereal(effect), undone)) {
      if (movedFt === 0 || undone || !ethereal(effect)) continue;
      const damage = 2 * movedFt;
      const applied = (await campaignEffectsMode(row.campaignId)) === 'auto' && (await dealTo(io, row.campaignId, row, damage, 'force'));
      await tellGms(row.campaignId, effect.name, `${effect.name}: ${tokenDisplayName(token)} came back in a taken space and is moved ${movedFt} feet aside. It takes ${damage} force damage${applied ? '' : ': apply it by hand'}.`, token.id);
    }
  }
});

/** The fight is over, and with it the turns: who is away by a `blink` hook has no next turn to come back at, and comes back now. */
export const endBlinks = (io: Server, campaignId: string): Promise<void> => bestEffort('planes.fightOver', async () => {
  for (const row of (await prisma.activeEffect.findMany({ where: { campaignId, pending: false } })).filter((r) => blinks(effectOf(r)))) await comeBack(io, row, true);
});

/** What a `blink` hook does, in words for who is told of the effect (services/effectClock.ts runHook). */
export async function blinkHook(io: Server, row: Row, way: 'away' | 'back', d20: () => number): Promise<string | null> {
  if (way === 'back') {
    const back = await comeBack(io, row, true);
    return back.length > 0 ? 'you are back from the Ethereal Plane' : null;
  }
  const mode = await campaignEffectsMode(row.campaignId);
  if (mode === 'manual') return 'roll a d20. On 11 or higher you vanish to the Ethereal Plane and return at the start of your next turn';
  const rolled = d20();
  if (rolled < 11) return `d20: ${rolled}. You stay`;
  if (mode === 'suggest') return `d20: ${rolled}. You vanish to the Ethereal Plane until your next turn: the DM may move the token to the spirit layer`;
  return (await goAway(io, row)) ? `d20: ${rolled}. You vanish to the Ethereal Plane until your next turn` : `d20: ${rolled}. You are on the Ethereal Plane already`;
}

/** These tokens in the world they left, for a place the effects do not follow them to: a copy of their map, an export. */
export const withoutAway = (tokens: readonly Token[]): Token[] => tokens.map(({ away, ...t }) => ({ ...t, ...(away?.hid && { visible: true }), ...(away && !away.hid && t.layer === 'spirit' && { layer: 'token' as const }) }));

/** Whether an attack or a spell of `actor` cannot reach `target`, as one of the two is away and the other is not. */
export const planesApart = (actor: Token | null | undefined, target: Token): boolean => !!actor && (actor.layer === 'spirit') !== (target.layer === 'spirit') && !!(actor.away ?? target.away);

/** What a creature away sees of the world changes with every step near it, and with its own: the map is sent again, once for a group. Most maps have nobody away: then the tokens the mover read are all that is looked at. */
export async function seesAfterMove({ campaignId, mapId, tokenId, group, tokens }: TokenMovedEvent): Promise<void> {
  if (group && group[0] !== tokenId) return;
  const now = tokens ?? readTokens((await prisma.map.findUnique({ where: { id: mapId }, select: { tokens: true } }))?.tokens);
  if (now.some(isAway)) await broadcastMapData(getSocketInstance(), campaignId, { id: mapId }, 'players');
}

let unhook: (() => void) | null = null;
export function registerPlanes(): () => void {
  unhook ??= onTokenMoved(seesAfterMove);
  return () => { unhook?.(); unhook = null; };
}
