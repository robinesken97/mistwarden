// Added for Mistwarden on 2026-12-26.
/**
 * How hard a planned encounter is for the party (GM only), by the table an
 * administrator stored. Mounted at /api/campaigns/:campaignId/encounter.
 *
 * It rates and nothing else: no point is awarded, nothing is written, and
 * nothing is sent to anyone but the GM who asked, so a hidden creature stays
 * hidden. A milestone campaign is rated like any other 5E campaign.
 */

import { Router, Response } from 'express';
import { prisma } from '../config/database';
import { campaignGM } from '../middleware/compose';
import { gmActionLimiter } from '../middleware/gmActionLimiter';
import type { AuthenticatedRequest } from '../middleware/rbac';
import { pricedTokens, recipients, type Skipped } from '../services/encounterParties';
import { readEncounterTable } from '../services/encounterTable';
import { campaignLibrary, type LibraryReader } from '../services/librarySources';
import { libraryReader } from '../services/libraryText';
import { rateEncounter } from '../utils/encounterRating';
import logger from '../utils/logger';
import { sheetTotalLevel } from '../utils/rules/effects/formula';
import { xpOfStatBlock } from '../utils/xpAward';
import { ENCOUNTER_LEVELS, EncounterRateSchema } from '../validators/encounter';
import { issueMessages } from '../validators/issueMessages';

const router = Router({ mergeParams: true });
const refusal = (message: string, more: object = {}) => ({ error: 'Validation Error', message, ...more });

/** The library creatures of `ids` the campaign lists, each with its points. */
async function libraryCreatures(campaignId: string, reader: LibraryReader, ids: readonly string[]) {
  if (ids.length === 0) return new Map<string, { name: string; points: number | null }>();
  const { hidden } = await campaignLibrary(campaignId, reader);
  const rows = await prisma.creatureTemplate.findMany({
    where: { AND: [{ id: { in: [...ids] } }, { OR: [{ campaignId: null }, { campaignId }] }, hidden] },
    select: { id: true, name: true, statBlock: true, challengeRating: true },
  });
  return new Map(rows.map((r) => [r.id, { name: r.name, points: xpOfStatBlock(r.statBlock, r.challengeRating) }]));
}

/** The party with each character's level: those named, else every character experience points could go to. */
async function partyOf(campaignId: string, named: readonly string[] | undefined) {
  const ids = named ? [...new Set(named)] : (await prisma.character.findMany({ where: { campaignId }, select: { id: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }] })).map((c) => c.id);
  const sorted = await recipients(campaignId, ids);
  // Unasked, a sheet that is no player's is no news.
  const skipped: Skipped[] = named ? sorted.skipped : [];
  const rows = await prisma.character.findMany({ where: { id: { in: sorted.eligible }, campaignId }, select: { id: true, name: true, data: true } });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const party = sorted.eligible.flatMap((characterId) => {
    const row = byId.get(characterId);
    if (!row) return [];
    const level = sheetTotalLevel(row.data);
    if (level >= 1 && level <= ENCOUNTER_LEVELS) return [{ characterId, name: row.name, level }];
    skipped.push({ characterId, name: row.name, reason: level > ENCOUNTER_LEVELS ? `Its level is above ${ENCOUNTER_LEVELS}` : 'Its sheet holds no level' });
    return [];
  });
  return { party, skipped };
}

router.post('/rate', campaignGM, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId } = req.params;
    const parsed = EncounterRateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json(refusal(issueMessages(parsed.error)));
    const campaign = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { gameSystem: true } });
    if (campaign.gameSystem !== 'FIFTH_EDITION') return res.status(400).json(refusal('An encounter is rated in a 5E campaign only.'));
    const stored = await readEncounterTable();
    // Nothing to rate by is no refusal: a browser logs every 4xx in its console.
    if (!stored) return res.status(204).end();

    const { tokens: askedTokens, creatures: askedCreatures, characterIds } = parsed.data;
    const [{ party, skipped }, { tokens, unknownTokenIds }, library] = await Promise.all([
      partyOf(campaignId, characterIds),
      pricedTokens(campaignId, askedTokens.map((t) => t.tokenId)),
      libraryCreatures(campaignId, libraryReader(req), [...new Set(askedCreatures.map((c) => c.creatureId))]),
    ]);
    if (party.length === 0) return res.status(400).json(refusal('No character of the party has a level to rate by.', { skipped }));

    const leftOut = new Set(askedTokens.filter((t) => t.leftOut).map((t) => t.tokenId));
    // A player character's token is no opponent, rated or not, though a whole map may have been named; an NPC's sheet may be one.
    const characters = new Set((await recipients(campaignId, [...new Set(tokens.flatMap((t) => t.characterId ?? []))])).eligible);
    const isParty = (t: { characterId: string | null }) => t.characterId !== null && characters.has(t.characterId);
    const creatures = [
      ...tokens.filter((t) => !isParty(t)).map(({ tokenId, name, points }) => ({ tokenId, name, count: 1, points, leftOut: leftOut.has(tokenId) })),
      ...askedCreatures.flatMap(({ creatureId, count, leftOut: out }) => {
        const row = library.get(creatureId);
        return row ? [{ creatureId, name: row.name, count, points: row.points, leftOut: out === true }] : [];
      }),
    ];
    return res.json({
      ...rateEncounter(stored.table, creatures, party.map((p) => p.level)),
      creatures,
      party,
      skipped,
      withoutXp: creatures.filter((c) => c.points === null).map(({ points: _points, leftOut: _leftOut, ...c }) => c),
      partyTokenIds: tokens.filter(isParty).map((t) => t.tokenId),
      unknownTokenIds,
      unknownCreatureIds: [...new Set(askedCreatures.map((c) => c.creatureId))].filter((id) => !library.has(id)),
    });
  } catch (error) {
    logger.error('Error rating an encounter', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to rate the encounter.' });
  }
});

export default router;
