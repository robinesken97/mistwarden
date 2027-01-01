// Added for Mistwarden on 2026-12-05.
// A mood as the GM writes it (routes/campaignMoods.ts) and an archive carries it.

import { z } from 'zod';
import { WEATHER_NAMES } from '../utils/weather';
import { HEX_COLOR_PATTERN } from '../utils/styleAllowlists';

export const MAX_MOODS = 50;

export const MoodSchema = z.object({
  name: z.string({ error: 'name is required' }).trim().min(1, { error: 'Give the mood a name' }).max(40, { error: 'A mood name is at most 40 characters' }),
  hue: z.string({ error: 'hue is required' }).regex(HEX_COLOR_PATTERN, { error: 'hue must be a colour as #RRGGBB' }),
  effect: z.enum(WEATHER_NAMES, { error: `effect must be one of ${WEATHER_NAMES.join(', ')}, or null` })
    // An effect of its own before 2.1.0.
    .transform((name) => (name === 'wind' ? 'leaves' : name)).nullable().optional(),
  playlistId: z.uuid({ error: 'playlistId must be a playlist id' }).nullable().optional(),
});
