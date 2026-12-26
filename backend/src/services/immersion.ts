// Added for Mistwarden on 2026-12-25.
/**
 * Fire damage under water (SRD 5.1, Underwater Combat: "Creatures and objects that are fully immersed in water have
 * resistance to fire damage"), as an effect that is worked out for one hit and stored nowhere.
 *
 * Who is under water is read as an attack reads it (rules/targetContext.ts underWater): a combatant that moves by swimming,
 * or a creature on the ground in an area of water that no spell made. Only an area the whole table is sent counts, since
 * the resistance is named beside the damage. The campaign's `waterFire` rule switches it off.
 */

import type { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { readTokens } from '../utils/prisma-json';
import type { DamageType, Effect } from '../utils/rules/effects/model';
import { tableRulesOf } from '../utils/rules/tableRules';
import { underWater } from '../utils/rules/targetContext';
import { immersionResistances } from '../utils/rules/worldRules';
import { economyOf, getState } from '../websocket/initiativeState';
import { noticeRule } from './ruleNotice';
// A cycle (areaZones.ts reaches the callers of this file), used at call time only.
import { frameOf } from './areaZones';

export const UNDER_WATER = 'Under water';

const effectOf = (damage: DamageType[]): Effect => ({ name: UNDER_WATER, source: { kind: 'condition', name: UNDER_WATER }, modifiers: [{ kind: 'resist', level: 'resistance', damage }] });

/** What water gives this creature against a hit of these types: the resistance as one effect, or none. A character is looked for on the map the table is on. */
export async function immersedAgainst(db: Prisma.TransactionClient, campaignId: string, target: { tokenId: string } | { characterId: string }, types: ReadonlyArray<string | null | undefined>): Promise<Effect[]> {
  const damage = immersionResistances(true);
  if (!types.some((type) => damage.includes(type as DamageType))) return [];
  const campaign = await db.campaign.findUnique({ where: { id: campaignId }, select: { rules: true, currentMapId: true, gameSystem: true } });
  if (!campaign || !tableRulesOf(campaign.rules).waterFire) return [];
  const maps = await db.map.findMany({
    where: { campaignId, ...('characterId' in target && { id: campaign.currentMapId ?? '' }) },
    select: {
      tokens: true, width: true, height: true, gridSize: true, gridType: true, gridOffsetX: true, gridOffsetY: true, feetPerSquare: true,
      areas: { where: { kind: 'area', audience: 'ALL', element: 'water' } },
    },
  });
  const state = getState(campaignId);
  for (const map of maps) {
    const token = readTokens(map.tokens).find((t) => ('tokenId' in target ? t.id === target.tokenId : t.characterId === target.characterId));
    if (!token) continue;
    const entry = state.active ? state.combatants.find((c) => c.tokenId === token.id) : undefined;
    if (!underWater(token, frameOf(map, campaign.gameSystem, campaign.rules), { areas: map.areas, moving: entry && economyOf(entry).moving })) return [];
    noticeRule(campaignId, campaign.rules, 'waterFire');
    return [effectOf(damage)];
  }
  return [];
}

/** immersedAgainst outside a transaction. */
export const immersedNow = (campaignId: string, target: { tokenId: string } | { characterId: string }, types: ReadonlyArray<string | null | undefined>): Promise<Effect[]> => immersedAgainst(prisma, campaignId, target, types);
