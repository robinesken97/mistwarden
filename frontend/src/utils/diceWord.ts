// Added for Mistwarden on 2026-12-26.
/**
 * Where the player of a character rolls, as this browser knows it (useSheetView.ts `realDice`): told to the server with what is
 * asked for on a turn, so that it takes no turn for idle whose attack was rolled by hand (backend services/idleTurn.ts). "screen" is no proof there: many never touch the switch.
 */

import { readSheetView } from '@/components/sheet/useSheetView';
import { useGameStore } from '@/stores/gameStore';

export type DiceWord = 'screen' | 'hand';

export const diceWord = (characterId: string): DiceWord => (readSheetView(characterId).realDice ? 'hand' : 'screen');

/** For a creature of the order; nothing for one without a sheet. */
export function diceOfToken(tokenId: string): { dice?: DiceWord } {
  const characterId = useGameStore.getState().combat.combatants.find((c) => c.tokenId === tokenId)?.characterId;
  return characterId ? { dice: diceWord(characterId) } : {};
}
