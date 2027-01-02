/**
 * Spell areas on a map: placed, erased, cleared, read and sent.
 *
 * One service for every path that changes or sends an area: the live
 * table's events now, and REST and the MCP bridge later, which have no
 * socket of their own. Each change takes the map's lock and sends its
 * broadcast from here, so a caller cannot forget to. Who may place, erase
 * and be sent an area is utils/drawingRules.ts, as for drawings: an area for
 * the GM alone never leaves the server for anyone else, whichever path it
 * takes. Which tokens an area covers is worked out on each screen from the
 * tokens it draws, never here.
 */

import { ChangedOnly } from '../websocket/changedOnly';
import { askedByMember } from './heldEntries';
import { Prisma, type MapArea } from '@prisma/client';
import { prisma } from '../config/database';
import { bestEffort, getSocketInstance, emitToMapReadersAs } from '../websocket/utils';
import { canDraw, drawRefusal, canEraseDrawing, eraseRefusal, drawingSentTo, canReadMap } from './permissions';
import { withMapsLocked } from '../utils/mapTokens';
import { drawingShare } from '../validators/drawings';
import { AREA_LIMITS, AREA_OUTSIDE_MAP_MESSAGE, AREA_SHARE_FULL, areaOutsideMap, hasAttackFields, hasTrapFields, type NewArea, type TrapAttack, type TrapTurn } from '../validators/areas';
import type { MarkupShare } from '../validators/drawingLimits';
import { campaignGmId } from './mapDrawings';
import { SIGHT_EFFECTS, appearSaves, burningSideOf, endAreas, followAnchor, frameOf, syncZones } from './areaZones';
import { dropStaleCrossings } from './areaTriggers';
import { areaSpellName, withSpellCondition } from './areaConditions';
// A cycle (effects.ts imports areaZones.ts, which imports this file), used at call time only.
import { mayName, seenBy } from './effects';
import { anotherAreaOfSpellLies, concentrationRefusal, endConcentrationOfAreas, spellOfArea } from './areaConcentration';
import { areaConcentration } from './creatureConcentration';
import { readTokens } from '../utils/prisma-json';
import { getSpiritVisibilityBatch, wallsSentTo } from '../utils/spirit-layer';
import { turnEndStand } from '../utils/areaGeometry';
import { areaSpells, dispelPlan, dispelledRefusal } from './spellLight';
import { resendSightAfterChange } from '../websocket/shared';
import logger from '../utils/logger';
import { playedBy, playsSheet, playsToken } from '../utils/standIns';

/** An area as the server sends it. */
export interface AreaSent {
  id: string;
  /** Who placed it; null once their account is deleted. */
  authorId: string | null;
  audience: 'ALL' | 'GM';
  shape: string;
  /** Map pixels from the map's top-left corner. */
  anchorX: number;
  anchorY: number;
  /** Radians, clockwise from pointing right. */
  angle: number;
  sizeFt: number;
  widthFt: number | null;
  exact: boolean;
  element: string;
  animated: boolean;
  label: string | null;
  spellId: string | null;
  /** The token it moves with; its anchor is that token's centre. */
  followTokenId: string | null;
  /** Rounds left; null lasts until ended. */
  remainingRounds: number | null;
  /** What it does to creatures inside (areaLimits.ts AREA_EFFECTS). */
  effect: string;
  /** Dice dealt on entering and at the start of a turn inside, as "3d8". */
  damage: string | null;
  damageType: string | null;
  saveAbility: string | null;
  saveDc: number | null;
  /** The condition a failed save gives (services/areaConditions.ts). */
  condition?: string | null;
  /** How long it lasts (areaLimits.ts AREA_CONDITION_LASTS), its rounds, and the ability of the save that ends it. */
  conditionLasts?: string | null;
  conditionRounds?: number | null;
  conditionSave?: string | null;
  /** A wall (a line) that blocks sight, or movement. */
  blocksSight: boolean;
  blocksMovement: boolean;
  /** Its squares are difficult terrain: a move into one costs double. */
  difficultTerrain: boolean;
  /** Feet of movement a foot inside costs (Plant Growth: 4); null: difficultTerrain decides. */
  movementCost: number | null;
  /** When its dice are dealt: `enter`, `moved` (per 5 feet travelled inside) or `turnEnd` (areaLimits.ts AREA_DAMAGE_WHEN). */
  damageWhen: string;
  /** The character, or the stat block creature's token, whose concentration holds it; it ends with that concentration. */
  concentrationOf: string | null;
  /** The caster's character, concentrating or not, to the DM alone: whoever plays it is sent the save DC (areaForReader). */
  casterCharacterId?: string | null;
  /** `area`, or `trigger` (p10): a square that waits for a creature (services/areaTriggers.ts). */
  kind: string;
  /** A trigger's: `any` creature (also where null), or one `kind`, `triggerCreatureType`. */
  triggerFiresOn: string | null;
  triggerCreatureType: string | null;
  /** A trigger's: it is gone once it fired. */
  onceOnly: boolean;
  /** A trigger's: no player is sent it until it fires. */
  hiddenFromPlayers: boolean;
  /** A trigger's: what sets it off, `enter`, `door` (triggerDoorId opened) or `manual` (areaLimits.ts TRIGGER_ON). */
  triggerOn: string;
  triggerDoorId: string | null;
  /** A trigger's burst: every creature within this many feet of its anchor is dealt its dice (Glyph of Warding: 20). */
  burstFt: number | null;
  /** The spell a trigger holds, cast when it fires in place of its dice (Glyph of Warding's spell glyph). */
  storedSpellId: string | null;
  storedSpellName: string | null;
  storedSpellLevel: number | null;
  /** The slot a spell glyph is cast with, when above 3rd: it then holds a spell up to that level. Null: 3rd. */
  glyphSlotLevel: number | null;
  /** A trap's, to the DM alone and on a trigger alone: the DCs to notice, disable and dispel it, whether it is magical, and whether it is disarmed. */
  detectDc?: number | null;
  disableDc?: number | null;
  magical?: boolean | null;
  dispelDc?: number | null;
  disabled?: boolean;
  /** What a trap does as it goes off, to the DM alone and on a trigger alone: its attack rolls, a second kind of damage, what a passed save leaves of each. */
  attack?: TrapAttack | null;
  /** Its place in the initiative order, to the DM alone and on a trigger alone (services/trapTurns.ts). */
  turnOrder?: TrapTurn | null;
  extraDamage?: string | null;
  extraDamageType?: string | null;
  damageOnSave?: string | null;
  extraDamageOnSave?: string | null;
  /** The condition it gives whatever the save says, and the check to get free. */
  conditionAlways?: string | null;
  escapeDc?: number | null;
  escapeAbility?: string | null;
  /** Feet it drops a creature. */
  fallFt?: number | null;
  createdAt: string;
}

// What each area event the server sends carries. The frontend declares the
// same fields, the same ones optional (keepInStep.test.ts).

/** `area:added`: to each reader the area may be sent to, the sender included. */
export interface AreaAddedBroadcast {
  mapId: string;
  area: AreaSent;
  opId?: string;
}

/** `area:removed`: to the readers who had the area. */
export interface AreaRemovedBroadcast {
  mapId: string;
  areaId: string;
  opId?: string;
}

/** `areas:cleared`: to the readers who had any of them; `authorId` for one member's own. */
export interface AreasClearedBroadcast {
  mapId: string;
  authorId?: string;
  opId?: string;
}

/** `areas:state`: a map's areas as the reader may be sent them, oldest first. */
export interface AreasStateBroadcast {
  mapId: string;
  areas: AreaSent[];
}

/** Who asks for a change: the socket's member, or later a REST or bridge caller. */
export interface AreaActor {
  campaignId: string;
  userId: string;
  role: string | undefined;
  /** The caller's label for the change, echoed in its broadcast. */
  opId?: string;
}

/** `anyway`: the refusal is a question, and the same area is placed with `anyway`. */
export type AreaOutcome = { ok: true; id?: string } | { ok: false; error: string; anyway?: true };

export const AREA_MAP_NOT_FOUND = 'Map not found';
export const AREA_NOT_FOUND = 'Area not found';
export const AREA_FOLLOW_NOT_FOUND = 'The token to follow is not on this map';
export const AREA_FOLLOW_NOT_YOURS = 'You can only have an area follow a token you control';
export const AREA_WALL_GM_ONLY = 'Only the DM can place a wall that blocks sight or movement';
export const AREA_TRIGGER_GM_ONLY = 'Only the DM can place a trap';
export const AREA_TRAP_GM_ONLY = 'Only the DM can say how hard a trap is to find and disarm';
export const AREA_ATTACK_GM_ONLY = 'Only the DM can give a trap attacks, a fall, a second kind of damage, or a condition no save prevents';
export const AREA_HIDDEN_GLYPHS_FULL = `This map holds ${AREA_LIMITS.perShare} glyphs players have hidden already. Ask the DM to clear some.`;
export const AREA_TRIGGER_DOOR_NOT_FOUND = 'The door that sets the trap off is not on this scene';

/**
 * Whether a member of this role is sent this area: as a drawing is
 * (drawingSentTo), and a trigger hidden from players to the GM alone until it
 * fires (p10 Q1 a). Every path that sends an area to anyone asks this.
 */
export function areaSentTo(role: string | undefined, area: { audience: string; hiddenFromPlayers: boolean }): boolean {
  return drawingSentTo(role, area) && (role === 'GM' || !area.hiddenFromPlayers);
}

/** The tokens each non-GM member is sent of the campaign's current map, by user id (followSight). */
export type FollowSight = ReadonlyMap<string, ReadonlySet<string>>;

/**
 * The tokens each non-GM member is sent of the campaign's current map (effects.ts seenBy), by user id, for followSentTo; `only` for one member. Null where none of `rows` follows a token.
 */
export async function followSight(campaignId: string, rows: ReadonlyArray<{ followTokenId: string | null }>, only?: { userId: string; role: string }, onMapId?: string): Promise<FollowSight | null> {
  if (!rows.some((r) => r.followTokenId)) return null;
  const members = only
    ? [only]
    : (await prisma.campaignMembership.findMany({ where: { campaignId }, select: { userId: true, role: true } })).map((m) => ({ userId: m.userId, role: String(m.role) }));
  const seen = await seenBy(campaignId, members.filter((m) => m.role !== 'GM'), undefined, onMapId);
  return new Map([...seen].map(([userId, s]) => [userId, s.tokenIds]));
}

/**
 * Whether a reader is sent an area for the token it follows: the GM always, anyone else only where they are sent that
 * token (followSight), so an area never shows where a token is that they are not sent. With areaSentTo on every path that
 * sends an area itself; an area's removal still goes to everyone areaSentTo names, so nobody keeps one that is gone.
 */
export function followSentTo(role: string | undefined, userId: string | undefined, area: { followTokenId: string | null }, sight: FollowSight | null): boolean {
  if (role === 'GM' || !area.followTokenId) return true;
  return !!userId && !!sight?.get(userId)?.has(area.followTokenId);
}

const AREA_ORDER = [{ createdAt: 'asc' }, { id: 'asc' }] as const satisfies Prisma.MapAreaOrderByWithRelationInput[];

/** Whose character cast each of these areas or holds its concentration: character id to its player's user id (null for none). */
export async function casterPlayers(db: Pick<typeof prisma, 'character'> | Prisma.TransactionClient, areas: ReadonlyArray<{ concentrationOf: string | null; casterCharacterId?: string | null }>): Promise<Map<string, string | null>> {
  const ids = [...new Set(areas.flatMap((a) => [a.concentrationOf, a.casterCharacterId]).filter((id): id is string => !!id))];
  if (ids.length === 0) return new Map();
  const rows = await db.character.findMany({ where: { id: { in: ids } }, select: { id: true, userId: true } });
  return new Map(rows.map((r) => [r.id, r.userId]));
}

/**
 * An area as this member is sent it: `concentrationOf` (whose character holds
 * it) goes to the GM, and to a player only for a character they play. Anyone
 * else could learn from it that a caster is there whose token they are not
 * sent (hidden, in the dark, on another plane). Tied to the caster's player,
 * not to sight: sight changes as tokens move, and an area is not sent again
 * when it does.
 *
 * `saveDc` is a target number like the DC of a combat event (combatEventView.ts): it goes to the GM, to a player on their
 * own area or on one a character they play cast or concentrates on (their own spell's; a stand-in's too), and to everyone
 * where the campaign's `playersSeeTargetNumbers` is on (`seeNumbers`); else it is null. `casterCharacterId` names a caster as
 * `concentrationOf` does, and no player needs it: it is the GM's alone.
 */
export function areaForReader<A extends Pick<AreaSent, 'concentrationOf' | 'casterCharacterId' | 'saveDc' | 'authorId'>>(area: A, role: string | undefined, userId: string | undefined, casters: ReadonlyMap<string, string | null>, seeNumbers: boolean): Omit<A, 'casterCharacterId'> {
  if (role === 'GM') return area;
  // What sets a glyph off, its burst and the spell it holds are the GM's, even once it is shown (D3).
  const { casterCharacterId, ...known } = ('triggerOn' in area ? withoutTrapRules({ ...area, ...GLYPH_UNSENT }, userId) : area) as A;
  const plays = (id: string | null | undefined) => { const owner = id && casters.get(id); return !!owner && playsSheet(userId, { id, userId: owner }); };
  const holds = plays(area.concentrationOf);
  const ownSpell = holds || plays(casterCharacterId) || (!!userId && area.authorId === userId);
  const seen = seeNumbers || ownSpell || area.saveDc === null ? known : { ...known, saveDc: null };
  return holds || !seen.concentrationOf ? seen : { ...seen, concentrationOf: null };
}

/** Whether the campaign shows its players the target numbers (Armor Class and DC): the switch `playersSeeTargetNumbers`. */
export async function playersSeeNumbers(db: Pick<typeof prisma, 'campaign'> | Prisma.TransactionClient, campaignId: string): Promise<boolean> {
  return (await db.campaign.findUnique({ where: { id: campaignId }, select: { playersSeeTargetNumbers: true } }))?.playersSeeTargetNumbers === true;
}

/** A trigger's glyph fields as anyone but the GM is sent them: as an area's, which never has them. */
const GLYPH_UNSENT = {
  triggerOn: 'enter', triggerDoorId: null, burstFt: null, storedSpellId: null, storedSpellName: null, storedSpellLevel: null, glyphSlotLevel: null,
} as const satisfies Partial<AreaSent>;

/** What a shown trap deals, its save, whom it waits for and how often, its spell and its rounds, as anyone but the GM is sent them: as those of an area that has none. */
const TRAP_UNSENT = {
  damage: null, damageType: null, saveAbility: null, saveDc: null, triggerFiresOn: null, triggerCreatureType: null, onceOnly: true, spellId: null, remainingRounds: null,
} as const satisfies Partial<AreaSent>;

/**
 * A trigger as a member is sent it: its place, shape, label and look. What it does stays the GM's, and so does that it has a
 * condition or a DC at all, so those fields are left out. A member's own glyph keeps what they gave it: once only and without a
 * DC, as a player places one, so one who was the GM once is not sent the rules of the traps they placed then.
 * That it is disabled does not count: its missing values would tell them so.
 */
function withoutTrapRules<A extends object>(area: A, userId: string | undefined): A {
  const {
    detectDc: _find, disableDc: _disable, magical: _magical, dispelDc: _dispel, disabled: _disabled, turnOrder, attack, extraDamage, extraDamageType, damageOnSave, extraDamageOnSave,
    conditionAlways, escapeDc, escapeAbility, fallFt, ...kept
  } = area as Partial<AreaSent>;
  const deals = [turnOrder, attack, extraDamage, extraDamageType, damageOnSave, extraDamageOnSave, conditionAlways, escapeDc, escapeAbility, fallFt].some((v) => v != null);
  const asPlayersPlace = kept.onceOnly === true && _find == null && _disable == null && _magical == null && _dispel == null && !deals;
  if (kept.kind !== 'trigger' || (!!userId && kept.authorId === userId && asPlayersPlace)) return kept as A;
  const { condition: _c, conditionLasts: _l, conditionRounds: _r, conditionSave: _s, ...shown } = kept;
  return { ...shown, ...TRAP_UNSENT } as unknown as A;
}

/** A stored area as it is sent. */
export function areaSent(row: MapArea): AreaSent {
  return {
    id: row.id,
    authorId: row.authorId,
    audience: row.audience,
    shape: row.shape,
    anchorX: row.anchorX,
    anchorY: row.anchorY,
    angle: row.angle,
    sizeFt: row.sizeFt,
    widthFt: row.widthFt,
    exact: row.exact,
    element: row.element,
    animated: row.animated,
    label: row.label,
    spellId: row.spellId,
    followTokenId: row.followTokenId,
    remainingRounds: row.remainingRounds,
    effect: row.effect,
    damage: row.damage,
    damageType: row.damageType,
    saveAbility: row.saveAbility,
    saveDc: row.saveDc,
    // Only an area that gives a condition carries them.
    ...(row.condition && { condition: row.condition, conditionLasts: row.conditionLasts, conditionRounds: row.conditionRounds, conditionSave: row.conditionSave }),
    blocksSight: row.blocksSight,
    blocksMovement: row.blocksMovement,
    difficultTerrain: row.difficultTerrain,
    movementCost: row.movementCost,
    damageWhen: row.damageWhen,
    concentrationOf: row.concentrationOf,
    ...(row.casterCharacterId && { casterCharacterId: row.casterCharacterId }),
    kind: row.kind,
    triggerFiresOn: row.triggerFiresOn,
    triggerCreatureType: row.triggerCreatureType,
    onceOnly: row.onceOnly,
    hiddenFromPlayers: row.hiddenFromPlayers,
    triggerOn: row.triggerOn,
    triggerDoorId: row.triggerDoorId,
    burstFt: row.burstFt,
    storedSpellId: row.storedSpellId,
    storedSpellName: row.storedSpellName,
    storedSpellLevel: row.storedSpellLevel,
    glyphSlotLevel: row.glyphSlotLevel,
    ...(row.kind === 'trigger' && { detectDc: row.detectDc, disableDc: row.disableDc, magical: row.magical, dispelDc: row.dispelDc, disabled: row.disabled }),
    ...(row.kind === 'trigger' && {
      turnOrder: (row.turnOrder as TrapTurn | null) ?? null,
      attack: (row.attack as TrapAttack | null) ?? null, extraDamage: row.extraDamage, extraDamageType: row.extraDamageType, damageOnSave: row.damageOnSave, extraDamageOnSave: row.extraDamageOnSave,
      conditionAlways: row.conditionAlways, escapeDc: row.escapeDc, escapeAbility: row.escapeAbility, fallFt: row.fallFt,
    }),
    createdAt: row.createdAt.toISOString(),
  };
}

const jsonColumn = (value: unknown) => (value === null ? Prisma.DbNull : (value as Prisma.InputJsonValue));
/** An area as it is written: a JSON column takes no plain null. */
export const areaStored = <A extends { attack: unknown; turnOrder: unknown }>(area: A) => ({ ...area, attack: jsonColumn(area.attack), turnOrder: jsonColumn(area.turnOrder) });

/**
 * An area as a campaign archive carries it, in its map file's `areas`: the
 * fields `area:add` takes, and the share it counts to (by the campaign's GM,
 * `gmId`), which the import gives back to it.
 */
export function areaForArchive(row: MapArea, gmId: string | null) {
  const { id: _id, authorId: _author, createdAt: _at, ...fields } = areaSent(row);
  return { share: drawingShare(row, gmId), ...fields };
}

type Reader = Pick<typeof prisma, 'mapArea' | 'map'> | Prisma.TransactionClient;

/** A map's areas as a member of this role is sent them, oldest first; `userId` the member's (areaForReader). */
export async function areasFor(mapId: string, role: string | undefined, userId?: string, db: Reader = prisma): Promise<AreaSent[]> {
  const rows = await db.mapArea.findMany({
    where: { mapId, ...(role === 'GM' ? {} : { audience: 'ALL' as const, hiddenFromPlayers: false }) },
    orderBy: [...AREA_ORDER],
  });
  const casters = role === 'GM' ? new Map<string, string | null>() : await casterPlayers(db as Prisma.TransactionClient, rows);
  const seeNumbers = role === 'GM' || (await db.map.findUnique({ where: { id: mapId }, select: { campaign: { select: { playersSeeTargetNumbers: true } } } }))?.campaign.playersSeeTargetNumbers === true;
  return rows.map((row) => areaForReader(areaSent(row), role, userId, casters, seeNumbers));
}

const LOCKED_MAP = {
  wallSegments: true, campaignId: true, width: true, height: true, gridSize: true, gridType: true, gridOffsetX: true, gridOffsetY: true, feetPerSquare: true, tokens: true,
  campaign: { select: { status: true, playersMayDraw: true, currentMapId: true, gameSystem: true } },
} as const satisfies Prisma.MapSelect;

/** The map read under the lock, or null when it is not one of this campaign's that this member may read. */
async function readableMap(tx: Prisma.TransactionClient, mapId: string, actor: AreaActor) {
  const map = await tx.map.findUnique({ where: { id: mapId }, select: LOCKED_MAP });
  if (!map || map.campaignId !== actor.campaignId || !canReadMap(actor.role, mapId, map.campaign.currentMapId)) return null;
  return map;
}

/** How many areas one share of a map holds (drawingShare's split), read under the lock. */
async function shareHeld(tx: Prisma.TransactionClient, mapId: string, share: MarkupShare, gmId: string | null, sentToPlayers?: boolean): Promise<number> {
  const inShare: Prisma.MapAreaWhereInput = share === 'GM'
    ? { OR: [{ audience: 'GM' }, ...(gmId ? [{ authorId: gmId }] : [])] }
    : { audience: 'ALL', ...(gmId ? { OR: [{ authorId: null }, { authorId: { not: gmId } }] } : {}) };
  // `sentToPlayers`: only those a player is sent (true), or only the hidden glyphs (false), so a player's refusal
  // never counts what they may not know is there.
  const hidden = sentToPlayers === undefined ? {} : { hiddenFromPlayers: !sentToPlayers };
  return tx.mapArea.count({ where: { mapId, ...inShare, ...hidden } });
}

type Locked<T> = { refused: string; anyway?: true } | { done: T };

/**
 * Whether a player's trigger is a Glyph of Warding as its caster places it (D3): hidden from the players and gone once
 * it fires ("the glyph ... is nearly invisible"; "once a glyph is triggered, this spell ends"). Its audience is the
 * players' share (addArea), so a player's glyphs never fill the DM's, and areaSentTo keeps it from every player, its
 * caster too, until it fires.
 */
export function playersGlyph(area: Pick<NewArea, 'kind' | 'hiddenFromPlayers' | 'onceOnly'>): boolean {
  return area.kind === 'trigger' && area.hiddenFromPlayers && area.onceOnly;
}

/** Whether a map's walls hold this door. */
function isDoorOn(walls: readonly unknown[], doorId: string): boolean {
  return walls.some((w) => {
    const wall = w as { id?: unknown; type?: unknown };
    return wall.id === doorId && typeof wall.type === 'string' && wall.type.startsWith('door-');
  });
}

/**
 * The character an area placed by this member is cast by: the one named, else the only one a player plays here. One a
 * player does not play is nobody's, so an area never tells another player's character its save DC.
 */
async function casterOf(tx: Prisma.TransactionClient, actor: AreaActor, named: string | null): Promise<string | null> {
  if (actor.role === 'GM' && !named) return null;
  const played = await tx.character.findMany({
    where: { campaignId: actor.campaignId, AND: [...(actor.role === 'GM' ? [] : [playedBy(actor.userId)]), ...(named ? [{ id: named }] : [])] },
    select: { id: true }, take: 2,
  });
  return played.length === 1 ? played[0].id : null;
}

const labels = (actor: AreaActor) => (actor.opId ? { opId: actor.opId } : {});

/**
 * Place an area: the GM, or a player while Players may draw is on and the
 * session is live (canDraw). A player's is for everyone. `area:added` goes
 * to each reader it may be sent to, the sender included. One cast from a
 * spell ends the areas its spell dispels where they overlap, or is refused
 * where one already there dispels it (services/spellLight.ts).
 * `anyway`: placed though the creature it names lets go of another spell for it.
 */
export async function addArea(actor: AreaActor, mapId: string, area: NewArea, anyway = false, /** One a feature places (services/featureUse.ts): whether players may draw is asked only where nothing pays for it (`free`), its id is the caller's, and `within` runs in its transaction. */ byFeature?: { id: string; free: boolean; within: (tx: Prisma.TransactionClient) => Promise<void> }): Promise<AreaOutcome> {
  const outcome = await withMapsLocked([mapId], async (tx): Promise<Locked<{ row: MapArea; dispelled: MapArea[] }>> => {
    const map = await readableMap(tx, mapId, actor);
    if (!map) return { refused: AREA_MAP_NOT_FOUND };
    if ((!byFeature || byFeature.free) && !canDraw(actor.role, map.campaign)) return { refused: drawRefusal(actor.role, map.campaign) };
    if ((area.blocksSight || area.blocksMovement) && actor.role !== 'GM') return { refused: AREA_WALL_GM_ONLY };
    // A player places a trigger only as its caster places a Glyph of Warding: hidden, once only (playersGlyph).
    if (area.kind === 'trigger' && actor.role !== 'GM' && !playersGlyph(area)) return { refused: AREA_TRIGGER_GM_ONLY };
    // How hard it is to find and to disarm is the DM's to say, on a glyph too.
    if (actor.role !== 'GM' && hasTrapFields(area)) return { refused: AREA_TRAP_GM_ONLY };
    if (actor.role !== 'GM' && hasAttackFields(area)) return { refused: AREA_ATTACK_GM_ONLY };
    // Among the walls as this member is sent them: a secret door is no door to a player.
    if (area.triggerDoorId && !isDoorOn(wallsSentTo(actor.role, map.wallSegments), area.triggerDoorId)) return { refused: AREA_TRIGGER_DOOR_NOT_FOUND };
    // The caster's concentration that holds it (services/areaConcentration.ts).
    const unheld = await concentrationRefusal(tx, actor, area, readTokens(map.tokens), anyway);
    if (unheld) return typeof unheld === 'string' ? { refused: unheld } : { refused: unheld.ask, anyway: true };
    // An area that follows a token sits on its centre (services/areaZones.ts).
    let placed = area;
    // A DM only spell this member has on no sheet is no spell of the library to them (services/heldEntries.ts).
    if (area.spellId && !(await askedByMember(actor.campaignId, { id: area.spellId }, actor.role === 'GM', actor.userId)).id) placed = { ...area, spellId: null };
    if (area.followTokenId) {
      const token = readTokens(map.tokens).find((t) => t.id === area.followTokenId);
      if (!token || (actor.role !== 'GM' && !playsToken(actor.userId, token))) {
        // One a player is not sent is answered as one that is not there.
        const named = await mayName(actor, area.followTokenId);
        return { refused: token && named ? AREA_FOLLOW_NOT_YOURS : AREA_FOLLOW_NOT_FOUND };
      }
      placed = { ...area, ...followAnchor(token, frameOf(map)), exact: true };
    } else {
      // A turnEnd area (Flaming Sphere) stands in a square: kept in the middle of the one its anchor lies in, never freely placed.
      const stand = turnEndStand(area, frameOf(map));
      if (stand) placed = { ...area, anchorX: stand.centre.x, anchorY: stand.centre.y, exact: false };
    }
    if (areaOutsideMap(placed, map)) return { refused: AREA_OUTSIDE_MAP_MESSAGE };
    const audience = actor.role === 'GM' ? area.audience : 'ALL';
    const gmId = await campaignGmId(tx, actor.campaignId);
    const share = drawingShare({ authorId: actor.userId, audience }, gmId);
    if (actor.role === 'GM') {
      if (await shareHeld(tx, mapId, share, gmId) >= AREA_LIMITS.perShare) return { refused: AREA_SHARE_FULL[share] };
    } else if (await shareHeld(tx, mapId, share, gmId, !placed.hiddenFromPlayers) >= AREA_LIMITS.perShare) {
      // A player's areas count those players are sent; the hidden glyphs players placed have a limit of their own.
      return { refused: placed.hiddenFromPlayers ? AREA_HIDDEN_GLYPHS_FULL : AREA_SHARE_FULL[share] };
    }
    // Light from spells (D3): the areas its spell dispels.
    let dispelled: MapArea[] = [];
    if (placed.spellId) {
      // A non-GM actor's area meets only the areas they are sent (areasFor's filter, and followSentTo): one hidden
      // from them neither ends by it nor refuses it, so placing never shows nor removes what the GM hides.
      const all = await tx.mapArea.findMany({ where: { mapId, spellId: { not: null } } });
      const sight = actor.role === 'GM' ? null : await followSight(actor.campaignId, all, { userId: actor.userId, role: actor.role ?? '' });
      const others = actor.role === 'GM' ? all : all.filter((o) => areaSentTo(actor.role, o) && followSentTo(actor.role, actor.userId, o, sight));
      const spells = await areaSpells(tx, actor.campaignId, [placed.spellId, ...others.map((o) => o.spellId)]);
      const spell = spells.get(placed.spellId) ?? null;
      const plan = dispelPlan(placed, spell, others, (id) => (id ? spells.get(id) ?? null : null), frameOf(map, map.campaign.gameSystem));
      if ('dispelledBy' in plan) return { refused: dispelledRefusal(plan.dispelledBy) };
      dispelled = plan.ends;
      if (dispelled.length > 0) await tx.mapArea.deleteMany({ where: { mapId, id: { in: dispelled.map((d) => d.id) } } });
    }
    // What the SRD gives the spell's area on a failed save (services/areaConditions.ts).
    if (placed.spellId) placed = withSpellCondition(placed, await areaSpellName(tx, { spellId: placed.spellId, label: placed.label }));
    // The id is the server's, so no client's id ever meets another campaign's row.
    const row = await tx.mapArea.create({ data: { ...areaStored(placed), casterCharacterId: await casterOf(tx, actor, placed.casterCharacterId ?? placed.concentrationOf), audience, mapId, authorId: actor.userId, ...(byFeature && { id: byFeature.id }) } });
    await byFeature?.within(tx);
    return { done: { row, dispelled } };
  });
  if ('refused' in outcome) return { ok: false, error: outcome.refused, ...(outcome.anyway && { anyway: true as const }) };
  const { row, dispelled } = outcome.done;
  const sent = areaSent(row);
  const casters = await casterPlayers(prisma, [row]);
  const seeNumbers = await playersSeeNumbers(prisma, actor.campaignId);
  const io = getSocketInstance();
  await announceRemoved(actor.campaignId, mapId, dispelled);
  const sight = await followSight(actor.campaignId, [row]);
  await emitToMapReadersAs(io, actor.campaignId, mapId, 'area:added', (reader, userId) =>
    areaSentTo(reader, row) && followSentTo(reader, userId, row, sight) ? { event: 'area:added', data: { mapId, area: areaForReader(sent, reader, userId, casters, seeNumbers), ...labels(actor) } satisfies AreaAddedBroadcast } : null
  );
  await afterAreasChanged(actor.campaignId, mapId, changesSight(row) || dispelled.some(changesSight));
  // Placed for a creature: it concentrates on that spell from now on (services/creatureConcentration.ts).
  if (row.concentrationOf && !(await prisma.character.count({ where: { id: row.concentrationOf } }))) {
    await bestEffort('areas.concentration', async () => {
      const spell = await spellOfArea(prisma, row);
      if (spell) await areaConcentration(actor.campaignId, row.concentrationOf!, spell, row.id);
    });
  }
  await bestEffort('areas.appear', () => appearSaves(io, actor.campaignId, row.id));
  // After the area is out: what it dispelled ends its caster's concentration.
  await bestEffort('areas.concentration', () => endConcentrationOfAreas(actor.campaignId, dispelled));
  return { ok: true, id: row.id };
}

/**
 * Erase one area: the GM any, a player their own for everyone, at any time
 * (canEraseDrawing). One the actor is not sent, or one on another map, is
 * answered as one that does not exist.
 */
export async function removeArea(actor: AreaActor, mapId: string, areaId: string): Promise<AreaOutcome> {
  const outcome = await withMapsLocked([mapId], async (tx): Promise<Locked<{ removed: MapArea; side?: MapArea }>> => {
    if (!(await readableMap(tx, mapId, actor))) return { refused: AREA_MAP_NOT_FOUND };
    const area = await tx.mapArea.findUnique({ where: { id: areaId } });
    if (!area || area.mapId !== mapId || !areaSentTo(actor.role, area)) return { refused: AREA_NOT_FOUND };
    if (!canEraseDrawing(actor.role, actor.userId, area)) return { refused: eraseRefusal(actor.role) };
    const side = await burningSideOf(tx, area);
    await tx.mapArea.delete({ where: { id: areaId } });
    return { done: { removed: area, side } };
  });
  if ('refused' in outcome) return { ok: false, error: outcome.refused };
  const { removed, side } = outcome.done;
  const io = getSocketInstance();
  await emitToMapReadersAs(io, actor.campaignId, mapId, 'area:removed', (reader) =>
    areaSentTo(reader, removed) ? { event: 'area:removed', data: { mapId, areaId, ...labels(actor) } satisfies AreaRemovedBroadcast } : null
  );
  await afterAreasChanged(actor.campaignId, mapId, changesSight(removed));
  await bestEffort('areas.concentration', async () => {
    // Held on by another area of the cast: the erased wall's own side still goes; else the concentration takes all.
    if (!(await anotherAreaOfSpellLies(actor.campaignId, removed))) await endConcentrationOfAreas(actor.campaignId, [removed]);
    else if (side) await endAreas(io, actor.campaignId, [side]);
  });
  return { ok: true };
}

/**
 * Clear a map's areas: the GM every one; a player their own for everyone;
 * a spectator none. `areas:cleared` goes to the readers who had any of them,
 * with the player as `authorId` for a player's clear.
 */
export async function clearAreas(actor: AreaActor, mapId: string): Promise<AreaOutcome> {
  const isGM = actor.role === 'GM';
  if (!canEraseDrawing(actor.role, actor.userId, { authorId: actor.userId, audience: 'ALL' })) {
    return { ok: false, error: eraseRefusal(actor.role) };
  }
  const where: Prisma.MapAreaWhereInput = isGM ? { mapId } : { mapId, authorId: actor.userId, audience: 'ALL' };
  const outcome = await withMapsLocked([mapId], async (tx): Promise<Locked<{ all: number; forEveryone: number; walls: boolean; held: MapArea[] }>> => {
    if (!(await readableMap(tx, mapId, actor))) return { refused: AREA_MAP_NOT_FOUND };
    const forEveryone = await tx.mapArea.count({ where: { ...where, audience: 'ALL', hiddenFromPlayers: false } });
    const walls = (await tx.mapArea.count({ where: { ...where, audience: 'ALL', OR: [{ blocksSight: true }, { effect: { in: [...SIGHT_EFFECTS] } }] } })) > 0;
    const held = await tx.mapArea.findMany({ where: { ...where, concentrationOf: { not: null } } });
    const { count } = await tx.mapArea.deleteMany({ where });
    return { done: { all: count, forEveryone, walls, held } };
  });
  if ('refused' in outcome) return { ok: false, error: outcome.refused };
  const { all, forEveryone, walls, held } = outcome.done;
  const cleared = { mapId, ...(isGM ? {} : { authorId: actor.userId }), ...labels(actor) } satisfies AreasClearedBroadcast;
  const io = getSocketInstance();
  await emitToMapReadersAs(io, actor.campaignId, mapId, 'areas:cleared', (reader) =>
    (reader === 'GM' ? all : forEveryone) > 0 ? { event: 'areas:cleared', data: cleared } : null
  );
  if (all > 0) await afterAreasChanged(actor.campaignId, mapId, walls);
  await bestEffort('areas.concentration', () => endConcentrationOfAreas(actor.campaignId, held));
  return { ok: true };
}

/**
 * Whether placing, moving or ending this area changes what players see: a wall, magical darkness, fog or a light it sheds
 * (utils/visibilityRule.ts). One for the DM alone never does, and players sent the map again for it would learn of it.
 */
export const changesSight = (row: Pick<MapArea, 'blocksSight' | 'effect' | 'audience'>): boolean =>
  row.audience === 'ALL' && (row.blocksSight || (SIGHT_EFFECTS as readonly string[]).includes(row.effect));

/** After areas were placed or ended: the zones are worked out again, and players' sight where a wall or darkness came or went. Never fails the change. */
async function afterAreasChanged(campaignId: string, mapId: string, wall: boolean): Promise<void> {
  try {
    await syncZones(getSocketInstance(), campaignId, mapId);
  } catch (error) {
    logger.warn('Zones not worked out again; the area change stands', { err: error, mapId });
  }
  // A zone that is gone takes the crossing cards it had with it.
  await bestEffort('areas.crossings', () => dropStaleCrossings(getSocketInstance(), campaignId));
  if (wall) resendSightAfterChange(getSocketInstance(), campaignId, mapId);
}

/**
 * End these areas of one map without a member asking (their clock ran out,
 * services/areaZones.ts): deleted, and `area:removed` to each reader who had
 * one. The caller works the zones out again.
 */
export async function dropAreas(campaignId: string, mapId: string, rows: ReadonlyArray<RemovedArea>): Promise<void> {
  if (rows.length === 0) return;
  await withMapsLocked([mapId], (tx) => tx.mapArea.deleteMany({ where: { mapId, id: { in: rows.map((r) => r.id) } } }));
  await announceRemoved(campaignId, mapId, rows);
  await bestEffort('areas.crossings', () => dropStaleCrossings(getSocketInstance(), campaignId));
  if (rows.some(changesSight)) resendSightAfterChange(getSocketInstance(), campaignId, mapId);
}

/**
 * A trap came onto the players' map (`area:added`) or left it (`area:removed`): to the players and spectators alone, the
 * DMs being sent the change itself (services/trapDetection.ts). Called under the map's lock, in the transaction of the change,
 * so that players hear of two changes in the order they were made.
 */
export async function tellAreaShown(tx: Prisma.TransactionClient, campaignId: string, row: MapArea, shown: boolean): Promise<void> {
  const casters = await casterPlayers(tx, [row]);
  const seeNumbers = await playersSeeNumbers(tx, campaignId);
  const sent = areaSent(row);
  const io = getSocketInstance();
  if (shown) {
    await emitToMapReadersAs(io, campaignId, row.mapId, 'area:added', (role, userId) =>
      role === 'GM' ? null : { event: 'area:added', data: { mapId: row.mapId, area: areaForReader(sent, role, userId, casters, seeNumbers) } satisfies AreaAddedBroadcast }
    );
    return;
  }
  await emitToMapReadersAs(io, campaignId, row.mapId, 'area:removed', (role) =>
    role === 'GM' ? null : { event: 'area:removed', data: { mapId: row.mapId, areaId: row.id } satisfies AreaRemovedBroadcast }
  );
}

type RemovedArea = Pick<MapArea, 'id' | 'audience' | 'authorId' | 'blocksSight' | 'effect' | 'hiddenFromPlayers'>;

/** `area:removed` for areas already deleted, to each reader who had one. */
async function announceRemoved(campaignId: string, mapId: string, rows: ReadonlyArray<RemovedArea>): Promise<void> {
  const io = getSocketInstance();
  for (const row of rows) {
    await emitToMapReadersAs(io, campaignId, mapId, 'area:removed', (reader) =>
      areaSentTo(reader, row) ? { event: 'area:removed', data: { mapId, areaId: row.id } satisfies AreaRemovedBroadcast } : null
    );
  }
}

/**
 * Move every area's anchor on a map as Edit Map scales its drawings when the
 * map's drawn size changes, kept inside `region`. Sizes are feet and stay:
 * they are drawn by the map's feet per square. Returns how many it changed.
 */
export async function scaleAreas(
  tx: Prisma.TransactionClient,
  mapId: string,
  kx: number,
  ky: number,
  region: { minX: number; minY: number; maxX: number; maxY: number }
): Promise<number> {
  return tx.$executeRaw`
    UPDATE "MapArea" SET
      "anchorX" = LEAST(GREATEST("anchorX" * ${kx}::float8, ${region.minX}::float8), ${region.maxX}::float8),
      "anchorY" = LEAST(GREATEST("anchorY" * ${ky}::float8, ${region.minY}::float8), ${region.maxY}::float8)
    WHERE "mapId" = ${mapId}`;
}

/**
 * The map's areas again, where one follows a token, after the tokens its players are sent may have changed (a token
 * hidden or shown, a light or wall that changed their sight: websocket/shared.ts broadcastMapData): an area whose token
 * a player is no longer sent leaves their list, and one whose token they now are joins it (followSentTo). A no-op, one
 * count, for a map with no following area; best-effort.
 */
export async function resendFollowingAreas(campaignId: string, mapId: string, to?: 'token' | 'spirit'): Promise<void> {
  try {
    if ((await prisma.mapArea.count({ where: { mapId, followTokenId: { not: null } } })) === 0) return;
  } catch (error) {
    logger.warn('Following areas not sent again; the change stands', { err: error, mapId });
    return;
  }
  await resendAreas(campaignId, mapId, to);
}

/**
 * The painted fog now covers, or no more covers, creatures that areas follow (services/fogChange.ts): `areas:state` goes again, by
 * token to the members it came or went for. Only where an area they may be sent follows it: nobody else hears that anything does.
 */
export async function resendAreasOf(campaignId: string, mapId: string, concerned: ReadonlyMap<string, ReadonlySet<string>>): Promise<void> {
  const areas = await prisma.mapArea.findMany({ where: { mapId, followTokenId: { in: [...concerned.keys()] } } });
  const members = new Set(areas.filter((a) => areaSentTo('PLAYER', a)).flatMap((a) => [...concerned.get(a.followTokenId!) ?? []]));
  if (members.size > 0) await resendAreas(campaignId, mapId, undefined, members);
}

/**
 * Send everyone who may read a map its areas again, as each may be sent
 * them, as `areas:state`: after Edit Map has moved them, and after a role
 * change that alters which a member may have. Read and sent under the map's
 * lock; the caller must not hold it. Best-effort: the change is saved by
 * then, so a failure is logged and nothing else. `to`: only the DM is
 * sent them (`gm`), or the DM and the members who see this plane, where nobody
 * else may have the areas that changed. `only`: just these members.
 */
export async function resendAreas(campaignId: string, mapId: string, to?: 'gm' | 'token' | 'spirit', only?: ReadonlySet<string>): Promise<void> {
  try {
    await withMapsLocked([mapId], async (tx) => {
      const all = await areasFor(mapId, 'GM', undefined, tx);
      const casters = await casterPlayers(tx, all);
      const seeNumbers = await playersSeeNumbers(tx, campaignId);
      const io = getSocketInstance();
      // Sent again as a followed token moves (areaZones.ts followToken): one that left a player's sight leaves their list.
      const sight = await followSight(campaignId, all);
      const members = to && to !== 'gm' ? await tx.campaignMembership.findMany({ where: { campaignId }, select: { userId: true } }) : [];
      const spirit = members.length ? await getSpiritVisibilityBatch(campaignId, members.map((m) => m.userId)) : null;
      const reaches = (userId: string | undefined) => !to || (!!spirit && !!userId && (spirit.get(userId) ?? false) === (to === 'spirit'));
      const changed = ChangedOnly.now();
      // A member's every page is told the same.
      const passed = new Map<string, boolean>();
      const passes = (role: string | undefined, userId: string | undefined, data: AreasStateBroadcast) => {
        const key = `${role} ${userId}`;
        if (changed && !passed.has(key)) passed.set(key, changed.passes({ userId, role }, `areas:state ${mapId}`, data));
        return !changed || passed.get(key)!;
      };
      await emitToMapReadersAs(io, campaignId, mapId, 'areas:state', (role, userId) => {
        if ((role !== 'GM' && !reaches(userId)) || (only && (!userId || !only.has(userId)))) return null;
        const data: AreasStateBroadcast = { mapId, areas: all.filter((a) => areaSentTo(role, a) && followSentTo(role, userId, a, sight)).map((a) => areaForReader(a, role, userId, casters, seeNumbers)) };
        return passes(role, userId, data) ? { event: 'areas:state', data } : null;
      });
    });
  } catch (error) {
    logger.warn('Areas not sent again; the change stands', { err: error, mapId });
  }
}
