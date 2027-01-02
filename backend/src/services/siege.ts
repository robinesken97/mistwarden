// Added for Mistwarden on 2027-01-02.
/**
 * Siege weapons worked by their crew (utils/rules/siegeWeapons.ts): `siege.step` and `siege.undo`.
 *
 * - A step is the next one of the weapon, taken by a creature beside it, on its turn, with its action (counted by
 *   `automation.standardActions` as any action is). With `solo` the creature's later steps of that turn go with the one
 *   action. Outside a fight a step costs nothing. The DM may take one with nobody beside it: then it is the weapon's own.
 * - Firing makes the weapon's attack roll or its targets' saves as an event of the crew's (combatEvents.ts
 *   requestSiegeShot), so the log, real dice, reactions, the automation levels and who sees what are those of any attack.
 *   A door or wall piece is struck through services/structures.ts. An area also takes the objects with a substance in it
 *   and the walls that have hit points.
 * - The weapon remembers its last steps (`siegeLog`). Taken back, the last one is undone: the step and the action, and of a
 *   shot what it did, by the combat event's own Undo (takeBack.ts) or, for a strike at one wall, which has no event, from the step.
 *   Rolls stay in the log. A player takes back their own step, in a fight within its turn; a shot is the DM's to take back.
 * - A weapon the asker is not sent answers as one that is not there, and what a hidden one or a hidden crew does is secret.
 */

import { randomUUID } from 'crypto';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { areaHitFor, areaPath, tokensInArea } from '../utils/areaGeometry';
import { readTokens, toJson } from '../utils/prisma-json';
import { withMapsLocked } from '../utils/mapTokens';
import { attackDamageMode } from '../utils/rules/attackAutomation';
import type { DamageRollPart } from '../utils/rules/effects/damageParts';
import { formatModifier } from '../utils/rules/fifthEdition';
import { nextSiegeStep, SIEGE_LOG_MAX, siegeOf, type SiegeLogEntry, type SiegeShot, type TokenSiege } from '../utils/rules/siegeWeapons';
import { tokenDistanceFt } from '../utils/rules/targetContext';
import { objectFailsSave, objectOf } from '../utils/rules/worldRules';
import { tokenCentre, type GridType } from '../utils/tokenCentre';
import { tokenDisplayName } from '../utils/tokenDisplayName';
import type { WallSegment } from '../types/walls';
import type { SiegeStepRequest, SiegeUndo } from '../validators/siege';
import { getState } from '../websocket/initiativeState';
import { broadcastMapData, type Token } from '../websocket/shared';
import { bestEffort } from '../websocket/utils';
import { answeredOnce, type Repeated } from './answeredOnce';
import { coveredFrame, frameOf } from './areaZones';
import { slotClaim, takeClaim } from './combatCosts';
import { commandFor, releaseCommand, withCommand } from './companionTurn';
import { readEvent, requestSiegeShot, tableMap, type CombatMember, type CombatOutcomeOf } from './combatEvents';
import { rolledToken } from './dice';
import { storedWalls } from './doorLocks';
import { seesWall } from './doorSight';
import { seenBy } from './effects';
import { playersSeeing } from './forcedMove';
import { resendInitiativeState } from './initiative';
import { momentsTakenBack } from './moments';
import { canControlToken } from './permissions';
import { d20sOf, damagePartsOf, dropStrikes, feetToPoint, hittable, nearestOnWall, NO_SUCH_WALL, putOnWalls, restoreStructures, rollSeen, strikeProblem, strikeWall, tellStruck, wallBetween, type Parts, type Struck, type WallChange } from './structures';
import { giveBack } from './turnCosts';
import { campaignSettings, changeEconomy, incapacitatedRefusal, modeOf, surpriseRefusal } from './turnEconomy';
import { damageThrows, typedDamage } from './typedRolls';
import { NOTHING, OVER, TAKEN_BACK, undoEvent } from './takeBack';
import { closeEvent } from './unansweredCards';

const refuse = (error: string) => ({ ok: false as const, error });

export const NO_WEAPON = 'Token not found';
export const NO_STEPS = 'That has no steps to take';
export const WEAPON_BROKEN = 'That weapon is broken';
export const NOT_BESIDE = 'Stand next to the weapon first';
export const MOVED_ON = 'Somebody else has worked the weapon meanwhile: look at it again';
export const NOT_YOUR_TURN = 'Not your turn';
export const NO_TARGET = 'Pick a target first';

/** What `ask` is answered. The weapon's numbers go to who works it; its DC to the DM alone. */
export interface SiegeAsked {
  step: string;
  /** Firing: the attack roll (none for a save), the damage, and how far and how wide. */
  expression?: string;
  damage?: string;
  save?: { ability: string; dc?: number };
  rangeFt?: number; longFt?: number; minFt?: number;
  area?: SiegeShot['area'];
  arc?: true;
  only?: 'structures';
}
export interface SiegeStepped {
  /** How many steps are done now. */
  done: number;
  /** A shot at a creature or an area: its combat event. At a door or wall: what came of it. */
  eventId?: string;
  wall?: Struck;
  warning?: string;
}

type Table = NonNullable<Awaited<ReturnType<typeof tableMap>>>;
interface Shooting { io: Server; member: CombatMember; table: Table; weapon: Token; siege: TokenSiege; shot: SiegeShot; /** Who the shot is by: the crew, or the weapon itself. */ actor: Token; logId: string; data: SiegeStepRequest }

/** The shots on their way, by their step: nothing says yet what they did. */
const firing = new Set<string>();

const once = answeredOnce<CombatOutcomeOf<SiegeStepped | SiegeAsked>>();

/** `siege.step`. Sent again with its `requestId`, the first answer stands: one step, one action, one shot. */
export const stepSiege = (io: Server, member: CombatMember, data: SiegeStepRequest): Promise<CombatOutcomeOf<SiegeStepped | SiegeAsked> & Repeated> =>
  (data.ask ? stepNow(io, member, data) : once(member, data.requestId, () => stepNow(io, member, data)));

async function stepNow(io: Server, member: CombatMember, data: SiegeStepRequest): Promise<CombatOutcomeOf<SiegeStepped | SiegeAsked>> {
  const { campaignId, role, userId } = member;
  const gm = role === 'GM';
  const weapon = (await rolledToken(member, data.tokenId, data.mapId))?.token;
  const siege = siegeOf(weapon);
  const table = siege && await tableMap(campaignId, data.mapId);
  if (!weapon || !siege || !table) return refuse(NO_WEAPON);
  const step = nextSiegeStep(siege);
  if (!step) return refuse(NO_STEPS);
  if (weapon.hp && weapon.hp.current <= 0) return refuse(WEAPON_BROKEN);
  if (siege.done !== data.step) return refuse(MOVED_ON);

  // ── Who takes it ──
  if (!data.crewTokenId && !gm) return refuse(NOT_BESIDE);
  const crew = data.crewTokenId ? (await rolledToken(member, data.crewTokenId, data.mapId))?.token : undefined;
  if (data.crewTokenId && (!crew || crew.type === 'object')) return refuse('Token not found');
  if (crew && !canControlToken(role, crew, userId)) return refuse('Only the creature\'s player or the DM can act with it');
  const ruler = { ...frameOf(table.map), gridType: table.map.gridType as GridType, tokens: [] };
  if (crew && ((crew.layer ?? 'token') !== (weapon.layer ?? 'token') || tokenDistanceFt(crew, weapon, ruler) > Math.max(5, table.map.feetPerSquare))) return refuse(NOT_BESIDE);
  const settings = await campaignSettings(campaignId);
  const state = getState(campaignId);
  const entry = crew && state.active ? state.combatants.find((c) => c.tokenId === crew.id) : undefined;
  const warnings: string[] = [];
  if (crew) {
    const surprised = surpriseRefusal(entry, settings.rules, 'act');
    if (surprised) return refuse(surprised);
    const { refusal, warning } = await incapacitatedRefusal(campaignId, role, crew);
    if (refusal) return refuse(refusal);
    if (warning) warnings.push(warning);
    // A companion acts on its owner's turn as well as on its own.
    if (entry && !gm && state.currentTokenId !== crew.id && (await commandFor(campaignId, role, crew, settings))?.ownerTokenId !== state.currentTokenId) {
      if (modeOf(settings.automation, 'standardActions') === 'auto') return refuse(NOT_YOUR_TURN);
      warnings.push(NOT_YOUR_TURN);
    }
  }

  const fires = step.do === 'fire' && siege.shot;
  const logId = randomUUID();
  const shooting = fires ? { io, member, table, weapon, siege, shot: fires, actor: crew ?? weapon, logId, data } : null;
  const aimed = shooting && (data.target || !data.ask) ? await aimAt(shooting) : null;
  if (aimed && !aimed.ok) return aimed;
  if (data.ask) {
    if (!fires) return { ok: true, step: step.label };
    const { damage, save, rangeFt, longFt, minFt, area, arc, only } = fires;
    return {
      ok: true, step: step.label, ...(!save && { expression: aimed?.expression ?? attackExpression(fires, false) }), damage,
      ...(save && { save: { ability: save.ability, ...(gm && { dc: save.dc }) } }),
      rangeFt, ...(longFt && { longFt }), ...(minFt && { minFt }), ...(area && { area }), ...(arc && { arc }), ...(only && { only }),
    };
  }
  if (aimed) warnings.push(...aimed.warnings);

  // ── What it takes ──
  // One who works it alone goes on with the action their last step of this turn took, up to the shot: loading again is a new one.
  const last = weapon.siegeLog?.at(-1);
  const goesOn = siege.solo && !!entry && last?.crewTokenId === crew!.id && last.turnId === state.turnId && !last.shot;
  const claim = entry && !goesOn ? slotClaim(role, table.map.campaign.gameSystem, settings, 'action', data.spend) : null;
  const taking: ReturnType<typeof takeClaim> = claim ? takeClaim(campaignId, crew!.id, logId, claim) : { ok: true, warnings: [], undo: null };
  // A companion works it at its owner's command (services/companionTurn.ts).
  const counted = taking.ok && claim ? await withCommand(campaignId, role, crew!, settings, data.spend, logId, taking) : taking;
  if (!counted.ok) return refuse(counted.error);
  warnings.push(...counted.warnings);
  const taken: SiegeLogEntry = {
    id: logId, done: siege.done, mapId: data.mapId, userId, crewTokenId: crew?.id ?? null,
    ...(fires && { shot: true as const }), ...(entry && state.turnId && { turnId: state.turnId }), ...(counted.undo && { claimId: logId }),
  };
  const done = fires ? 0 : siege.done + 1;
  const written = await changeWeapon(campaignId, data.mapId, weapon.id, (now) => (now.siege!.done !== data.step || (now.hp && now.hp.current <= 0) ? null
    : { ...now, siege: { ...now.siege!, done }, siegeLog: [...now.siegeLog ?? [], taken].slice(-SIEGE_LOG_MAX) }));
  if (!written) {
    counted.undo?.();
    return refuse(MOVED_ON);
  }

  let fired: CombatOutcomeOf<Pick<SiegeStepped, 'eventId' | 'wall' | 'warning'>> = { ok: true };
  /** It was never fired: the step and the action are as before. */
  const giveUp = async () => {
    await changeWeapon(campaignId, data.mapId, weapon.id, (now) => (now.siegeLog?.at(-1)?.id === logId ? { ...now, siege: { ...now.siege!, done: siege.done }, siegeLog: now.siegeLog.slice(0, -1) } : null));
    if (counted.undo?.()) await resendInitiativeState(io, campaignId);
  };
  if (shooting && aimed) {
    firing.add(logId);
    try {
      fired = await aimed.fire();
    } catch (error) {
      await giveUp();
      throw error;
    } finally {
      firing.delete(logId);
    }
    if (!fired.ok) {
      await giveUp();
      return fired;
    }
    if (fired.warning) warnings.push(fired.warning);
  }
  if (counted.undo) await resendInitiativeState(io, campaignId);
  await sendMap(io, campaignId, data.mapId);
  const said = [...new Set(warnings.map((w) => w.replace(/\.$/, '')))];
  return { ok: true, done, ...(fired.eventId && { eventId: fired.eventId }), ...(fired.wall && { wall: fired.wall }), ...(said.length > 0 && { warning: said.join('. ') }) };
}

/** Change a weapon under its map's lock; null, and nothing written, where it is gone or `change` says so. */
async function changeWeapon(campaignId: string, mapId: string, tokenId: string, change: (token: Token) => Token | null): Promise<Token | null> {
  return withMapsLocked([mapId], async (tx) => {
    const map = await tx.map.findFirst({ where: { id: mapId, campaignId }, select: { tokens: true } });
    const tokens = readTokens(map?.tokens ?? null);
    const at = tokens.findIndex((t) => t.id === tokenId);
    const next = at !== -1 && tokens[at].siege ? change(tokens[at]) : null;
    if (!next) return null;
    tokens[at] = next;
    await tx.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
    return next;
  });
}

/** Write what a shot did into its step, for taking it back. */
const noteShot = (campaignId: string, mapId: string, tokenId: string, logId: string, note: (entry: SiegeLogEntry) => SiegeLogEntry) =>
  changeWeapon(campaignId, mapId, tokenId, (now) => ({ ...now, siegeLog: (now.siegeLog ?? []).map((e) => (e.id === logId ? note(e) : e)) }));

async function sendMap(io: Server, campaignId: string, mapId: string): Promise<void> {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
  if (campaign?.currentMapId === mapId) await broadcastMapData(io, campaignId, { id: mapId });
}

// ── The shot ──

const attackExpression = ({ bonus = 0 }: SiegeShot, far: boolean): string => `${far ? '2d20kl1' : '1d20'}${formatModifier(bonus)}`;

type Aimed = { ok: true; expression?: string; warnings: string[]; fire: () => Promise<CombatOutcomeOf<Pick<SiegeStepped, 'eventId' | 'wall' | 'warning'>>> };

/** The shot at what the request names: refused, or ready to fire. The DM may shoot where a player may not, and is told. */
async function aimAt(s: Shooting): Promise<Aimed | { ok: false; error: string }> {
  const { member, table, weapon, shot, data } = s;
  const { target } = data;
  if (!target) return refuse(NO_TARGET);
  const gm = member.role === 'GM';
  const frame = frameOf(table.map);
  const walls = storedWalls(table.map.wallSegments);
  const from = tokenCentre(weapon, frame);
  const warnings: string[] = [];
  const against = (problem: string): boolean => { if (gm) warnings.push(problem); return !gm; };

  const token = 'tokenId' in target ? (await rolledToken(member, target.tokenId, data.mapId))?.token : undefined;
  const wall = 'wallId' in target ? walls.find((w) => w.id === target.wallId) : undefined;
  if ('tokenId' in target && (!token || token.id === weapon.id)) return refuse('Token not found');
  if ('wallId' in target) {
    const problem = await strikeProblem(member, data.mapId, wall);
    // What lands on an area may be aimed at any wall they see, though it does nothing to that one.
    const aimable = !!wall && !!shot.area && (await seesWall(member, data.mapId, wall));
    if (!wall || (problem && !aimable)) return refuse(problem ?? NO_SUCH_WALL);
  }
  if ('point' in target && !shot.area) return refuse('That weapon is fired at a creature, an object, a door or a wall');
  if (token && shot.only && token.type !== 'object') return refuse('That weapon strikes doors, walls and objects alone');

  const near = wall && nearestOnWall(wall, from);
  const at = token ? tokenCentre(token, frame) : near ? { x: near.x, y: near.y } : (target as { point: { x: number; y: number } }).point;
  if (at.x < 0 || at.y < 0 || at.x > frame.width * frame.gridSize || at.y > frame.height * frame.gridSize) return refuse('That is not on the map');
  const fps = table.map.feetPerSquare;
  const feet = token ? tokenDistanceFt(weapon, token, { ...frame, gridType: table.map.gridType as GridType, tokens: [] }) : feetToPoint(weapon, near?.px ?? Math.hypot(at.x - from.x, at.y - from.y), frame, fps);
  // A hair of leave for what is measured between squares.
  const slack = token ? 0 : 0.05 * fps;
  if (feet > (shot.longFt ?? shot.rangeFt) + slack && against(`That is beyond the ${shot.longFt ?? shot.rangeFt} ft of the weapon`)) return refuse(`That is beyond the ${shot.longFt ?? shot.rangeFt} ft of the weapon`);
  if (shot.minFt && feet < shot.minFt && against(`That is nearer than the ${shot.minFt} ft the weapon needs`)) return refuse(`That is nearer than the ${shot.minFt} ft the weapon needs`);
  if (!shot.arc && wallBetween(from, at, walls, wall?.id) && against('A wall is in the way')) return refuse('A wall is in the way');

  // A hidden weapon or crew shoots for the DMs alone. Its name goes only where every player is sent it by name: the log is read by all.
  const { actor } = s;
  const secret = weapon.visible === false || actor.visible === false;
  const shown = table.map.campaign.currentMapId !== table.map.id || secret || (!weapon.obscured && !weapon.nameHidden && (await playersSeeing(member.campaignId, weapon.id)).every);
  const name = shown ? tokenDisplayName(weapon).slice(0, 60) : null;

  let damage: { expression: string; parts: DamageRollPart[] } = { expression: shot.damage, parts: [{ expression: shot.damage, type: shot.type }] };
  const expression = shot.save ? undefined : attackExpression(shot, feet > shot.rangeFt + slack);
  if (data.typed && (shot.save || data.typed.length !== d20sOf(expression!))) return refuse(shot.save ? 'That weapon makes no attack roll' : 'Type each d20 of the roll');
  if (data.typedDamage) {
    if (!shot.save) return refuse('The damage is asked for once it hits');
    const typed = typedDamage(damageThrows(damage, false), data.typedDamage);
    if (typeof typed === 'string') return refuse(typed);
    damage = { expression: typed.expression, parts: typed.parts };
  }
  const base = { mapId: data.mapId, actorTokenId: actor.id, ...(secret && { secret: true }) };
  const landed = async (changes: WallChange[]) => {
    await noteShot(member.campaignId, data.mapId, weapon.id, s.logId, (e) => ({ ...e, walls: [...e.walls ?? [], ...changes] }));
  };
  const byWeapon = { member, mapId: data.mapId, token: actor, name: name ?? 'Attack', ...(secret && { secret: true }), step: s.logId, landed };

  if (wall && !shot.save) {
    return { ok: true, expression, warnings, fire: async () => {
      const wallHit = await strikeWall(s.io, member, { ...byWeapon, wall, expression: expression!, damage, ...(data.typed && { typed: data.typed }) });
      if (!wallHit.ok) return wallHit;
      const { ok: _ok, ...struck } = wallHit;
      return { ok: true, wall: struck };
    } };
  }
  if (!shot.save) {
    return { ok: true, expression, warnings, fire: async () => {
      const asked = await requestSiegeShot(s.io, member, {
        kind: 'attack', ...base, targetTokenId: token!.id, roll: { expression: expression! }, damage, ...(name && { weapon: { name } }),
        ...(data.cover && { cover: data.cover }), ...(data.typed && { typed: data.typed }),
      });
      return asked.ok ? noteEvent(s, asked) : asked;
    } };
  }
  return { ok: true, warnings, fire: () => fireSave(s, { at, token, walls, wall, damage, name, base, byWeapon }) };
}

async function noteEvent({ member, weapon, data, logId }: Shooting, asked: { eventId: string; warning?: string }) {
  await noteShot(member.campaignId, data.mapId, weapon.id, logId, (e) => ({ ...e, eventId: asked.eventId }));
  return { ok: true as const, eventId: asked.eventId, ...(asked.warning && { warning: asked.warning }) };
}

/** A shot that asks for saves: of everyone in its area, or of the one creature it is aimed at. */
async function fireSave(s: Shooting, { at, token, walls, wall, damage, name, base, byWeapon }: {
  at: { x: number; y: number }; token: Token | undefined; walls: WallSegment[]; wall: WallSegment | undefined; damage: { expression: string; parts: DamageRollPart[] }; name: string | null;
  base: { mapId: string; actorTokenId: string; secret?: boolean }; byWeapon: Parameters<typeof putOnWalls>[1];
}): Promise<CombatOutcomeOf<Pick<SiegeStepped, 'eventId' | 'warning'>>> {
  const { io, member, table, weapon, shot } = s;
  const save = shot.save!;
  const frame = await coveredFrame(prisma, table.map);
  // Aimed at a wall it lands before it, on the weapon's side.
  const from = tokenCentre(weapon, frame);
  const long = Math.hypot(from.x - at.x, from.y - at.y) || 1;
  const nudge = wall ? (frame.gridSize * 0.05) / long : 0;
  const anchor = { x: at.x + (from.x - at.x) * nudge, y: at.y + (from.y - at.y) * nudge };
  const area = shot.area && { shape: shot.area.shape, sizeFt: shot.area.sizeFt, anchorX: anchor.x, anchorY: anchor.y };

  let objects: Token[] = token ? [token] : [];
  if (area) {
    const { outline } = areaPath({ ...area, angle: 0, widthFt: null, exact: false, spellId: 'asked' }, frame);
    const shared = table.tokens.filter((t) => t.id !== weapon.id && (t.layer ?? 'token') === 'token');
    const near = tokensInArea(shared, outline, frame, areaHitFor(area, frame));
    // combat.request's area finds the creatures; objects with a substance are named to it, those the asker is sent.
    const sent = member.role === 'GM' ? null : (await seenBy(member.campaignId, [{ userId: member.userId, role: member.role ?? 'PLAYER' }])).get(member.userId)?.sent;
    objects = near.filter((t) => objectOf(t) && t.visible !== false && (member.role === 'GM' || sent?.has(t.id)));
  }
  const asked = await requestSiegeShot(io, member, {
    kind: 'save', ...base, targetTokenIds: objects.map((t) => t.id), ...(area && { area }), ability: save.ability, damage, ...(name && { action: { name } }),
  }, { dc: save.dc, half: save.half === true });
  if (!asked.ok) return asked;
  // None over no creature: nothing is stored then, and the walls are the step's own to give back.
  const event = await readEvent(member.campaignId, asked.eventId);
  const noted = event ? await noteEvent(s, asked) : { ok: true as const, eventId: asked.eventId, ...(asked.warning && { warning: asked.warning }) };

  // A door or wall fails a Strength or Dexterity save as any object does, and is not touched by another.
  const hit = area && objectFailsSave(save.ability) ? wallsIn(walls, area, frame).filter((w) => hittable(w, member.role) && !(frame.cover && wallBetween(anchor, nearestOnWall(w, anchor), walls, w.id))) : [];
  if (hit.length === 0) return noted;
  const mode = attackDamageMode((await campaignSettings(member.campaignId)).automation);
  let parts: Parts | null = null;
  if (mode !== 'manual') {
    parts = event?.damage?.parts.map((p) => ({ amount: p.amount, type: p.type ?? null })) ?? null;
    // Over no creature nothing was rolled: the walls' damage is.
    if (!parts) {
      const roll = await rollSeen(io, member, byWeapon, { expression: damage.expression, damageParts: damage.parts, kind: 'damage', purpose: `${byWeapon.name} damage`, label: byWeapon.name });
      if (typeof roll !== 'string') parts = damagePartsOf(roll);
    }
  }
  if (parts) await putOnWalls(io, event ? { ...byWeapon, eventId: event.id, landed: undefined } : byWeapon, hit, parts);
  else for (const w of hit) await tellStruck(member.campaignId, { ...byWeapon, wall: w }, { applied: false });
  return noted;
}

/** The walls an area touches. */
function wallsIn(walls: readonly WallSegment[], { shape, sizeFt, anchorX, anchorY }: { shape: 'sphere' | 'cube'; sizeFt: number; anchorX: number; anchorY: number }, frame: { gridSize: number; feetPerSquare: number }): WallSegment[] {
  const px = (sizeFt / frame.feetPerSquare) * frame.gridSize;
  if (shape === 'sphere') return walls.filter((w) => nearestOnWall(w, { x: anchorX, y: anchorY }).px <= px);
  const half = px / 2;
  return walls.filter((w) => {
    // The stretch of the wall within the cube's two sides, one axis after the other.
    let [from, to] = [0, 1];
    for (const [start, run, middle] of [[w.x1, w.x2 - w.x1, anchorX], [w.y1, w.y2 - w.y1, anchorY]]) {
      if (run === 0) { if (Math.abs(start - middle) > half) return false; continue; }
      const [a, b] = [(middle - half - start) / run, (middle + half - start) / run];
      from = Math.max(from, Math.min(a, b));
      to = Math.min(to, Math.max(a, b));
    }
    return from <= to;
  });
}

// ── Taking a step back ──

export const NOTHING_TO_UNDO = 'There is no step to take back';
export const STILL_FLYING = 'That shot has no result yet: wait a moment';
const BY_HAND = 'What that shot changed is no longer kept: give it back by hand';
export const DM_TAKES_BACK = 'Only the DM can take that back now';

/** `siege.undo`: the weapon's last step undone, with its action and all a shot did that can be given back. */
export async function undoSiege(io: Server, member: CombatMember, { mapId, tokenId }: SiegeUndo): Promise<CombatOutcomeOf<{ done: number; warning?: string }>> {
  const { campaignId, role, userId } = member;
  const gm = role === 'GM';
  const weapon = (await rolledToken(member, tokenId, mapId))?.token;
  if (!siegeOf(weapon)) return refuse(NO_WEAPON);
  const last = weapon!.siegeLog?.at(-1);
  // One of a map this one was copied from is that map's.
  if (!last || last.mapId !== mapId) return refuse(NOTHING_TO_UNDO);
  const state = getState(campaignId);
  // A shot is the DM's to take back whatever came of it: an answer that hung on that would tell a player what they hit unseen.
  if (!gm && (last.userId !== userId || last.shot || (last.turnId !== undefined && last.turnId !== state.turnId))) return refuse(DM_TAKES_BACK);
  if (firing.has(last.id)) return refuse(STILL_FLYING);
  const warnings: string[] = [];
  if (last.eventId) {
    const told = await takeBackShot(io, member, last.eventId);
    if (!told.ok) return told;
    if (told.warning) warnings.push(told.warning);
  }
  // Off the weapon, so that of two presses one undoes it.
  let taken: SiegeLogEntry | undefined;
  const written = await changeWeapon(campaignId, mapId, tokenId, (now) => {
    taken = now.siegeLog?.at(-1);
    return taken?.id === last.id ? { ...now, siege: { ...now.siege!, done: last.done }, siegeLog: now.siegeLog!.slice(0, -1) } : null;
  });
  if (!written) return refuse(NOTHING_TO_UNDO);
  // What the crew's features set at it goes as well, on a card too: the action behind it comes back.
  if (last.eventId) await bestEffort('moments.takenBack', () => momentsTakenBack(io, campaignId, last.eventId!));
  dropStrikes(campaignId, last.id);
  await restoreStructures(io, campaignId, mapId, (taken?.walls ?? []) as WallChange[]);
  if (last.claimId && last.crewTokenId && last.turnId === state.turnId) {
    const commanded = releaseCommand(campaignId, last.crewTokenId, last.claimId);
    if (changeEconomy(campaignId, last.crewTokenId, (e) => giveBack(e, last.claimId!)).ok || commanded) await resendInitiativeState(io, campaignId);
  }
  await sendMap(io, campaignId, mapId);
  return { ok: true, done: last.done, ...(warnings.length > 0 && { warning: warnings.join('. ') }) };
}

/**
 * The shot's combat event taken back by the one Undo there is (takeBack.ts), so that what the DM took back on its card is not given back twice: an
 * applied one as it is; one that still waits closes, and what of it had landed goes back, as of one closed before. Refused where that Undo asks for a hand.
 */
async function takeBackShot(io: Server, member: CombatMember, eventId: string): Promise<CombatOutcomeOf<{ warning?: string }>> {
  const now = await readEvent(member.campaignId, eventId);
  if (now?.announced) return refuse('Somebody may still answer that shot: wait a moment');
  const closed = !now || (now.stage !== 'applied' && (await closeEvent(io, member.campaignId, eventId)));
  const undone = await undoEvent(io, member, { eventId }, closed);
  // Cleared from the history with all it kept: the steps before it can still go.
  if (!undone.ok && undone.error === OVER) return { ok: true, warning: BY_HAND };
  if (!undone.ok && undone.error !== NOTHING && undone.error !== TAKEN_BACK) return refuse(undone.error);
  // Its card says it did something, and no target that it was taken back: what it changed is no longer kept (takeBack.ts KEPT_MS).
  const open = now?.targets.filter((t) => !t.takenBack) ?? [];
  if (!undone.ok && undone.error === NOTHING && now?.undoable && (open.length === now.targets.length || open.some((t) => t.damage?.applied && t.damage.amount > 0))) return { ok: true, warning: BY_HAND };
  const after = undone.ok ? await readEvent(member.campaignId, eventId) : null;
  return { ok: true, ...(after?.targets.some((t) => t.leftAsIs) && { warning: 'Something the shot changed was changed again since and stays: see its card' }) };
}
