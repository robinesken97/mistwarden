// Added for Mistwarden on 2026-12-25.
/**
 * The curses on a character's items (services/itemCurses.ts), the DM's alone. Mounted at
 * /api/campaigns/:campaignId/characters/:characterId/item-curses. The list is campaignItemSecrets.ts's.
 */

import { Router, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/rbac';
import { campaignGM } from '../middleware/compose';
import { gmActionLimiter } from '../middleware/gmActionLimiter';
import { liftCurse, removeCurse, revealCurse, setCurse, tellCurses } from '../services/itemCurses';
import { tellSecretsChanged } from '../services/itemSecrets';
import { bestEffort, emitCharacterUpdated } from '../websocket/utils';
import { characterForReader } from '../utils/gmNotes';
import logger from '../utils/logger';

const router = Router({ mergeParams: true });

type Change = typeof setCurse | typeof revealCurse | typeof liftCurse;

type RevealedBody = Extract<Awaited<ReturnType<typeof revealCurse>>, { character: unknown }>['body'];

/** Run a change and tell of it: `character.updated` only where the sheet was written, which an unrevealed curse never does. */
const change = (run: Change) => async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, characterId } = req.params;
    const done = await run(campaignId, characterId, req.body);
    if (done.status !== 200) return res.status(done.status).json(done.body);
    if (!('character' in done)) {
      await tellSecretsChanged(campaignId, characterId);
      return res.json(done.body);
    }
    await bestEffort('character.updated for a curse', () => emitCharacterUpdated(campaignId, done.character, { characterId, userId: req.session.userId!, tokensChanged: false }));
    if (run === revealCurse) {
      const { inventoryIndex, name, curse } = done.body as RevealedBody;
      await tellCurses(campaignId, done.character, [{ event: 'revealed', payload: { inventoryIndex, name, curse } }]);
      await tellSecretsChanged(campaignId, characterId);
    }
    return res.json({ ...done.body, character: characterForReader(done.character, true) });
  } catch (error) {
    logger.error('Failed to change a curse', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to change the curse.' });
  }
};

/** PUT — set or change a curse: { curse } with { inventoryIndex, expectedName } or { secretId } (GM only, as all here). */
router.put('/', campaignGM, gmActionLimiter, change(setCurse));
/** POST /remove — take it away for good: { inventoryIndex, expectedName } or { secretId }. */
router.post('/remove', campaignGM, gmActionLimiter, change(removeCurse));
/** POST /reveal — the row shows it from now on: { secretId, inventoryIndex, expectedName }. */
router.post('/reveal', campaignGM, gmActionLimiter, change(revealCurse));
/** POST /lift — Remove Curse on a row that shows one: { inventoryIndex, expectedName }. */
router.post('/lift', campaignGM, gmActionLimiter, change(liftCurse));

export default router;
