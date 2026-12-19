// Added for Mistwarden on 2026-12-14.
// ============================================
// StateIcon: an effect or condition symbol in a panel, the same pictogram the
// map draws on a token's badge (map/stateIconData.ts), ink-centred. Coloured
// by the caller (currentColor). Alone it names itself in a tooltip (`label`).
// ============================================

import { STATE_ICON_GLYPHS, type StateIcon as StateIconName } from '@/components/campaign/map/stateIconData';
import GlyphIcon from './GlyphIcon';

export interface StateIconProps {
  name: StateIconName;
  /** Width and height in px. */
  size?: number;
  /** The effect's or condition's name when the symbol stands alone. */
  label?: string;
  /** The box as wide as the symbol's ink (see GlyphIcon): for a symbol and a word centred as one. */
  trim?: boolean;
  className?: string;
}

export default function StateIcon({ name, size = 20, label, trim, className }: StateIconProps) {
  return <GlyphIcon glyph={STATE_ICON_GLYPHS[name]} size={size} label={label} trim={trim} className={className} />;
}
