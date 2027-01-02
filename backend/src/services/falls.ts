// Added for Mistwarden on 2026-12-25.
/**
 * A flying creature that can no longer stay up (SRD 5.1, Flying Movement): "If a flying creature is knocked prone, has
 * its speed reduced to 0, or is otherwise deprived of the ability to move, the creature falls, unless it has the ability
 * to hover or it is being held aloft by magic, such as by the fly spell."
 *
 * It is noticed here, once; what the fall does is services/landing.ts.
 *
 * Looked at with the movement budgets (services/movement.ts budgetsOf), which every change of a condition, an effect, a
 * sheet or a form works out again: so in a running fight, with the campaign's movement rule on.
 * shortcut: which creatures flew is held in memory: after a restart a flight that ended meanwhile is not noticed, a flyer
 * prone or stopped is.
 */

import { getSocketInstance, bestEffort, campaignSockets, stillInCampaign } from '../websocket/utils';
import type { AuthenticatedFields } from '../websocket/auth';
import type { Token } from '../websocket/shared';
import { inBackground } from '../utils/backgroundWork';
import type { CreatureSpeeds, Flight } from './creatureSpeeds';
// A cycle (landing.ts tells the GMs through this file), used at call time only.
import { beginFalls, type FallFrom } from './landing';

/** A line to the campaign's GMs alone, as a turn hook's notice reaches them. Best-effort. */
export const tellGms = (campaignId: string, effect: string, text: string, tokenId?: string, /** What a screen needs besides the words. */ more?: object): Promise<void> =>
  toGms(campaignId, 'effect.hook', (s) => s.emit('effect.hook', { effect, text, ...(tokenId && { tokenId }), ...more }));

/** `send` for each of the DMs' sockets and no other; `what` names it where it fails. */
export async function toGms(campaignId: string, what: string, send: (socket: Awaited<ReturnType<typeof campaignSockets>>[number]) => void): Promise<void> {
  await bestEffort(what, async () => {
    for (const s of stillInCampaign(await campaignSockets(getSocketInstance(), campaignId), campaignId)) {
      if ((s as unknown as AuthenticatedFields).role === 'GM') send(s);
    }
  });
}

/** The conditions that leave a creature unable to keep flying, grappled and restrained aside: those make the speed 0. */
const CANNOT_MOVE = ['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious'];

/** Why a creature in the air falls, or null where it stays up. `flew`: it had a flying speed when last looked at. */
export function fallReason(conditions: readonly string[] | null | undefined, speeds: CreatureSpeeds, flight: Flight, flew: boolean): string | null {
  if (flight.flyFt === null) return flew ? 'it no longer flies' : null;
  if (flight.hovers || flight.byMagic) return null;
  const has = new Set((conditions ?? []).map((c) => String(c).trim().toLowerCase()));
  if (has.has('prone')) return 'it is prone';
  const held = CANNOT_MOVE.find((c) => has.has(c));
  if (held) return `it is ${held}`;
  return speeds.fly === 0 ? 'its speed is 0' : null;
}

/** Its conditions, and `unconscious` for a creature without a sheet at 0 hit points, which no condition says. */
const conditionsOf = (token: Token): string[] =>
  [...(token.conditions ?? []), ...(!token.characterId && token.hp && token.hp.max > 0 && token.hp.current <= 0 ? ['Unconscious'] : [])];

/** By campaign and token: whether it flew when last looked at, whether its fall has been told, and whether a fall of it is being taken back. */
type Known = { flew: boolean; told: boolean; rising?: true };
const seen = new Map<string, Map<string, Known>>();

/** Forget the campaign's flyers (its fight is over). */
export const forgetFlyers = (campaignId: string): void => { seen.delete(campaignId); };

/** Take a fall back: `lift` puts the creature in the air again, and the cause it fell by does not drop it a second time, however often it is looked at meanwhile. */
export async function heldAloft<T>(campaignId: string, tokenId: string, lift: () => Promise<T>): Promise<T> {
  const known = seen.get(campaignId) ?? new Map<string, Known>();
  seen.set(campaignId, known.set(tokenId, { flew: true, told: true, rising: true }));
  try {
    return await lift();
  } finally {
    delete seen.get(campaignId)?.get(tokenId)?.rising;
  }
}

/** Whether the creature was seen to fall and is not down yet. */
export const fallsNow = (campaignId: string, tokenId: string): boolean => seen.get(campaignId)?.get(tokenId)?.told === true;

/** Begin the fall of each of these creatures that falls now, all of one call together. Reads and marks in one step, so two sends at once begin it once. */
export function noticeFalls(campaignId: string, tokens: readonly Token[], movers: ReadonlyMap<string, { speeds: CreatureSpeeds; flight: Flight }>): void {
  const known = seen.get(campaignId) ?? new Map<string, Known>();
  seen.set(campaignId, known);
  const falling: FallFrom[] = [];
  for (const token of tokens) {
    const mover = movers.get(token.id);
    const before = known.get(token.id);
    if (!mover || before?.rising) continue;
    const height = token.elevation ?? 0;
    // A rider is held by its mount.
    const reason = height > 0 && !token.mountedOn ? fallReason(conditionsOf(token), mover.speeds, mover.flight, before?.flew === true) : null;
    // One that lost its flight in the air still counts as a flyer until it is down: told once, not forgotten and told again.
    known.set(token.id, { flew: mover.flight.flyFt !== null || (height > 0 && before?.flew === true), told: reason !== null });
    if (reason && !before?.told) falling.push({ tokenId: token.id, feet: height, reason });
  }
  if (falling.length > 0) inBackground('falls', async () => { await beginFalls(getSocketInstance(), campaignId, falling); });
}
