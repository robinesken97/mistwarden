// Added for Mistwarden on 2027-01-02.
/**
 * The light a feature's state sheds (model.ts FeatureState `light`): an area of the map that follows its holder's token, as the one of a Light
 * cast on a creature does (utils/areaGeometry.ts areaLights), bright to its radius and dim as far again. Its id is kept on the state's effect
 * (`lights`), whose end, by any path, takes it off the map. Taken away by hand it is gone, and the state goes on.
 * shortcut: on the map its holder stands on as the state begins; switched on anew on another map.
 */

import { randomUUID } from 'crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { toJson } from '../utils/prisma-json';
import { readEffects } from '../utils/rules/effects/model';
import { NewAreaSchema } from '../validators/areas';
import { bestEffort, getSocketInstance } from '../websocket/utils';
import { tellGms } from './falls';
import { addArea } from './mapAreas';
import type { EndedRow } from './effectConditions';
// Cycles, used at call time only.
import { endAreas } from './areaZones';
import { holderOfCharacter } from './moments';

const lightsOf = (row: { effect: unknown }): string[] => readEffects([row.effect])?.[0]?.lights ?? [];
/** Whether a row took a light along. */
export const shedsLight = (row: { effect: unknown }): boolean => lightsOf(row).length > 0;

/** The areas of a campaign's maps that are lights of its effects: no copy of a map takes them along, as it takes no effect that would end them. */
export async function lightsOfEffects(db: Pick<Prisma.TransactionClient, 'activeEffect'>, campaignId: string): Promise<Set<string>> {
  return new Set((await db.activeEffect.findMany({ where: { campaignId }, select: { effect: true } })).flatMap(lightsOf));
}

/** Light the state's holder up, for the effect `rowId` that switched it on. Never throws: the state is on. */
export async function lightUp(campaignId: string, userId: string, characterId: string, rowId: string, { name, feet }: { name: string; feet: number }): Promise<void> {
  await bestEffort('states.light', async () => {
    const holder = await holderOfCharacter(campaignId, characterId);
    if (!holder?.mapId) return;
    const area = NewAreaSchema.parse({
      shape: 'sphere', anchorX: 0, anchorY: 0, sizeFt: feet, label: name.slice(0, 60), exact: true, followTokenId: holder.token.id, effect: 'light',
      audience: holder.token.visible === false ? 'GM' : 'ALL', casterCharacterId: characterId,
    });
    const id = randomUUID();
    const put = await addArea({ campaignId, userId, role: 'GM' }, holder.mapId, area, false, { id, free: false, within: async (tx) => {
      const row = await tx.activeEffect.findUnique({ where: { id: rowId }, select: { effect: true } });
      if (!row) throw new Error('the state is over already');
      await tx.activeEffect.update({ where: { id: rowId }, data: { effect: toJson({ ...(row.effect as object), lights: [...lightsOf(row), id] }) } });
    } });
    if (!put.ok) await tellGms(campaignId, name.slice(0, 100), `${name}: its light is not on the map (${put.error})`, holder.token.id);
  });
}

/** These effects are over, and so are the lights they shed. Never throws. */
export async function endLights(rows: ReadonlyArray<Pick<EndedRow, 'campaignId' | 'effect'>>): Promise<void> {
  const ids = rows.flatMap(lightsOf);
  if (ids.length === 0) return;
  await bestEffort('states.light.over', async () => {
    const areas = await prisma.mapArea.findMany({ where: { id: { in: ids }, map: { campaignId: rows[0].campaignId } } });
    if (areas.length > 0) await endAreas(getSocketInstance(), rows[0].campaignId, areas);
  });
}
