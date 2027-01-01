// Added for Mistwarden on 2026-12-13.
// ============================================
// Writing help for a player (routes/campaignAi.ts): a character's backstory
// and a summary of a session. Builds the request the provider gets, counts a
// player's drafts per UTC day, and keeps each draft for the campaign's GM.
//
// What a request holds is exactly what the panel lists: for a backstory the
// character's name, species, class, background and alignment and the player's
// keywords; for a summary the player's own note for the session and the chat
// and dice log lines that player could see, as they switched on. Never
// another player's notes, never a whisper to someone else or a secret roll.
// ============================================

import { prisma } from '../config/database';
import { historyFrom, messagesSince, messagesVisibleTo, rollAsSentTo, rollsSince, rollsVisibleTo } from '../utils/logVisibility';
import { combatRollsKeptFrom } from './combatEvents';
import { gmLineFor } from '../websocket/utils';
import { rollSheetsRead } from './sheetHp';

export const BACKSTORY_LENGTHS = { short: 80, medium: 200, long: 400 } as const;
export type BackstoryLength = keyof typeof BACKSTORY_LENGTHS;

/** What of a note or a log goes to the provider; the rest is cut off (the oldest log lines first). */
export const MAX_SUMMARY_NOTE_CHARS = 12_000;
export const MAX_SUMMARY_LOG_CHARS = 12_000;
const MAX_LOG_LINES = 400;
/** A session note with no session record around its date reads the log of this many hours before it was last edited. */
const FALLBACK_LOG_HOURS = 12;

/** Midnight UTC today: the limit's day. */
export function utcDayStart(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/** What a player may still ask for today in a campaign: drafts used and left of its limit. */
export async function draftQuota(campaignId: string, userId: string, limit: number, now = new Date()): Promise<{ limit: number; used: number; left: number }> {
  const used = await prisma.aiDraft.count({ where: { campaignId, userId, createdAt: { gte: utcDayStart(now) } } });
  return { limit, used, left: Math.max(0, limit - used) };
}

export interface BackstoryFacts {
  name: string;
  species: string;
  className: string;
  background: string;
  alignment: string;
}

/** The request for a backstory: only the listed facts and the keywords. */
export function backstoryPrompt(facts: BackstoryFacts, keywords: string, length: BackstoryLength): string {
  const known = ([['Name', facts.name], ['Species', facts.species], ['Class', facts.className], ['Background', facts.background], ['Alignment', facts.alignment]] as const)
    .filter(([, value]) => value.trim())
    .map(([label, value]) => `${label}: ${value.trim()}`);
  return [
    ...known,
    keywords.trim() ? `Keywords from the player: ${keywords.trim()}` : '',
    `Length: about ${BACKSTORY_LENGTHS[length]} words.`,
  ].filter(Boolean).join('\n');
}

const stamp = (at: Date) => at.toISOString().slice(0, 16).replace('T', ' ');

/**
 * The chat and dice log lines `userId` could see between `from` and `to`, oldest
 * first, as the server's own history reads decide it (utils/logVisibility.ts):
 * a whisper only to its sender and its recipient, a secret roll only to its
 * roller, and everything to a GM. Dice rows in the message table are left to
 * the DiceRoll table, which carries `secret` as a column.
 */
export async function visibleLog(campaignId: string, userId: string, isGM: boolean, from: Date, to: Date): Promise<string> {
  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    select: { rollHistoryClearedAt: true, showOlderMessages: true, memberships: { where: { userId }, select: { joinedAt: true } } },
  });
  const joined = historyFrom({ role: isGM ? 'GM' : 'PLAYER', joinedAt: campaign?.memberships[0]?.joinedAt }, campaign?.showOlderMessages === true);
  const range = { gte: from, lte: to };
  const [messages, rolls] = await Promise.all([
    prisma.message.findMany({
      where: {
        campaignId,
        createdAt: range,
        type: { not: 'DICE_ROLL' },
        AND: [messagesVisibleTo(userId, isGM), messagesSince(userId, joined)],
      },
      select: { createdAt: true, type: true, content: true, metadata: true, user: { select: { displayName: true } } },
      orderBy: { createdAt: 'desc' },
      take: MAX_LOG_LINES,
    }),
    prisma.diceRoll.findMany({
      where: { campaignId, rolledAt: range, AND: [rollsVisibleTo(userId, isGM), rollsSince(userId, null, joined)] },
      select: { id: true, userId: true, secret: true, breakdown: true, combatEventId: true, rolledAt: true, expression: true, result: true, characterName: true, purpose: true, user: { select: { displayName: true } } },
      orderBy: { rolledAt: 'desc' },
      take: MAX_LOG_LINES,
    }),
  ]);
  const cleared = campaign?.rollHistoryClearedAt;
  // The dice history's own second filter: a combat event's rolls only for who is sent the event (services/combatEvents.ts).
  const { kept: keptFrom } = await combatRollsKeptFrom(campaignId, userId, isGM ? 'GM' : 'PLAYER', rolls.flatMap((r) => (r.combatEventId ? [r.combatEventId] : [])));
  const readsSheet = await rollSheetsRead(campaignId, rolls.map((r) => r.breakdown), { userId, role: isGM ? 'GM' : 'PLAYER' });
  const lines = [
    ...messages.map((m) => ({ at: m.createdAt, text: `${m.type === 'SYSTEM' ? 'System' : m.user?.displayName ?? 'Someone'}: ${gmLineFor(m, isGM, userId).content}` })),
    ...rolls.filter((r) => (!cleared || r.rolledAt > cleared) && !keptFrom.has(r.id)).map((r) => ({
      at: r.rolledAt,
      text: ((sent) => `${sent.characterName ?? r.user?.displayName ?? 'Someone'} rolled ${r.expression}${sent.purpose ? ` (${sent.purpose})` : ''}: ${r.result}`)(rollAsSentTo(r, userId, isGM, readsSheet(r.breakdown))),
    })),
  ]
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .map((l) => `[${stamp(l.at)}] ${l.text}`);
  // The newest lines are kept when the log is too long.
  const kept: string[] = [];
  let size = 0;
  for (const line of lines.reverse()) {
    size += line.length + 1;
    if (size > MAX_SUMMARY_LOG_CHARS) break;
    kept.unshift(line);
  }
  return kept.join('\n');
}

/** When the session a note belongs to ran: the campaign session that was open at the note's creation, else the hours before its last edit. */
export async function sessionWindow(campaignId: string, note: { createdAt: Date; updatedAt: Date }): Promise<{ from: Date; to: Date }> {
  const session = await prisma.session.findFirst({
    where: { campaignId, startedAt: { lte: note.createdAt } },
    orderBy: { startedAt: 'desc' },
    select: { startedAt: true, endedAt: true },
  });
  if (session) return { from: session.startedAt, to: session.endedAt ?? new Date() };
  return { from: new Date(note.updatedAt.getTime() - FALLBACK_LOG_HOURS * 3_600_000), to: note.updatedAt };
}

/** The request for a summary: the parts the player switched on, none when empty. */
export function summaryPrompt(parts: { notes?: string; log?: string }): string {
  return [
    parts.notes ? `The player's own notes for the session:\n${parts.notes.slice(0, MAX_SUMMARY_NOTE_CHARS)}` : '',
    parts.log ? `Chat and dice log the player could see:\n${parts.log}` : '',
  ].filter(Boolean).join('\n\n');
}
