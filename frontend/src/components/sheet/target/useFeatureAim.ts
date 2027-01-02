// Added for Mistwarden on 2026-12-25.
/**
 * "First the action, then the target" for a feature that asks others to save (Breath Weapon, Intimidating Presence): the
 * server reads DC, dice, area and cost off the sheet and takes the use. Null: the row is used by hand as before.
 */

import { useMemo, type ReactNode } from 'react';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { selectTokenList, useGameStore } from '@/stores/gameStore';
import { chooseTargets, sendTargets, useTargets } from '@/stores/targetStore';
import { usesCombatEvents } from '@/utils/combatCast';
import { requestWithTerms } from '@/utils/sheetRollTerms';
import { collectSheetFeatures, type FeatureEntry } from '@/utils/featureEntries';
import { saveAttackFacts, saveAttackOf, saveAttackSpent } from '@/utils/rules/effects/saveAttack';
import type { SheetCore } from '../model/core';
import type { SheetProps } from '../types';
import { reachFtOf } from './reach';
import { decidePress, featurePress, sendPress } from './request';
import type { useAimPlace } from './useWeaponAim';

/** What "Use" does at the table, `byHand` behind "Without target"; `atWill` costs nothing. */
export type FeatureAim = (entry: FeatureEntry, index: number, symbol: ReactNode) => { atWill: boolean; start: (byHand: (() => void) | null) => void } | null;

/** What a feature's use needs of the table (useWeaponAim.ts useAimPlace): whose token acts and where a press goes, null under the same conditions. */
export type FeaturePlace = Pick<NonNullable<ReturnType<typeof useAimPlace>>, 'ctx' | 'decide' | 'ask'>;

/**
 * The same as useAimPlace gives for these, but not where anybody stands: the list of features would be worked out again with
 * every token that moves.
 */
function useFeaturePlace(props: SheetProps, core: SheetCore): FeaturePlace | null {
  const campaign = useOptionalCampaign();
  const socket = useOptionalWebSocket()?.socket;
  const characterId = props.character.id;
  // The attacker as RollTarget.tsx useRollTable finds it.
  const actorTokenId = useGameStore((s) => selectTokenList(s).find((t) => t.characterId === characterId && (t.layer ?? 'token') === 'token')?.id);
  const role = campaign?.userRole ?? undefined;
  const mapId = campaign?.viewedMap?.id;
  const automation = campaign?.campaign?.automation;
  const { rollTerms } = props;
  const secret = !!props.rollRules?.secret;
  const available = !props.realDice && !!core && !!characterId && (role === 'GM' || role === 'PLAYER') && usesCombatEvents(automation, true);
  return useMemo(() => {
    if (!available || !actorTokenId || !mapId || !socket) return null;
    return {
      ctx: { mapId, actorTokenId, secret, gm: role === 'GM' },
      decide: (press) => decidePress({ gameSystem: 'FIFTH_EDITION', role, automation, onMap: true }, press),
      ask: (request) => socket.requestCombat(rollTerms ? requestWithTerms(request, rollTerms) : request, true),
    };
  }, [available, actorTokenId, mapId, socket, secret, role, automation, rollTerms]);
}

export function useFeatureAim(props: SheetProps, core: SheetCore) {
  const place = useFeaturePlace(props, core);
  const sheet = core.data;
  const sheetId = props.character.id;
  const aim: FeatureAim = (entry, index, symbol) => {
    const attack = place && saveAttackOf(sheet, entry);
    if (!attack) return null;
    const refuse = (text: string) => useTargets.setState({ refusal: { text: `${text.replace(/\.$/, '')}.`, anyway: false, sheet: sheetId } });
    return {
      atWill: !!attack.atWill,
      start: (byHand) => {
        const key = `feature:${index}:${entry.name}`;
        const facts = saveAttackFacts(sheet, attack);
        if ('problem' in facts) return refuse(facts.problem);
        // Not after a lost answer: the server may have taken the last use, and the same press is answered from its event.
        const spent = saveAttackSpent(collectSheetFeatures(sheet), index, attack, sheet);
        if ('problem' in spent && useTargets.getState().lost?.key !== key) return refuse(spent.problem);
        const press = featurePress(place.ctx, { index, name: entry.name }, facts.area);
        const decision = place.decide(press);
        if (decision.way === 'plain') return byHand?.();
        const { need, self } = decision.pressed;
        const reach = facts.area.shape === 'one' ? { reach: facts.area.feet } : null;
        chooseTargets({
          ...place.ctx, source: { key, name: entry.name, symbol, sheet: sheetId }, self, side: reach ? 'foe' : undefined, reachFt: reachFtOf(reach), without: byHand,
          // An area about its user has nothing to choose: sent at once, with no creature named.
          need: need ?? { kind: 'several', min: 0, max: 0 }, send: sendPress({ pressed: decision.pressed, ask: place.ask }),
        });
        if (!need) void sendTargets();
      },
    };
  };
  return { place, aim };
}
