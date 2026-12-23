// Added for Mistwarden on 2026-11-27.
/**
 * The round discs of the sketches. A creature with no picture: its symbol or
 * letter on the page's near black, ringed in the colour of its kind or
 * disposition. Everything else (SymbolDisc without `fill`): nothing under a
 * thin ring, the symbol in the secondary ink, in the ink where the ring says what it does.
 */

import GlyphIcon from '@/components/ui/GlyphIcon';
import { DAMAGE_GLYPHS } from '@/components/ui/DamageTypeIcon';
import type { DiscSymbol } from '@/utils/optionIcons';
import { CREATURE_DISC, hueColour, TOKEN_RING_HUES, tokenKind } from '@/utils/tokenColours';
import type { TokenIcon } from '@/utils/tokenIcons';
import type { Token } from '@/types';
import type { SpellTier } from '@/utils/libraryRowContent';
import { KIND_RING } from '@/utils/spellKinds';
import { useCharacterIcons } from '@/stores/gameStore';
import { tokenIcon, tokenIconUrl, tokenLetter } from './map/tokenSymbols';
import FramedPicture from '@/components/assets/FramedPicture';

/**
 * A disc's look: with `fill` (a creature, the log) the 2 px ring as given on that fill, `glyph` the symbol's colour; without, the sheet's thin ring.
 * The sketches draw the ring as a CSS border; only the log's spell and line discs are an `inset` shadow, which antialiases differently.
 */
type DiscLook = { fill?: string; glyph?: string; inset?: boolean };

/** A library symbol as a plain 20 px glyph in the surrounding text colour (a title tile's, a disc's), its picture used as a mask: one ink with the line icons beside it. */
export function SymbolGlyph({ src, className = 'size-5' }: { src: string; className?: string }) {
  const mask = `url("${src}") center / contain no-repeat`;
  return <span aria-hidden="true" data-symbol={src} className={`${className} shrink-0 bg-current`} style={{ mask, WebkitMask: mask }} />;
}

export default function TokenSymbol({ icon, name, type, disposition, className = 'w-8 h-8' }: {
  /** Null: the letter of `name`, the token's as sent. */
  icon: TokenIcon | null;
  name: string | null | undefined;
  type: string | null | undefined;
  disposition: string | null | undefined;
  className?: string;
}) {
  return (
    // The letter is 16 px in a 40 px ring, 14 in a smaller one, 0.4 of a larger one (the token card's 44 and 72 px): the ring is the letter's container, 4 px less inside its border.
    <SymbolDisc src={icon ? tokenIconUrl(icon) : undefined} ring={hueColour(TOKEN_RING_HUES[tokenKind(type, disposition)])} {...CREATURE_DISC} className={`${className} @container`}>
      {icon ? undefined : <span className="text-sm font-bold leading-none [text-box:trim-both_cap_alphabetic] @min-[2.25rem]:text-base @min-[2.5rem]:text-lg @min-[4.25rem]:text-[1.75rem]">{tokenLetter(name)}</span>}
    </SymbolDisc>
  );
}

/** What a disc draws inside the ring, in the disc's ink: a `damage` symbol, a line `icon` or the symbol file `src`; `half` the disc (20 px in 40, the sheet's sketch), else two thirds. A row that sets the symbol as children (EffectRow) draws the same through this. */
export function DiscContent({ src, icon: Icon, damage, half = false }: Pick<DiscSymbol, 'src' | 'icon' | 'damage'> & { half?: boolean }) {
  // Half the disc, not half the room inside its 1.5 px border.
  const size = half ? 'size-[calc(50%+1.5px)]' : 'size-2/3';
  const share = half ? 'calc(50% + 1.5px)' : '66.667%';
  return damage ? <GlyphIcon glyph={DAMAGE_GLYPHS[damage]} style={{ width: share, height: share }} />
    : Icon ? <Icon className={size} strokeWidth={1.8} />
      : src ? <SymbolGlyph src={src} className={size} /> : null;
}

/** Where the three pips of a Mass spell sit, as degrees from the disc's bottom: on the ring's lower arc, inside it. */
const MASS_PIPS = [-38, 0, 38];

/** Inside a ring that says helps or harms the symbol is the ink, not the ring's colour; concentration's lilac mark keeps its own. */
const DOES: ReadonlySet<string> = new Set([KIND_RING.helps, KIND_RING.harms]);

/**
 * The disc with a symbol (`src`, or a symbol node such as a 20 px StateIcon), ringed in `ring`: a token's, or a Library spell's or item's (utils/libraryRowContent.ts).
 * A choice's option or a spell may instead carry a line `icon` or a `damage` symbol in the disc's ink, and a `tint` (a dragon's colour) for the disc's fill and ink (utils/optionIcons.ts).
 * A spell of a family's higher `tier` carries its mark inside the 40 px: Greater a second ring inside the first, Mass three pips on the ring's lower arc (drawn here, not part of the glyph).
 */
export function SymbolDisc({ src, picture, ring, tier, className = 'w-8 h-8', children, icon: Icon, damage, tint, fill, glyph, inset = false }: Partial<DiscSymbol> & Pick<DiscSymbol, 'ring'> & Omit<DiscLook, 'ring'> & { tier?: SpellTier; className?: string; children?: React.ReactNode }) {
  // The ring and the disc's colours are variables (index.css .symbol-disc): a light theme turns the disc light and darkens the ring to show on paper. A dragon's tint keeps its own colours.
  // The sheet's sketch: 1.5 px, a plain ring a faint line of the ink. A greater spell's second ring stands 2 px inside the first.
  const width = fill ? 2 : 1.5;
  const from = inset ? width : 0; // an inset shadow starts at the edge, one beside a border inside it
  const shadows = [
    ...(inset ? [`inset 0 0 0 ${width}px var(--disc-ring)`] : []),
    ...(tier === 'greater' ? [`inset 0 0 0 ${from + 2}px rgb(var(--rgb-bg-surface))`, `inset 0 0 0 ${from + width + 2}px var(--disc-ring)`] : []),
    '0 0 0 1px var(--disc-outline)',
  ];
  return (
    <div
      aria-hidden="true"
      className={`${className} symbol-disc relative rounded-full shrink-0 flex items-center justify-center`}
      data-flat={tint ? undefined : ''}
      style={{
        '--ring': !fill && ring === KIND_RING.plain ? 'rgb(var(--rgb-ink) / 0.22)' : ring,
        background: fill ?? (tint ? `radial-gradient(circle at 50% 40%, ${tint.centre}, ${tint.edge})` : 'transparent'),
        border: inset ? undefined : `${width}px solid var(--disc-ring)`,
        boxShadow: shadows.join(', '),
        color: glyph ?? tint?.ink ?? (ring === KIND_RING.concentration ? ring : `rgb(var(--rgb-ink${DOES.has(ring) ? '' : '-secondary'}))`),
      } as React.CSSProperties}
    >
      {children ?? (picture
        ? <FramedPicture src={picture} alt="" className={`${fill ? 'size-full' : 'size-[calc(100%-1px)]'} rounded-full object-cover`} draggable={false} />
        : <DiscContent src={src} icon={Icon} damage={damage} half={!fill} />)}
      {tier === 'mass' && (
        // Over the border too, so the pips' places are shares of the whole disc.
        <span className="absolute" style={{ inset: inset ? 0 : -width }}>
          {MASS_PIPS.map((deg) => (
            <span
              key={deg}
              className="absolute size-[12.5%] rounded-full"
              style={{ background: 'var(--disc-ring)', left: `${50 + 37.5 * Math.sin((deg * Math.PI) / 180)}%`, top: `${50 + 37.5 * Math.cos((deg * Math.PI) / 180)}%`, transform: 'translate(-50%, -50%)' }}
            />
          ))}
        </span>
      )}
    </div>
  );
}

/**
 * The symbol avatar of a token with no picture, as the map draws it. A masked
 * token (obscured, no name sent) shows a question mark; `token` may be missing
 * (a combatant on another map): the symbol then comes from `characterId` and
 * the letter from `name`.
 */
export function TokenSymbolAvatar({ token, name, type, disposition, characterId, className }: {
  token?: Pick<Token, 'icon' | 'statBlock' | 'characterId' | 'obscured' | 'name'>;
  name?: string;
  type: string | null | undefined;
  disposition: string | null | undefined;
  characterId?: string | null;
  className?: string;
}) {
  const classIcons = useCharacterIcons();
  const masked = token?.obscured && !token.name;
  const icon = masked ? null : tokenIcon(token ?? { characterId: characterId ?? null }, classIcons);
  return <TokenSymbol icon={icon} name={token?.name ?? name} type={type} disposition={disposition} className={className} />;
}
