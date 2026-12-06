import { Router, Request, Response } from 'express';
import { UPLOAD_LIMITS, MAX_UPLOAD_BYTES } from '../utils/fileUtils';
import { MAP_PICTURE_MAX_SIDE } from '../utils/mapPicture';
import { isSmtpConfigured } from '../services/email';
import { aiConfig } from '../services/aiWriter';
import { youtubeEnabled } from '../services/youtube';
import { sheetFormExists } from '../services/sheetForm';

const router = Router();

/**
 * Public client configuration
 *
 * The SPA is built at image-build time, so anything baked into the bundle needs
 * a rebuild to change. Upload limits are served here instead, letting the
 * MAX_<TYPE>_SIZE_MB environment variables take effect when the backend next
 * starts with them (under Docker, `docker compose up -d`: a restart keeps the
 * environment the container was created with).
 */

/**
 * GET /api/config
 * Returns the upload limits the server enforces, and whether this instance can
 * send email.
 * Public endpoint — no authentication required, no sensitive values.
 *
 * The SMTP entry is a bare boolean on purpose: host, port, user and TLS mode
 * stay on the admin-only /api/admin/config. A campaign GM is not necessarily a
 * platform admin, so without this they could not tell whether the "also email
 * them" option on an invitation would do anything at all.
 */
router.get('/', async (_req: Request, res: Response) => {
  res.json({
    uploadLimits: { ...UPLOAD_LIMITS },
    maxUploadBytes: MAX_UPLOAD_BYTES,
    // Mistwarden, 2026-12-04: the longest side a map picture is kept at (MAP_PICTURE_MAX_SIDE).
    mapPictureMaxSide: MAP_PICTURE_MAX_SIDE,
    smtp: { configured: isSmtpConfigured() },
    // Mistwarden: whether GMs get writing help; which provider and its key stay on the server.
    ai: { enabled: aiConfig() !== null },
    // Mistwarden, 2026-12-05: whether the GM may play YouTube videos (YOUTUBE_ENABLED).
    youtube: { enabled: youtubeEnabled() },
    // Mistwarden, 2026-12-06: whether an admin uploaded a fillable sheet form PDF (/api/sheet-form).
    sheetForm: { available: await sheetFormExists() },
  });
});

export default router;
