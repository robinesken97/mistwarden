// ============================================
// Experience points for the whole party (GM only).
// Mounted at /api/campaigns/:campaignId/xp.
// ============================================
//
// `preview` works out what the named creature tokens are worth; `award` adds
// points to several character sheets in one transaction. Only a 5E campaign
// that levels by experience takes either. Nobody is levelled up here.

import { Router, Response } from 'express';
import type { Prisma } from '@prisma/client';
import { AuthenticatedRequest } from '../middleware/rbac';
import { campaignGM } from '../middleware/compose';
import { prisma } from '../config/database';
import { XpPreviewSchema, XpAwardSchema, type XpAward } from '../validators/xp';
import { levelReached, splitXp, sumXp, xpOfStatBlock } from '../utils/xpAward';
import { holdCharacter } from '../utils/memberCharacters';
import { ownerStillIn } from '../utils/characterCampaign';
import { sheetReadRule } from '../services/sheetHp';
import { emitCharacterUpdated } from '../websocket/utils';
import { readTokens, toJson } from '../utils/prisma-json';
import { tokenDisplayName } from '../utils/tokenDisplayName';
import logger from '../utils/logger';

const router = Router({ mergeParams: true });

type Db = Prisma.TransactionClient | typeof prisma;
interface Skipped { characterId: string; name?: string; reason: string }
const NOT_HERE = 'Not a character of this campaign';
interface Answer { status: number; body: Record<string, unknown> }
const refusal = (status: number, message: string) => ({ status, body: { error: status === 409 ? 'Conflict' : 'Validation Error', message } });

/** Why this campaign takes no experience points, or null where it does. */
async function whyNoXp(campaignId: string): Promise<string | null> {
  const campaign = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { gameSystem: true, advancement: true } });
  if (campaign.gameSystem !== 'FIFTH_EDITION') return 'Experience points are awarded here in a 5E campaign only.';
  if (campaign.advancement !== 'xp') return 'This campaign levels by milestone. Switch it to experience points in the Rules settings first.';
  return null;
}

/**
 * Of `ids`, the sheets that may be awarded points, and the others with the
 * reason. A character of another campaign is named by its id alone. NPC or PC
 * as services/sheetHp.ts reads it: a PC is the sheet every member may read.
 */
async function recipients(campaignId: string, ids: readonly string[]) {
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

/**
 * The eligible sheets as they are stored now, in the caller's transaction when
 * they are to be written. One that has left the campaign or holds no readable
 * points is added to `skipped`.
 */
async function sheetsOf(db: Db, campaignId: string, ids: readonly string[], skipped: Skipped[]) {
  const rows = await db.character.findMany({ where: { id: { in: [...ids] }, campaignId }, select: { id: true, name: true, data: true } });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const taking: Array<{ id: string; name: string; data: Record<string, unknown>; before: number }> = [];
  for (const characterId of ids) {
    const row = byId.get(characterId);
    if (!row) { skipped.push({ characterId, reason: NOT_HERE }); continue; }
    const data = row.data && typeof row.data === 'object' && !Array.isArray(row.data) ? row.data as Record<string, unknown> : null;
    const before = data ? data.experiencePoints ?? 0 : null;
    if (!data || typeof before !== 'number' || !Number.isInteger(before) || before < 0) {
      skipped.push({ characterId, name: row.name, reason: 'Its sheet holds no readable experience points' });
      continue;
    }
    taking.push({ id: row.id, name: row.name, data, before });
  }
  return taking;
}

/** The points of each named token of the campaign's maps. */
async function creaturesOf(campaignId: string, tokenIds: readonly string[]) {
  const maps = await prisma.map.findMany({ where: { campaignId }, select: { tokens: true } });
  const onMaps = new Map(maps.flatMap((m) => readTokens(m.tokens)).map((t) => [t.id, t]));
  const found = tokenIds.flatMap((id) => onMaps.get(id) ?? []);
  const libraryIds = [...new Set(found.flatMap((t) => (!t.characterId && t.creatureTemplateId ? [t.creatureTemplateId] : [])))];
  const library = new Map((await prisma.creatureTemplate.findMany({
    where: { id: { in: libraryIds }, OR: [{ campaignId: null }, { campaignId }] },
    select: { id: true, challengeRating: true },
  })).map((c) => [c.id, c.challengeRating]));
  const creatures = found.map((t) => ({
    tokenId: t.id,
    name: tokenDisplayName(t),
    // A token bound to a character is that sheet, not a stat block (services/creatureCombat.ts).
    points: t.characterId ? null : xpOfStatBlock(t.statBlock, t.creatureTemplateId ? library.get(t.creatureTemplateId) : null),
  }));
  return { creatures, unknownTokenIds: tokenIds.filter((id) => !onMaps.has(id)) };
}

router.post('/preview', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId } = req.params;
    const parsed = XpPreviewSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json(refusal(400, parsed.error.issues[0]?.message ?? 'Invalid request').body);
    const why = await whyNoXp(campaignId);
    if (why) return res.status(400).json(refusal(400, why).body);

    const { creatures, unknownTokenIds } = await creaturesOf(campaignId, [...new Set(parsed.data.tokenIds)]);
    const { sum, unknown } = sumXp(creatures.map((c) => c.points));
    let share: { each: number; rest: number; characterIds: string[] } | null = null;
    let skipped: Skipped[] = [];
    if (parsed.data.characterIds) {
      const sorted = await recipients(campaignId, [...new Set(parsed.data.characterIds)]);
      skipped = sorted.skipped;
      const taking = await sheetsOf(prisma, campaignId, sorted.eligible, skipped);
      if (taking.length > 0) share = { ...splitXp(sum, taking.length), characterIds: taking.map((c) => c.id) };
    }
    return res.status(200).json({ creatures, unknownTokenIds, sum, unknown, share, skipped });
  } catch (error) {
    logger.error('Error working out experience points', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to work out the experience points.' });
  }
});

/** The write: every sheet in one transaction, then each sent to whoever reads it. */
async function award(campaignId: string, userId: string, request: XpAward): Promise<Answer> {
  // One order for every award, so two at once wait for each other rather than deadlock.
  const ids = [...new Set(request.characterIds)].sort();
  // Judged before the transaction, which then needs no second connection while it holds the sheets.
  const { eligible, skipped } = await recipients(campaignId, ids);
  const done = await prisma.$transaction(async (tx) => {
    for (const id of eligible) await holdCharacter(tx, id);
    const taking = await sheetsOf(tx, campaignId, eligible, skipped);
    if (taking.length === 0) return refusal(400, 'None of those characters takes experience points.');
    const { each, rest } = request.total !== undefined ? splitXp(request.total, taking.length) : { each: request.pointsEach!, rest: 0 };
    if (each < 1) return refusal(400, 'The total is too small to give each character 1 XP.');
    const updated = [];
    const awarded = [];
    for (const c of taking) {
      const experiencePoints = c.before + each;
      updated.push(await tx.character.update({
        where: { id: c.id },
        data: { data: toJson({ ...c.data, experiencePoints }) },
        include: { campaign: { select: { id: true, name: true, requireLevelUpApproval: true, trackEncumbrance: true, inspirationAsPoints: true, inspirationEffect: true, advancement: true, automation: true, rules: true, optionalRules: true } } },
      }));
      awarded.push({ characterId: c.id, name: c.name, experiencePoints, reachesLevel: levelReached(c.data.level, experiencePoints) });
    }
    return { status: 200, updated, body: { each, rest, awarded, skipped } };
  });
  if (!('updated' in done)) return { status: done.status, body: { ...done.body, skipped } };
  for (const character of done.updated) {
    try {
      await emitCharacterUpdated(campaignId, character, { characterId: character.id, userId, tokensChanged: false });
    } catch (error) {
      logger.error('Failed to broadcast awarded experience points; the award stands', { err: error });
    }
  }
  return { status: done.status, body: done.body };
}

// ─── One award per requestId ─────────────────────────────────────
// Kept in this process for an hour: a repeat (a double press, a retry after a
// lost answer) gets the first answer. A refused or failed award is forgotten,
// so it may be sent again.

const REQUEST_TTL_MS = 60 * 60 * 1000;
const answered = new Map<string, { asked: string; expiresAt: number; answer: Promise<Answer> }>();

function awardOnce(campaignId: string, userId: string, request: XpAward): Promise<Answer> {
  const now = Date.now();
  for (const [key, entry] of answered) if (entry.expiresAt <= now) answered.delete(key);
  const key = JSON.stringify([campaignId, request.requestId]);
  const asked = JSON.stringify([[...new Set(request.characterIds)].sort(), request.pointsEach ?? null, request.total ?? null]);
  const earlier = answered.get(key);
  if (earlier) {
    return earlier.asked === asked ? earlier.answer : Promise.resolve(refusal(409, 'That requestId was already used for another award.'));
  }
  const answer = award(campaignId, userId, request);
  answered.set(key, { asked, expiresAt: now + REQUEST_TTL_MS, answer });
  answer.then((a) => { if (a.status !== 200) answered.delete(key); }, () => answered.delete(key));
  return answer;
}

router.post('/award', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId } = req.params;
    const parsed = XpAwardSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json(refusal(400, parsed.error.issues[0]?.message ?? 'Invalid request').body);
    const why = await whyNoXp(campaignId);
    if (why) return res.status(400).json(refusal(400, why).body);
    const answer = await awardOnce(campaignId, req.session.userId!, parsed.data);
    return res.status(answer.status).json(answer.body);
  } catch (error) {
    logger.error('Error awarding experience points', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to award experience points.' });
  }
});

export default router;
