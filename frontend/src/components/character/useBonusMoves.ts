// Added for Mistwarden on 2026-12-22.
/**
 * Dash, Disengage, Hide, Dodge and Use an Object in a fight, from the turn card and the token card: as a bonus action where the sheet has the
 * feature (utils/bonusMoves.ts), and a Dash, Disengage or Dodge taken back. Ki is spent on the sheet before the turn is
 * marked and returned where the server refuses or gives the move back; outside its own turn a player spends none. So is a
 * Flurry of Blows marked with "Use" for real dice, once the bonus action is taken back: no strike of it was rolled here. One
 * press at a time for each move, a double tap counts once.
 */
import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/services/api';
import { turnSheetKey, useSheetOf } from '@/hooks/useSheetOf';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useEffectsOfCharacter, useGameStore } from '@/stores/gameStore';
import { shiftPool } from '@/components/character/useFeaturePools';
import { bonusActions, bonusMoves, kiPool, type BonusAction } from '@/utils/bonusMoves';
import { readSheetView } from '@/components/sheet/useSheetView';
import { FLURRY, resetRiderUse, riderTurn } from '@/utils/sheetMechanics';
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
  socket: Pick<typeof socketClient, 'takeStandardAction' | 'setEconomy' | 'isConnected' | 'on' | 'off'>;
  say: (problem: string) => void;
}) {
  const client = useQueryClient();
  const sheet = useSheetOf(characterId);
  const campaign = useOptionalCampaign();
  const manual = campaign?.campaign?.automation?.standardActions === 'manual';
  const acting = useGameStore((s) => s.combat.currentTokenId);
  // Ki is a player's only on the character's own turn; a fight with no turn running and the GM are free.
  const waiting = campaign?.userRole !== 'GM' && !!acting && acting !== tokenId;
  const effects = useEffectsOfCharacter(characterId);
  const moves = bonusMoves(sheet, effects);
  const running = useRef(new Set<BonusAction | 'flurry'>());
  const answered = useRef<Partial<Record<BonusAction | 'flurry', number>>>({});
  /** The turn the sheet's own marks of a flurry count in (Attacks.tsx): there where nothing of the strikes is sent to the server. */
  const turnKey = useGameStore((s) => riderTurn(s.combat, characterId));
  const flurryMarks = (data: Pick<Sheet, 'riderUses'> | undefined | null) => (data?.riderUses ?? []).filter((u) => u.name === FLURRY && (u.turn ?? null) === turnKey).length;

  // The ki left is read again when the sheet changes, here or elsewhere.
  useEffect(() => {
    const changed = (data: { characterId: string }) => { if (data.characterId === characterId) void client.invalidateQueries({ queryKey: turnSheetKey(characterId) }); };
    changed({ characterId });
    socket.on('character.updated', changed);
    return () => { socket.off('character.updated', changed); };
  }, [characterId, client, socket]);

  const busy = (action: BonusAction | 'flurry') => running.current.has(action) || Date.now() - (answered.current[action] ?? 0) < TAP_GAP_MS;
  const once = async (action: BonusAction | 'flurry', job: () => Promise<void>) => {
    if (busy(action)) return;
    running.current.add(action);
    try {
      await job();
    } catch (error) {
      say(apiErrorMessage(error) ?? (error instanceof Error ? error.message : 'No answer from the server.'));
    } finally {
      running.current.delete(action);
      answered.current[action] = Date.now();
    }
  };

  /** 1 ki out of (-1) or back into (1) the sheet as stored now; `change`: what else is saved with it, null for nothing to save. */
  const shiftKi = async (by: -1 | 1, change: (sheet: Sheet) => Sheet | null = (sheet) => sheet) => {
    for (let attempt = 0; ; attempt++) {
      const { character: fresh } = await api.getCharacter(characterId);
      const data = change(fresh.data as Sheet);
      if (!data) return;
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

  const offline = 'Not connected to server.';
  const CHECK = 'Check the ki left.';
  /** 1 ki back; false where the sheet could not be saved. */
  const refunded = () => shiftKi(1).then(() => true, () => false);

  /** The turn as the server left it once it took the move, else null. */
  const take = async (action: BonusAction, bonus: boolean): Promise<TurnEconomy | null> => {
    let done: TurnEconomy | null = null;
    await once(action, async () => { done = await send(action, bonus); });
    return done;
  };
  const send = async (action: BonusAction, bonus: boolean): Promise<TurnEconomy | null> => {
    const ki = bonus && !!moves[action]?.ki;
    if (ki) {
      // Without the table's socket the turn cannot be marked: nothing is spent, or it goes back at once.
      if (!socket.isConnected()) throw new Error(offline);
      await shiftKi(-1);
      if (!socket.isConnected()) throw new Error(await refunded() ? offline : `${offline} ${CHECK}`);
    }
    const answer: EconomyAck & { local?: boolean } = await socket.takeStandardAction({ tokenId, action, ...(bonus && { slot: 'bonus' as const }), ...(ki && { ki: true as const }) });
    if (answer.ok) return answer.economy ?? null;
    // No answer: the turn may be marked, so the ki stays spent and the player looks.
    const unsure = ki && (answer.local || !await refunded());
    say(unsure ? `${answer.error} ${CHECK}` : answer.error);
    return null;
  };

  /** The last one taken back, with `slot` the one that marked the bonus action; `without` where nothing is on record (set by hand, or a fight from before the record). */
  const undo = (action: 'dash' | 'disengage' | 'dodge', without: EconomySetRequest['patch'], slot?: 'bonus') => once(action, async () => {
    const mine = (economy.taken ?? []).filter((t) => t.action === action);
    const gone = slot ? mine.filter((t) => t.spent && t.bonus) : mine;
    const ki = !!gone[gone.length - 1]?.ki;
    // Else a ki move reads as a lost answer: "Check the ki left." for nothing sent.
    if (ki && !socket.isConnected()) throw new Error(offline);
    const answer: EconomyAck & { local?: boolean } = await socket.setEconomy({ tokenId, patch: mine.length ? { undo: { action, of: mine.length, ...(slot && { slot }) } } : without });
    if (!answer.ok) say(ki && answer.local ? `${answer.error} ${CHECK}` : answer.error);
    // What the server took back, not what this screen showed: a second device may have taken the move anew without ki.
    else if (answer.ki && !await refunded()) say(`The ki was not returned. ${CHECK}`);
  });

  /** The move the bonus action field was last freed of: the second tap of a double tap must not mark it again. */
  const freed = useRef<BonusAction | 'flurry' | undefined>(undefined);
  /** The bonus action of a flurry marked by hand taken back, with its marks and its ki. */
  const undoFlurry = () => once('flurry', async () => {
    const answer = await socket.setEconomy({ tokenId, patch: { bonus: false } });
    if (!answer.ok) return say(answer.error);
    // Taken back on another device meanwhile: its marks are gone, and the ki is back.
    const back = await shiftKi(1, (data) => (flurryMarks(data) > 0 ? resetRiderUse(data, FLURRY, turnKey) : null)).then(() => true, () => false);
    if (!back) say(`The ki was not returned. ${CHECK}`);
  });
  /**
   * A turn field tapped: on the bonus action the move on record that marked it is taken back. Every other tap is `byHand`:
   * an action given back by hand (Action Surge) keeps its Dash.
   */
  const tapField = (slot: 'action' | 'bonus' | 'reaction', byHand: () => void) => {
    if (slot !== 'bonus') return byHand();
    const held = economy.bonus ? (economy.taken ?? []).filter((t) => t.spent && t.bonus).pop() : undefined;
    if (held) {
      freed.current = held.action;
      void undo(held.action, {}, slot);
      return;
    }
    // With dice rolled here the strikes were made: they stand, and so does what they cost.
    if (economy.bonus && turnKey !== null && readSheetView(characterId).realDice && flurryMarks(sheet) > 0) {
      freed.current = 'flurry';
      void undoFlurry();
      return;
    }
    if (!freed.current || !busy(freed.current)) byHand();
  };

  return {
    moves,
    /** Everything a feature lets be done as a bonus action, the checks of Fast Hands included. */
    gives: new Set(bonusActions(sheet, effects).flatMap((a) => a.does)),
    take,
    undo,
    tapField,
    /** Whether the one to take back next was a bonus action: its button reads Active, the other stays free. */
    byBonus: (action: BonusAction) => !!(economy.taken ?? []).filter((t) => t.action === action).pop()?.bonus,
    /** Why the bonus action cannot be taken, in the menu's words; undefined while it can. */
    why: (action: BonusAction) => {
      const ki = moves[action]?.ki;
      if (action === 'disengage' && economy.disengaged) return 'Used';
      if (ki && waiting) return 'Not your turn';
      if (economy.bonus && !manual) return 'Used';
      return ki?.left === 0 ? 'No ki left' : undefined;
    },
  };
}
