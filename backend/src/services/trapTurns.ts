// Added for Mistwarden on 2027-01-01.
/**
 * A trap with a place of its own in the initiative order (MapArea.turnOrder: its count, and its actions there). SRD 5.1 has no
 * such trap; the count and the actions are the DM's.
 *
 * As the turn passes its count, after every combatant of that count as a lair's (services/lairTurn.ts), the trap acts on the
 * creatures in it: for each action a card for each of them, or for its burst or its attacks at random as it always picks them
 * (services/areaTriggers.ts). The DM resolves the ones it is aimed at and skips the rest. With nobody in it nothing
 * happens, and a hidden one stays hidden. A disarmed one never acts, nor one on a map where nobody of the order stands.
 * It is no combatant: the players' order does not hold it. One hidden from them is shown as it acts on a creature every player is
 * shown, else as the DM resolves its card (areaTriggers.ts shownByActing).
 *
 * Each trap acts once a round (`CombatState.trapRounds`), whatever turns the DM goes back over.
 * shortcut: where a removal ends the round, a trap whose count was still to come loses that round's actions; the DM sets it off by hand.
 */

import type { Server } from 'socket.io';
import type { MapArea } from '@prisma/client';
import { prisma } from '../config/database';
import { areaHitFor, areaPath, tokensInArea } from '../utils/areaGeometry';
import { TrapTurnSchema, type TrapTurn } from '../validators/areas';
import type { CombatantEntry, CombatState } from '../websocket/initiativeState';
import { bestEffort } from '../websocket/utils';
import { firesFor, setOff } from './areaTriggers';
import { countRoundDue, startsBelow } from './lairTurn';
import { isRandomAttack } from './trapAttacks';

export interface TrapInOrder extends TrapTurn { areaId: string; mapId: string }

/** The traps that act in this order, the highest count first. */
export async function trapsInOrder(campaignId: string, state: CombatState): Promise<TrapInOrder[]> {
  const mapIds = [...new Set(state.combatants.map((c) => c.mapId))];
  const rows = await prisma.mapArea.findMany({
    where: { mapId: { in: mapIds }, map: { campaignId }, kind: 'trigger', disabled: false }, select: { id: true, mapId: true, turnOrder: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  return rows.flatMap((row) => {
    const turn = TrapTurnSchema.safeParse(row.turnOrder);
    return turn.success ? [{ areaId: row.id, mapId: row.mapId, ...turn.data }] : [];
  }).sort((a, b) => b.initiative - a.initiative);
}

/**
 * The traps whose count a pass of the turn to `next` crosses, marked as having acted in `state`; at a fight's start (`next`
 * null) those above its first turn. Called with nothing awaited before the state is stored.
 */
export function trapsDue(state: CombatState, traps: readonly TrapInOrder[], next: CombatantEntry | null, wraps: boolean): TrapInOrder[] {
  const due = traps.flatMap((trap) => {
    const round = next ? countRoundDue(trap.initiative, state.round, state.trapRounds?.[trap.areaId] ?? 0, next, wraps) : startsBelow(state, trap.initiative) ? 1 : null;
    return round === null ? [] : [{ trap, round }];
  });
  if (due.length > 0) state.trapRounds = { ...state.trapRounds, ...Object.fromEntries(due.map(({ trap, round }) => [trap.areaId, round])) };
  return due.map(({ trap }) => trap);
}

/** They act, one after the other. */
export async function actTraps(io: Server, campaignId: string, traps: readonly TrapInOrder[]): Promise<void> {
  for (const { areaId, mapId, actions } of traps) {
    await bestEffort('trap.turn', async () => { await setOff(io, campaignId, mapId, (triggers, tokens, frame) => {
      const area = triggers.find((a) => a.id === areaId);
      if (!area) return [];
      const inside = tokensInArea(tokens.filter((t) => firesFor(area, t)), areaPath(area, frame).outline, frame, areaHitFor(area, frame));
      if (inside.length === 0) return [];
      // A burst and attacks at random pick their creatures themselves.
      const setters = area.burstFt || isRandomAttack(area as MapArea) ? [inside[0]] : inside;
      return Array.from({ length: actions }, (_, i) => setters.map((setter) => ({ area, setter, acts: { action: i + 1, of: actions } }))).flat();
    }); });
  }
}
