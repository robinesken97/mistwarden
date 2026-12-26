// Added for Mistwarden on 2026-12-06.
/**
 * Which of a map's pictures the time of day shows. A period says day or
 * night (one stored before it said either reads by its name, as the server's
 * periodPicture in backend utils/vibe-presets.ts does), and a map shows its
 * night picture only while the period in force says night and it has one.
 */

import { Clock, Moon, Sun, Sunrise, Sunset, type LucideIcon } from 'lucide-react';
import type { CampaignMap, VibePeriod } from '@/types';

export type PeriodPicture = 'day' | 'night';

const PERIOD_ICONS: Record<string, LucideIcon> = { dawn: Sunrise, day: Sun, dusk: Sunset, night: Moon };

/** A period's symbol, by its name; a clock for one of the DM's own. */
export function periodIcon(name: string): LucideIcon {
  return PERIOD_ICONS[name.trim().toLowerCase()] ?? Clock;
}

/** The picture a period shows: as stored, else night for a period named "night" and day for any other. */
export function periodPicture(period: Pick<VibePeriod, 'name' | 'picture'>): PeriodPicture {
  return period.picture ?? (period.name.trim().toLowerCase() === 'night' ? 'night' : 'day');
}

/**
 * The address of the picture to draw a map with: its night picture while the
 * period in force (named `currentVibe`, matched as the tint is) shows night
 * and the map has one, else its own. Undefined until both the map and the
 * campaign are known, so a page opened at night never loads the day picture
 * first.
 */
export function pictureOnScreen(
  map: Pick<CampaignMap, 'imageUrl' | 'nightImageUrl'> | null | undefined,
  campaign: { vibeSettings?: { periods?: VibePeriod[] } | null; currentVibe?: string | null } | null | undefined,
): string | undefined {
  if (!map || !campaign) return undefined;
  const period = campaign.currentVibe ? campaign.vibeSettings?.periods?.find((p) => p.name === campaign.currentVibe) : undefined;
  return map.nightImageUrl && period && periodPicture(period) === 'night' ? map.nightImageUrl : map.imageUrl;
}
