// Added for Mistwarden on 2026-12-25.
/**
 * "First the attack, then the target" for a weapon row of the sheet: what a press on it starts. Null where the row rolls
 * as before (no map, no token, damage by hand, a spectator); the bar is TargetBar.tsx.
 */

import { useCallback, type ReactNode } from 'react';
import { useRollSurroundings } from '@/components/character-sheets/SheetRollPopup';
import { useRollTable } from '@/components/character-sheets/RollTarget';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { chooseTargets, useTargets } from '@/stores/targetStore';
import { usesCombatEvents } from '@/utils/combatCast';
import type { RiderSpend } from '@/utils/sheetMechanics';
import type { WeaponAttackInput, WeaponAttackOptions } from '@/utils/combatRequests';
import { attackerWeapon } from '@/utils/rules/attackAutomation';
import type { AttackReach } from '@/utils/rules/effects/attacks';
import { effectsOn } from '@/utils/rules/targetContext';
import type { RollMode } from '@/utils/rollModes';
import type { SheetCore } from '../model/core';
import type { SheetProps } from '../types';
import { judgeTarget, reachFtOf } from './reach';
import { decidePress, sendPress, weaponPress, type HitAsk, type PressBuilt } from './request';

/** The row as it would roll at this target (null: a stand-in, to see whether it can be sent at all). */
export interface AimedRow {
  attack: WeaponAttackInput;
  options?: Omit<WeaponAttackOptions, 'situation'>;
  /** Slots saved before the request (the same id costs nothing twice), and once-a-turn uses that count after it. */
  spends: RiderSpend[];
  once: RiderSpend[];
  /** After an ok answer: the picks come off and what the attack used up ends. */
  done: (built: Extract<PressBuilt, { ok: true }>) => void;
}

export type Aim = (
  source: { key: string; name: string; symbol: ReactNode; ask?: HitAsk },
  reach: AttackReach,
  rowOf: (targetId: string | null) => AimedRow,
  today: () => void,
) => void;

export function useWeaponAim(props: SheetProps, core: SheetCore, recordRiders: ((uses: readonly RiderSpend[]) => Promise<boolean>) | undefined): Aim | null {
  const table = useRollTable(props.character.id);
  const campaign = useOptionalCampaign();
  const socket = useOptionalWebSocket()?.socket;
  const surroundings = useRollSurroundings(table?.attacker.id);
  const role = campaign?.userRole ?? undefined;
  const mapId = campaign?.viewedMap?.id;
  const automation = campaign?.campaign?.automation;
  const { data, mods, heavy } = core;
  const available = !!table && !!mapId && !!socket && (role === 'GM' || role === 'PLAYER') && usesCombatEvents(automation, true);

  const aim = useCallback<Aim>((source, reach, rowOf, today) => {
    if (!table || !mapId || !socket) return today();
    const ctx = { mapId, actorTokenId: table.attacker.id, secret: !!props.rollRules?.secret, gm: role === 'GM' };
    // Water and the attacker's own conditions count here as in the roll menu (SheetRollPopup.tsx).
    const situationOf = (targetId: string, weaponName: string, picked?: RollMode) => judgeTarget(table, targetId, {
      reach, automation, picked,
      own: { sheet: data, mods: mods.rolled, conditions: mods.conditions, exhaustion: data.exhaustionLevel, rules: props.rollRules?.rules, heavyLoad: heavy },
      around: surroundings ? {
        ...surroundings, effects: table.effects,
        weapon: attackerWeapon(data, weaponName, effectsOn(table.attacker, table.effects)), attackerConditions: data.conditions,
      } : undefined,
    })?.situation;
    // What the press sends is read when it is sent: the switches may change while the target is chosen.
    let sent: AimedRow | undefined;
    const press = weaponPress(ctx, (targetId) => (sent = rowOf(targetId)), (targetId, picked) => situationOf(targetId, sent?.attack.name ?? source.name, picked));
    const decision = decidePress({ gameSystem: 'FIFTH_EDITION', role, automation, onMap: true }, press);
    if (decision.way === 'plain') {
      if (decision.hint) useTargets.setState({ refusal: { text: 'Rolled without a target.', anyway: false } });
      return today();
    }
    chooseTargets({
      mapId, actorTokenId: table.attacker.id, secret: ctx.secret, source,
      need: decision.pressed.need!, reachFt: reachFtOf(reach), self: decision.pressed.self, without: today,
      send: sendPress({
        pressed: decision.pressed,
        ask: async (request) => {
          const spends = sent?.spends ?? [];
          if (spends.length && recordRiders && !(await recordRiders(spends))) return { ok: false as const, error: 'The slot could not be saved. Nothing was rolled.' };
          return socket.requestCombat(request, true);
        },
        after: (built) => {
          if (sent?.once.length && recordRiders) void recordRiders(sent.once);
          sent?.done(built);
        },
      }),
    });
  }, [table, mapId, socket, role, automation, data, mods, heavy, surroundings, recordRiders, props.rollRules?.secret, props.rollRules?.rules]);

  return available ? aim : null;
}
