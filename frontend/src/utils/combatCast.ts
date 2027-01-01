// Added for Mistwarden on 2026-12-19.
/**
 * A cast at targets through the server's combat events (services/socket.ts requestCombat), spent once.
 *
 * The server never spends a slot, sorcery points or Overchannel for a `casting` request: the sheet's cast path does
 * (useSheetActions cast). So the request goes first and the sheet spends only on an ok answer: a cast the server
 * refuses (the caster in a form, surprised, a target not there, a refused option) costs nothing. The server rolls the
 * damage with the request, so the sheet's cast is sent without `damage` (else it would roll and log it twice). The effect
 * on the caster (utils/castEffect.ts) stays the sheet's: the server puts effects on targets alone. A `heal` request rolls
 * the healing too: the sheet's is marked `onServer` and not rolled, but what the caster regains by it (Blessed Healer)
 * stays the sheet's. A `cast` request is only told (Blur): the sheet's cast goes on whole, its damage too.
 * A spell of several attacks (rays) sends the later ones with the first one's group: spent once for the group.
 *
 * A later request the server asks about (a second target out of range) is held back: sendPress asks the player and sends
 * those alone again, in the same group, with nothing spent anew.
 *
 * Not atomic: a sheet that refuses the spend after the server took the request (its last slot spent meanwhile in
 * another tab) leaves the event standing with nothing spent (`unspent`); the sheet says why, the GM decides.
 *
 * A hit that waits for its damage (`awaitsDamage`): `damageWithAdditions` sends what is added to it with the slot it takes,
 * which the server spends with the damage; the sheet records only the once-per-turn uses, on an ok answer.
 *
 * Called by components/sheet/target/request.ts sendPress.
 */

import type { CombatRequestAck } from '@/services/socket';
import type { CastRequest } from '@/components/character-sheets/fifth-edition/sheetLive';
import type { CombatDamageAddition, CombatDamageAnswer, CombatEventSent, CombatRequest } from '@/utils/rules/effects/combatEvent';
import { attackDamageMode } from '@/utils/rules/attackAutomation';
import type { DoneAck } from '@/types';
import type { RiderSpend } from '@/utils/sheetMechanics';

export type CastWithTargetsResult =
  | { ok: true; eventIds: string[]; /** What the server says against it, though it went on. */ warning?: string; /** The first refusal of a later request. */ refused?: string; /** Later requests the server asks about (`anyway`), as they are to be sent again, and its first question. */ held?: Held; /** The sheet did not take the spend. */ unspent?: true }
  | Extract<CombatRequestAck, { ok: false }>;

export interface Held { requests: CombatRequest[]; error: string; range?: true }

/** The server's refusal of a later ray of a cast that was countered meanwhile (backend services/combatEvents.ts): so are the rest. */
export const CAST_OVER = 'That cast is over';

/**
 * Send `requests` (the first decides), then spend through `cast` on an ok answer. A later request refused does not
 * undo the first: the events sent so far stand, the rest is sent all the same, unless the cast is over.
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
  // The server has taken the material with the request.
  const { material: _material, ...told } = spell;
  const named = { ...told, castEventId: answer.eventId };
  const taken = await cast(first.kind === 'cast' ? named : { ...named, damage: undefined, ...(first.kind === 'heal' && spell.heal && { heal: { ...spell.heal, onServer: true } }) });
  const eventIds = [answer.eventId];
  let refused: string | undefined;
  let held: Held | undefined;
  for (const request of rest) {
    const grouped = request.kind === 'attack' && answer.groupId ? { ...request, groupId: answer.groupId } : request;
    const more = await send(grouped);
    if (more.ok) eventIds.push(more.eventId);
    else if (more.anyway) (held ??= { requests: [], error: more.error, ...(more.range && { range: true }) }).requests.push(grouped);
    else refused ??= more.error;
    if (!more.ok && more.error === CAST_OVER) break;
  }
  return { ok: true, eventIds, ...(answer.warning && { warning: answer.warning }), ...(refused && { refused }), ...(held && { held }), ...(taken === false && { unspent: true as const }) };
}

/** What is added to a waiting hit's damage: as riderDamage works it out (a leading `+` is fine), and what it costs. */
export interface HitAddition extends CombatDamageAddition {
  /** Once per turn (Sneak Attack): it counts in the turn of the hit, not the one now. */
  once?: boolean;
}

/**
 * The uses the sheet records for `additions` to this hit, those once per turn; a slot is the server's to take (`spend` goes
 * with the answer). The same answer gives the same ids, so a second save after one that failed counts once.
 */
export const additionSpends = (event: Pick<CombatEventSent, 'id' | 'damageQuestion'>, additions: readonly HitAddition[]): RiderSpend[] =>
  additions.flatMap(({ name, once }, i) => {
    const turn = event.damageQuestion?.turnId;
    // An id holds 64 characters (the backend's fifthEdition.schema.ts riderUses).
    return once ? [{ id: `${event.id}:${i}:${name}`.slice(0, 64), name, ...(turn && { turn }) }] : [];
  });

/** The additions as the server takes them. */
export const sentAdditions = (additions: readonly HitAddition[]): CombatDamageAddition[] =>
  additions.map(({ name, expression, type, versus, spend }) => ({ name, expression: expression.trim().replace(/^\+\s*/, ''), type, ...(versus && { versus }), ...(spend !== undefined && { spend }) }));

/**
 * Answer a waiting hit with what is added to its damage, then record the once-per-turn uses through the sheet (sheetLive.ts
 * recordRiders) on an ok answer only: one refused (rolled already, the target gone, no slot left) costs nothing. `spent` is
 * false where the sheet did not take it (it says why): the damage stands, `additionSpends` again is the second try.
 */
export async function damageWithAdditions(
  send: (answer: CombatDamageAnswer) => Promise<DoneAck>,
  recordRiders: (uses: readonly RiderSpend[]) => Promise<boolean>,
  event: Pick<CombatEventSent, 'id' | 'damageQuestion'>,
  additions: readonly HitAddition[],
  /** Real dice: what the dice of each part showed (`askDamage`). */
  typed?: readonly number[],
): Promise<{ ok: true; spent: boolean } | { ok: false; error: string }> {
  const answer = await send({ eventId: event.id, additions: sentAdditions(additions), ...(typed && { typed: [...typed] }) });
  if (!answer.ok) return { ok: false, error: answer.error };
  const uses = additionSpends(event, additions);
  return { ok: true, spent: uses.length === 0 || await recordRiders(uses) };
}

/**
 * Whether an attack or a targeted cast goes to the server as a combat event, by the campaign's Attack and damage rule
 * (Campaign.automation.attackDamage, utils/rules/attackAutomation.ts): `auto` and `suggest` with a target picked on the
 * map; `manual`, or no target, keeps the sheet's own roll path (rules §6: the manual path remains).
 */
export const usesCombatEvents = (automation: unknown, hasTarget: boolean): boolean => hasTarget && attackDamageMode(automation) !== 'manual';
