// Added for Mistwarden on 2026-12-14.
import type { Token } from '@/types';

/**
 * What every section of the token details card (TokenDetailsCard) is given:
 * the token as this viewer is sent it, whether the viewer sees it as the GM
 * (not while the GM looks through a player), whether the card stays open
 * with its buttons (the selection's card, not the hover card), and whether
 * it is docked at the map's foot (the compact layout). A section renders
 * nothing when it has nothing to say, so the card has no empty block.
 */
export interface TokenCardSlotProps {
  token: Token;
  gmView: boolean;
  interactive: boolean;
  docked: boolean;
  /** The viewer may move the token (the GM, or the player who controls it), so may act for it: the movement block's Dash (p08). */
  mayMove?: boolean;
  /** The speeds of the form the token is in, in feet; the movement block shows climbing and swimming in place of the double cost, and offers Fly and Burrow by them. */
  formSpeeds?: { climb?: number | null; swim?: number | null; fly?: number | null; burrow?: number | null };
  /** A roll of a creature the viewer plays, into the dice log under the token's name. */
  onRoll?: (expression: string, purpose: string) => void;
}
