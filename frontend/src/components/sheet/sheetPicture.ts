// Added for Mistwarden on 2027-01-02.
/**
 * The picture in the head of a character's sheet in the panel: what the map shows for it, or the sheet's own portrait where the
 * map shows the character as itself. A reader gets one only while their map has a token of it with its picture on it, so a
 * masked, hidden or changed one's sheet gives no more away than the map does.
 */

import { useState } from 'react';
import type { Character, Token } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { extractAssetId } from '@/utils/assetUrl';
import { heldForm } from '@/components/character-sheets/fifth-edition/sheetForm';

/** The character's token on the viewer's map: the one the sheet was opened from, else its first. */
export const tokenOf = (tokens: Record<string, Token>, characterId: string, tokenId?: string): Token | undefined =>
  (tokenId && tokens[tokenId]?.characterId === characterId ? tokens[tokenId] : undefined) ?? Object.values(tokens).find((t) => t.characterId === characterId);

/**
 * The token as the server has it once the character's token picture was saved: it repaints the character's tokens, but the map
 * with the new picture comes a moment later, and the old one would pass for a disguise.
 */
export function useRepainted<T extends Pick<Token, 'imageUrl'>>(token: T | undefined, own: string | null | undefined): T | undefined {
  const [last, setLast] = useState<{ own: typeof own; old?: string }>({ own });
  if (last.own !== own) setLast({ own, old: token?.imageUrl });
  else if (last.old !== undefined && last.old !== token?.imageUrl) setLast({ own });
  return token && token.imageUrl === last.old ? { ...token, imageUrl: own ?? '' } : token;
}

/**
 * `insider`: its player, who stands in for them, or the DM. `own`: in a changed form, the character's own page is the one shown.
 */
export function sheetPicture({ character, token, insider, own = false }: {
  character: Pick<Character, 'data' | 'tokenImageUrl' | 'campaignId'>;
  token: Pick<Token, 'imageUrl' | 'obscured'> | undefined;
  insider: boolean;
  own?: boolean;
}): string | undefined {
  const onMap = token?.imageUrl || undefined;
  if (!insider && (!token || token.obscured)) return undefined;
  const itself = (character.data as FifthEditionCharacterData | undefined)?.portraitUrl || character.tokenImageUrl || undefined;
  if (heldForm(character)) return insider && own ? itself : onMap;
  // Another picture on its token than its own: the DM shows it as something else. To its player and the DM only where it has one of
  // its own; else the DM gave its token a picture because it had none, and the sheet's portrait stays.
  const disguised = !!token && !!(insider ? onMap && character.tokenImageUrl : true) && extractAssetId(token.imageUrl) !== extractAssetId(character.tokenImageUrl);
  return disguised ? onMap : itself ?? (insider ? onMap : undefined);
}
