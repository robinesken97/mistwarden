// Added for Mistwarden on 2026-12-18.
// ============================================
// Who a token names its sheet to (services/sheetHp.ts sheetIdsSentTo) changed for a whole sheet: its NPC mark, its
// campaign, its owner's role or seat. Each place that names a sheet by a token is sent again, so the id appears where
// it is now theirs and goes where it is not: the map the table is shown, the initiative order and the effects.
// ============================================

import { prisma } from '../config/database';
import { bestEffort, getSocketInstance } from '../websocket/utils';
import { broadcastMapData } from '../websocket/shared';
import { resendInitiative } from './initiative';
import { resendEffects } from './effects';

/** Send the campaign's players the map, the initiative order and the effects again. Never throws: the change is saved. */
export async function resendSheetNames(campaignId: string): Promise<void> {
  await bestEffort('the map after a change to who reads a sheet', async () => {
    const shown = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
    const map = shown?.currentMapId ? await prisma.map.findUnique({ where: { id: shown.currentMapId } }) : null;
    if (map) await broadcastMapData(getSocketInstance(), campaignId, map, 'players');
  });
  await bestEffort('the order after a change to who reads a sheet', () => resendInitiative(campaignId));
  await resendEffects(campaignId);
}
