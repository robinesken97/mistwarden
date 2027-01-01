// Added for Mistwarden on 2026-12-25.
/**
 * A flying creature that can no longer stay up (SRD 5.1, Flying Movement): "If a flying creature is knocked prone, has
 * its speed reduced to 0, or is otherwise deprived of the ability to move, the creature falls, unless it has the ability
 * to hover or it is being held aloft by magic, such as by the fly spell."
 *
 * The GMs alone are told (`effect.hook`), once, with the height. Nothing is applied: the token keeps its elevation, and
 * the fall's damage is the DM's hit point form's (utils/movementCost.ts fallingDamage).
 *
 * Looked at with the movement budgets (services/movement.ts budgetsOf), which every change of a condition, an effect, a
 * sheet or a form works out again: so in a running fight, with the campaign's movement rule on.
 * shortcut: which creatures flew is held in memory: after a restart a flight that ended meanwhile is not noticed, a flyer
 * prone or stopped is.
 */

import { getSocketInstance, bestEffort, campaignSockets, stillInCampaign } from '../websocket/utils';
import type { AuthenticatedFields } from '../websocket/auth';
import type { Token } from '../websocket/shared';
import { prisma } from '../config/database';
import { anchoredFallFt } from '../utils/rules/gearRules';
import { CLIMBERS_KIT_EFFECT } from '../utils/rules/itemUse';
import { tokenDisplayName } from '../utils/tokenDisplayName';
import type { CreatureSpeeds, Flight } from './creatureSpeeds';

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

/** The conditions whose text says the creature can't move (SRD 5.1, Conditions), grappled and restrained aside: those make the speed 0. */
const CANNOT_MOVE = ['paralyzed', 'petrified', 'stunned', 'unconscious'];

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

/** By campaign and token: whether it flew when last looked at, and whether its fall has been told. */
const seen = new Map<string, Map<string, { flew: boolean; told: boolean }>>();

/** Forget the campaign's flyers (its fight is over). */
export const forgetFlyers = (campaignId: string): void => { seen.delete(campaignId); };

/** The GMs' line of a fall: one anchored by a climber's kit (utils/rules/itemUse.ts CLIMBERS_KIT_EFFECT) falls no further than its anchor lets. */
async function tellFall(campaignId: string, token: Token, height: number, reason: string): Promise<void> {
  await bestEffort('Falling', async () => {
    const holders = [{ targetTokenId: token.id }, ...(token.characterId ? [{ targetCharacterId: token.characterId }] : [])];
    const rows = await prisma.activeEffect.findMany({ where: { campaignId, OR: holders }, select: { effect: true } });
    const anchored = rows.some((r) => (r.effect as { name?: unknown } | null)?.name === CLIMBERS_KIT_EFFECT.name);
    const fall = anchoredFallFt(height, anchored);
    const kept = fall < height ? ` (anchored by a climber's kit, ${height} ft up)` : '';
    await tellGms(campaignId, 'Falling', `${tokenDisplayName(token)} falls ${fall} ft${kept}: ${reason}.`, token.id);
  });
}

/** Tell the GMs of each of these creatures that falls now. Reads and marks in one step, so two sends at once tell it once. */
export function noticeFalls(campaignId: string, tokens: readonly Token[], movers: ReadonlyMap<string, { speeds: CreatureSpeeds; flight: Flight }>): void {
  const known = seen.get(campaignId) ?? new Map<string, { flew: boolean; told: boolean }>();
  seen.set(campaignId, known);
  for (const token of tokens) {
    const mover = movers.get(token.id);
    if (!mover) continue;
    const before = known.get(token.id);
    const height = token.elevation ?? 0;
    // A rider is held by its mount.
    const reason = height > 0 && !token.mountedOn ? fallReason(token.conditions, mover.speeds, mover.flight, before?.flew === true) : null;
    // One that lost its flight in the air still counts as a flyer until it is down: told once, not forgotten and told again.
    known.set(token.id, { flew: mover.flight.flyFt !== null || (height > 0 && before?.flew === true), told: reason !== null });
    if (reason && !before?.told) void tellFall(campaignId, token, height, reason);
  }
}
