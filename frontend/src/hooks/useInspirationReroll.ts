// Added for Mistwarden on 2026-12-23.
// "Reroll (Inspiration)" on my newest roll, for a 5E character of mine (or, for the GM, any) that holds inspiration, when the
// campaign's inspiration effect rerolls. Moved out of the old dice panel; the log uses it too.

import { useEffect, useRef, useState } from 'react';
import api from '@/services/api';
import { canEditCharacterIn } from '@/services/permissions';
import type socketClient from '@/services/socket';
import type { Campaign, Character, DiceRolledEvent, User } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { apiErrorStatus, errorSummary } from '@/utils/errors';
import { adjustInspiration, inspirationCount, inspirationRerollFields, inspirationRerollPick } from '@/utils/inspiration';

interface Options {
  /** Newest first. */
  rolls: readonly DiceRolledEvent[];
  user: User | null;
  campaign: Campaign | null;
  socket: Pick<typeof socketClient, 'on' | 'off' | 'rollDice'> | null;
  /** No offer: a paused table or a spectator. */
  off: boolean;
  setError: (error: string | null) => void;
  setIsRolling: (rolling: boolean) => void;
  clearPendingRoll: () => void;
}

/** `rollId`: the roll the button stands under, undefined where there is none. */
export function useInspirationReroll({ rolls, user, campaign, socket, off, setError, setIsRolling, clearPendingRoll }: Options) {
  // The list carries no sheets, so that character's inspiration is loaded and kept current here.
  const pick = user && !off && (campaign?.inspirationEffect ?? 'reroll') !== 'advantage'
    ? inspirationRerollPick(rolls, user.id, (campaign?.characters ?? []).filter((c) => c.gameSystem === 'FIFTH_EDITION' && canEditCharacterIn(user, c, campaign)))
    : null;
  const characterId = pick?.character.id;
  const [held, setHeld] = useState<{ id: string; count: number } | null>(null);
  useEffect(() => {
    if (!characterId) return;
    let live = true;
    const take = (character: Character) => {
      if (live) setHeld({ id: character.id, count: inspirationCount((character.data as FifthEditionCharacterData | undefined)?.inspiration) });
    };
    api.getCharacter(characterId).then(({ character }) => take(character)).catch(() => undefined);
    const onUpdated = (data: { characterId: string; character?: Character }) => {
      if (data.characterId === characterId && data.character?.data) take(data.character);
    };
    socket?.on('character.updated', onUpdated);
    return () => { live = false; socket?.off('character.updated', onUpdated); };
  }, [characterId, socket]);
  const rollId = pick && held?.id === pick.character.id && held.count > 0 ? pick.roll.id : undefined;

  /**
   * Spend one inspiration through the normal character update, then roll my newest roll again as it was. Spent first,
   * so two tabs (or a sheet change in between) never reroll twice on one inspiration; a roll that fails gives it back.
   */
  const running = useRef(false);
  const reroll = async () => {
    if (!pick || !socket || running.current) return;
    const { roll, character } = pick;
    const asPoints = campaign?.inspirationAsPoints ?? false;
    // The change applied to the sheet as stored now, again on a 409 (another write in between); null where none is left.
    const adjustBy = async (delta: number): Promise<number | null> => {
      for (let attempt = 0; ; attempt++) {
        const { character: fresh } = await api.getCharacter(character.id);
        const sheet = fresh.data as FifthEditionCharacterData;
        if (delta < 0 && inspirationCount(sheet.inspiration) < -delta) return null;
        const inspiration = adjustInspiration(sheet.inspiration, delta, asPoints);
        try {
          await api.updateCharacter(character.id, { data: { ...sheet, inspiration }, updatedAt: fresh.updatedAt });
          return inspirationCount(inspiration);
        } catch (e) {
          if (apiErrorStatus(e) !== 409 || attempt >= 4) throw e;
        }
      }
    };
    running.current = true;
    setError(null);
    try {
      const left = await adjustBy(-1);
      if (left === null) {
        setHeld({ id: character.id, count: 0 });
        return;
      }
      setHeld({ id: character.id, count: left });
      setIsRolling(true);
      const answer = await socket.rollDice({
        expression: roll.expression,
        characterName: roll.characterName ?? undefined,
        ...inspirationRerollFields(roll),
        secret: roll.secret,
      });
      clearPendingRoll();
      if (!answer.ok) {
        setError(answer.error);
        const back = await adjustBy(1);
        if (back !== null) setHeld({ id: character.id, count: back });
      }
    } catch (e) {
      setError(`The inspiration could not be spent: ${errorSummary(e)}`);
    } finally {
      running.current = false;
    }
  };

  return { rollId, reroll };
}
