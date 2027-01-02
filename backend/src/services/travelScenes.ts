// Added for Mistwarden on 2027-01-01.
/**
 * A scene that is there no more (deleted, or left out of an import): no place of a travel map opens it (Token.sceneId), no journey offers it
 * (Map.travel.lastSceneId), and no scene leads back to it (Map.travelFrom).
 */

import { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { readTokens, toJson } from '../utils/prisma-json';
import { readTravel, readTravelFrom } from '../utils/travelMap';

/** The campaign's maps that name this scene. */
export async function scenesNaming(db: Prisma.TransactionClient | typeof prisma, campaignId: string, sceneId: string): Promise<string[]> {
  const rows = await db.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM "Map" WHERE "campaignId" = ${campaignId}
      AND (jsonb_path_exists("tokens", '$[*] ? (@.sceneId == $id)', jsonb_build_object('id', ${sceneId}::text))
        OR "travel"->>'lastSceneId' = ${sceneId} OR "travelFrom"->>'mapId' = ${sceneId})`;
  return rows.map((row) => row.id);
}

/** Take the scene off one map that names it, under that map's lock. */
export async function forgetSceneOn(tx: Prisma.TransactionClient, mapId: string, sceneId: string): Promise<void> {
  const map = await tx.map.findUnique({ where: { id: mapId }, select: { tokens: true, travel: true, travelFrom: true } });
  if (!map) return;
  const travel = readTravel(map.travel);
  await tx.map.update({
    where: { id: mapId },
    data: {
      tokens: toJson(readTokens(map.tokens).map((t) => (t.sceneId === sceneId ? { ...t, sceneId: null } : t))),
      ...(travel?.lastSceneId === sceneId && { travel: toJson({ ...travel, lastSceneId: undefined }) }),
      ...(readTravelFrom(map.travelFrom)?.mapId === sceneId && { travelFrom: Prisma.DbNull }),
    },
    select: { id: true },
  });
}

export async function forgetSceneIn(tx: Prisma.TransactionClient, campaignId: string, sceneId: string): Promise<void> {
  for (const mapId of await scenesNaming(tx, campaignId, sceneId)) await forgetSceneOn(tx, mapId, sceneId);
}
