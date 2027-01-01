// Added for Mistwarden on 2026-12-11.
/**
 * The instance's species, backgrounds and feats (no campaign's), for the
 * character builder without a campaign; texts as services/libraryText.ts says
 * outside a campaign. Mounted at /api/character-options.
 *
 * And the Markdown imports of a book's species, backgrounds and feats under
 * a source tag, with deleting a tag's (services/optionImport.ts): platform
 * admins only, as the other library imports. No limiter of its own, for the
 * reason routes/spells.ts gives.
 */

import { Router, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/rbac';
import { adminOnly, authenticated } from '../middleware/compose';
import { libraryReader, readsInstanceText } from '../services/libraryText';
import logger from '../utils/logger';
import { prisma } from '../config/database';
import { SpeciesIconSchema, FeatIconSchema } from '../validators/characterOptions';
import { characterOptions, optionNumbers } from './campaignCharacterOptions';
import { importOptionMarkdown, deleteImportedOptions } from '../services/optionImport';
import { sendSpellOutcome as sendOutcome } from './spells';

const router = Router();

/** The symbol an administrator picks for one row, as routes/classes.ts does a class's. */
function setIcon(kind: 'species' | 'feat', schema: typeof SpeciesIconSchema | typeof FeatIconSchema) {
  return async (req: AuthenticatedRequest, res: Response) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Bad Request', message: `Unknown ${kind} icon` });
    const args = { where: { id: req.params.id }, data: { icon: parsed.data.icon } };
    try {
      const updated = await (kind === 'species' ? prisma.speciesTemplate.updateMany(args) : prisma.featTemplate.updateMany(args));
      if (updated.count === 0) return res.status(404).json({ error: 'Not Found', message: `No such ${kind}` });
      return res.json({ id: req.params.id, icon: parsed.data.icon });
    } catch (error) {
      logger.error(`Error setting a ${kind} icon:`, error);
      return res.status(500).json({ error: 'Internal Server Error', message: `Failed to set the ${kind} icon.` });
    }
  };
}

router.patch('/species/:id/icon', adminOnly, setIcon('species', SpeciesIconSchema));
router.patch('/feats/:id/icon', adminOnly, setIcon('feat', FeatIconSchema));

router.get('/', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (req.query.numbers === '1') return res.json(await optionNumbers(null, libraryReader(req)));
    return res.json(await characterOptions(null, libraryReader(req), await readsInstanceText(req), req.query.all === '1'));
  } catch (error) {
    logger.error('Error listing the instance character options:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to list character options.' });
  }
});

router.post('/species/import-markdown', adminOnly, (req: AuthenticatedRequest, res: Response) =>
  sendOutcome(res, () => importOptionMarkdown('species', req.body), 'Failed to import the species'));

router.delete('/species/imported/:sourceTag', adminOnly, (req: AuthenticatedRequest, res: Response) =>
  sendOutcome(res, () => deleteImportedOptions('species', req.params.sourceTag), 'Failed to delete the imported species'));

router.post('/backgrounds/import-markdown', adminOnly, (req: AuthenticatedRequest, res: Response) =>
  sendOutcome(res, () => importOptionMarkdown('background', req.body), 'Failed to import the backgrounds'));

router.delete('/backgrounds/imported/:sourceTag', adminOnly, (req: AuthenticatedRequest, res: Response) =>
  sendOutcome(res, () => deleteImportedOptions('background', req.params.sourceTag), 'Failed to delete the imported backgrounds'));

router.post('/feats/import-markdown', adminOnly, (req: AuthenticatedRequest, res: Response) =>
  sendOutcome(res, () => importOptionMarkdown('feat', req.body), 'Failed to import the feats'));

router.delete('/feats/imported/:sourceTag', adminOnly, (req: AuthenticatedRequest, res: Response) =>
  sendOutcome(res, () => deleteImportedOptions('feat', req.params.sourceTag), 'Failed to delete the imported feats'));

export default router;
