// Added for Mistwarden on 2027-01-01.
// ============================================
// The journey on a travel map (GM only).
// Mounted at /api/campaigns/:campaignId/maps/:mapId/travel.
// ============================================
//
// `POST /` walks the party's route, `POST /undo` takes the last walk back
// (services/travelMap.ts), and `POST /scene` puts the party, and what has
// come to it, into a scene the DM then opens alone. The table stays where it
// is: nothing here is told to a player but what the map itself shows them.
// `POST /night` is for the table's own map: it puts what broke the long rest
// there, hidden, and answers with the `encounter.start` of that fight.

import { Router, Response } from 'express';
import type { z } from 'zod';
import { prisma } from '../config/database';
import type { AuthenticatedRequest } from '../middleware/rbac';
import { campaignGM } from '../middleware/compose';
import { gmActionLimiter } from '../middleware/gmActionLimiter';
import { beforeFight, changeBeforeFightIn } from '../services/beforeFight';
import { tellGms } from '../services/falls';
import { characterSheets, partyCharacters } from '../services/sides';
import { surpriseAmong } from '../services/stealth';
import { ENCOUNTER_TABLE_NAME } from '../services/timePassing';
import { creaturesNamed } from '../services/libraryTables';
import { inTurn } from '../services/travelDay';
import { NOT_A_TRAVEL_MAP, takeBackTravel, tellGmsTravel, walkRoute, type Refused } from '../services/travelMap';
import { dropUndo } from '../services/travelUndo';
import logger from '../utils/logger';
import { withMapsLocked } from '../utils/mapTokens';
import { readTokens, toJson } from '../utils/prisma-json';
import { sightLineBlocked } from '../utils/raycasting';
import { cellCentre, cellOnMap, isHexGrid, type GridFrame, type GridType } from '../utils/tokenCentre';
import { rescaleSenses } from '../utils/tokenSenses';
import { sizeOnMap } from '../utils/tokenSize';
import { isTravelMap, readTravel } from '../utils/travelMap';
import type { WallSegment } from '../types/walls';
import type { EncounterStart } from '../validators/encounters';
import { MAX_GROUP_ROLL } from '../validators/initiative';
import { MapTravelSchema, MET_CREATURES_MAX, TravelSceneSchema, type TravelSceneRequest } from '../validators/mapTravel';
import { tokenDistanceFt } from '../utils/rules/targetContext';
import { getState } from '../websocket/initiativeState';
import type { Token } from '../websocket/shared';
import { ADD_TOKEN_READ, addTokenLocked, afterTokensAdded, copyMapLocked, mapAsSent, mapWithTimeOfDay, SummonRefused, TEMPLATE_NOT_CURRENT_MESSAGE, tokenToAdd, type AddedToken, type TokenToAdd } from './maps';

const router = Router({ mergeParams: true });

const ERRORS = { 400: 'Validation Error', 404: 'Not Found', 409: 'Conflict' } as const;
const refuse = (status: Refused['status'], refused: string): Refused => ({ status, refused });

/** One route: the body read by its schema where it has one, the refusal or the answer sent. */
const answer = <T>(schema: z.ZodType<T> | null, work: (at: { campaignId: string; mapId: string; userId: string }, body: T) => Promise<Refused | object>) =>
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { campaignId, mapId } = req.params;
      const parsed = schema?.safeParse(req.body);
      if (parsed && !parsed.success) return res.status(400).json({ error: ERRORS[400], message: parsed.error.issues[0]?.message ?? 'Invalid request' });
      const done = await work({ campaignId, mapId, userId: req.session.userId! }, parsed?.data as T);
      if ('refused' in done) return res.status(done.status).json({ error: ERRORS[done.status], message: done.refused });
      return res.status(200).json(done);
    } catch (error) {
      logger.error('The journey on a travel map failed', { err: error });
      return res.status(500).json({ error: 'Internal Server Error', message: 'The journey could not go on.' });
    }
  };

router.post('/', campaignGM, gmActionLimiter, answer(MapTravelSchema, async ({ campaignId, mapId, userId }, body) => {
  const campaign = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { gameSystem: true } });
  if (campaign.gameSystem !== 'FIFTH_EDITION') return refuse(400, 'A day of travel is worked out here in a 5E campaign only.');
  return walkRoute(campaignId, userId, mapId, body);
}));
router.post('/undo', campaignGM, gmActionLimiter, answer(null, ({ campaignId, mapId, userId }) => takeBackTravel(campaignId, userId, mapId)));
router.post('/scene', campaignGM, gmActionLimiter, answer(TravelSceneSchema, ({ campaignId, mapId, userId }, body) => inTurn(campaignId, () => openScene(campaignId, mapId, userId, body))));

router.post('/night', campaignGM, gmActionLimiter, answer(null, ({ campaignId, mapId, userId }) => inTurn(campaignId, () => nightFight(campaignId, mapId, userId))));

// ── What broke the long rest ──

/** How far from the party what comes in the night is put. */
const NIGHT_FT = 30;
/** One within this reach of the party is taken as come already: the DM placed it, or an earlier press did. */
const COME_FT = 60;
const NONE_WAIT = 'No creatures wait to be fought';
const unnumbered = (name: string) => name.replace(/ \d+$/, '').toLowerCase();

/** As many of them as are put on a map at once, in their order. */
function capped(creatures: NonNullable<TravelSceneRequest['creatures']>): NonNullable<TravelSceneRequest['creatures']> {
  let room = MET_CREATURES_MAX;
  return creatures.map((c) => { const count = Math.min(c.count, room); room -= count; return { ...c, count }; });
}

/**
 * The creatures that broke the long rest, hidden beside the party where they do not stand yet, and who fights and is surprised as `encounter.start` takes it.
 * They are put down once: the night keeps their tokens, whatever the DM calls them and wherever they stand since. Anew only where none of them is on the map.
 */
async function nightFight(campaignId: string, mapId: string, userId: string): Promise<Refused | { start: EncounterStart; met: Array<{ tokenId: string; name: string }> }> {
  const [{ night }, campaign, map] = await Promise.all([
    beforeFight(campaignId),
    prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { currentMapId: true } }),
    prisma.map.findUnique({ where: { id: mapId }, select: { campaignId: true, ...ADD_TOKEN_READ } }),
  ]);
  const creatures = night?.fought ? undefined : night?.by?.creatures;
  if (!creatures?.length) return refuse(409, NONE_WAIT);
  if (map?.campaignId !== campaignId || campaign.currentMapId !== mapId) return refuse(409, 'An encounter starts on the map the table is on');
  if (isTravelMap(map)) return refuse(409, 'A fight needs a scene, not a travel map');
  if (getState(campaignId).active) return refuse(409, 'A fight is already running');
  const sides = await partyCharacters(campaignId, readTokens(map.tokens));
  if (sides.size === 0) return refuse(409, 'None of the characters is on this map');

  const bodies: TokenToAdd[] = [];
  for (const body of await creatureBodies(campaignId, userId, capped(creatures), map.feetPerSquare)) {
    const one = await tokenToAdd(campaignId, { userId, isGm: true }, { ...body, position: { x: 0, y: 0 } });
    if ('status' in one) return refuse(one.status === 404 || one.status === 409 ? one.status : 400, one.message);
    bodies.push(one);
  }
  const outcome = await withMapsLocked([mapId], async (tx): Promise<Refused | { party: Token[]; here: Token[]; added: AddedToken[] }> => {
    const { wallSegments, ...scene } = await tx.map.findUniqueOrThrow({ where: { id: mapId }, select: { ...ADD_TOKEN_READ, wallSegments: true } });
    const tokens = readTokens(scene.tokens);
    const party = tokens.filter((t) => sides.has(t.id));
    if (party.length === 0) return refuse(409, 'None of the characters is on this map');
    const frame = { ...scene, gridType: scene.gridType as GridType, tokens: [] };
    const alive = (t: Token) => (t.hp?.current ?? 1) > 0;
    const again = tokens.filter((t) => night!.met?.includes(t.id));
    if (again.length > 0) return again.some(alive) ? { party, here: again.filter(alive), added: [] } : refuse(409, NONE_WAIT);

    const free = tokens.filter((t) => t.type === 'npc' && !t.characterId && alive(t) && party.some((c) => tokenDistanceFt(t, c, frame) <= COME_FT));
    const here: Token[] = [];
    const missing = bodies.filter(({ newToken }) => {
      const at = free.findIndex((t) => unnumbered(t.name) === unnumbered(newToken.name));
      if (at >= 0) here.push(...free.splice(at, 1));
      return at < 0;
    });

    // From the party towards the middle of the map, where there is most room.
    const middle = (key: 'x' | 'y') => party.reduce((sum, t) => sum + t.position[key], 0) / party.length;
    const camp = { x: middle('x'), y: middle('y') };
    const way = { x: scene.width / 2 - camp.x, y: scene.height / 2 - camp.y };
    const far = Math.hypot(way.x, way.y);
    const step = NIGHT_FT / scene.feetPerSquare;
    const near = far < 1 ? { x: camp.x + step, y: camp.y } : { x: camp.x + (way.x / far) * step, y: camp.y + (way.y / far) * step };
    // Looked at from the character nearest the middle: the middle itself may lie in a wall.
    const from = (t: Token) => Math.hypot(t.position.x - camp.x, t.position.y - camp.y);
    const eye = cellCentre(party.reduce((a, b) => (from(b) < from(a) ? b : a)).position, scene);
    const walls = (wallSegments ?? []) as unknown as WallSegment[];
    const walled = (cell: Cell) => sightLineBlocked(eye, cellCentre(cell, scene), walls);
    const taken = new Set(tokens.flatMap((t) => standsOn(t.position, t.size ?? ONE, scene)));
    const added: AddedToken[] = [];
    for (const one of missing) {
      const requested = freePlace(near, one.size, scene, taken, walled);
      const next = await addTokenLocked(tx, { campaignId, userId }, scene, [...tokens, ...added.map((a) => a.token as Token)], { ...one, requested, newToken: { ...one.newToken, position: requested } });
      if (!('done' in next)) throw new SummonRefused(next);
      added.push(next.done);
    }
    if (added.length > 0) await tx.map.update({ where: { id: mapId }, data: { tokens: toJson([...tokens, ...added.map((a) => a.token)]) }, select: { id: true } });
    // Not with another night, broken off meanwhile.
    await changeBeforeFightIn(tx, campaignId, (now) => (now.night && now.night.checked === night!.checked && !now.night.fought ? { ...now, night: { ...now.night, met: [...here, ...added.map((a) => a.token)].map((t) => t.id) } } : null));
    return { party, here, added };
  }).catch(asRefusal);
  if ('refused' in outcome) return outcome;
  const { party, here, added } = outcome;
  if (added.length > 0) await afterTokensAdded(campaignId, mapId, userId, added);
  const came = creatures.reduce((sum, c) => sum + c.count, 0);
  if (added.length > 0 && came > MET_CREATURES_MAX) await tellGms(campaignId, ENCOUNTER_TABLE_NAME, `${came} creatures came up: the first ${MET_CREATURES_MAX} are put on the map.`);

  const foes = [...here, ...added.map((a) => a.token as Token)];
  const all = [...party, ...foes].slice(0, MAX_GROUP_ROLL);
  const left = foes.filter((t) => !all.includes(t)).length;
  if (left > 0) await tellGms(campaignId, ENCOUNTER_TABLE_NAME, `A fight starts with ${MAX_GROUP_ROLL} creatures at most, the party included: ${left} that came in the night ${left === 1 ? 'stays' : 'stay'} on the map, out of the order. Add ${left === 1 ? 'it' : 'them'} to the initiative by hand.`);
  const named = all.map((t) => t.id);
  const { suggestion } = await surpriseAmong(campaignId, named.map((tokenId) => ({ tokenId, mapId })));
  return {
    start: { mapId, tokenIds: named, show: all.filter((t) => t.visible === false && foes.includes(t)).map((t) => t.id), surprised: suggestion.surprised },
    met: all.map((t) => ({ tokenId: t.id, name: t.name })),
  };
}

/** Thrown inside a write so that it goes back as a whole. */
function asRefusal(error: unknown): Refused {
  if (error instanceof SummonRefused) return refuse(error.refusal.status === 404 || error.refusal.status === 409 ? error.refusal.status : 400, error.refusal.message);
  throw error;
}

// ── The party put into a scene ──

type Cell = { x: number; y: number };
type Size = { width: number; height: number };
const ONE: Size = { width: 1, height: 1 };

/** The squares a token stands on. On hexes one of any size stands on one. */
function standsOn({ x, y }: Cell, size: Size, frame: GridFrame): string[] {
  if (isHexGrid(frame)) return [`${x},${y}`];
  const cells: string[] = [];
  for (let dx = 0; dx < Math.ceil(size.width); dx++) for (let dy = 0; dy < Math.ceil(size.height); dy++) cells.push(`${Math.floor(x) + dx},${Math.floor(y) + dy}`);
  return cells;
}

/** The free place nearest to `near`, taken at once; `near` itself on a map with no room left. One with a `walled` square is taken only where there is no other. */
function freePlace(near: Cell, size: Size, frame: GridFrame, taken: Set<string>, walled?: (cell: Cell) => boolean): Cell {
  const fits = (at: Cell) => cellOnMap(at, frame) && standsOn(at, size, frame).every((cell) => { const [x, y] = cell.split(',').map(Number); return cellOnMap({ x: x!, y: y! }, frame) && !taken.has(cell) && !walled?.({ x: x!, y: y! }); });
  const from = { x: Math.round(near.x), y: Math.round(near.y) };
  for (let ring = 0; ring <= Math.max(frame.width, frame.height); ring++) {
    for (let dx = -ring; dx <= ring; dx++) {
      for (let dy = -ring; dy <= ring; dy += Math.abs(dx) === ring ? 1 : Math.max(1, 2 * ring)) {
        const at = { x: from.x + dx, y: from.y + dy };
        if (!fits(at)) continue;
        standsOn(at, size, frame).forEach((cell) => taken.add(cell));
        return at;
      }
    }
  }
  return walled ? freePlace(near, size, frame, taken) : from;
}

/**
 * What a character's token is like: as it stands on another scene, what the DM keeps from the players included, and as the roster places it where
 * it stands on none. An NPC's sheet that stands nowhere comes in hidden: nobody has shown it to the players yet.
 */
function characterBody(character: { id: string; name: string; tokenImageUrl: string | null }, elsewhere: { token: Token; feetPerSquare: number } | undefined, feetPerSquare: number, npc: boolean): Record<string, unknown> & { size: Size } {
  const was = elsewhere && rescaleSenses(elsewhere.token, elsewhere.feetPerSquare, feetPerSquare);
  const kept = was && Object.fromEntries((['name', 'type', 'visible', 'nameHidden', 'obscured', 'revealedTo', 'imageUrl', 'displayMode', 'disposition', 'showHpBar', 'icon', 'light', 'visionEnabled', 'sightRadius', 'blindsightRadius', 'truesightRadius', 'seesInvisible', 'ignoresMagicalDarkness'] as const)
    .flatMap((field) => (was[field] === undefined ? [] : [[field, was[field]]])));
  // A torch from the inventory stays the character's own, which puts it out and is used up (utils/tokenSenses.ts litFromGear).
  const { lantern, gearLight } = was?.metadata ?? {};
  return { ...(lantern !== undefined && { metadata: { lantern, gearLight } }), name: character.name, imageUrl: character.tokenImageUrl, type: npc ? 'npc' : 'player', visible: !npc, ...kept, characterId: character.id, size: ONE };
}

/** The bodies of the creatures met, hidden from the players, each named and numbered. One the library does not know is a plain token of that name. */
async function creatureBodies(campaignId: string, userId: string, met: NonNullable<TravelSceneRequest['creatures']>, feetPerSquare: number): Promise<Array<Record<string, unknown> & { size: Size }>> {
  const known = await creaturesNamed(campaignId, userId, met.map((c) => c.name));
  const rows = new Map((await prisma.creatureTemplate.findMany({ where: { id: { in: [...known.values()].map((c) => c.id) } } })).map((c) => [c.id, c]));
  const { useCreatureSize } = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { useCreatureSize: true } });
  return met.flatMap(({ name, count }) => {
    const row = rows.get(known.get(name.toLowerCase())?.id ?? '');
    const hpMax = (row?.statBlock as { hpMax?: number } | null | undefined)?.hpMax ?? 10;
    const body = {
      type: 'npc', visible: false, showHpBar: false, disposition: row?.disposition ?? 'hostile', size: row?.size && useCreatureSize ? sizeOnMap(row.size as unknown as Size, feetPerSquare) : ONE,
      ...(row && { imageUrl: row.imageUrl, displayMode: row.displayMode, statBlock: row.statBlock, creatureTemplateId: row.id, hp: { current: hpMax, max: hpMax, temp: 0 } }),
    };
    return Array.from({ length: count }, (_, i) => ({ ...body, name: count > 1 ? `${row?.name ?? name} ${i + 1}` : row?.name ?? name }));
  });
}

const SCENE_NOT_FOUND = 'Scene not found';

/**
 * The characters and what they met put into a scene of the campaign, or into a new one made from a template. A character who stands there
 * already stays as it is, and what was set up at this stop is not set up again, so a second press changes nothing. The table does not switch.
 */
async function openScene(campaignId: string, mapId: string, userId: string, { sceneId, templateId, characterIds, creatures }: TravelSceneRequest): Promise<Refused | object> {
  const from = await prisma.map.findUnique({ where: { id: mapId }, select: { campaignId: true, name: true, feetPerSquare: true, travel: true } });
  if (from?.campaignId !== campaignId) return refuse(404, 'Map not found');
  if (!isTravelMap(from)) return refuse(400, NOT_A_TRAVEL_MAP);

  // A scene made from this template at this stop, as long as it is there.
  const made = templateId ? (readTravel(from.travel)?.setups ?? []).find((s) => s.templateId === templateId) : undefined;
  const again = made && (await prisma.map.count({ where: { id: made.sceneId, campaignId } })) > 0 ? made.sceneId : undefined;
  const groundId = (again ?? sceneId ?? templateId)!;
  const ground = await prisma.map.findUnique({ where: { id: groundId }, select: { campaignId: true, isTemplate: true, feetPerSquare: true } });
  if (ground?.campaignId !== campaignId) return refuse(404, SCENE_NOT_FOUND);
  if (ground.isTemplate !== (groundId === templateId)) return refuse(409, ground.isTemplate ? TEMPLATE_NOT_CURRENT_MESSAGE : 'This map is not a scene template');
  if (isTravelMap(ground)) return refuse(400, 'A fight needs a scene, not another travel map');

  const ids = [...new Set(characterIds)];
  const characters = await prisma.character.findMany({ where: { id: { in: ids }, campaignId }, select: { id: true, name: true, tokenImageUrl: true, userId: true, npc: true } });
  const played = await characterSheets(campaignId, characters);
  if (characters.length < ids.length) return refuse(400, 'characterIds must name characters of this campaign');
  const maps = await prisma.map.findMany({ where: { campaignId, isTemplate: false }, select: { id: true, tokens: true, feetPerSquare: true }, orderBy: { updatedAt: 'desc' } });
  const standing = (id: string) => maps.flatMap((m) => readTokens(m.tokens).filter((t) => t.characterId === id).map((token) => ({ token, feetPerSquare: m.feetPerSquare })))[0];
  const people = ids.map((id) => characterBody(characters.find((c) => c.id === id)!, standing(id), ground.feetPerSquare, !played.has(id)));
  const met = creatures ? await creatureBodies(campaignId, userId, creatures, ground.feetPerSquare) : [];
  const prepared: TokenToAdd[] = [];
  for (const body of [...people, ...met]) {
    const one = await tokenToAdd(campaignId, { userId, isGm: true }, { ...body, position: { x: 0, y: 0 } });
    if ('status' in one) return refuse(one.status === 404 || one.status === 409 ? one.status : 400, one.message);
    prepared.push(one);
  }

  const outcome = await withMapsLocked([mapId, groundId], async (tx): Promise<Refused | { sceneId: string; added: AddedToken[] }> => {
    const journey = async () => readTravel((await tx.map.findUnique({ where: { id: mapId }, select: { travel: true } }))?.travel) ?? { trail: [] };
    // Only who has the campaign's turn changes these, as this does.
    const { setups = [] } = await journey();
    const copied = groundId === templateId ? await copyMapLocked(tx, campaignId, groundId, 'fromTemplate', { tokens: true, fog: true, drawings: true }) : null;
    if (copied && !('done' in copied)) throw new SummonRefused(copied);
    const id = copied?.done.id ?? groundId;
    const scene = await tx.map.findUnique({ where: { id }, select: ADD_TOKEN_READ });
    if (!scene) return refuse(404, SCENE_NOT_FOUND);
    const tokens = readTokens(scene.tokens);
    const metBefore = setups.some((s) => s.sceneId === id && s.creatures);

    const taken = new Set(tokens.flatMap((t) => standsOn(t.position, t.size ?? ONE, scene)));
    // The party at the foot of the map, beside whoever of them is there; what they met across from them.
    const there = tokens.find((t) => t.characterId && ids.includes(t.characterId))?.position;
    const party = there ?? { x: scene.width / 2, y: scene.height / 5 };
    const across = { x: scene.width - 1 - party.x, y: scene.height - 1 - party.y };
    const added: AddedToken[] = [];
    for (const one of prepared) {
      const { characterId } = one.newToken;
      if (characterId ? tokens.some((t) => t.characterId === characterId) : metBefore) continue;
      const requested = freePlace(characterId ? party : across, one.size, scene, taken);
      const next = await addTokenLocked(tx, { campaignId, userId }, scene, [...tokens, ...added.map((a) => a.token as Token)], { ...one, requested, newToken: { ...one.newToken, position: requested } });
      // Thrown, so that a scene just made, and what was written for the ones before it, goes again.
      if (!('done' in next)) throw new SummonRefused(next);
      added.push(next.done);
    }
    await tx.map.update({
      where: { id },
      data: { travelFrom: toJson({ mapId, name: from.name }), ...(added.length > 0 && { tokens: toJson([...tokens, ...added.map((a) => a.token)]) }) },
      select: { id: true },
    });
    const own = setups.find((s) => s.sceneId === id);
    // Everything that writes the journey holds the campaign's row, taken after the sheets (services/travelUndo.ts).
    await tx.$queryRaw`SELECT id FROM "Campaign" WHERE id = ${campaignId} FOR UPDATE`;
    const travel = await journey();
    await tx.map.update({
      where: { id: mapId },
      data: { travel: toJson({
        ...travel,
        // The scene a fight was played in is offered first at the next one; a town they only walked into is not.
        ...(creatures && { lastSceneId: id }),
        setups: [...setups.filter((s) => s !== own), { sceneId: id, ...(own?.templateId ?? (copied && templateId) ? { templateId: own?.templateId ?? templateId } : {}), creatures: metBefore || !!creatures }],
      }) },
      select: { id: true },
    });
    await dropUndo(campaignId, mapId, tx);
    return { sceneId: id, added };
  }).catch(asRefusal);
  if ('refused' in outcome) return outcome;
  // Only where the table is on that scene already: anything told of another one would say that it is being set up.
  const { currentMapId } = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { currentMapId: true } });
  if (outcome.added.length > 0 && currentMapId === outcome.sceneId) await afterTokensAdded(campaignId, outcome.sceneId, userId, outcome.added);
  await tellGmsTravel(campaignId, mapId);
  const scene = (await mapWithTimeOfDay(outcome.sceneId))!;
  return { map: (await mapAsSent(campaignId, scene, userId, 'GM')).map };
}

export default router;
