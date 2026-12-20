// Added for Mistwarden on 2026-12-20.
// ============================================
// The library's own symbols of an item kind (assets/library-icons, game-icons.net) and of a condition, drawn as a mask in the text colour
// with their ink centred on the box (mock itemedit 2: icons by ink, not by frame). The Item editor's type tiles draw them at 24 px; a label
// on the sheet (Armor, Weapons, Tools, Conditions) draws them at 14 px beside its words (rules §5, one look per game element).
// ============================================

import type { CSSProperties } from 'react';
import { itemSymbol, optionSymbol } from '@/utils/libraryRowContent';
import { cn } from '@/utils/cn';

/** Each symbol's ink box in its 512 frame (x, y, w, h). */
const ICON_INK: Record<string, readonly [number, number, number, number]> = {
  weapon: [21, 23, 471, 471], armor: [20, 67, 473, 403], wondrous: [19, 88, 472, 327], shield: [49, 20, 417, 472], potion: [19, 22, 466, 465],
  scroll: [31, 18, 459, 474], ring: [46, 123, 421, 266], rod: [17, 21, 471, 474], staff: [18, 20, 473, 473], wand: [19, 22, 473, 470],
  gear: [63, 18, 384, 475], tool: [33, 57, 446, 432], mount: [24, 20, 459, 473], vehicle: [24, 118, 465, 368], trade: [20, 95, 472, 322],
  condition: [21, 22, 474, 450],
};

export type ItemKindSymbol = 'weapon' | 'armor' | 'wondrous' | 'shield' | 'potion' | 'scroll' | 'ring' | 'rod' | 'staff' | 'wand' | 'gear' | 'tool' | 'mount' | 'vehicle' | 'trade' | 'condition';

/** A library symbol as a mask of `box` px in the text colour, its ink centred and filling 96 % of the box (rem, so it grows with the 1920 px root size). */
export function symbolMask(kind: ItemKindSymbol, box = 24): CSSProperties {
  const src = `url("${(kind === 'condition' ? optionSymbol('condition') : itemSymbol(kind, null)).src}")`;
  const [x, y, w, h] = ICON_INK[kind];
  const side = Math.max(w, h) * 1.04;
  const rem = (units: number) => `${((units * box) / side / 16).toFixed(4)}rem`;
  const size = `${rem(512)} ${rem(512)}`;
  const position = `${rem(-(x + w / 2 - side / 2))} ${rem(-(y + h / 2 - side / 2))}`;
  return { maskImage: src, WebkitMaskImage: src, maskSize: size, WebkitMaskSize: size, maskPosition: position, WebkitMaskPosition: position, maskRepeat: 'no-repeat', WebkitMaskRepeat: 'no-repeat' };
}

/** The symbol inline, `size` px square, in the colour of the text around it. */
export default function ItemKindIcon({ kind, size = 14, className }: { kind: ItemKindSymbol; size?: number; className?: string }) {
  return <span aria-hidden="true" className={cn('inline-block shrink-0 bg-current', className)} style={{ width: `${size / 16}rem`, height: `${size / 16}rem`, ...symbolMask(kind, size) }} />;
}
