// Added for Mistwarden on 2027-01-01.
/**
 * A scene that is there no more (deleted, or left out of an import): no place of a travel map opens it (Token.sceneId), no journey offers it
 * (Map.travel.lastSceneId), and no scene leads back to it (Map.travelFrom).
 */

import { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { readTokens, toJson } from '../utils/prisma-json';
import { readTravel, readTravelFrom } from '../utils/travelMap';

/** The campaign's maps that name one of these scenes, in one question however many they are. */
export async function scenesNaming(db: Prisma.TransactionClient | typeof prisma, campaignId: string, sceneIds: readonly string[]): Promise<string[]> {
  const rows = await db.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM "Map" WHERE "campaignId" = ${campaignId}
      AND (jsonb_path_exists("tokens", '$[*] ? (@.sceneId == $ids[*])', jsonb_build_object('ids', to_jsonb(${sceneIds}::text[])))
        OR "travel"->>'lastSceneId' = ANY(${sceneIds}::text[]) OR "travelFrom"->>'mapId' = ANY(${sceneIds}::text[]))`;
  return rows.map((row) => row.id);
}

/** Take these scenes off one map that names any of them, under that map's lock. */
export async function forgetScenesOn(tx: Prisma.TransactionClient, mapId: string, sceneIds: readonly string[]): Promise<void> {
  const map = await tx.map.findUnique({ where: { id: mapId }, select: { tokens: true, travel: true, travelFrom: true } });
  if (!map) return;
  const gone: ReadonlySet<string | undefined> = new Set(sceneIds);
  const travel = readTravel(map.travel);
  await tx.map.update({
    where: { id: mapId },
    data: {
      tokens: toJson(readTokens(map.tokens).map((t) => (t.sceneId && gone.has(t.sceneId) ? { ...t, sceneId: null } : t))),
      ...(travel?.lastSceneId && gone.has(travel.lastSceneId) && { travel: toJson({ ...travel, lastSceneId: undefined }) }),
      ...(gone.has(readTravelFrom(map.travelFrom)?.mapId) && { travelFrom: Prisma.DbNull }),
    },
    select: { id: true },
  });
}

export async function forgetScenesIn(tx: Prisma.TransactionClient, campaignId: string, sceneIds: readonly string[]): Promise<void> {
  if (sceneIds.length === 0) return;
  for (const mapId of await scenesNaming(tx, campaignId, sceneIds)) await forgetScenesOn(tx, mapId, sceneIds);
}
