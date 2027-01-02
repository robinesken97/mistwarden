// Added for Mistwarden on 2027-01-02.
/**
 * Sentient items and artifacts on a character's sheet (services/itemLore.ts), the DM's alone. Mounted at
 * /api/campaigns/:campaignId/characters/:characterId/item-lore. What is kept is in campaignItemSecrets.ts's list, as `lore`.
 */

import { Router, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/rbac';
import { campaignGM } from '../middleware/compose';
import { gmActionLimiter } from '../middleware/gmActionLimiter';
import { contestMind, controlOwner, rollArtifact, setLore, showLore } from '../services/itemLore';
import { tellSecretsChanged } from '../services/itemSecrets';
import { bestEffort, emitCharacterUpdated } from '../websocket/utils';
import { characterForReader } from '../utils/gmNotes';
import logger from '../utils/logger';

const router = Router({ mergeParams: true });

/** Run a change and tell of it: `character.updated` only where the sheet was written. */
const change = (run: typeof setLore | typeof rollArtifact | typeof showLore | typeof contestMind | typeof controlOwner) => async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, characterId } = req.params;
    const done = await run(campaignId, characterId, req.body);
    if (done.status !== 200) return res.status(done.status).json(done.body);
    if (run !== contestMind) await tellSecretsChanged(campaignId, characterId);
    if (!('character' in done)) return res.json(done.body);
    await bestEffort('character.updated for an item\'s lore', () => emitCharacterUpdated(campaignId, done.character, { characterId, userId: req.session.userId!, tokensChanged: false }));
    return res.json({ ...done.body, character: characterForReader(done.character, true) });
  } catch (error) {
    logger.error('Failed to change an item\'s lore', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to change what is kept about the item.' });
  }
};

/** PUT — keep, change or take away a mind or an artifact's properties: { mind?, artifact? } with { inventoryIndex, expectedName } or { secretId } (GM only, as all here). */
router.put('/', campaignGM, gmActionLimiter, change(setLore));
/** POST /roll — properties of an artifact from the tables: { draw: { minorGood, majorGood, minorBad, majorBad } } with a row or an entry, as above. */
router.post('/roll', campaignGM, gmActionLimiter, change(rollArtifact));
/** POST /show — what the row shows from now on: { secretId, inventoryIndex, expectedName, mind?: [fields], artifact?: [ids] }. */
router.post('/show', campaignGM, gmActionLimiter, change(showLore));
/** POST /contest — the thwarted item against its owner: { secretId, demand?, typed? }. */
router.post('/contest', campaignGM, gmActionLimiter, change(contestMind));
/** POST /control — it tries to take control, or the save again after damage: { secretId, repeat?, result? }. */
router.post('/control', campaignGM, gmActionLimiter, change(controlOwner));

export default router;
