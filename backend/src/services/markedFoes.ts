// Added for Mistwarden on 2026-12-27.
/**
 * What a mark one creature has on another does beside advantage and disadvantage, which are read where the attack's mode is
 * (rules/targetContext.ts markReasons): half damage to others (rules/effects/model.ts `halfToOthers`), and more from an
 * ally's next hit (`nextHitTaken`).
 */
import { prisma } from '../config/database';
import { nextHitPlan, type PlannedFollowUp } from '../utils/hitFollowUps';
import { DAMAGE_TYPES, readEffects } from '../utils/rules/effects/model';
import { heldEffectsOn, type HeldEffect } from '../utils/sheetConditions';
import type { Token } from '../websocket/shared';
import { clearEffectConditions, type EndedRow } from './effectConditions';
import { endRows } from './effects';
import { everyPlayerSees } from './forcedMove';
import { sidesOf } from './sides';

/**
 * The resistance `target` has to the damage of a hit by `attacker`, as effects held by it for this one hit: one for each mark on the
 * attacker that another creature than the target put there. Named after the mark, and secret unless every player is sent the
 * attacker and who marked it. `tokens`: those of the attack's map.
 */
export async function wardedByMark(campaignId: string, tokens: readonly Token[], attackerId: string, target: Token): Promise<HeldEffect[]> {
  const attacker = tokens.find((t) => t.id === attackerId);
  if (!attacker) return [];
  const held = await heldEffectsOn(prisma, campaignId, attacker.characterId ? { characterId: attacker.characterId } : { tokenId: attacker.id });
  const wards: HeldEffect[] = [];
  for (const { effect, ...row } of held) {
    if (!effect.modifiers.some((m) => m.kind === 'halfToOthers')) continue;
    // Who marked it is not known (put on by hand): nobody is told apart from it, so nothing is halved.
    if (!row.sourceTokenId && !row.sourceCharacterId) continue;
    if (row.sourceTokenId === target.id || (!!target.characterId && row.sourceCharacterId === target.characterId)) continue;
    const marker = tokens.find((t) => t.id === row.sourceTokenId) ?? tokens.find((t) => !!t.characterId && t.characterId === row.sourceCharacterId);
    const hidden = row.hidden || !marker || !(await everyPlayerSees(campaignId, attacker.id)) || !(await everyPlayerSees(campaignId, marker.id));
    wards.push({ ...row, hidden, effect: { name: effect.name, source: effect.source, modifiers: [{ kind: 'resist', damage: [...DAMAGE_TYPES], level: 'resistance' }] } });
  }
  return wards;
}

/**
 * What the effects on `target` add to this hit of `actor` (`nextHitTaken`), each taken off the target with it (`take`), so that of two
 * hits at once one has it. Only for an ally of who put it there: one on its side, both on the map and neither neutral.
 * shortcut: spent on the hit, before the event is stored and applied, as who takes it decides whose dice are rolled; an error in
 * between, or a DM who does not apply the hit, leaves it spent. Claim and store in one transaction once both can hold the rolls.
 */
export async function claimNextHits(campaignId: string, tokens: readonly Token[], actor: Token, target: Token, take: boolean): Promise<PlannedFollowUp[]> {
  const rows = (await prisma.activeEffect.findMany({
    where: { campaignId, pending: false, ...(target.characterId ? { targetCharacterId: target.characterId } : { targetTokenId: target.id }) },
    select: { id: true, effect: true, hidden: true, sourceTokenId: true, sourceCharacterId: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })).flatMap((row) => (readEffects([row.effect]) ?? []).flatMap((effect) => nextHitPlan(effect) ?? []).map((plan) => ({ row, plan })));
  if (rows.length === 0) return [];
  const sides = await sidesOf(campaignId, tokens);
  const claimed: PlannedFollowUp[] = [];
  const ended: EndedRow[] = [];
  for (const { row, plan } of rows) {
    const source = tokens.find((t) => t.id === row.sourceTokenId) ?? tokens.find((t) => !!t.characterId && t.characterId === row.sourceCharacterId);
    const side = source && sides.get(source.id);
    if (!source || source.id === actor.id || (!!source.characterId && source.characterId === actor.characterId)) continue;
    if (!side || side === 'neutral' || side !== sides.get(actor.id)) continue;
    if (!take || (await endRows(prisma, { campaignId, id: row.id }, ended)) === 1) claimed.push({ ...plan, ...(row.hidden && { hidden: true }) });
  }
  if (ended.length > 0) await clearEffectConditions(ended);
  return claimed;
}
