// Added for Mistwarden on 2027-01-02.
/** Dice rolled ahead of time (utils/aheadDice.ts) are over with the long rest the DM lets pass (effectClock.ts passTime). A sheet's own long rest ends them as it is saved (routes/characters.ts). */

import { prisma } from '../config/database';
import { aheadDiceOf, withAheadDice } from '../utils/aheadDice';
import { lockAndRead } from '../utils/featureSpend';
import { bestEffort, emitCharacterUpdated } from '../websocket/utils';
import { tellGms } from './falls';
import { justRested } from './restOffers';

/**
 * Of a character whose sheet just took that rest, before the DM passed its time, the dice are of after it, as the sheet's own rest
 * ended the older ones: they stay (restOffers.ts justRested, which a server restart forgets).
 * `byHand` (`automation.effectClock` manual): nothing changes, and the DM is told.
 */
export async function endAheadDice(campaignId: string, byHand: boolean): Promise<void> {
  const sheets = await prisma.character.findMany({ where: { campaignId, gameSystem: 'FIFTH_EDITION' }, select: { id: true, name: true, data: true } });
  for (const { id, name, data } of sheets) {
    const held = aheadDiceOf(data);
    if (held.length === 0 || justRested(campaignId, id, 'long')) continue;
    if (byHand) {
      const features = [...new Set(held.map((d) => d.feature))].join(', ');
      await tellGms(campaignId, features.slice(0, 100), `${features}: ${name} still holds dice rolled ahead. They are over with the long rest of its sheet.`);
      continue;
    }
    await bestEffort('dice.ahead.over', async () => {
      const written = await prisma.$transaction(async (tx) => {
        const fresh = (await lockAndRead(tx, [id])).get(id);
        return fresh && aheadDiceOf(fresh.data).length > 0 ? tx.character.update({ where: { id }, data: { data: withAheadDice(fresh, []) } }) : null;
      });
      if (written) await emitCharacterUpdated(campaignId, written, { characterId: id, tokensChanged: false });
    });
  }
}
