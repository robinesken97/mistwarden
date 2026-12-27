// Added for Mistwarden on 2026-12-25.
// ============================================
// What a press on a token opens for this viewer (Robin 23.12., F1 A): a
// creature its stat block for the GM, a character (or a creature with a
// sheet) its sheet for the GM and for the player whose it is, and anything
// else the token card. The map opens by it (MapCanvas), and shows the card
// of a selected token only where it says "card".
//
// It gives away nothing by itself: a player is sent no stat block, and a
// token that is masked or whose name is hidden names its sheet to nobody but
// its controller and the sheet's owner (utils/tokenMask.ts tokenSentTo).
// ============================================

import { CampaignRole, type Token } from '@/types';
import { playsSheet } from '@/utils/standIns';

export type TokenPress = 'block' | 'sheet' | 'card';

/** Who presses, and the campaign's sheets as this viewer is sent them. */
export interface TokenPresser {
  role: CampaignRole | null;
  userId: string | null | undefined;
  /** The GM looks through a player: only ever the card. */
  previewing: boolean;
  /** The viewer controls the token (utils/tokenOwnership.ts). */
  controls: (token: Token) => boolean;
  characters: ReadonlyArray<{ id: string; userId: string }> | undefined;
}

export function tokenPressOpens(token: Token, { role, userId, previewing, controls, characters }: TokenPresser): TokenPress {
  if (previewing) return 'card';
  // A token keeps its character after the character left the campaign, and then has no sheet to open.
  const sheet = token.characterId ? characters?.find((c) => c.id === token.characterId) : undefined;
  if (role === CampaignRole.GM) return sheet ? 'sheet' : token.statBlock ? 'block' : 'card';
  // Never "the campaign has this character": every member is sent the others' sheets.
  return role === CampaignRole.PLAYER && sheet && (controls(token) || playsSheet(userId, sheet)) ? 'sheet' : 'card';
}
