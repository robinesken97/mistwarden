// Added for Mistwarden on 2026-12-25.
/**
 * "First the attack, then the target" for an entry of a creature's block (the DM) or of a summon's card (its player): what a
 * press on it starts. Null where it rolls as before; the bar is CreatureBar.tsx.
 */

import { useRollSurroundings } from '@/components/character-sheets/SheetRollPopup';
import { useRollTable } from '@/components/character-sheets/RollTarget';
import { actionReach, judgeTarget, reachFtOf, spellStandsAt } from '@/components/sheet/target/reach';
import { actionPress, decidePress, sendPress, type NoPress, type Pressed } from '@/components/sheet/target/request';
import { drawnTable } from '@/components/sheet/target/useWeaponAim';
import { playedGameSystem } from '@/constants/game-systems';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useDodgerSheets } from '@/hooks/useDodgerSheets';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { useTableChrome } from '@/stores/tableChromeStore';
import { chooseTargets, useTargets } from '@/stores/targetStore';
import type { RollMode } from '@/utils/rollModes';
import type { ReactNode } from 'react';
import { magicWeaponsTrait, type AttackReach } from '@/utils/rules/effects/attacks';
import { useGameStore } from '@/stores/gameStore';
import type { CombatRequest } from '@/utils/rules/effects/combatEvent';

export interface EntryAim {
  /** Its targets are being chosen: the row is marked. */
  aiming: boolean;
  /** `today`: the plain roll, where the press cannot become an event or the bar is told to roll without a target. */
  start: (today: (() => void) | null) => void;
}

export interface AimedEntry {
  key: string;
  name: string;
  description: string;
  symbol: ReactNode;
  /** The attack of a spell that runs on the creature (runningSpell.ts), by the spell's name: it goes on with that spell. */
  spell?: string;
  /** After an ok answer, once: what goes with the entry as after today's roll (Recharge). */
  sent?: () => void;
  /** The choice ended and nothing was sent (a legendary action counted for it comes back). */
  dropped?: (lost: boolean) => void;
  /** An opportunity attack on a mover that has left the reach (reach.ts `passed`): its token id, and it counts for that one
   * alone. A refused strike at it is then the plain roll, and `refused` says the server's reason. */
  passed?: string;
  refused?: (reason: string) => void;
}

/** Null: this entry asks for no target (no attack or save, or one this viewer only rolls). */
export type CreatureAim = (entry: AimedEntry) => EntryAim | null;

/** What a creature's press is aimed with on the map; null where it rolls as before (no map, a player's preview). */
export function useCreaturePlace(tokenId: string | undefined) {
  const table = useRollTable(undefined, tokenId);
  const campaign = useOptionalCampaign();
  const socket = useOptionalWebSocket()?.socket;
  const surroundings = useRollSurroundings(table?.attacker.id);
  const sheetOf = useDodgerSheets(table?.effects ?? [], campaign?.userRole === 'GM');
  const previewing = useTableChrome((s) => s.playerPreview);
  const chosen = useTargets((t) => (t.choice?.actorTokenId === tokenId ? t.choice?.source.key : undefined));
  const role = campaign?.userRole ?? undefined;
  const mapId = campaign?.viewedMap?.id;
  const automation = campaign?.campaign?.automation;
  const gameSystem = playedGameSystem(campaign?.campaign?.gameSystem);
  if (!table || !mapId || !socket || previewing) return null;

  const { attacker, effects } = table;
  // A creature the players do not see, or on a map still being prepared: nothing of it reaches them.
  const secret = attacker.visible === false || !!campaign?.isPreparing;
  return {
    mapId, attacker, chosen, secret, socket,
    ctx: { mapId, actorTokenId: attacker.id, secret, gm: role === 'GM', ...(magicWeaponsTrait(useGameStore.getState().tokens[attacker.id]?.statBlock) && { magicWeapons: true }) },
    // Only from the creatures drawn for this viewer; the attacker's own conditions are counted by the judge.
    situationOf: (reach: AttackReach | null, passed?: string) => (targetId: string, picked?: RollMode) => judgeTarget(drawnTable(table), targetId, {
      reach, automation, picked, passed: targetId === passed,
      around: surroundings ? { ...surroundings, effects, weapon: null, sheetOf } : undefined,
    })?.situation,
    /** Where a running spell's own thing is on the map (reach.ts). */
    standsAt: (spell: string) => spellStandsAt(drawnTable(table), surroundings?.areas ?? [], spell),
    decide: (press: Pressed | NoPress) => decidePress({ gameSystem, role, automation, onMap: true }, press),
    ask: (request: CombatRequest) => socket.requestCombat(request, true),
  };
}

export function useCreatureAim(tokenId: string | undefined): CreatureAim | null {
  const place = useCreaturePlace(tokenId);
  if (!place) return null;
  const { mapId, attacker, chosen, secret, ctx, ask } = place;

  return ({ key, name, description, symbol, spell, sent, dropped, passed, refused }) => {
    const reach = actionReach(description);
    // A running spell strikes from where its own thing is (useWeaponAim.ts): reach from there, none where the map has none, and no cover from the caster.
    const stands = spell ? place.standsAt(spell) : null;
    const judged = place.situationOf(spell ? null : reach, passed);
    const press = actionPress(ctx, { name, description, spell }, !spell ? judged : (targetId, picked) => {
      const { cover: _cover, ignoresCover: _ignores, ...situation } = judged(targetId, picked) ?? {};
      return situation;
    });
    const decision = place.decide(press);
    // A player's save is only rolled (the DM's to send), and text without an attack or a save stays as it was.
    const attack = /\bto\s+hit\b/i.test(description);
    if (decision.way === 'plain' && !(attack && decision.hint)) return null;
    return {
      aiming: chosen === key,
      start: (today) => {
        if (decision.way === 'plain') {
          useTargets.setState({ refusal: { text: 'Rolled without a target.', anyway: false, sheet: attacker.id } });
          return today?.();
        }
        const send = sendPress({ pressed: decision.pressed, ask, ...(spell && { turn: { goesOn: {} } }), after: () => sent?.() });
        chooseTargets({
          mapId, actorTokenId: attacker.id, secret, source: { key, name, symbol, sheet: attacker.id }, mode: 'normal',
          need: decision.pressed.need!, reachFt: stands && !stands.length ? null : reachFtOf(reach), self: decision.pressed.self, without: today,
          ...(stands?.length && { reachFrom: stands }), ...(dropped && { dropped }),
          // The reaction is spent: what is refused is rolled plainly (targetStore), what the server may have taken is not.
          send: !passed ? send : async (...args) => {
            const answer = await send(...args);
            if (answer.ok || answer.lost || args[0][0] !== passed) return answer;
            refused?.(answer.error);
            return { ok: false, error: answer.error, plain: true };
          },
        });
      },
    };
  };
}
