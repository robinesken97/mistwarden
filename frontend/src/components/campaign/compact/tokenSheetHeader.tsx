// ============================================
// The header of a token's action sheet: its picture, and a line saying
// whose it is and the hit points this viewer may see
// ============================================

import type { CampaignMembership, Token } from '@/types';
import { hpInPlay, type CharacterHpInfo } from '@/utils/characterHp';
import { tokenControllerStanding } from '@/utils/tokenCopy';
import { placeholderColor } from '@/components/campaign/map/layers/drawTokens';
import { useCharacterIcons } from '@/stores/gameStore';
import TokenSymbol from '@/components/campaign/TokenSymbol';
import { tokenIcon } from '@/components/campaign/map/tokenSymbols';
import FramedPicture from '@/components/assets/FramedPicture';

type Member = Pick<CampaignMembership, 'userId' | 'role'> & { user?: { displayName?: string } };

/**
 * "Yours" or "Alice's" for a token a player moves, and its hit points as
 * `hp` gives them (the map passes what `visibleTokenHp` lets this viewer
 * see), joined by a dot; nothing when there is neither.
 */
export function tokenSheetLine(
  token: Pick<Token, 'controlledBy'>,
  viewerId: string | undefined,
  memberships: readonly Member[] | undefined,
  hp: CharacterHpInfo | null
): string | undefined {
  const parts: string[] = [];
  const standing = tokenControllerStanding(token.controlledBy, memberships);
  if (standing.kind === 'player') parts.push(token.controlledBy === viewerId ? 'Yours' : `${standing.name}'s`);
  // In a form (Wild Shape, Polymorph) the form's hit points are the ones in play.
  const shown = hp && hpInPlay(hp);
  if (shown) parts.push(`${shown.current} / ${shown.max} HP${shown.temp > 0 ? ` +${shown.temp}` : ''}`);
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

/** The token's picture, when this viewer is sent one, else its colour and first letter, as the details card draws it. */
export function TokenSheetPicture({ token, imageSrc }: { token: Token; imageSrc?: string }) {
  const classIcons = useCharacterIcons();
  if (imageSrc) {
    return <FramedPicture src={imageSrc} alt="" className="size-10 shrink-0 rounded-full border-2 border-warm-amber/50 object-cover" />;
  }
  // Mistwarden, 2026-11-27: the symbol the map draws; a masked token keeps its question mark.
  if (!(token.obscured && !token.name)) {
    return <TokenSymbol icon={tokenIcon(token, classIcons)} name={token.name} type={token.type} disposition={token.disposition} className="size-10" />;
  }
  return (
    <div
      aria-hidden="true"
      className="flex size-10 shrink-0 items-center justify-center rounded-full border-2 border-warm-amber/50 font-semibold text-white"
      style={{ backgroundColor: placeholderColor(token) }}
    >
      {(token.name || '?').charAt(0).toUpperCase()}
    </div>
  );
}
