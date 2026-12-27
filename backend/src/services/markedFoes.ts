// Added for Mistwarden on 2026-12-27.
/**
 * What a mark one creature has on another does beside advantage and disadvantage, which are read where the attack's mode is
 * (rules/targetContext.ts markReasons): half damage to others (rules/effects/model.ts `halfToOthers`).
 */
import { prisma } from '../config/database';
import { DAMAGE_TYPES } from '../utils/rules/effects/model';
import { heldEffectsOn, type HeldEffect } from '../utils/sheetConditions';
import type { Token } from '../websocket/shared';
import { everyPlayerSees } from './forcedMove';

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
