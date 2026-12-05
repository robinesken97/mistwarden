import { z } from 'zod';
import { ASSET_LIMITS } from './assetLimits';

/**
 * How a token picture sits in its circle (Mistwarden): the point kept in
 * place as a share of the picture's width and height, 0 to 1, and the zoom,
 * 1 (the whole picture) to ASSET_LIMITS.maxFramingZoom. The body of
 * PATCH /api/assets/:id/framing, and what a campaign archive carries.
 */
export const AssetFramingSchema = z.object({
  focusX: z.number({ error: 'focusX must be a number from 0 to 1' }).min(0, 'focusX must be from 0 to 1').max(1, 'focusX must be from 0 to 1'),
  focusY: z.number({ error: 'focusY must be a number from 0 to 1' }).min(0, 'focusY must be from 0 to 1').max(1, 'focusY must be from 0 to 1'),
  zoom: z
    .number({ error: `zoom must be a number from 1 to ${ASSET_LIMITS.maxFramingZoom}` })
    .min(1, `zoom must be from 1 to ${ASSET_LIMITS.maxFramingZoom}`)
    .max(ASSET_LIMITS.maxFramingZoom, `zoom must be from 1 to ${ASSET_LIMITS.maxFramingZoom}`),
});

export type AssetFraming = z.infer<typeof AssetFramingSchema>;

/** The framing every picture has until one is set: the whole picture. */
export const DEFAULT_FRAMING: AssetFraming = { focusX: 0.5, focusY: 0.5, zoom: 1 };
