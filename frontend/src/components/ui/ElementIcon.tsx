// Added for Mistwarden on 2026-12-19 (Robin's icon picks of 19.12.).
// ============================================
// ElementIcon: the one symbol of a game element that had a placeholder (reaction,
// pointer, the damage consequences half / resisted / immune / vulnerable, the upcast
// slot, cloak, DC target, dice set, languages). Wherever the element appears it is drawn
// from here (ui-design-rules §5, one look per element). The shapes: map/elementIconData.ts
// (game-icons.net, Phosphor and Tabler, drawn by GlyphIcon) and four Lucide components,
// at the app's 1.6 px stroke whatever the size.
// ============================================

import { Ban, HeartCrack, DiamondPlus, Languages, type LucideIcon } from 'lucide-react';
import { ELEMENT_ICON_GLYPHS } from '@/components/campaign/map/elementIconData';
import GlyphIcon from './GlyphIcon';
import Tooltip from './Tooltip';

export const ELEMENT_LUCIDE: Record<'immune' | 'vulnerable' | 'upcast' | 'languages', LucideIcon> = {
  immune: Ban,
  vulnerable: HeartCrack,
  upcast: DiamondPlus,
  languages: Languages,
};

/** Units the drawing is moved up on its 24 grid so its ink, not its box, is centred (heart-crack's point hangs below its heart's middle). */
const ELEMENT_LUCIDE_RISE: Partial<Record<keyof typeof ELEMENT_LUCIDE, number>> = { vulnerable: 0.5 };

export type ElementIconName = keyof typeof ELEMENT_LUCIDE | keyof typeof ELEMENT_ICON_GLYPHS;

export interface ElementIconProps {
  name: ElementIconName;
  /** Width and height in px at the browser's text size (set in rem). */
  size?: number;
  /** The element's name when the symbol stands alone: a tooltip and its accessible name. */
  label?: string;
  className?: string;
}

export default function ElementIcon({ name, size = 16, label, className }: ElementIconProps) {
  if (name in ELEMENT_LUCIDE) {
    const Icon = ELEMENT_LUCIDE[name as keyof typeof ELEMENT_LUCIDE];
    const svg = (
      <Icon
        strokeWidth={1.6}
        viewBox={`0 ${ELEMENT_LUCIDE_RISE[name as keyof typeof ELEMENT_LUCIDE] ?? 0} 24 24`}
        absoluteStrokeWidth
        {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
        className={className}
        style={{ width: `${size / 16}rem`, height: `${size / 16}rem`, flexShrink: 0 }}
      />
    );
    return label ? <Tooltip content={label} tap>{svg}</Tooltip> : svg;
  }
  return <GlyphIcon glyph={ELEMENT_ICON_GLYPHS[name as keyof typeof ELEMENT_ICON_GLYPHS]} size={size} label={label} className={className} />;
}
