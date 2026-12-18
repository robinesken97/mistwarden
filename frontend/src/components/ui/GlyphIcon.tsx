// Added for Mistwarden on 2026-12-14.
// ============================================
// GlyphIcon: one symbol of the approved icon set (mock-src icons.svg) as an
// inline <svg>, the base of DieIcon, DamageTypeIcon and StateIcon. The glyph's
// 24-unit box is offset (x, y) so its ink sits in the middle (stateIconData.ts),
// the stroke is 1.6 px at any size (non-scaling), round ends and joins.
//
// A symbol on its own says its name: `label` gives it role="img", the name for
// a screen reader and a tooltip on hover, focus or tap. Beside its own word it
// takes no label and is hidden from screen readers.
// ============================================

import type { SVGProps } from 'react';
import type { StateIconGlyph } from '@/components/campaign/map/stateIconData';
import Tooltip from './Tooltip';
import { cn } from '@/utils/cn';

export interface GlyphIconProps extends Omit<SVGProps<SVGSVGElement>, 'children'> {
  glyph: StateIconGlyph;
  /** Width and height in px at the browser's text size (set in rem). */
  size?: number;
  /** The symbol's name when it stands alone: a tooltip and its accessible name. */
  label?: string;
}

export default function GlyphIcon({ glyph, size = 16, label, strokeWidth = 1.6, className, ...rest }: GlyphIconProps) {
  const svg = (
    <svg
      viewBox={`${glyph.x} ${glyph.y} 24 24`}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
      className={cn('block shrink-0', className)}
      {...rest}
      // In rem, so a symbol grows with the text on a wide screen (the root font is 125 % from 1920 px).
      style={{ width: `${size / 16}rem`, height: `${size / 16}rem`, ...rest.style }}
    >
      {glyph.parts.map((part, i) => (
        <path
          key={i}
          d={part.d}
          vectorEffect={part.w ? undefined : 'non-scaling-stroke'}
          strokeWidth={part.w}
          stroke={part.solid ? 'none' : undefined}
          fillRule={part.solid ? 'evenodd' : undefined}
          fill={part.fill || part.solid ? 'currentColor' : undefined}
          // Non-scaling strokes dash in screen px: the 24-unit dash scaled to the size.
          strokeDasharray={part.dash?.map((n) => (n * size) / 24).join(' ')}
        />
      ))}
    </svg>
  );
  return label ? <Tooltip content={label} tap>{svg}</Tooltip> : svg;
}
