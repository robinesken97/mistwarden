// Added for Mistwarden on 2026-12-15 (brief S, action symbols).
// ============================================
// ActionIcon: the symbol of a game action, a movement kind or a turn situation
// (Dash, Stand up, Climb, Surprised ...) from its own map (map/actionIconData.ts),
// drawn as StateIcon draws a state. Coloured by the caller (currentColor). Alone
// it names itself in a tooltip (`label`).
// ============================================

import { ACTION_ICON_GLYPHS, type ActionIconName } from '@/components/campaign/map/actionIconData';
import GlyphIcon from './GlyphIcon';

export interface ActionIconProps {
  name: ActionIconName;
  /** Width and height in px. */
  size?: number;
  /** The action's name when the symbol stands alone. */
  label?: string;
  className?: string;
}

export default function ActionIcon({ name, size = 20, label, className }: ActionIconProps) {
  return <GlyphIcon glyph={ACTION_ICON_GLYPHS[name]} size={size} label={label} className={className} />;
}
