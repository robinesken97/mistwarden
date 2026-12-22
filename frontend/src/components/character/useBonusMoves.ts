// Added for Mistwarden on 2026-12-22.
/**
 * Dash, Disengage and Hide in a fight, from the turn card and the token card: as a bonus action where the sheet has the
 * feature (utils/bonusMoves.ts), and the last Dash or Disengage taken back. Ki is spent on the sheet before the turn is
 * marked and returned where the server refuses or gives the Dash back. One press at a time, a double tap counts once.
 */
import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/services/api';
import { turnSheetKey, useSheetOf } from '@/hooks/useSheetOf';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { shiftPool } from '@/components/character/useFeaturePools';
import { bonusMoves, kiPool, type BonusAction } from '@/utils/bonusMoves';
import { apiErrorMessage, apiErrorStatus } from '@/utils/errors';
import type socketClient from '@/services/socket';
import type { FifthEditionCharacterData as Sheet } from '@/types/game-systems/fifthEdition';
import type { EconomyAck, EconomySetRequest, TurnEconomy } from '@/types/economy';

/** A second tap sooner than this after an answer is the first one's double. */
const TAP_GAP_MS = 500;
const SAVE_RETRIES = 4;

export function useBonusMoves({ characterId, tokenId, economy, socket, say }: {
  characterId: string;
  tokenId: string;
  economy: TurnEconomy;
  socket: Pick<typeof socketClient, 'takeStandardAction' | 'setEconomy' | 'on' | 'off'>;
  say: (problem: string) => void;
}) {
  const client = useQueryClient();
  const sheet = useSheetOf(characterId);
  const manual = useOptionalCampaign()?.campaign?.automation?.standardActions === 'manual';
  const moves = bonusMoves(sheet);
  const running = useRef(false);
  const answered = useRef(0);

  // The ki left is read again when the sheet changes, here or elsewhere.
  useEffect(() => {
    const changed = (data: { characterId: string }) => { if (data.characterId === characterId) void client.invalidateQueries({ queryKey: turnSheetKey(characterId) }); };
    changed({ characterId });
    socket.on('character.updated', changed);
    return () => { socket.off('character.updated', changed); };
  }, [characterId, client, socket]);

  const once = async (job: () => Promise<void>) => {
    if (running.current || Date.now() - answered.current < TAP_GAP_MS) return;
    running.current = true;
    try {
      await job();
    } catch (error) {
      say(apiErrorMessage(error) ?? (error instanceof Error ? error.message : 'No answer from the server.'));
    } finally {
      running.current = false;
      answered.current = Date.now();
    }
  };

  /** 1 ki out of (-1) or back into (1) the sheet as stored now. */
  const shiftKi = async (by: -1 | 1) => {
    for (let attempt = 0; ; attempt++) {
      const { character: fresh } = await api.getCharacter(characterId);
      const data = fresh.data as Sheet;
      const pool = kiPool(data);
      if (!pool) throw new Error('The features changed meanwhile. Open the sheet again.');
      try {
        const { character: saved } = await api.updateCharacter(characterId, { data: shiftPool(data, pool.index, pool.name, by), updatedAt: fresh.updatedAt });
        client.setQueryData(turnSheetKey(characterId), saved.data);
        return;
      } catch (error) {
        if (apiErrorStatus(error) !== 409 || attempt >= SAVE_RETRIES) throw error;
      }
    }
  };

  const take = (action: BonusAction, bonus: boolean) => once(async () => {
    const ki = bonus && !!moves[action]?.ki;
    if (ki) await shiftKi(-1);
    const answer: EconomyAck & { local?: boolean } = await socket.takeStandardAction({ tokenId, action, ...(bonus && { slot: 'bonus' as const }), ...(ki && { ki: true as const }) });
    if (answer.ok) return;
    // No answer: the turn may be marked, so the ki stays spent and the player looks.
    if (ki && !answer.local) await shiftKi(1);
    say(ki && answer.local ? `${answer.error} Check the ki left.` : answer.error);
  });

  /** The last one taken back; `without` where nothing is on record (set by hand, or a fight from before the record). */
  const undo = (action: 'dash' | 'disengage', without: EconomySetRequest['patch']) => once(async () => {
    const mine = (economy.taken ?? []).filter((t) => t.action === action);
    const answer = await socket.setEconomy({ tokenId, patch: mine.length ? { undo: { action, of: mine.length } } : without });
    if (!answer.ok) say(answer.error);
    else if (mine[mine.length - 1]?.ki) await shiftKi(1);
  });

  return {
    moves,
    take,
    undo,
    /** Whether the one to take back next was a bonus action: its button reads Active, the other stays free. */
    byBonus: (action: BonusAction) => !!(economy.taken ?? []).filter((t) => t.action === action).pop()?.bonus,
    /** Why the bonus action is off, undefined while it can be taken. */
    off: (action: BonusAction) => moves[action]?.ki?.left === 0 || (economy.bonus && !manual) || (action === 'disengage' && !!economy.disengaged),
  };
}
