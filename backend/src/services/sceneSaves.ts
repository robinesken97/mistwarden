// Added for Mistwarden on 2026-12-26.
/**
 * Saves a condition of the scene asks for every so many minutes (Map.sceneConditions `save`; the arithmetic is
 * utils/sceneConditions.ts). Time that passes outside a fight (`time.pass`, a day of travel) counts on the map the table is on,
 * for hidden conditions too, and the DM alone is told how many saves are due. Nothing is rolled, and what a failure does is the DM's.
 */

import { prisma } from '../config/database';
import { withMapsLocked } from '../utils/mapTokens';
import { readTokens, toJson } from '../utils/prisma-json';
import { ABILITY_LABELS } from '../utils/rules/fifthEdition';
import { passSceneMinutes, readSceneConditions } from '../utils/sceneConditions';
import { tokenDisplayName } from '../utils/tokenDisplayName';
import { bestEffort } from '../websocket/utils';
import { tellGms } from './falls';

/** Minutes pass for the conditions of the current map. The time has passed by now: a failure here is logged and undoes nothing. */
export async function passSceneTime(campaignId: string, minutes: number): Promise<void> {
  await bestEffort('the saves of the scene', async () => {
    const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMap: { select: { id: true, sceneConditions: true } } } });
    const map = campaign?.currentMap;
    if (!map || !readSceneConditions(map.sceneConditions).some((c) => c.save)) return;
    const { due, tokens } = await withMapsLocked([map.id], async (tx) => {
      const row = await tx.map.findUniqueOrThrow({ where: { id: map.id }, select: { sceneConditions: true, tokens: true } });
      const passed = passSceneMinutes(readSceneConditions(row.sceneConditions), minutes);
      await tx.map.update({ where: { id: map.id }, data: { sceneConditions: toJson(passed.list) } });
      return { due: passed.due, tokens: row.tokens };
    });
    const names = readTokens(tokens).filter((t) => t.type !== 'object' && (t.type === 'player' || !!t.controlledBy)).map(tokenDisplayName).join(', ');
    for (const { label, save, saves } of due) {
      await tellGms(campaignId, label, `${label}: ${saves} ${saves === 1 ? 'save' : 'saves'} due, DC ${save.dc} ${ABILITY_LABELS[save.ability]}${names && ` (${names})`}. Rounds of combat are not counted.`);
    }
  });
}
