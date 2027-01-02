// Added for Mistwarden on 2026-12-18 (D2).
/**
 * An area its caster moves (`area.move`): Flaming Sphere (SRD 5.1): "As a
 * bonus action, you can move the sphere up to 30 feet. If you ram the sphere
 * into a creature, that creature must make the saving throw against the
 * sphere's damage, and the sphere stops moving this turn."
 *
 * - **Which:** an area of a spell in MOVING_AREAS (by its library spell's
 *   name, else its label), that follows no token.
 * - **Who:** the DM; a player for an area they placed or whose concentration
 *   their character holds, while the session is live.
 * - **Line:** square by square, on a hex map hex by hex (straightPath), from the square its anchor is
 *   in toward the square under `to`, at most the spell's feet (gridFeet, the
 *   map's diagonal rule). It stops before a wall or closed door (a barrier
 *   it would have to pass through; the sphere's hop over a low one is the
 *   DM's, by hand) and at the map's edge.
 * - **Ram:** a square in a creature's space (a token on the token plane that
 *   is no object) stops it in the square before, and the creature meets its
 *   dice and save (areaZones.ts ramDamage, through zoneDamage: the `effects`
 *   automation decides who rolls and whether it applies). It moves no more
 *   this turn: refused until the turn passes.
 * - **Bonus action:** in a fight, a player moves it only on the turn of the
 *   caster's combatant (its concentration's character's token, else a token
 *   of its author's in the fight), whose bonus action (Moonbeam: action) it
 *   spends where the `standardActions` automation marks one; refused once it
 *   is spent, or while the caster is surprised (turnEconomy.ts surpriseRefusal). With neither in the fight, only the DM moves it (P8). A move
 *   that goes nowhere (0 ft, nothing rammed) gives the spent action back.
 * - **Moonbeam** (P8) moves 60 ft and rams nothing: it passes over creatures. The DM moves it at any
 *   time and spends nothing.
 * - **Unseen creature:** a player not sent the creature it stops at (or
 *   rams) is told it stopped `'early'`, with no token id, and a later move
 *   that turn is refused without naming a creature (forcedMove.ts memberSees).
 *
 * A Flaming Sphere stops in the middle of the square it walked to; any other area's anchor moves by the squares it walked, so it keeps its place in its square (on an intersection or a centre).
 */

import type { Server } from 'socket.io';
import type { MapArea } from '@prisma/client';
import { prisma } from '../config/database';
import { readTokens } from '../utils/prisma-json';
import { withMapsLocked } from '../utils/mapTokens';
import { cellAt, cellCentre, cellOnMap, isHexGrid } from '../utils/tokenCentre';
import { gridFeet, straightPath } from '../utils/movementCost';
import { canControlToken, canMoveTokensNow, canReadMap, PAUSED_MOVE_REFUSAL } from './permissions';
import { frameOf, ramDamage, syncZones } from './areaZones';
import { placedMove } from './placedAuras';
import { changesSight, resendAreas } from './mapAreas';
import { asSentence, bodyWalls, memberSees, segmentCrosses } from './forcedMove';
import { campaignSettings, changeEconomy, incapacitatedRefusal, modeOf, spendsSlot, surpriseRefusal, type EconomyActor } from './turnEconomy';
import { resendInitiativeState } from './initiative';
import { getState } from '../websocket/initiativeState';
import { resendSightAfterChange, type Token } from '../websocket/shared';
import type { AreaMoveRequest } from '../validators/movement';
import { playsSheet } from '../utils/standIns';

/**
 * The spells whose area its caster moves, by lower-case name: how far one move reaches, whether it rams (and so stops
 * at a creature; one that does not ram passes over creatures), and what it costs in a fight. SRD 5.1: Flaming Sphere
 * (above); Moonbeam: "On each of your turns after you cast this spell, you can use an action to move the beam up to
 * 60 feet in any direction."
 */
export const MOVING_AREAS: Readonly<Record<string, MovingArea>> = {
  'flaming sphere': { feet: 30, rams: true, cost: 'bonus' },
  moonbeam: { feet: 60, rams: false, cost: 'action' },
};

export interface MovingArea { feet: number; rams: boolean; cost: 'bonus' | 'action' }

type Pt = { x: number; y: number };

export interface AreaMoveResult {
  /** The square it stops in, as token positions count them. */
  to: Pt;
  /** Its new anchor, in map pixels. */
  anchor: Pt;
  movedFt: number;
  /** The creature it rammed, by token id; null to a player not sent it. */
  rammed: string | null;
  /** `'early'` to a player not sent the creature it stopped at. */
  stoppedBy: 'wall' | 'edge' | 'creature' | 'early' | null;
}

/** `reach`: how far one move goes and what it costs in a fight (MOVING_AREAS), for the card's words. */
export type AreaMoveOutcome = { ok: true; result: AreaMoveResult; moved: boolean; reach: MovingArea } | { ok: false; error: string };

const refuse = (error: string): AreaMoveOutcome => ({ ok: false, error: asSentence(error) });

/** Areas that rammed a creature in a fight, by id: the turn they stopped in (`round/token`). Outside a fight a ram stops that move only. */
const stoppedThisTurn = new Map<string, string>();

const turnNow = (campaignId: string): string => {
  const state = getState(campaignId);
  return state.active ? `${state.round}/${state.currentTokenId}` : 'rest';
};

/** The spell an area moves as, or null: its library spell's name, else its label. */
async function movingSpell(area: Pick<MapArea, 'id' | 'spellId' | 'label' | 'casterCharacterId'>): Promise<MovingArea | null> {
  const named = area.spellId ? (await prisma.spellTemplate.findUnique({ where: { id: area.spellId }, select: { name: true } }))?.name : null;
  const own = MOVING_AREAS[(named ?? area.label ?? '').trim().toLowerCase()];
  if (own) return own;
  // One a feature placed moves as the feature says (services/placedAuras.ts), over creatures.
  const placed = await placedMove(area);
  return placed ? { ...placed, rams: false } : null;
}

/**
 * Walk an area from `from` toward `to` (cells), at most `feet`, stopping
 * where the head of this file says. `creatures` are the tokens it may ram.
 */
export function walkArea(
  from: Pt,
  to: Pt,
  feet: number,
  frame: Parameters<typeof cellCentre>[1] & { feetPerSquare: number; diagonalRule?: 'flat' | 'alternating' },
  walls: Parameters<typeof segmentCrosses>[2][],
  creatures: ReadonlyArray<Pick<Token, 'id' | 'position' | 'size'>>,
  rams: boolean,
): { to: Pt; movedFt: number; rammed: string | null; stoppedBy: AreaMoveResult['stoppedBy']; blocker: string | null } {
  const hex = isHexGrid(frame);
  let at = from;
  let rammed: string | null = null;
  let blocker: string | null = null;
  let stoppedBy: AreaMoveResult['stoppedBy'] = null;
  for (const cell of straightPath(from, to, frame)) {
    if (gridFeet(from, cell, frame.feetPerSquare, frame.diagonalRule, frame) > feet) break;
    if (!cellOnMap(cell, frame)) { stoppedBy = 'edge'; break; }
    if (walls.some((w) => segmentCrosses(cellCentre(at, frame), cellCentre(cell, frame), w))) { stoppedBy = 'wall'; break; }
    const hit = rams ? creatures.find((t) => hex ? cell.x === t.position.x && cell.y === t.position.y : cell.x >= t.position.x && cell.x < t.position.x + (t.size?.width ?? 1) && cell.y >= t.position.y && cell.y < t.position.y + (t.size?.height ?? 1)) : undefined;
    if (hit) {
      stoppedBy = 'creature';
      blocker = hit.id;
      rammed = hit.id;
      break;
    }
    at = cell;
  }
  return { to: at, movedFt: gridFeet(from, at, frame.feetPerSquare, frame.diagonalRule, frame), rammed, stoppedBy, blocker };
}

/** Whose it is to move: who concentrates on it, else, of no spell, who placed it by a feature. */
const casterOf = (area: Pick<MapArea, 'concentrationOf' | 'casterCharacterId' | 'spellId'>): string | null => area.concentrationOf ?? (area.spellId ? null : area.casterCharacterId);

/**
 * The combatant whose turn moving it spends: its concentration's character's or creature's token in the fight, else a token in the
 * fight its author controls (the one whose turn it is, where there are several); undefined where neither is in it.
 */
function casterToken(area: MapArea, tokens: readonly Token[], campaignId: string): Token | undefined {
  const fight = getState(campaignId);
  const fighting = new Set(fight.combatants.map((c) => c.tokenId));
  const inFight = tokens.filter((t) => fighting.has(t.id) && t.type !== 'object');
  const pick = (list: Token[]) => list.find((t) => t.id === fight.currentTokenId) ?? list[0];
  const casterId = casterOf(area);
  const concentrating = casterId ? inFight.filter((t) => (t.characterId ?? t.id) === casterId) : [];
  if (concentrating.length > 0) return pick(concentrating);
  const authored = area.authorId ? inFight.filter((t) => canControlToken('PLAYER', t, area.authorId!)) : [];
  return authored.length > 0 ? pick(authored) : undefined;
}

/** Move an area (the head of this file says the rules). */
export async function moveArea(io: Server, actor: EconomyActor, data: AreaMoveRequest): Promise<AreaMoveOutcome> {
  const gm = actor.role === 'GM';
  const map = await prisma.map.findUnique({
    where: { id: data.mapId },
    include: { campaign: { select: { status: true, currentMapId: true, gameSystem: true } } },
  });
  if (!map || map.campaignId !== actor.campaignId || !canReadMap(actor.role, map.id, map.campaign.currentMapId)) return refuse('Map not found');
  const area = await prisma.mapArea.findUnique({ where: { id: data.areaId } });
  if (!area || area.mapId !== map.id || area.kind !== 'area' || (!gm && (area.audience !== 'ALL' || area.hiddenFromPlayers))) return refuse('Area not found');
  if (area.followTokenId) return refuse('This area follows its token');
  const spell = await movingSpell(area);
  if (!spell) return refuse(`Only ${Object.keys(MOVING_AREAS).map((n) => n.replace(/\b\w/g, (c) => c.toUpperCase())).join(' and ')} can be moved by their caster`);
  const tokens = readTokens(map.tokens);
  if (!gm) {
    const casterId = casterOf(area);
    const caster = casterId ? await prisma.character.findFirst({ where: { id: casterId, campaignId: actor.campaignId }, select: { id: true, userId: true } }) : null;
    if (caster ? !playsSheet(actor.userId, caster) : area.authorId !== actor.userId) return refuse('Only its caster or the DM can move this area');
  }
  if (stoppedThisTurn.get(area.id) === turnNow(actor.campaignId)) return refuse(gm ? 'It rammed a creature: it stops moving this turn' : 'It was stopped: it moves no further this turn');

  const frame = { ...frameOf(map, map.campaign.gameSystem), diagonalRule: map.diagonalRule === 'alternating' ? 'alternating' as const : 'flat' as const };
  const walls = await bodyWalls(map.id, { ...frame, wallSegments: map.wallSegments }, map.campaign.gameSystem);
  const target = cellAt(data.to, frame);
  const creaturesOf = (all: readonly Token[]) => all.filter((t) => t.type !== 'object' && (t.layer ?? 'token') === 'token');
  const walk = (all: readonly Token[], from: MapArea) => {
    const start = cellAt({ x: from.anchorX, y: from.anchorY }, frame);
    const walked = walkArea(start, target, spell.feet, frame, walls, creaturesOf(all), spell.rams);
    // A turnEnd area (Flaming Sphere) stands in a square: it stops in the middle of the one it walked to, wherever its anchor lay in the old one.
    // Any other (Moonbeam) travels the squares walked and keeps its place in its square: putting it in the middle of the square it stops in
    // would move it up to half a square more than the feet said.
    const a = cellCentre(start, frame);
    const b = cellCentre(walked.to, frame);
    return { ...walked, anchor: from.damageWhen === 'turnEnd' ? b : { x: from.anchorX + b.x - a.x, y: from.anchorY + b.y - a.y } };
  };

  // What the actor is sent of it: a creature they are not sent stops it 'early', unnamed.
  const sent = async (walked: ReturnType<typeof walk>): Promise<AreaMoveResult> => {
    const { blocker, ...result } = walked;
    if (!blocker || await memberSees(actor.campaignId, actor, blocker)) return result;
    return { ...result, rammed: null, stoppedBy: 'early' };
  };

  if (data.preview) return { ok: true, result: await sent(walk(tokens, area)), moved: false, reach: spell };
  if (!canMoveTokensNow(actor.role, map.campaign.status)) return refuse(PAUSED_MOVE_REFUSAL);

  // In a fight, a player's move is its caster's bonus action (Moonbeam: action) on its own turn; with no caster in the fight, the DM's alone.
  const fight = getState(actor.campaignId);
  /** The combatant whose bonus action (or action) this move spent, to be given back if the area does not move. */
  let spentBy: string | null = null;
  if (!gm && fight.active) {
    const caster = casterToken(area, tokens, actor.campaignId);
    if (!caster) return refuse('Its caster is not in the fight: only the DM can move it now');
    const cost = spell.cost === 'bonus' ? 'a bonus action' : 'an action';
    if (fight.currentTokenId !== caster.id) return refuse(`Moving it is ${cost} on its caster's turn`);
    const { automation, rules } = await campaignSettings(actor.campaignId);
    const surprised = surpriseRefusal(fight.combatants.find((c) => c.tokenId === caster.id), rules, 'act');
    if (surprised) return refuse(surprised);
    const { refusal } = await incapacitatedRefusal(actor.campaignId, actor.role, caster);
    if (refusal) return refuse(refusal);
    if (spendsSlot(modeOf(automation, 'standardActions'), undefined)) {
      const spent = changeEconomy(actor.campaignId, caster.id, (e) => (e[spell.cost] ? `The ${spell.cost === 'bonus' ? 'bonus action' : 'action'} is already used this turn` : { ...e, [spell.cost]: true }));
      if (!spent.ok) return refuse(spent.error);
      spentBy = caster.id;
      await resendInitiativeState(io, actor.campaignId);
    }
  }
  // A move that goes nowhere (0 ft, nothing rammed), finds the area gone, or fails costs nothing: the spent action is given back.
  const giveBack = async () => {
    if (!spentBy) return;
    const back = changeEconomy(actor.campaignId, spentBy, (e) => ({ ...e, [spell.cost]: false }));
    spentBy = null;
    if (back.ok) await resendInitiativeState(io, actor.campaignId);
  };

  const written = await withMapsLocked([map.id], async (tx) => {
    const fresh = await tx.mapArea.findUnique({ where: { id: area.id } });
    const row = await tx.map.findUniqueOrThrow({ where: { id: map.id }, select: { tokens: true } });
    if (!fresh) return null;
    const result = walk(readTokens(row.tokens), fresh);
    if (result.movedFt > 0) await tx.mapArea.update({ where: { id: area.id }, data: { anchorX: result.anchor.x, anchorY: result.anchor.y } });
    return result;
  }).catch(async (error: unknown) => {
    await giveBack();
    throw error;
  });
  if (!written || (written.movedFt === 0 && !written.rammed)) await giveBack();
  if (!written) return refuse('Area not found');
  if (written.movedFt > 0) {
    await resendAreas(actor.campaignId, map.id);
    await syncZones(io, actor.campaignId, map.id);
    if (changesSight(area)) resendSightAfterChange(io, actor.campaignId, map.id);
  }
  if (written.rammed) {
    if (getState(actor.campaignId).active) stoppedThisTurn.set(area.id, turnNow(actor.campaignId));
    const latest = readTokens((await prisma.map.findUnique({ where: { id: map.id }, select: { tokens: true } }))?.tokens);
    const hit = latest.find((t) => t.id === written.rammed);
    const moved = { ...area, anchorX: written.anchor.x, anchorY: written.anchor.y };
    if (hit) await ramDamage(io, actor.campaignId, moved, hit, undefined);
  }
  return { ok: true, result: await sent(written), moved: written.movedFt > 0, reach: spell };
}

/** Forget which areas rammed this turn (tests). */
export function clearRammed(): void {
  stoppedThisTurn.clear();
}
