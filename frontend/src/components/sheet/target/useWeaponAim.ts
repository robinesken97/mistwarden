// Added for Mistwarden on 2026-12-25.
/**
 * "First the attack, then the target" for a weapon row of the sheet: what a press on it starts. Null where the row rolls
 * as before (no map, no token, damage by hand, a spectator); the bar is TargetBar.tsx.
 */

import { useCallback, type ReactNode } from 'react';
import { useRollSurroundings } from '@/components/character-sheets/SheetRollPopup';
import { useRollTable, type RollTable } from '@/components/character-sheets/RollTarget';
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
import { whenHit } from './hits';
import { decidePress, sendPress, weaponPress, type HitAsk, type PressBuilt, type PressSend } from './request';

/** The row as it would roll at this target (null: a stand-in, to see whether it can be sent at all). */
export interface AimedRow {
  attack: WeaponAttackInput;
  options?: Omit<WeaponAttackOptions, 'situation'>;
  /** What the turn says of it: a bonus action's attack, by what the row is. */
  turn?: PressSend['turn'];
  /** Once-a-turn uses that count once it has hit. A slot is never among them: it is asked for at the hit (HitAsk). */
  once: RiderSpend[];
  /** Once it has hit: the picks come off and what the hit used up ends. */
  hit: (built: Extract<PressBuilt, { ok: true }>) => void;
}

export type Aim = (
  source: { key: string; name: string; symbol: ReactNode; ask?: HitAsk },
  reach: AttackReach,
  rowOf: (targetId: string | null) => AimedRow,
  today: () => void,
) => void;

/** The table as the map shows it (targetStore `drawn`); the attacker is on it whatever the map shows. */
export const drawnTable = (table: RollTable): RollTable => {
  const { drawn } = useTargets.getState();
  return drawn ? { ...table, map: { ...table.map, tokens: table.map.tokens.filter((t) => t.id === table.attacker.id || drawn.has(t.id)) } } : table;
};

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
    // Only from the creatures drawn for this viewer: one nobody sees must not show in the mode.
    const situationOf = (targetId: string, weaponName: string, picked?: RollMode) => judgeTarget(drawnTable(table), targetId, {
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
      mapId, actorTokenId: table.attacker.id, secret: ctx.secret, source: { ...source, sheet: props.character.id }, mode: 'normal',
      need: decision.pressed.need!, reachFt: reachFtOf(reach), self: decision.pressed.self, without: today,
      send: sendPress({
        pressed: decision.pressed,
        turn: rowOf(null).turn,
        ask: (request) => socket.requestCombat(request, true),
        after: (built, [eventId]) => {
          const row = sent;
          if (row) whenHit(eventId, () => {
            if (row.once.length && recordRiders) void recordRiders(row.once);
            row.hit(built);
          });
        },
      }),
    });
  }, [table, mapId, socket, role, automation, data, mods, heavy, surroundings, recordRiders, props.rollRules?.secret, props.rollRules?.rules, props.character.id]);

  return available ? aim : null;
}
