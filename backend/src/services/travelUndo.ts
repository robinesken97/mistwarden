// Added for Mistwarden on 2027-01-01.
/**
 * Taking back the last walk on a travel map (services/travelMap.ts): all of it or nothing.
 *
 * What a walk changes lies in many places: the map, the calendar, the sheets, the effects, areas and lights whose time ran on, and the
 * tokens those touch. So nothing is listed by hand: the campaign's state is read before the walk and after it (`campaignState`), and what
 * differs is kept as it was (`undoOf`). It goes back only while every one of these, the map, the calendar and every sheet still hold what
 * the walk left there, and no effect, area or clock has come or gone since (`takeBackWalk`): otherwise something else has happened, and
 * all of it stays. What the DM does on another map meanwhile is no hindrance. Chat lines and rolls stay in the log.
 *
 * The state is kept in TravelWalk.undo, in no answer and no log line.
 */

import { createHash } from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { withMapsLocked } from '../utils/mapTokens';
import { holdCharacter } from '../utils/memberCharacters';
import { toJson } from '../utils/prisma-json';
import { bestEffort, emitCharacterUpdated, getSocketInstance } from '../websocket/utils';
import { sendCalendar } from './calendar';
import { afterMaps } from './effectConditions';
import { resendEffects } from './effects';
import { resendAreas } from './mapAreas';
import { withdrawRests } from './restOffers';
import { emitHitPoints } from './sheetHp';

type Db = Prisma.TransactionClient | typeof prisma;

/** Everything a walk can change, each by a key that says where it lies: `calendar`, `character:<id>`, `map:<id>:<column>`, `row:<table>:<id>`. */
type CampaignState = Record<string, unknown>;
/** `before`: what differed, as it was; null for what was not there. `after`: a hash of all that must still be as the walk left it. */
interface Undo { before: CampaignState; after: Record<string, string> }

const MAP_COLUMNS = ['tokens', 'sceneConditions', 'wallSegments'] as const;
/** Of the map they walk on, besides: what the walk itself writes. */
const WALKED_COLUMNS = ['travel', 'fogData'] as const;
type Column = (typeof MAP_COLUMNS)[number] | (typeof WALKED_COLUMNS)[number];

/** The tables whose rows count time, with what names a row. */
const CLOCKED = { ActiveEffect: 'id', MapArea: 'id', TimeClock: 'key' } as const;
type Clocked = keyof typeof CLOCKED;
const ofCampaign = (table: Clocked, campaignId: string) => (table === 'MapArea'
  ? Prisma.sql`t."mapId" IN (SELECT id FROM "Map" WHERE "campaignId" = ${campaignId})`
  : Prisma.sql`t."campaignId" = ${campaignId}`);

export async function campaignState(db: Db, campaignId: string, walkedId: string): Promise<CampaignState> {
  const state: CampaignState = { calendar: (await db.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { calendar: true } })).calendar };
  for (const c of await db.character.findMany({ where: { campaignId }, select: { id: true, data: true } })) state[`character:${c.id}`] = c.data;
  for (const m of await db.map.findMany({ where: { campaignId }, select: { id: true, tokens: true, sceneConditions: true, wallSegments: true } })) {
    for (const column of MAP_COLUMNS) state[`map:${m.id}:${column}`] = m[column];
  }
  const walked = await db.map.findUniqueOrThrow({ where: { id: walkedId }, select: { travel: true, fogData: true } });
  for (const column of WALKED_COLUMNS) state[`map:${walkedId}:${column}`] = walked[column];
  for (const table of Object.keys(CLOCKED) as Clocked[]) {
    const rows = await db.$queryRaw<Array<{ row: Record<string, unknown> }>>`SELECT to_jsonb(t) AS row FROM ${Prisma.raw(`"${table}"`)} t WHERE ${ofCampaign(table, campaignId)}`;
    for (const { row } of rows) state[`row:${table}:${String(row[CLOCKED[table]])}`] = row;
  }
  return state;
}

const hashOf = (value: unknown): string => createHash('sha256').update(JSON.stringify(value ?? null)).digest('base64');

/** What takes `after` back to `before`, and what must still hold for it. */
export function undoOf(before: CampaignState, after: CampaignState, walkedId: string): Undo {
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  const changed = new Set(keys.filter((key) => hashOf(before[key]) !== hashOf(after[key])));
  const watched = keys.filter((key) => changed.has(key) || !key.startsWith('map:') || key.startsWith(`map:${walkedId}:`));
  return {
    before: Object.fromEntries([...changed].map((key) => [key, before[key] ?? null])),
    after: Object.fromEntries(watched.map((key) => [key, hashOf(after[key])])),
  };
}

const stillAsLeft = ({ after }: Undo, now: CampaignState): boolean =>
  Object.entries(after).every(([key, hash]) => hashOf(now[key]) === hash) && Object.keys(now).every((key) => !key.startsWith('row:') || key in after);

/** The last walk on this map can be taken back no more: the fight has begun, or its numbers were confirmed by hand. */
export async function dropUndo(campaignId: string, mapId: string, db: Db = prisma): Promise<void> {
  await db.travelWalk.updateMany({ where: { campaignId, mapId }, data: { undo: Prisma.DbNull } });
  await db.$executeRaw`UPDATE "Map" SET "travel" = jsonb_set("travel", '{canTakeBack}', 'false') WHERE id = ${mapId} AND "travel" IS NOT NULL`;
}

const stored = (value: unknown) => (value === null || value === undefined ? Prisma.DbNull : toJson(value));

async function putBack(tx: Prisma.TransactionClient, campaignId: string, before: CampaignState): Promise<void> {
  const columns = new Map<string, Partial<Record<Column, unknown>>>();
  for (const [key, value] of Object.entries(before)) {
    const [kind, name = '', rest = ''] = [key.split(':')[0], key.split(':')[1], key.split(':').slice(2).join(':')];
    if (kind === 'calendar') await tx.campaign.update({ where: { id: campaignId }, data: { calendar: stored(value) }, select: { id: true } });
    else if (kind === 'character') await tx.character.update({ where: { id: name }, data: { data: toJson(value) }, select: { id: true } });
    else if (kind === 'map') columns.set(name, { ...columns.get(name), [rest]: value });
    else {
      const table = name as Clocked;
      const [into, by] = [Prisma.raw(`"${table}"`), Prisma.raw(`"${CLOCKED[table]}"`)];
      await tx.$executeRaw`DELETE FROM ${into} t WHERE t.${by} = ${rest} AND ${ofCampaign(table, campaignId)}`;
      if (value) await tx.$executeRaw`INSERT INTO ${into} SELECT * FROM jsonb_populate_record(NULL::${into}, ${JSON.stringify(value)}::jsonb)`;
    }
  }
  for (const [id, { travel, fogData, ...lists }] of columns) {
    await tx.map.update({
      where: { id },
      data: {
        ...Object.fromEntries(Object.entries(lists).map(([column, value]) => [column, toJson(value)])),
        ...(fogData !== undefined && { fogData: stored(fogData) }),
        // The walk before this one is no longer kept.
        ...(travel !== undefined && { travel: stored(travel && { ...travel, canTakeBack: false }) }),
      },
      select: { id: true },
    });
  }
}

/** The last walk on this map undone, for who has the campaign's turn (services/travelDay.ts inTurn). False, with nothing changed, where something else has happened since. */
export async function takeBackWalk(campaignId: string, userId: string, mapId: string): Promise<boolean> {
  const walk = await prisma.travelWalk.findFirst({ where: { campaignId, mapId, undo: { not: Prisma.DbNull } }, orderBy: { createdAt: 'desc' } });
  if (!walk) return false;
  const undo = walk.undo as unknown as Undo;
  const idsOf = (kind: string) => [...new Set(Object.keys(undo.before).filter((key) => key.startsWith(`${kind}:`)).map((key) => key.split(':')[1]!))].sort();
  const [maps, characters] = [idsOf('map'), idsOf('character')];
  const back = await withMapsLocked([...maps, mapId], async (tx) => {
    // The same order as every other writer: the maps, the campaign, the sheets.
    await tx.$queryRaw`SELECT id FROM "Campaign" WHERE id = ${campaignId} FOR UPDATE`;
    for (const id of characters) await holdCharacter(tx, id);
    if (!stillAsLeft(undo, await campaignState(tx, campaignId, mapId))) return false;
    await putBack(tx, campaignId, undo.before);
    await tx.travelWalk.delete({ where: { campaignId_dayId: { campaignId, dayId: walk.dayId } } });
    return true;
  });
  if (!back) {
    await dropUndo(campaignId, mapId);
    return false;
  }
  // A rest that was offered with the night before the walk is offered no more.
  await bestEffort('rest cards after a walk was taken back', () => withdrawRests(getSocketInstance(), campaignId, walk.createdAt));
  if ('calendar' in undo.before) sendCalendar(campaignId, undo.before.calendar);
  await bestEffort('sheets after a walk was taken back', async () => {
    for (const character of await prisma.character.findMany({ where: { id: { in: characters } } })) {
      await emitCharacterUpdated(campaignId, character, { characterId: character.id, userId, tokensChanged: false });
      await emitHitPoints(getSocketInstance(), campaignId, character.id);
    }
  });
  if (Object.keys(undo.before).some((key) => key.startsWith('row:'))) {
    await resendEffects(campaignId);
    for (const id of maps) await bestEffort('areas after a walk was taken back', () => resendAreas(campaignId, id));
  }
  // The map they walked on goes with its fog (services/travelMap.ts).
  await bestEffort('maps after a walk was taken back', () => afterMaps(campaignId, maps.filter((id) => id !== mapId)));
  return true;
}
