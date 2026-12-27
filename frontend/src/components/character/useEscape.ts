// Added for Mistwarden on 2026-12-26.
/**
 * Breaking free of an effect (`effect.escape`, backend services/escape.ts): which effects offer it, and the one press that
 * asks. The server rolls, takes the action and ends the effect; the roll is in the log and the row goes as the table is
 * sent the effects again. `say` is told what came of it, for the line or toast the place has.
 */

import { createElement, useContext, useRef, type ReactElement } from 'react';
import { Dices } from 'lucide-react';
import { AuthContext } from '@/contexts/AuthContext';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useGameStore } from '@/stores/gameStore';
import { LOST_MS } from '@/stores/targetStore';
import { ABILITY_KEYS, FIFTH_EDITION_ABILITY_NAMES, type AbilityKey, type FifthEditionAbilityName } from '@/utils/rules/fifthEdition';
import { usePending } from '@/hooks/usePending';
import type { EffectView } from '@/types/effects';
import type { TypedRoll } from '@/types';
import { asSentence } from '@/utils/format';
import { randomId } from '@/utils/uuid';
import { playsToken } from '@/utils/standIns';
import StateIcon from '@/components/ui/StateIcon';
import { useAskRoll } from '@/components/sheet/useAskRoll';
import { useSheetView } from '@/components/sheet/useSheetView';
import { effectState } from '@/utils/tokenStates';
import { SymbolGlyph } from '@/components/campaign/OptionIcon';
import { spellSymbol } from '@/utils/libraryRowContent';

/** A DcPart names the ability in full. */
export const ABILITY_NAME = Object.fromEntries(ABILITY_KEYS.map((key, i) => [key, FIFTH_EDITION_ABILITY_NAMES[i]])) as Record<AbilityKey, FifthEditionAbilityName>;

/** A token's character: off the map's token, else off the fight's line (the play page loads no tokens). */
export const useTokenCharacter = (tokenId: string | undefined): string | undefined =>
  useGameStore((s) => (tokenId ? s.tokens[tokenId]?.characterId ?? s.combat.combatants.find((c) => c.tokenId === tokenId)?.characterId : undefined) ?? undefined);

/** The token of a character this viewer may act for: the one in the fight, else one on the map, its token layer first. */
export const useTokenOf = (characterId: string, userId: string | undefined, isGm: boolean): string | undefined =>
  useGameStore((s) => {
    if (!characterId) return undefined;
    const own = Object.values(s.tokens).filter((t) => t.characterId === characterId && (isGm || playsToken(userId, t)));
    return (own.find((t) => s.combat.active && s.combat.combatants.some((c) => c.tokenId === t.id)) ?? own.find((t) => (t.layer ?? 'token') === 'token') ?? own[0])?.id;
  });

export function useOwnToken(characterId: string): string | undefined {
  const isGm = useOptionalCampaign()?.userRole === 'GM';
  return useTokenOf(characterId, useContext(AuthContext)?.user?.id, isGm);
}

/** A grapple won in a contest, which names no DC. A player who may not know who holds them reads its source as "Unknown". */
const isGrapple = ({ effect }: EffectView) => effect.source.kind === 'condition' && ['grapple', 'unknown'].includes(effect.source.name.trim().toLowerCase())
  && effect.modifiers.some((m) => m.kind === 'condition' && m.condition === 'grappled');

/** Whether a check frees from it: it says so, or it is a grapple. */
export const mayEscape = (view: EffectView): boolean => !view.pending && (!!view.effect.escape || !!view.canEscape || isGrapple(view));

/** "Escape the net", or "Escape" where the source is only the condition's name. */
export function escapeWords(view: EffectView): string {
  const { source } = view.effect;
  if (isGrapple(view)) return 'Escape the grapple';
  // A viewer who does not know the source is sent the name 'Unknown'.
  const named = ['item', 'spell', 'area'].includes(source.kind) && source.name !== 'Unknown';
  return named ? `Escape the ${source.name.toLowerCase().replace(/^(the|an?) /, '')}` : 'Escape';
}

/** The symbol of what holds the creature: a spell's own, else the state it leaves. */
export function holdSymbol(view: EffectView): ReactElement {
  const { source } = view.effect;
  if (source.kind !== 'spell') return createElement(StateIcon, { name: effectState(view).icon, size: 20 });
  const { icon, src } = spellSymbol({ name: source.name });
  // A mark or damage type comes as `icon` beside the school's `src`, which is only the fallback.
  return icon ? createElement(icon, { className: 'size-5' }) : src ? createElement(SymbolGlyph, { src }) : createElement(Dices, { className: 'size-5' });
}

export interface EscapeSaid { text: string; refused?: true; free?: true }

export function useEscape(tokenId: string | undefined, say: (said: EscapeSaid, view: EffectView) => void) {
  const socket = useOptionalWebSocket()?.socket;
  const inFlight = usePending();
  // The try whose answer never came: pressed again on the same turn it is the same one, so it is rolled once and takes one action.
  const open = useRef<{ effectId: string; turn: string; at: number; requestId: string; typed?: TypedRoll } | null>(null);
  const turn = useGameStore((s) => (s.combat.active ? `${s.combat.round}:${s.combat.currentTokenId}` : ''));
  const byHand = useSheetView(useTokenCharacter(tokenId) ?? '').realDice;
  const asked = useAskRoll();
  const escape = (view: EffectView) => {
    if (!socket || !tokenId) return;
    void inFlight.run('escape', async () => {
      const same = open.current?.effectId === view.id && open.current.turn === turn && Date.now() - open.current.at < LOST_MS ? open.current : null;
      const requestId = same?.requestId ?? randomId();
      const held = (open.current = { effectId: view.id, turn, at: same?.at ?? Date.now(), requestId, typed: same?.typed });
      const data = { effectId: view.id, tokenId, requestId };
      // With real dice the number is asked first, then the same try goes with it.
      // A number typed for a try whose answer never came goes again as it is: it is not rolled twice.
      const thrown = held.typed ? { ok: true as const, typed: held.typed }
        : byHand ? await asked.serverRoll(socket.askThrow('effect.escape', data), escapeWords(view), { icon: holdSymbol(view) }) : undefined;
      if (thrown === null) return;
      if (thrown?.ok) held.typed = thrown.typed;
      const answer = thrown && !thrown.ok ? thrown : await socket.escapeEffect({ ...data, ...(thrown && { typed: thrown.typed }) });
      if (answer.ok || !answer.local) open.current = null;
      if (!answer.ok) { say({ text: asSentence(answer.error), refused: true }, view); return; }
      const against = answer.dc === undefined ? '' : ` against DC ${answer.dc}`;
      say({ text: `${answer.warning ? `${answer.warning} ` : ''}${answer.free ? 'Free' : 'Still held'}: ${answer.total}${against}.`, ...(answer.free && { free: true }) }, view);
    });
  };
  return { can: (view: EffectView) => !!socket && !!tokenId && mayEscape(view), escape, pending: inFlight.pending('escape'), dialog: asked.dialog };
}
