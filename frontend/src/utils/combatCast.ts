// Added for Mistwarden on 2026-12-19.
/**
 * A cast at targets through the server's combat events (services/socket.ts requestCombat), spent once.
 *
 * The server never spends a slot, sorcery points or Overchannel for a `casting` request: the sheet's cast path does
 * (useSheetActions cast). So the request goes first and the sheet spends only on an ok answer: a cast the server
 * refuses (the caster in a form, surprised, a target not there, a refused option) costs nothing. The server rolls the
 * damage with the request, so the sheet's cast is sent without `damage` (else it would roll and log it twice), and as
 * `onServer`, so the sheet puts no effect in force beside the event's. A `heal` request rolls the healing too: the
 * sheet's is marked `onServer` and not rolled, but what the caster regains by it (Blessed Healer) stays the sheet's.
 * A `cast` request is only told (Blur): the sheet's cast goes on whole, its damage and its effect on the caster.
 * A spell of several attacks (rays) sends the later ones with the first one's group: spent once for the group.
 *
 * Not atomic: a sheet that refuses the spend after the server took the request (its last slot spent meanwhile in
 * another tab) leaves the event standing with nothing spent; the sheet says why, the GM decides.
 *
 * Nothing calls it yet: no screen picks targets on the live table (the round-13 screens are mocks).
 */

import type { CombatRequestAck } from '@/services/socket';
import type { CastRequest } from '@/components/character-sheets/fifth-edition/sheetLive';
import type { CombatRequest } from '@/utils/rules/effects/combatEvent';
import { attackDamageMode } from '@/utils/rules/attackAutomation';

export type CastWithTargetsResult = { ok: true; eventIds: string[] } | { ok: false; error: string };

/**
 * Send `requests` (the first decides), then spend through `cast` on an ok answer. A later request refused does not
 * undo the first: its refusal is said as any is (requestCombat), the events sent so far stand.
 */
export async function castWithTargets(
  send: (request: CombatRequest) => Promise<CombatRequestAck>,
  cast: (request: CastRequest) => void | Promise<unknown>,
  spell: CastRequest,
  requests: readonly CombatRequest[],
): Promise<CastWithTargetsResult> {
  const [first, ...rest] = requests;
  if (!first) return { ok: false, error: 'Pick a target first' };
  const answer = await send(first);
  if (!answer.ok) return answer;
  await cast(first.kind === 'cast' ? spell : { ...spell, damage: undefined, ...(first.kind === 'heal' && spell.heal && { heal: { ...spell.heal, onServer: true } }), onServer: true });
  const eventIds = [answer.eventId];
  for (const request of rest) {
    const more = await send(request.kind === 'attack' && answer.groupId ? { ...request, groupId: answer.groupId } : request);
    if (more.ok) eventIds.push(more.eventId);
  }
  return { ok: true, eventIds };
}

/**
 * Whether an attack or a targeted cast goes to the server as a combat event, by the campaign's Attack and damage rule
 * (Campaign.automation.attackDamage, utils/rules/attackAutomation.ts): `auto` and `suggest` with a target picked on the
 * map; `manual`, or no target, keeps the sheet's own roll path (rules §6: the manual path remains).
 */
export const usesCombatEvents = (automation: unknown, hasTarget: boolean): boolean => hasTarget && attackDamageMode(automation) !== 'manual';
