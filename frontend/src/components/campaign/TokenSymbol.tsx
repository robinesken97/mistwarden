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
import { useCharacterIcons } from '@/stores/gameStore';
import { SYMBOL_DISC_CENTRE, SYMBOL_DISC_EDGE, tokenIcon, tokenIconUrl } from './map/tokenSymbols';

export default function TokenSymbol({ icon, type, disposition, className = 'w-8 h-8' }: {
  icon: TokenIcon;
  type: string | null | undefined;
  disposition: string | null | undefined;
  className?: string;
}) {
  return <SymbolDisc src={tokenIconUrl(icon)} ring={hueColour(TOKEN_HUES[tokenKind(type, disposition)])} className={className} />;
}

/**
 * The dark disc with a white symbol (`src`, or a symbol node such as a 20 px StateIcon), ringed in `ring`: a token's, or a Library spell's or item's (utils/libraryRowContent.ts).
 * A choice's option may instead carry a line `icon` or a `damage` symbol in the disc's ink, and a `tint` (a dragon's colour) for the disc's fill and ink (utils/optionIcons.ts).
 */
export function SymbolDisc({ src, ring, className = 'w-8 h-8', children, icon: Icon, damage, tint }: Partial<DiscSymbol> & Pick<DiscSymbol, 'ring'> & { className?: string; children?: React.ReactNode }) {
  return (
    <div
      aria-hidden="true"
      className={`${className} rounded-full shrink-0 flex items-center justify-center text-white`}
      style={{
        background: `radial-gradient(circle at 50% 40%, ${tint?.centre ?? SYMBOL_DISC_CENTRE}, ${tint?.edge ?? SYMBOL_DISC_EDGE})`,
        boxShadow: `inset 0 0 0 2px ${ring}, 0 0 0 1px rgb(0 0 0 / 0.5)`,
        ...(tint && { color: tint.ink }),
      }}
    >
      {children
        ?? (damage ? <GlyphIcon glyph={DAMAGE_GLYPHS[damage]} style={{ width: '66.667%', height: '66.667%' }} />
          : Icon ? <Icon className="size-2/3" strokeWidth={1.8} />
            : <img src={src} alt="" className="w-2/3 h-2/3" draggable={false} />)}
    </div>
  );
}

/**
 * The symbol avatar of a token with no picture, as the map draws it. A masked
 * token (obscured, no name sent) shows a question mark; `token` may be missing
 * (a combatant on another map): the symbol then comes from `characterId`.
 */
export function TokenSymbolAvatar({ token, type, disposition, characterId, className }: {
  token?: Pick<Token, 'icon' | 'statBlock' | 'characterId' | 'obscured' | 'name'>;
  type: string | null | undefined;
  disposition: string | null | undefined;
  characterId?: string | null;
  className?: string;
}) {
  const classIcons = useCharacterIcons();
  if (token?.obscured && !token.name) {
    return (
      <div aria-hidden="true" className={`${className ?? 'w-8 h-8'} rounded-full shrink-0 flex items-center justify-center bg-stone-gray/20 text-sm font-semibold text-stone-gray`}>?</div>
    );
  }
  const icon = tokenIcon(token ?? { characterId: characterId ?? null }, classIcons);
  return <TokenSymbol icon={icon} type={type} disposition={disposition} className={className} />;
}
