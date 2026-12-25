/**
 * The GM giving a character of the campaign an Item Library item
 * (services/itemGive.ts, itemCurses.ts). Mounted at
 * /api/campaigns/:campaignId/characters/:characterId/inventory.
 */

import { Router, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/rbac';
import { campaignGM } from '../middleware/compose';
import { entriesTakenFor, giveCursed } from '../services/itemCurses';
import { giveItem } from '../services/itemGive';
import { giveUnidentified, makeUnidentified, tellSecretsChanged } from '../services/itemSecrets';
import { bestEffort, emitCharacterUpdated } from '../websocket/utils';
import { characterForReader } from '../utils/gmNotes';
import logger from '../utils/logger';

const router = Router({ mergeParams: true });

// The GM gives a character of the campaign an item: { itemId, quantity }; with `unidentified` one its player does not know,
// and with { inventoryIndex, expectedName, unidentified } a row the sheet has is made one (services/itemSecrets.ts).
router.post('/', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, characterId } = req.params;
    // `unidentified` and `curse` decide by being there, whatever they hold: a malformed one is refused, never given openly.
    const body: unknown = req.body;
    const has = (field: string) => typeof body === 'object' && body !== null && field in body;
    const give = has('inventoryIndex') ? makeUnidentified : has('unidentified') ? giveUnidentified : has('curse') ? giveCursed : giveItem;
    const given = await give(campaignId, characterId, body);
    if (!('character' in given)) return res.status(given.status).json(given.body);
    try {
      await emitCharacterUpdated(campaignId, given.character, { characterId, userId: req.session.userId!, tokensChanged: false });
    } catch (error) {
      logger.error('Failed to broadcast a given item; the item stands', { err: error });
    }
    if ('secret' in given.body) await tellSecretsChanged(campaignId, characterId);
    // A new row may be taken for one that an older entry of the DM's is about. The gift stands by now: failing to look is no failure to give.
    let entries: Awaited<ReturnType<typeof entriesTakenFor>> = [];
    if ('added' in given.body && given.body.added) {
      const { inventory } = given.character.data as { inventory: unknown[] };
      const own = 'secret' in given.body ? (given.body.secret as { id: string }).id : undefined;
      await bestEffort('the entries a gift matches', async () => { entries = await entriesTakenFor(campaignId, characterId, inventory.slice(-1), own); });
    }
    return res.status(200).json({ ...given.body, ...(entries.length > 0 && { matchingEntries: entries }), character: characterForReader(given.character, true) });
  } catch (error) {
    logger.error('Error giving an item:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to give the item.' });
  }
});

export default router;
