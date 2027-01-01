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

/**
 * How it is cut in the head of its card, a banner: at zoom 1 it is as tall as that, and it may be smaller. Null gives the cut back to
 * the card. Sent as `{ card }` to the same route.
 */
export const CardFramingSchema = AssetFramingSchema.extend({
  zoom: z.number({ error: `zoom must be a number from 0.5 to ${ASSET_LIMITS.maxFramingZoom}` })
    .min(0.5, `zoom must be from 0.5 to ${ASSET_LIMITS.maxFramingZoom}`)
    .max(ASSET_LIMITS.maxFramingZoom, `zoom must be from 0.5 to ${ASSET_LIMITS.maxFramingZoom}`),
  /** How far it stands past the picture's own side, in the banner's heights. */
  shift: z.number({ error: 'shift must be a number from -2 to 2' }).min(-2, 'shift must be from -2 to 2').max(2, 'shift must be from -2 to 2').optional(),
});
export type CardFraming = z.infer<typeof CardFramingSchema>;
export const CardFramingBodySchema = z.object({ card: CardFramingSchema.nullable() });

/** The stored one, or null where there is none to read. */
export const cardFramingOf = (stored: unknown): CardFraming | null => CardFramingSchema.safeParse(stored).data ?? null;

/** The framing every picture has until one is set: the whole picture. */
export const DEFAULT_FRAMING: AssetFraming = { focusX: 0.5, focusY: 0.5, zoom: 1 };
