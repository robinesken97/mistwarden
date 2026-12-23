// Added for Mistwarden on 2026-11-27.
/**
 * A token with no picture as a library or picker shows it: the symbol on the
 * dark disc the map draws (map/tokenSymbols.ts), ringed in the colour of its
 * kind or disposition.
 */

import GlyphIcon from '@/components/ui/GlyphIcon';
import { DAMAGE_GLYPHS } from '@/components/ui/DamageTypeIcon';
import type { DiscSymbol } from '@/utils/optionIcons';
import { hueColour, TOKEN_HUES, tokenKind } from '@/utils/tokenColours';
import type { TokenIcon } from '@/utils/tokenIcons';
import type { Token } from '@/types';
import type { SpellTier } from '@/utils/libraryRowContent';
import { useCharacterIcons } from '@/stores/gameStore';
import { tokenIcon, tokenIconUrl, tokenLetter } from './map/tokenSymbols';
import FramedPicture from '@/components/assets/FramedPicture';

/** Another look for a disc (the log, after its sketch): the ring's colour, a flat `fill` without the outer edge, and the symbol's colour. */
type DiscLook = { ring?: string; fill?: string; glyph?: string };

export default function TokenSymbol({ icon, name, type, disposition, className = 'w-8 h-8', ring, fill, glyph }: {
  /** Null: the letter of `name`, the token's as sent. */
  icon: TokenIcon | null;
  name: string | null | undefined;
  type: string | null | undefined;
  disposition: string | null | undefined;
  className?: string;
} & DiscLook) {
  return (
    <SymbolDisc src={icon ? tokenIconUrl(icon) : undefined} ring={ring ?? hueColour(TOKEN_HUES[tokenKind(type, disposition)])} fill={fill} glyph={glyph} className={className}>
      {icon ? undefined : <span className="text-xl font-bold leading-none [text-box:trim-both_cap_alphabetic]">{tokenLetter(name)}</span>}
    </SymbolDisc>
  );
}

/** What a disc draws inside the ring: a `damage` symbol or a line `icon` in the disc's ink, else the picture `src`. A row that sets the symbol as children (EffectRow) draws the same through this. */
export function DiscContent({ src, icon: Icon, damage }: Pick<DiscSymbol, 'src' | 'icon' | 'damage'>) {
  return damage ? <GlyphIcon glyph={DAMAGE_GLYPHS[damage]} style={{ width: '66.667%', height: '66.667%' }} />
    : Icon ? <Icon className="size-2/3" strokeWidth={1.8} />
      : <img src={src} alt="" className="w-2/3 h-2/3" draggable={false} />;
}

/** Where the three pips of a Mass spell sit, as degrees from the disc's bottom: on the ring's lower arc, inside it. */
const MASS_PIPS = [-38, 0, 38];

/**
 * The dark disc with a white symbol (`src`, or a symbol node such as a 20 px StateIcon), ringed in `ring`: a token's, or a Library spell's or item's (utils/libraryRowContent.ts).
 * A choice's option or a spell may instead carry a line `icon` or a `damage` symbol in the disc's ink, and a `tint` (a dragon's colour) for the disc's fill and ink (utils/optionIcons.ts).
 * A spell of a family's higher `tier` carries its mark inside the 40 px: Greater a second ring inside the first, Mass three pips on the ring's lower arc (drawn here, not part of the glyph).
 */
export function SymbolDisc({ src, picture, ring, tier, className = 'w-8 h-8', children, icon: Icon, damage, tint, fill, glyph }: Partial<DiscSymbol> & Pick<DiscSymbol, 'ring'> & Omit<DiscLook, 'ring'> & { tier?: SpellTier; className?: string; children?: React.ReactNode }) {
  // The ring and the disc's colours are variables (index.css .symbol-disc): a light theme turns the disc light and darkens the ring to show on paper. A dragon's tint keeps its own colours.
  const shadows = ['inset 0 0 0 2px var(--disc-ring)', ...(tier === 'greater' ? ['inset 0 0 0 4px var(--disc-edge)', 'inset 0 0 0 6px var(--disc-ring)'] : []), '0 0 0 1px var(--disc-outline)'];
  return (
    <div
      aria-hidden="true"
      className={`${className} symbol-disc relative rounded-full shrink-0 flex items-center justify-center`}
      data-flat={fill ? '' : undefined}
      style={{
        '--ring': ring,
        background: fill ?? `radial-gradient(circle at 50% 40%, ${tint?.centre ?? 'var(--disc-centre)'}, ${tint?.edge ?? 'var(--disc-edge)'})`,
        boxShadow: shadows.join(', '),
        color: glyph ?? tint?.ink ?? 'var(--disc-ink)',
      } as React.CSSProperties}
    >
      {children ?? (picture
        ? <FramedPicture src={picture} alt="" className="size-[calc(100%-4px)] rounded-full object-cover" draggable={false} />
        : <DiscContent src={src} icon={Icon} damage={damage} />)}
      {tier === 'mass' && MASS_PIPS.map((deg) => (
        <span
          key={deg}
          className="absolute size-[12.5%] rounded-full"
          style={{ background: 'var(--disc-ring)', left: `${50 + 37.5 * Math.sin((deg * Math.PI) / 180)}%`, top: `${50 + 37.5 * Math.cos((deg * Math.PI) / 180)}%`, transform: 'translate(-50%, -50%)' }}
        />
      ))}
    </div>
  );
}

/**
 * The symbol avatar of a token with no picture, as the map draws it. A masked
 * token (obscured, no name sent) shows a question mark; `token` may be missing
 * (a combatant on another map): the symbol then comes from `characterId` and
 * the letter from `name`.
 */
export function TokenSymbolAvatar({ token, name, type, disposition, characterId, className, ...look }: {
  token?: Pick<Token, 'icon' | 'statBlock' | 'characterId' | 'obscured' | 'name'>;
  name?: string;
  type: string | null | undefined;
  disposition: string | null | undefined;
  characterId?: string | null;
  className?: string;
} & DiscLook) {
  const classIcons = useCharacterIcons();
  const masked = token?.obscured && !token.name;
  const icon = masked ? null : tokenIcon(token ?? { characterId: characterId ?? null }, classIcons);
  return <TokenSymbol icon={icon} name={token?.name ?? name} type={type} disposition={disposition} className={className} {...look} />;
}
