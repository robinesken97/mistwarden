// Added for Mistwarden on 2026-12-25.
/**
 * What an attack did, or what was spent as part of the action, written into the attacker's turn (websocket/initiativeState.ts TurnEvent), so it can open a bonus
 * action attack, shove or grapple (utils/rules/effects/bonusAttacks.ts). services/combatCosts.ts records the attack before
 * it rolls, and only for a creature with a feature that fits its weapon; here its outcome follows once it is settled, and
 * once its damage is on. Nothing is written once the turn has passed or the attack was taken back.
 *
 * Its player is told only of what their own copy of the combat event tells them (services/combatEventView.ts). Of
 * a creature they are not sent that is the hit and the critical hit of their own roll, never the kill: what a kill opened is
 * the DM's alone, and neither they nor a request of theirs learn of it.
 */

import type { Server } from 'socket.io';
import type { CombatEvent, CombatEventSent } from '../utils/rules/effects/combatEvent';
import type { BonusEvent } from '../utils/rules/effects/bonusAttacks';
import { getState, type TurnEvent } from '../websocket/initiativeState';
import type { Token } from '../websocket/shared';
import { ChangedOnly } from '../websocket/changedOnly';
import { bestEffort } from '../websocket/utils';
import { resendInitiativeState } from './initiative';
import { actionEvent } from './combatCosts';
import { campaignSettings, changeEconomy, emitToTokenPeople, mapTokens, tokenSheet } from './turnEconomy';
import { tableRulesOf } from '../utils/rules/tableRules';
import { tokenPlayers } from '../utils/standIns';

/** The attack of this turn an event is, with what it can open. */
const recordOf = (campaignId: string, event: CombatEvent): TurnEvent | undefined => {
  const { active, currentTokenId, combatants } = getState(campaignId);
  if (!active || !event.actor || currentTokenId !== event.actor.tokenId) return undefined;
  return combatants.find((c) => c.tokenId === currentTokenId)?.economy?.events?.find((e) => e.id === event.id);
};

/** What one copy of the event tells: a hit and a critical hit of a masked target too, as its copy does; that it dropped only of one it names. */
function happened(copy: CombatEvent | CombatEventSent | null | undefined): BonusEvent[] {
  const target = copy?.targets[0];
  if (target?.outcome !== 'hit') return [];
  const zero = !('masked' in target.creature) && target.consequences?.some((c) => (c.kind === 'down' || c.kind === 'killed') && c.status === 'applied') === true;
  return ['hit', ...(target.critical || zero ? ['meleeCritOrZero' as const] : [])];
}

/** The events whose carried-over damage was told; the newest are kept. */
const cleaved = new Set<string>();

/**
 * The optional cleave rule: a melee weapon blow that drops a creature with more damage than its hit point maximum. The DM
 * alone is told what may carry over, and applies it: whether the creature was unhurt before is theirs to see.
 */
async function tellCleave(io: Server, campaignId: string, event: CombatEvent): Promise<void> {
  const target = event.targets[0];
  if (event.attackKind !== 'melee' || event.spell || !event.actor || cleaved.has(event.id) || target?.outcome !== 'hit' || !target.damage?.applied
    || !target.consequences?.some((c) => (c.kind === 'down' || c.kind === 'killed') && c.status === 'applied')) return;
  // Noted before the first wait: the same blow sent again meanwhile is not told twice.
  cleaved.add(event.id);
  if (cleaved.size > 200) cleaved.delete(cleaved.values().next().value!);
  if (!tableRulesOf((await campaignSettings(campaignId)).rules).cleave) return;
  const token = (await mapTokens(campaignId, event.actor.mapId))?.tokens.find((t) => t.id === target.creature.tokenId);
  const maximum = token && (token.characterId ? sheetMaximum(await tokenSheet(campaignId, token)) : token.hp?.max);
  if (!token || !maximum || target.damage.amount === undefined) return;
  const over = Math.abs(target.damage.amount) - maximum;
  if (over <= 0) return;
  await emitToTokenPeople(io, campaignId, [], 'effect.hook', {
    effect: 'Cleave', text: `If ${token.name} was unhurt before this blow, ${over} damage may carry over to another creature within reach that the same attack roll hits.`, tokenId: token.id,
  });
}

const sheetMaximum = (sheet: unknown): number | undefined => (sheet as { hp?: { maximum?: number } } | null)?.hp?.maximum;

export async function noteOutcome(io: Server, campaignId: string, event: CombatEvent, copies: ReadonlyMap<string, CombatEventSent | null>): Promise<void> {
  if (event.stage === 'applied' || event.stage === 'resolved') await bestEffort('combat.cleave', () => tellCleave(io, campaignId, event));
  if ((event.stage !== 'resolved' && event.stage !== 'applied') || !recordOf(campaignId, event)) return;
  await bestEffort('combat.turnEvents', async () => {
    const actor = event.actor!;
    const players = tokenPlayers((await mapTokens(campaignId, actor.mapId))?.tokens.find((t) => t.id === actor.tokenId));
    const did = happened(event);
    const told = did.filter((on) => players.every((userId) => happened(copies.get(userId)).includes(on)));
    const hidden = did.filter((on) => !told.includes(on));
    const before = recordOf(campaignId, event);
    if (!before || (did.every((on) => before.on.includes(on)) && hidden.length === (before.hidden?.length ?? 0))) return;
    const noted: TurnEvent = { id: before.id, hooks: before.hooks, on: [...before.on.filter((on) => on !== 'hit' && on !== 'meleeCritOrZero'), ...did], ...(hidden.length > 0 && { hidden }) };
    // Of what is hidden the players read nothing, not even that the order was sent again.
    const changed = new ChangedOnly();
    await changed.prime(() => resendInitiativeState(io, campaignId, changed));
    if (changeEconomy(campaignId, actor.tokenId, (e) => ({ ...e, events: e.events?.map((o) => (o.id === event.id ? noted : o)) })).ok) await resendInitiativeState(io, campaignId, changed);
  });
}

/** Points of a feature of these names, spent on its turn as part of its action: what that opens, once a turn. */
export async function noteSpent(io: Server, campaignId: string, token: Token, payers: readonly string[]): Promise<void> {
  if (!getState(campaignId).active || getState(campaignId).currentTokenId !== token.id) return;
  await bestEffort('combat.turnEvents', async () => {
    const spent = await actionEvent(campaignId, token, await tokenSheet(campaignId, token), 'spend', payers);
    if (!spent || getState(campaignId).currentTokenId !== token.id) return;
    if (changeEconomy(campaignId, token.id, (e) => ({ ...e, events: [...(e.events ?? []).filter((o) => o.id !== spent.id), spent] })).ok) await resendInitiativeState(io, campaignId);
  });
}
