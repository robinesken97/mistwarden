// Added for Mistwarden on 2026-12-23.
/**
 * The table's buttons on an effect (F/ActiveEffects, copied): End, Accept, moving a mark and Dispel Magic with its slot level.
 * Each waits for its answer (usePending), so a double press sends once.
 */

import { createElement, useState } from 'react';
import { Dices } from 'lucide-react';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { usePending } from '@/hooks/usePending';
import { useAttackTarget } from '@/components/character-sheets/fifth-edition/components/AttacksList';
import { useGameStore } from '@/stores/gameStore';
import type { EffectView } from '@/types/effects';
import { DISPEL_MAGIC_LEVEL, dispelNeed } from '@/utils/rules/effects/dispel';
import { SymbolGlyph } from '@/components/campaign/OptionIcon';
import { spellSymbol } from '@/utils/libraryRowContent';
import { useAskRoll } from '../useAskRoll';
import { useSheetView } from '../useSheetView';
import { dispelCastLeft, forgetDispelCast } from '@/utils/spellTurn';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import type { dispelOptions } from './model';

export function useEffectActions(characterId: string, dispel: ReturnType<typeof dispelOptions>) {
  const socket = useOptionalWebSocket()?.socket;
  const tokens = useGameStore((s) => s.tokens);
  const target = useAttackTarget(characterId);
  const inFlight = usePending();
  /** Why the last press did nothing, on the row it was made on. */
  const [problem, setProblem] = useState<{ id: string; text: string } | null>(null);
  /** The effect whose slot level for Dispel Magic is being chosen. */
  const [dispelling, setDispelling] = useState<{ id: string; level: string } | null>(null);
  const caster = characterId || undefined;
  const byHand = useSheetView(characterId).realDice;
  const asked = useAskRoll();

  /** The creature a token or character id names, as the map shows it. */
  const nameOf = (id: string) => {
    const token = tokens[id] ?? Object.values(tokens).find((t) => t.characterId === id);
    return token ? tokenDisplayName(token) : undefined;
  };
  const end = (view: EffectView) => void inFlight.run(`end:${view.id}`, () => socket?.emitEffectEnd(view.id));
  const accept = (view: EffectView) => void inFlight.run(`accept:${view.id}`, () => socket?.emitEffectAccept(view.id));
  const hide = (view: EffectView) => socket?.emitEffectHide(view.id, !view.hidden);
  const giveBack = (view: EffectView) => {
    if (!socket) return;
    setProblem(null);
    void inFlight.run(`giveBack:${view.id}`, () => socket.emitEffectGiveBack(view.id).then((answer) => setProblem(answer.ok ? null : { id: view.id, text: answer.error })));
  };
  const moveMark = (view: EffectView) => {
    if (!socket || !target) return;
    const to = target.characterId ? { characterId: target.characterId } : { tokenId: target.tokenId! };
    setProblem(null);
    void inFlight.run(`move:${view.id}`, () => socket.emitEffectMark(view.id, to).then((answer) => setProblem(answer.ok ? null : { id: view.id, text: `The mark was not moved: ${answer.error}` })));
  };
  const sendDispel = (view: EffectView, slotLevel: number, slotSpent: boolean) => {
    if (!socket) return;
    setProblem(null);
    void inFlight.run(`dispel:${view.id}`, async () => {
      const data = { id: view.id, slotLevel, ...(caster && { casterCharacterId: caster }), ...(slotSpent && { slotSpent: true }) };
      // With real dice the number is asked wherever this sheet cannot tell that the slot ends it outright (the level may not be told).
      let thrown;
      if (byHand && !('ends' in dispelNeed(view.effect, slotLevel))) {
        const { icon, src } = spellSymbol({ name: 'Dispel Magic' });
        thrown = await asked.serverRoll(socket.askThrow('effect.dispel', data), 'Dispel Magic', { icon: src ? createElement(SymbolGlyph, { src }) : createElement(icon ?? Dices, { className: 'size-5' }) });
        if (thrown === null) return;
      }
      const answer = thrown && !thrown.ok ? thrown : await socket.emitEffectDispel({ ...data, ...(thrown && { typed: thrown.typed }) });
      if (answer.ok) {
        setDispelling(null);
        if (slotSpent && caster) forgetDispelCast(caster);
      }
      const text = !answer.ok ? `${view.effect.name} was not dispelled: ${answer.error}`
        : answer.ended ? null
          : `${view.effect.name} holds: ${answer.check?.total ?? '?'}${answer.check?.dc === undefined ? '' : ` against DC ${answer.check.dc}`}`;
      setProblem(text ? { id: view.id, text } : null);
    });
  };
  /** A Dispel Magic just cast from the spell list is that cast; only its own 3rd level asks nothing; else the level is picked first. */
  const startDispel = (view: EffectView) => {
    const cast = caster ? dispelCastLeft(caster) : null;
    if (cast !== null) return sendDispel(view, cast, true);
    if (dispel.levels.length === 0 || (dispel.levels.length === 1 && dispel.levels[0].level === DISPEL_MAGIC_LEVEL)) return sendDispel(view, DISPEL_MAGIC_LEVEL, false);
    setDispelling({ id: view.id, level: String(dispel.levels[0].level) });
  };

  /** What another button of the row was told (Escape). */
  const say = (view: EffectView, text: string) => setProblem({ id: view.id, text });

  return {
    say, dialog: asked.dialog, connected: socket !== undefined, target, nameOf, end, accept, hide, giveBack, moveMark, sendDispel, startDispel, dispelling, setDispelling, problem,
    pending: (action: 'end' | 'accept' | 'giveBack' | 'move' | 'dispel', id: string) => inFlight.pending(`${action}:${id}`),
  };
}
