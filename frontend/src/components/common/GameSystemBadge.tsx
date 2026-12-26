// Modified for Mistwarden on 2026-12-26: comments and test wording name the app Mistwarden.
// ============================================
// Game System Badge
// A calm word for the game system (ui-design-rules B18, Robin 19.12.: pills are for choices, a system is a word)
// ============================================

import type { GameSystem } from '@/types';
import {
  FLEXIBLE_SYSTEM_LABEL,
  GAME_SYSTEM_SHORT_LABELS,
  UNSUPPORTED_SYSTEM_LABEL,
  getGameSystemLabel,
  isGameSystem,
} from '@/constants/game-systems';

interface GameSystemBadgeProps {
  gameSystem: GameSystem | null;
  size?: 'sm' | 'md' | 'lg';
  showFull?: boolean; // Show full label vs short label
}

export default function GameSystemBadge({
  gameSystem,
  size = 'md',
  showFull = false,
}: GameSystemBadgeProps) {
  // A code this build does not know, such as the value of a system the app
  // no longer supports, is shown as Unsupported system.
  const known = isGameSystem(gameSystem) ? gameSystem : null;
  const label = known
    ? showFull ? getGameSystemLabel(known) : GAME_SYSTEM_SHORT_LABELS[known]
    : gameSystem ? UNSUPPORTED_SYSTEM_LABEL : FLEXIBLE_SYSTEM_LABEL;

  return (
    // Muted ink for every system, full ink as a row's value (lg); the tints stay with the roster's marks. cap-trimmed, so it centres on its capitals beside a pill or a row's text.
    <span
      className={`inline-block [text-box:trim-both_cap_alphabetic] ${size === 'lg' ? 'text-base font-bold text-ink' : size === 'sm' ? 'text-xs text-ink-muted' : 'text-sm text-ink-muted'}`}
      title={known && !showFull ? getGameSystemLabel(known) : undefined}
    >
      {label}
    </span>
  );
}
