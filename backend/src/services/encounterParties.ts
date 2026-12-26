// Added for Mistwarden on 2026-12-26: moved here from routes/campaignXp.ts.
/**
 * Who takes part in an encounter: the characters experience points go to, and
 * what the creature tokens are worth. Read by the experience point routes and
 * by the encounter rating (routes/campaignEncounter.ts).
 */

import { prisma } from '../config/database';
import { ownerStillIn } from '../utils/characterCampaign';
import { readTokens } from '../utils/prisma-json';
import { tokenDisplayName } from '../utils/tokenDisplayName';
import { xpOfStatBlock } from '../utils/xpAward';
import { objectOf } from '../utils/rules/worldRules';
import { sheetReadRule } from './sheetHp';

export interface Skipped { characterId: string; name?: string; reason: string }
export const NOT_HERE = 'Not a character of this campaign';

/**
 * Of `ids`, the sheets that may be awarded points, and the others with the
 * reason. A character of another campaign is named by its id alone. NPC or PC
 * as services/sheetHp.ts reads it: a PC is the sheet every member may read.
 */
export async function recipients(campaignId: string, ids: readonly string[]) {
  const rows = await prisma.character.findMany({
    where: { id: { in: [...ids] }, campaignId },
    select: { id: true, userId: true, npc: true, name: true, gameSystem: true },
  });
  const rule = await sheetReadRule(campaignId, rows, []);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const eligible: string[] = [];
  const skipped: Skipped[] = [];
  for (const characterId of ids) {
    const row = byId.get(characterId);
    if (!row) { skipped.push({ characterId, reason: NOT_HERE }); continue; }
    const skip = (reason: string) => skipped.push({ characterId, name: row.name, reason });
    if (!rule.whole({}, row)) skip('An NPC sheet');
    else if (row.gameSystem !== 'FIFTH_EDITION') skip('Not a 5E character');
    else if (!(await ownerStillIn(row.userId, campaignId))) skip('Its player is no longer in this campaign');
    else eligible.push(characterId);
  }
  return { eligible, skipped };
}

/** The named tokens of the campaign's maps, each with its points and the character it is bound to. */
export async function pricedTokens(campaignId: string, tokenIds: readonly string[]) {
  const maps = await prisma.map.findMany({ where: { campaignId }, select: { tokens: true } });
  const onMaps = new Map(maps.flatMap((m) => readTokens(m.tokens)).map((t) => [t.id, t]));
  const found = tokenIds.flatMap((id) => onMaps.get(id) ?? []);
  const libraryIds = [...new Set(found.flatMap((t) => (!t.characterId && t.creatureTemplateId ? [t.creatureTemplateId] : [])))];
  const library = new Map((await prisma.creatureTemplate.findMany({
    where: { id: { in: libraryIds }, OR: [{ campaignId: null }, { campaignId }] },
    select: { id: true, challengeRating: true },
  })).map((c) => [c.id, c.challengeRating]));
  const tokens = found.map((t) => ({
    tokenId: t.id,
    name: tokenDisplayName(t),
    characterId: t.characterId ?? null,
    // A token bound to a character is that sheet, not a stat block (services/creatureCombat.ts); an object is worth nothing.
    points: t.characterId || objectOf(t) ? null : xpOfStatBlock(t.statBlock, t.creatureTemplateId ? library.get(t.creatureTemplateId) : null),
    awarded: t.xpPaid === true,
  }));
  return { tokens, unknownTokenIds: tokenIds.filter((id) => !onMaps.has(id)) };
}

/** The points of each named token of the campaign's maps. */
export async function creaturesOf(campaignId: string, tokenIds: readonly string[]) {
  const { tokens, unknownTokenIds } = await pricedTokens(campaignId, tokenIds);
  return { creatures: tokens.map(({ tokenId, name, points, awarded }) => ({ tokenId, name, points, ...(awarded && { awarded }) })), unknownTokenIds };
}
