// Added for Mistwarden on 2026-11-27.
// ============================================
// Writing help for a campaign's GM (services/aiWriter.ts): an NPC, a passage
// to read aloud, or notes. GM only; the text goes back to the GM alone, who
// decides what to keep. Since 2026-12-13 also for players, when the DM allows
// it: a character's backstory and a session summary, within a daily limit,
// each draft kept for the DM (services/playerAi.ts). Mounted under
// /api/campaigns.
// ============================================

import { Router, Response } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { z } from 'zod';
import { AuthenticatedRequest } from '../middleware/rbac';
import { campaignGM, campaignMember } from '../middleware/compose';
import { requireGMOrPlayer } from '../middleware/rbac';
import { prisma } from '../config/database';
import { positiveIntegerFromEnv } from '../config/env';
import { GM_AI_KINDS, AiKind, AiNotConfiguredError, AiProviderError, aiConfig, writeForGm } from '../services/aiWriter';
import { backstoryPrompt, draftQuota, sessionWindow, summaryPrompt, visibleLog } from '../services/playerAi';
import logger from '../utils/logger';

const router = Router();

/** Each request costs the instance's owner money or their GPU's time. */
export const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: positiveIntegerFromEnv('AI_RATE_LIMIT', 10),
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const session = (req as AuthenticatedRequest).session;
    return session?.userId ?? (req.ip ? ipKeyGenerator(req.ip) : 'anonymous');
  },
  message: { error: 'Too Many Requests', message: 'Too many AI requests. Please wait a minute.' },
});

const WriteSchema = z
  .object({
    kind: z.enum(GM_AI_KINDS, { error: 'kind must be npc, read-aloud or note' }),
    prompt: z.string().trim().min(1, 'Say what to write').max(2000, 'A request can be at most 2,000 characters'),
  })
  .strict();

/**
 * POST /api/campaigns/:campaignId/ai/write
 * Write an NPC, a passage to read aloud, or notes from the GM's request.
 * Requires: Campaign GM role. 503 when the server has no AI configured.
 */
router.post('/:campaignId/ai/write', campaignGM, aiLimiter, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = WriteSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Validation Error', message: parsed.error.issues[0]?.message ?? 'Invalid request' });
  }
  try {
    const campaign = await prisma.campaign.findUniqueOrThrow({ where: { id: req.params.campaignId }, select: { name: true, gameSystem: true } });
    const text = await writeForGm(parsed.data.kind, parsed.data.prompt, campaign);
    return res.json({ text });
  } catch (error) {
    if (error instanceof AiNotConfiguredError) {
      return res.status(503).json({ error: 'Service Unavailable', message: error.message });
    }
    if (error instanceof AiProviderError) {
      logger.warn('AI writing failed', { reason: error.message });
      return res.status(502).json({ error: 'Bad Gateway', message: error.message });
    }
    logger.error('Error writing with AI', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to write the text.' });
  }
});

// ---- Players -----------------------------------------------------------

const playerGuard = [...campaignMember, requireGMOrPlayer];

const Text = (max: number) => z.string().trim().max(max, `At most ${max.toLocaleString('en-US')} characters`);

const BackstorySchema = z
  .object({
    characterId: z.uuid().optional(),
    name: Text(100),
    species: Text(100),
    className: Text(100),
    background: Text(100),
    alignment: Text(50),
    keywords: Text(500).default(''),
    length: z.enum(['short', 'medium', 'long']).default('medium'),
  })
  .strict();

const SummarySchema = z
  .object({
    noteId: z.uuid(),
    useNotes: z.boolean(),
    useLog: z.boolean(),
  })
  .strict();

interface Gate { campaign: { name: string; gameSystem: string | null }; left: number; limit: number }

/** Why this member may not ask now, or what they have left. A DM is not held to the setting, only to the server and the limit. */
async function playerGate(req: AuthenticatedRequest, res: Response): Promise<Gate | null> {
  const campaign = await prisma.campaign.findUniqueOrThrow({
    where: { id: req.params.campaignId },
    select: { name: true, gameSystem: true, playersMayUseAi: true, aiDraftsPerDay: true },
  });
  if (req.campaignMembership?.role !== 'GM' && !campaign.playersMayUseAi) {
    res.status(403).json({ error: 'Forbidden', message: 'Your DM has not turned on AI writing help for players.' });
    return null;
  }
  if (!aiConfig()) {
    res.status(503).json({ error: 'Service Unavailable', message: 'AI writing is not set up on this server.' });
    return null;
  }
  const quota = await draftQuota(req.params.campaignId, req.session.userId!, campaign.aiDraftsPerDay);
  if (quota.left <= 0) {
    res.status(429).json({ error: 'Too Many Requests', message: `Daily limit reached: you used ${quota.used} of ${quota.limit} drafts today. Try again tomorrow.` });
    return null;
  }
  return { campaign, left: quota.left, limit: quota.limit };
}

/** A player's request that is with the provider now, so parallel requests cannot all pass the daily count before any draft is kept. */
const inFlight = new Set<string>();

/** Writes, keeps and returns the draft. A failed provider call keeps nothing, so it is not counted. */
async function draft(req: AuthenticatedRequest, res: Response, gate: Gate, kind: AiKind, prompt: string, label: string) {
  const key = `${req.params.campaignId}:${req.session.userId}`;
  // shortcut: one server process; behind several, the count could still be passed by a request per process, upgrade to a database lock then.
  if (inFlight.has(key)) return res.status(429).json({ error: 'Too Many Requests', message: 'Your last draft is still being written. Wait for it.' });
  inFlight.add(key);
  try {
    const text = await writeForGm(kind, prompt, gate.campaign);
    await prisma.aiDraft.create({ data: { campaignId: req.params.campaignId, userId: req.session.userId!, kind, label: label.slice(0, 120), text } });
    return res.json({ text, left: gate.left - 1, limit: gate.limit });
  } catch (error) {
    if (error instanceof AiNotConfiguredError) return res.status(503).json({ error: 'Service Unavailable', message: error.message });
    if (error instanceof AiProviderError) {
      logger.warn('AI writing failed', { reason: error.message });
      return res.status(502).json({ error: 'Bad Gateway', message: error.message });
    }
    logger.error('Error writing with AI', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to write the text.' });
  } finally {
    inFlight.delete(key);
  }
}

const invalid = (res: Response, message: string) => res.status(400).json({ error: 'Validation Error', message });
const failed = (res: Response, what: string, error: unknown) => {
  logger.error(what, { err: error });
  return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to write the text.' });
};

/**
 * GET /api/campaigns/:campaignId/ai/player-help
 * What the panels show before a draft: whether the server has an AI, whether
 * this member may use it, and their drafts used and left today.
 */
router.get('/:campaignId/ai/player-help', playerGuard, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const campaign = await prisma.campaign.findUniqueOrThrow({ where: { id: req.params.campaignId }, select: { playersMayUseAi: true, aiDraftsPerDay: true } });
    const quota = await draftQuota(req.params.campaignId, req.session.userId!, campaign.aiDraftsPerDay);
    return res.json({ serverEnabled: aiConfig() !== null, allowed: req.campaignMembership?.role === 'GM' || campaign.playersMayUseAi, ...quota });
  } catch (error) {
    return failed(res, 'Error reading AI help status', error);
  }
});

/**
 * POST /api/campaigns/:campaignId/ai/backstory
 * Write a character's backstory from its name, species, class, background and
 * alignment and the player's keywords. With characterId, only that character's
 * owner or the DM may ask. Body: { characterId?, name, species, className,
 * background, alignment, keywords?, length? }. 200 { text, left, limit }.
 */
router.post('/:campaignId/ai/backstory', playerGuard, aiLimiter, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = BackstorySchema.safeParse(req.body);
  if (!parsed.success) return invalid(res, parsed.error.issues[0]?.message ?? 'Invalid request');
  const { characterId, keywords, length, ...facts } = parsed.data;
  try {
    if (characterId) {
      const character = await prisma.character.findUnique({ where: { id: characterId }, select: { userId: true, campaignId: true } });
      const allowed = character && (character.userId === req.session.userId || (req.campaignMembership?.role === 'GM' && character.campaignId === req.params.campaignId));
      if (!allowed) return res.status(403).json({ error: 'Forbidden', message: "Only the character's owner or the DM can write its backstory" });
    }
    const gate = await playerGate(req, res);
    return gate ? await draft(req, res, gate, 'backstory', backstoryPrompt(facts, keywords, length), facts.name || 'Backstory') : undefined;
  } catch (error) {
    return failed(res, 'Error preparing a backstory draft', error);
  }
});

/**
 * POST /api/campaigns/:campaignId/ai/session-summary
 * Summarise one of the asker's own session notes and/or the chat and dice log
 * of that session as the asker could see it. Body: { noteId, useNotes, useLog }.
 */
router.post('/:campaignId/ai/session-summary', playerGuard, aiLimiter, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = SummarySchema.safeParse(req.body);
  if (!parsed.success) return invalid(res, parsed.error.issues[0]?.message ?? 'Invalid request');
  const { noteId, useNotes, useLog } = parsed.data;
  if (!useNotes && !useLog) return invalid(res, 'Switch on your notes or the log');
  try {
    const userId = req.session.userId!;
    const note = await prisma.personalNote.findFirst({
      where: { id: noteId, userId, campaignId: req.params.campaignId, kind: 'session' },
      select: { title: true, content: true, createdAt: true, updatedAt: true },
    });
    if (!note) return res.status(404).json({ error: 'Not Found', message: 'Session note not found' });
    const gate = await playerGate(req, res);
    if (!gate) return undefined;
    const window = useLog ? await sessionWindow(req.params.campaignId, note) : null;
    const log = window ? await visibleLog(req.params.campaignId, userId, req.campaignMembership?.role === 'GM', window.from, window.to) : '';
    const prompt = summaryPrompt({ notes: useNotes ? note.content.trim() : '', log });
    if (!prompt) return invalid(res, 'There is nothing to summarise yet');
    return await draft(req, res, gate, 'session-summary', prompt, note.title);
  } catch (error) {
    return failed(res, 'Error preparing a summary draft', error);
  }
});

/**
 * GET /api/campaigns/:campaignId/ai/drafts
 * The drafts the AI wrote in this campaign, newest first: all of them for the
 * DM, a player's own only. { drafts: [{ id, kind, label, text, createdAt, user }] }.
 */
router.get('/:campaignId/ai/drafts', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const isGM = req.campaignMembership?.role === 'GM';
    const drafts = await prisma.aiDraft.findMany({
      where: { campaignId: req.params.campaignId, ...(isGM ? {} : { userId: req.session.userId! }) },
      select: { id: true, kind: true, label: true, text: true, createdAt: true, user: { select: { id: true, displayName: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return res.json({ drafts });
  } catch (error) {
    logger.error('Error listing AI drafts', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to list the drafts.' });
  }
});

export default router;
