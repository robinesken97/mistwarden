// Added for Mistwarden on 2026-12-14.
import type { StateKind } from '@/utils/tokenStates';

/**
 * A state's kind in the DOM, in the theme's colours the map's badges are
 * drawn in (map/stateBadges.ts STATE_TONES): harmful danger red, beneficial
 * success green, neutral info blue. `ring` is the readable ink for a symbol's
 * ring (SymbolDisc), `badge` a filled disc, `soft` a small tinted disc.
 */
export const STATE_KIND_TONE: Readonly<Record<StateKind, { ring: string; badge: string; soft: string }>> = {
  harmful: { ring: 'var(--color-danger-ink)', badge: 'bg-danger ring-danger-ink/70', soft: 'bg-danger/20 text-danger-ink ring-danger-ink/60' },
  beneficial: { ring: 'var(--color-success-ink)', badge: 'bg-success ring-success-ink/70', soft: 'bg-success/20 text-success-ink ring-success-ink/60' },
  neutral: { ring: 'var(--color-info-ink)', badge: 'bg-info ring-info-ink/70', soft: 'bg-info/20 text-info-ink ring-info-ink/60' },
};
