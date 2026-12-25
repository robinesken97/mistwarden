// Added for Mistwarden on 2026-12-26.
/**
 * What the DM keeps about a character's unidentified items (services/itemSecrets.ts), the DM's alone. Mounted at
 * /api/campaigns/:campaignId/characters/:characterId/item-secrets; giving one is campaignInventory.ts.
 */

import { Router, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/rbac';
import { campaignGM } from '../middleware/compose';
import { gmActionLimiter } from '../middleware/gmActionLimiter';
import { deleteItemSecret, identifyItem, listItemSecrets, tellIdentified, tellSecretsChanged } from '../services/itemSecrets';
import { bestEffort, emitCharacterUpdated } from '../websocket/utils';
import { characterForReader } from '../utils/gmNotes';
import logger from '../utils/logger';

const router = Router({ mergeParams: true });

const failed = (res: Response, error: unknown, what: string) => {
  logger.error(`Failed to ${what}`, { err: error });
  return res.status(500).json({ error: 'Internal Server Error', message: `Failed to ${what}.` });
};

/** GET — each entry with the inventory rows that carry its visible name now (GM only). */
router.get('/', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { status, body } = await listItemSecrets(req.params.campaignId, req.params.characterId);
    return res.status(status).json(body);
  } catch (error) {
    return failed(res, error, 'load the unidentified items');
  }
});

/** POST /:secretId/identify — the true item onto the sheet: { how, inventoryIndex, expectedName } or { how, asNewRow: true }. */
router.post('/:secretId/identify', campaignGM, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, characterId, secretId } = req.params;
    const userId = req.session.userId!;
    const done = await identifyItem(campaignId, characterId, secretId, req.body);
    if (!('character' in done)) return res.status(done.status).json(done.body);
    // The item is identified by now: what fails below is told, and undoes nothing.
    await bestEffort('character.updated for an identified item', () => emitCharacterUpdated(campaignId, done.character, { characterId, userId, tokensChanged: false }));
    await tellSecretsChanged(campaignId, characterId);
    let chatError: string | null = 'The chat line was not sent';
    await bestEffort('the chat line of an identified item', async () => {
      chatError = await tellIdentified(campaignId, userId, done.character, { how: done.body.how, visibleName: done.body.visibleName, trueName: String(done.body.item.name) });
    });
    return res.json({ ...done.body, ...(chatError && { chatError }), character: characterForReader(done.character, true) });
  } catch (error) {
    return failed(res, error, 'identify the item');
  }
});

/** DELETE /:secretId — forget the entry; the sheet's row stays as the player knows it. */
router.delete('/:secretId', campaignGM, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, characterId, secretId } = req.params;
    if (!(await deleteItemSecret(campaignId, characterId, secretId))) return res.status(404).json({ error: 'Not Found', message: 'Unidentified item not found' });
    await tellSecretsChanged(campaignId, characterId);
    return res.status(204).end();
  } catch (error) {
    return failed(res, error, 'delete the unidentified item');
  }
});

export default router;
