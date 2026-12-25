/**
 * What a theme may be: the names of the app's themes and fonts, and the four
 * colours of a custom theme.
 *
 * Shared by a user's own preferences and the instance's default theme, which
 * the Admin Panel sets for every visitor, the sign-in page included. Both are
 * painted into CSS, so both are checked the same way.
 *
 * Modified for Mistwarden on 2026-11-24: added the mistwarden theme and font.
 * Modified for Mistwarden on 2026-12-20: four themes; a retired one is read as its successor.
 * Modified for Mistwarden on 2026-12-25: a custom theme needs only its primary colour.
 */

import { z } from 'zod';

// The theme and font ids of frontend/src/themes.ts; keepInStep.test.ts fails
// when the two differ. `custom` is a sentinel meaning the colours come from
// customThemeColors.
export const THEME_IDS = [
  'mistwarden',
  'cozy-default',
  'midnight-court',
  'slate-modern',
  'custom',
] as const;

/**
 * The preset themes the app no longer offers (2026-12-20: four instead of
 * seventeen), each with the one that took its place: light stays light, dark
 * stays dark. The migration 20261220120000_retired_themes wrote this table into
 * the stored settings; a request that still names a retired theme (a tab open
 * since before the update, an older client) is given its successor instead of
 * a refusal. The same table is RETIRED_THEMES in frontend/src/themes.ts, and
 * keepInStep.test.ts holds the two and the migration to it.
 */
export const RETIRED_THEME_IDS: Readonly<Record<string, (typeof THEME_IDS)[number]>> = {
  'autumn-hearth': 'cozy-default',
  'desert-sand': 'cozy-default',
  'rose-garden': 'cozy-default',
  'dragonfire': 'cozy-default',
  'parchment-classic': 'cozy-default',
  'ocean-depths': 'slate-modern',
  'northern-frost': 'slate-modern',
  'enchanted-forest': 'slate-modern',
  'twilight-vale': 'slate-modern',
  'arcane-storm': 'slate-modern',
  'obsidian-night': 'mistwarden',
  'shadow-realm': 'mistwarden',
  'deep-dungeon': 'midnight-court',
};

/** A theme id: one of THEME_IDS, a retired one read as its successor. */
export const ThemeIdSchema = z.preprocess(
  (value) => (typeof value === 'string' && Object.prototype.hasOwnProperty.call(RETIRED_THEME_IDS, value) ? RETIRED_THEME_IDS[value] : value),
  z.enum(THEME_IDS)
);

export const FONT_IDS = [
  'mistwarden',
  'default',
  'medieval',
  'elegant',
  'modern',
  'handwritten',
  'clean',
  'scholarly',
  'gothic',
] as const;

const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

// Only the primary is needed (the frontend derives the rest); `scheme` picks light or dark while no background does.
// A record stored with all four colours reads as all four set.
export const CustomThemeColorsSchema = z.object({
  primary: z.string().regex(HEX_COLOR_REGEX, 'primary must be #RRGGBB'),
  accent: z.string().regex(HEX_COLOR_REGEX, 'accent must be #RRGGBB').optional(),
  background: z.string().regex(HEX_COLOR_REGEX, 'background must be #RRGGBB').optional(),
  text: z.string().regex(HEX_COLOR_REGEX, 'text must be #RRGGBB').optional(),
  scheme: z.enum(['light', 'dark']).optional(),
}).strict();

export type CustomThemeColors = z.infer<typeof CustomThemeColorsSchema>;
