// Added for Mistwarden on 2026-12-06.
/**
 * The instance's sheet form PDF (services/sheetForm.ts): anyone signed in
 * reads it, to fill it with a character in their browser; an administrator
 * uploads or removes it.
 */

import { Router, type Request, type Response, type NextFunction } from 'express';
import multer from 'multer';
import { requireAuth, requireAdmin } from '../middleware/auth';
import { MULTIPART_FIELD_LIMITS, MULTIPART_NAME_CHARSET } from '../utils/multipartLimits';
import {
  SHEET_FORM_MAX_BYTES, checkSheetForm, removeSheetForm, sheetFormExists, sheetFormPath, storeSheetForm,
} from '../services/sheetForm';
import logger from '../utils/logger';

const router = Router();

const upload = multer({
  ...MULTIPART_NAME_CHARSET,
  storage: multer.memoryStorage(),
  limits: { fileSize: SHEET_FORM_MAX_BYTES, files: 1, ...MULTIPART_FIELD_LIMITS },
});

router.get('/', requireAuth, async (_req: Request, res: Response) => {
  if (!(await sheetFormExists())) return res.status(404).json({ error: 'Not Found', message: 'No sheet form PDF has been uploaded.' });
  res.setHeader('Cache-Control', 'no-cache');
  return res.sendFile(sheetFormPath(), { headers: { 'Content-Type': 'application/pdf' } });
});

router.put(
  '/',
  requireAdmin,
  (req: Request, res: Response, next: NextFunction) => upload.single('file')(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'File Too Large', message: 'The file is larger than 10 MB.' });
    }
    if (err) return res.status(400).json({ error: 'Validation Error', message: 'The upload could not be read.' });
    return next();
  }),
  async (req: Request, res: Response) => {
    const file = req.file;
    if (!file) return res.status(400).json({ error: 'Validation Error', message: 'No file was sent.' });
    const check = await checkSheetForm(file.buffer);
    if (!check.ok) return res.status(400).json({ error: 'Validation Error', message: check.message });
    try {
      await storeSheetForm(file.buffer);
      return res.json({ fieldCount: check.fieldCount });
    } catch (error) {
      logger.error('Error storing the sheet form PDF:', error);
      return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to store the sheet form PDF.' });
    }
  },
);

router.delete('/', requireAdmin, async (_req: Request, res: Response) => {
  try {
    await removeSheetForm();
    return res.status(204).end();
  } catch (error) {
    logger.error('Error removing the sheet form PDF:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to remove the sheet form PDF.' });
  }
});

export default router;
