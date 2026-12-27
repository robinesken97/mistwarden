// Added for Mistwarden on 2026-12-25 (moved here from HitPointsForm.tsx, so the notice of a fall deals it too).
import type socketClient from '@/services/socket';
import type { DiceRollEvent, Token } from '@/types';
import { rollForTotal, tokenRollFields } from '@/hooks/useTableRoll';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { characterDamageRequest, FALL_PRONE_EFFECT, fallRoll, tokenDamageRequest } from './handDamage';

const NO_TRAITS = { spell: false, magical: false, silvered: false, adamantine: false };

/**
 * A fall of `feet`: roll its dice at the table, deal the total as bludgeoning damage, then put Prone on the creature.
 * Resolves with the total rolled; throws the reason in words where a step is refused.
 */
export async function dealFall(socket: Pick<typeof socketClient, 'on' | 'off' | 'rollDice' | 'emitTokenDamage' | 'emitCharacterHpUpdate' | 'emitEffectApply'>, token: Token, mapId: string | null, feet: number): Promise<number> {
  const dice = fallRoll(tokenDisplayName(token), feet);
  if ('error' in dice) throw new Error(dice.error);
  // The roll goes to the table as any roll; a refusal is the caller's to say.
  let refused: string | null = null;
  const tableRoll = async (roll: DiceRollEvent, onMade?: (id: string) => void) => {
    const answer = await socket.rollDice(roll);
    if (answer.ok) onMade?.(answer.id);
    else refused = answer.error;
    return answer.ok;
  };
  const total = await rollForTotal(socket, tableRoll, { ...dice, kind: 'damage', ...tokenRollFields(token.id, mapId) });
  if (total === null) throw new Error(`The fall was not rolled${refused ? `: ${refused}` : ''}. Deal the damage by hand`);
  if (total > 0) {
    if (token.characterId) socket.emitCharacterHpUpdate(characterDamageRequest(token.characterId, total, 'bludgeoning', null, NO_TRAITS));
    else {
      if (!mapId) throw new Error('The token\'s map is not loaded');
      const ack = await socket.emitTokenDamage(tokenDamageRequest(mapId, token.id, total, 'bludgeoning', null, NO_TRAITS));
      if (!ack.ok) throw new Error(ack.error);
    }
  }
  const prone = await socket.emitEffectApply({ targets: [token.characterId ? { characterId: token.characterId } : { tokenId: token.id }], effect: FALL_PRONE_EFFECT });
  if (!prone.ok) throw new Error(`The damage is dealt, but Prone was not set: ${prone.error}`);
  return total;
}
