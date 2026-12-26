// Added for Mistwarden on 2026-12-22.
/** The head's HP bar in the sketches' colours: the shared HpBar, its track, green and temporary part overridden. */

import { HP_HUES, hpTier, hueColour } from '@/utils/tokenColours';

export const HEAD_BAR = 'bg-fill! [&>div+div]:bg-info-ink!';

/** The sketches draw a healthy bar in the theme's green; a low one keeps the app's warning colours. */
export function headBarFill(current: number, max: number): string {
  const tier = hpTier(max > 0 ? Math.max(0, Math.min(1, current / max)) : 0);
  return tier === 'full' || tier === 'good' ? 'rgb(var(--rgb-success-ink))' : hueColour(HP_HUES[tier]);
}
