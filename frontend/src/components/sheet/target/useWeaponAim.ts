// Added for Mistwarden on 2026-12-25.
/**
 * "First the attack, then the target" for a weapon row of the sheet: what a press on it starts. Null where the row rolls
 * as before (no map, no token, damage by hand, a spectator); the bar is TargetBar.tsx.
 */

import { useCallback, useMemo, type ReactNode } from 'react';
import { useRollSurroundings } from '@/components/character-sheets/SheetRollPopup';
import { useRollTable, type RollTable } from '@/components/character-sheets/RollTarget';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { WITHOUT_TARGET, askThrow, chooseTargets, useTargets } from '@/stores/targetStore';
import type { CombatTurnFields } from '@/types/economy';
import { usesCombatEvents } from '@/utils/combatCast';
import type { RiderSpend } from '@/utils/sheetMechanics';
import type { WeaponAttackInput, WeaponAttackOptions } from '@/utils/combatRequests';
import { attackerWeapon } from '@/utils/rules/attackAutomation';
import { carriedFlask, type AttackReach } from '@/utils/rules/effects/attacks';
import type { CombatRequest } from '@/utils/rules/effects/combatEvent';
import type { AreaSpec } from '@/utils/areaGeometry';
import { effectsOn } from '@/utils/rules/targetContext';
import type { RollMode } from '@/utils/rollModes';
import { requestWithTerms } from '@/utils/sheetRollTerms';
import type { SheetCore } from '../model/core';
import type { SheetProps } from '../types';
import { caughtIn, judgeTarget, reachFtOf, reachOfAll, spellStandsAt } from './reach';
import { whenHit } from './hits';
import { dartThrows, withFaces } from './TypedDice';
import { decidePress, sendPress, weaponPress, type HitAsk, type NoPress, type Pressed, type PressBuilt, type PressSend } from './request';

/** The row as it would roll at this target (null: a stand-in, to see whether it can be sent at all). */
export interface AimedRow {
  attack: WeaponAttackInput;
  options?: Omit<WeaponAttackOptions, 'situation'>;
  /** What a hit leaves to ask (Divine Smite). */
  ask?: HitAsk;
  /** What the turn says of it: a bonus action's attack, by what the row is. */
  turn?: PressSend['turn'];
  /** Uses that count once it has hit. A slot not yet taken is never among them: it is asked for at the hit (HitAsk). */
  once: RiderSpend[];
  /** Why this row cannot be sent (no ki), said where the press was. */
  refuse?: string;
  /** Once the server has taken it, hit or miss: what the press costs is spent. `ki`: what it answered of a Flurry strike. */
  accepted?: (ki?: boolean) => void;
  /** Once it has hit: the picks come off and what the hit used up ends. */
  hit: (built: Extract<PressBuilt, { ok: true }>) => void;
}

export type Aim = (
  source: { key: string; name: string; symbol: ReactNode },
  reach: AttackReach,
  rowOf: (targetId: string | null) => AimedRow,
  /** What the press does without a target; null where that is nothing. */
  today: (() => void) | null,
) => void;

/** The table as the map shows it (targetStore `drawn`); the attacker is on it whatever the map shows. */
export const drawnTable = (table: RollTable): RollTable => {
  const { drawn } = useTargets.getState();
  return drawn ? { ...table, map: { ...table.map, tokens: table.map.tokens.filter((t) => t.id === table.attacker.id || drawn.has(t.id)) } } : table;
};

/** Asks in the bar for the d20s of a press's attacks, or for the one damage roll of its darts; Overchannel deals the most, so nothing is thrown for it. */
const throwD20s: NonNullable<PressSend['thrown']> = async (requests) => {
  const [first] = requests;
  if (first?.kind === 'darts') {
    if (first.casting?.overchannel || !dartThrows(first.damage).some((p) => p.dice)) return [...requests];
    const typed = await askThrow([], first.damage);
    return typed && [{ ...first, typed }];
  }
  const attacks = requests.flatMap((r) => (r.kind === 'attack' ? [r] : []));
  const faces = attacks.length ? await askThrow(attacks) : [];
  return faces && withFaces(requests, faces);
};

/** Where the sheet's character stands at the table, for a press that chooses targets; `available` false where a row does as before. `attacks`: the press is an attack, whose dice may be typed. */
export function useAimPlace(props: { character: { id: string }; rollRules?: SheetProps['rollRules']; rollTerms?: SheetProps['rollTerms']; realDice?: boolean }, core: SheetCore | null, attacks = false) {
  const { data, mods, heavy } = core ?? {};
  const table = useRollTable(props.character.id);
  const campaign = useOptionalCampaign();
  const socket = useOptionalWebSocket()?.socket;
  const surroundings = useRollSurroundings(table?.attacker.id);
  const role = campaign?.userRole ?? undefined;
  const mapId = campaign?.viewedMap?.id;
  const automation = campaign?.campaign?.automation;
  const { rollTerms } = props;
  const { rules, secret } = props.rollRules ?? {};
  // With real dice only an attack is sent: its dice are typed, what else the server would roll stays on the table.
  const realDice = !!props.realDice;
  const available = (!realDice || attacks) && !!core && !!table && !!mapId && !!socket && (role === 'GM' || role === 'PLAYER') && usesCombatEvents(automation, true);

  return useMemo(() => {
    if (!available || !data || !mods || !table || !mapId || !socket) return null;
    // Water and the attacker's own conditions count here as in the roll menu (SheetRollPopup.tsx).
    // Only from the creatures drawn for this viewer: one nobody sees must not show in the mode.
    const situationOf = (targetId: string, reach: AttackReach | null, picked?: RollMode, weaponName?: string, passed?: boolean) => judgeTarget(drawnTable(table), targetId, {
      reach, automation, picked, passed,
      own: { sheet: data, mods: mods.rolled, conditions: mods.conditions, exhaustion: data.exhaustionLevel, rules, heavyLoad: heavy, spellAttack: weaponName === undefined },
      around: surroundings ? {
        ...surroundings, effects: table.effects, attackerSheet: data, attackerConditions: data.conditions,
        weapon: weaponName === undefined ? null : attackerWeapon(data, weaponName, effectsOn(table.attacker, table.effects)),
      } : undefined,
    })?.situation;
    return {
      ctx: { mapId, actorTokenId: table.attacker.id, secret: !!secret, gm: role === 'GM' },
      situationOf,
      /** Real dice: what sendPress asks before an attack goes. */
      ...(realDice && { thrown: throwD20s }),
      standsAt: (spell: string) => spellStandsAt(drawnTable(table), surroundings?.areas ?? [], spell),
      /** The creatures an area placed for this spell catches, of those drawn. */
      caught: (area: AreaSpec, spell: string) => caughtIn(drawnTable(table), area, spell, surroundings?.rules),
      /** Past the far end of `reach`, as the map says it. */
      outOf: (targetId: string, reach: AttackReach) => reachOfAll(drawnTable(table), reach).get(targetId) === 'out',
      decide: (press: Pressed | NoPress) => decidePress({ gameSystem: 'FIFTH_EDITION', role, automation, onMap: true }, press),
      ask: (request: CombatRequest & CombatTurnFields) => socket.requestCombat(rollTerms ? requestWithTerms(request, rollTerms) : request, true),
    };
  }, [available, realDice, table, mapId, socket, role, automation, data, mods, heavy, surroundings, secret, rules, rollTerms]);
}

export function useWeaponAim(props: SheetProps, core: SheetCore, recordRiders: ((uses: readonly RiderSpend[]) => Promise<boolean>) | undefined): Aim | null {
  const place = useAimPlace(props, core, true);
  const { data } = core;

  const aim = useCallback<Aim>((source, reach, rowOf, today) => {
    if (!place) return today?.();
    // What the press sends is read when it is sent: the switches may change while the target is chosen.
    let sent: AimedRow | undefined;
    const from: Parameters<typeof chooseTargets>[0]['source'] = { ...source, sheet: props.character.id };
    const read = (targetId: string | null) => {
      sent = rowOf(targetId);
      from.ask = sent.ask;
      return sent;
    };
    // A lasting spell's own attack (Spiritual Weapon) is made from where the spell's thing is: reach is measured from there,
    // and not at all where the map has none. Cover is that thing's too, so it is not judged from the caster.
    const running = rowOf(null).options?.spell;
    const stands = running ? place.standsAt(running) : null;
    const press = weaponPress(place.ctx, read, (targetId, picked) => {
      if (!running) return place.situationOf(targetId, reach, picked, sent?.attack.name ?? source.name);
      const { cover: _cover, ignoresCover: _ignores, ...situation } = place.situationOf(targetId, null, picked) ?? {};
      return situation;
    });
    const decision = place.decide(press);
    if (decision.way === 'plain') {
      if (decision.hint) useTargets.setState({ refusal: { text: WITHOUT_TARGET, anyway: false } });
      return today?.();
    }
    const send = sendPress({
      pressed: decision.pressed,
      turn: rowOf(null).turn,
      ask: place.ask, thrown: place.thrown,
      after: (built, [eventId], ki) => {
        const row = sent;
        row?.accepted?.(ki);
        if (row) whenHit(eventId, () => {
          if (row.once.length && recordRiders) void recordRiders(row.once);
          row.hit(built);
        });
      },
    });
    // The server refuses a player's flask past its throw (services/thrownFlasks.ts): said here, with nothing sent.
    const thrown = !place.ctx.gm && !!carriedFlask(data, source.name);
    chooseTargets({
      ...place.ctx, source: from, mode: 'normal',
      need: decision.pressed.need!, reachFt: stands && !stands.length ? null : reachFtOf(reach), self: decision.pressed.self, without: today,
      ...(stands?.length && { reachFrom: stands }),
      send: (targets, area, how) => {
        const refused = rowOf(null).refuse ?? (thrown && place.outOf(targets[0], reach) ? 'Out of reach.' : undefined);
        return refused ? Promise.resolve({ ok: false, error: refused, unsent: true }) : send(targets, area, how);
      },
    });
  }, [place, data, recordRiders, props.character.id]);

  return place ? aim : null;
}
