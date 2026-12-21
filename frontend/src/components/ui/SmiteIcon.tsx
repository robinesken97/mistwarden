// Added for Mistwarden on 2026-12-21.
// ============================================
// SmiteIcon: the winged sword of a smite, Mistwarden's own drawing (the owner's choice, 21.12.), in the disc's ink.
// A variation carries its sign at the lower right, below the wing: the sword is drawn smaller and higher to make
// room. A damage type's sign is the app's own damage symbol in its colour; Improved Divine Smite has two chevrons,
// Branding Smite a star in a ring. Which name gets which sign: utils/libraryRowContent.ts smiteSign. Under 1.25rem (beside a
// word) a sign is too small to read, so the sword stands plain there; only the two chevrons stay. In rem, so the same holds
// from 1920 px, where the root size and with it the 18 px are a quarter larger.
// ============================================

import { cn } from '@/utils/cn';
import type { DamageType } from '@/utils/rules/effects/model';
import type { StateIconGlyph } from '@/components/campaign/map/stateIconData';
import { DAMAGE_COLOUR, DAMAGE_GLYPHS } from './DamageTypeIcon';
import GlyphIcon from './GlyphIcon';

/** '' is the plain sword. */
export type SmiteSign = DamageType | 'improved' | 'branding' | '';

const BLADE = 'M256 8 298 76V300L282 396H230L214 300V76ZM230 406h52v48h-52ZM256 440a36 36 0 1 1 0 72a36 36 0 1 1 0-72Z';
const WING = 'M222 318C158 306 76 252 12 132C10 192 24 232 58 262L20 260C40 310 78 338 124 346L86 362C118 396 170 404 222 382Z';

const OWN_SIGNS: Record<'improved' | 'branding', { glyph: StateIconGlyph; colour?: string }> = {
  improved: { glyph: { x: 0, y: 0, parts: [{ d: 'M4 11.5 12 4l8 7.5M4 20l8-7.5 8 7.5', w: 3.4 }] } },
  branding: {
    glyph: { x: 0, y: 0, parts: [{ d: 'M1.8 12a10.2 10.2 0 1 0 20.4 0a10.2 10.2 0 1 0-20.4 0Z', w: 2.6 }, { d: 'M12 5.4 13.8 10.2 18.6 12 13.8 13.8 12 18.6 10.2 13.8 5.4 12 10.2 10.2Z', solid: true }] },
    colour: DAMAGE_COLOUR.radiant,
  },
};
// Four damage symbols are redrawn for the sign's size (10 px on a 40 px disc): thunder's three thin waves ran together, psychic's
// two solid halves read as one round blob (a wider gap and three folds cut into each), piercing's crossbow was a tangle and
// slashing's sword a thin second sword (one arrow and one curved cut instead).
const SMALL_DAMAGE: Partial<Record<DamageType, StateIconGlyph>> = {
  piercing: { x: 0, y: 0, parts: [{ d: 'M22.5 1.5 18 20 14.5 9.5 4 6Z', solid: true }, { d: 'M14.5 9.5 3 21', w: 3.4 }] },
  slashing: { x: 0, y: 0, parts: [{ d: 'M23 1C24.5 15 15 24.5 1 23 11 18.5 18.5 11 23 1Z', solid: true }] },
  thunder: { x: 0, y: 0, parts: [{ d: 'M5 8a6 6 0 0 1 0 8M11.5 4.5a11 11 0 0 1 0 15M18 1.5a15.5 15.5 0 0 1 0 21', w: 3.2 }] },
  psychic: {
    x: 0, y: 0,
    parts: [{ d: 'M9.8 2.5C7.6 1.2 5.2 2.6 5 4.8 2.6 5.2 1.6 7.6 2.6 9.6L6.5 11 1.6 12C1 13.8 1.6 15.4 3 16.4L7 15.6 4 18.4C4.4 21.4 7.6 23 9.8 21.2ZM14.2 2.5C16.4 1.2 18.8 2.6 19 4.8 21.4 5.2 22.4 7.6 21.4 9.6L17.5 11 22.4 12C23 13.8 22.4 15.4 21 16.4L17 15.6 20 18.4C19.6 21.4 16.4 23 14.2 21.2Z', solid: true }],
  },
};

export default function SmiteIcon({ sign, className }: { sign: SmiteSign; className?: string }) {
  const mark = sign === '' ? null : sign === 'improved' || sign === 'branding' ? OWN_SIGNS[sign] : { glyph: SMALL_DAMAGE[sign] ?? DAMAGE_GLYPHS[sign], colour: DAMAGE_COLOUR[sign] };
  const small = sign === 'improved';
  return (
    <span aria-hidden="true" data-smite={sign || 'plain'} className={cn('@container relative block', className)}>
      {/* Beside a word the sword with its chevrons sits high in its box: both move down until the ink of the two is centred. */}
      <svg viewBox="0 4 512 512" fill="currentColor" className={cn('block size-full overflow-visible', small && '@max-[1.25rem]:translate-y-[4.5%]')}>
        <g className={mark ? (small ? '[transform:translate(41px,-34px)_scale(.84)]' : '@min-[1.25rem]:[transform:translate(41px,-34px)_scale(.84)]') : undefined}>
          <path d={BLADE} />
          <path d={WING} />
          <path d={WING} transform="matrix(-1 0 0 1 512 0)" />
        </g>
      </svg>
      {/* The sign's box: centred on (383, 401) of the sword's 512, 192 wide: 2 px inside a 40 px disc's ring. */}
      {mark && <GlyphIcon glyph={mark.glyph} className={cn('absolute', small ? '@max-[1.25rem]:translate-y-[12%]' : 'hidden @min-[1.25rem]:block', mark.colour)} style={{ left: '56.5%', top: '60%', width: '37.5%', height: '37.5%' }} />}
    </span>
  );
}
