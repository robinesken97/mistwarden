// Added for Mistwarden on 2026-12-22.
/**
 * The campaign's log as one member is sent it: free dice rolls, combat events with their rolls, and chat messages in one
 * stream, newest first, by keyset (utils/messageCursor.ts) over the time and id of all three.
 *
 * Each kind passes the check it passes on its own: rolls rollsVisibleTo and rollAsSentTo, events and their rolls
 * pastCombatEvents, messages messagesVisibleTo and gmLineFor. `rollsAsSent` and `messageAsSent` are the shapes of
 * GET dice-rolls and GET messages too (routes/campaigns.ts).
 *
 * An event stands at its row's `createdAt` and brings its rolls, so no page border cuts one in two; a roll linked to an
 * event never stands alone. Where a page ends is read before pastCombatEvents judges its events, so a page may be short
 * or empty with more behind it.
 */

import type { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import type { CombatEventSent } from '../utils/rules/effects/combatEvent';
import { messagesVisibleTo, rollAsSentTo, rollFactsSentTo, rollsVisibleTo, withoutAudience } from '../utils/logVisibility';
import { encodeMessageCursor } from '../utils/messageCursor';
import { gmLineFor } from '../websocket/utils';
import { pastCombatEvents } from './combatEvents';
import { rollSheetsRead } from './sheetHp';

/** The account fields a chat message carries for its author. */
export const MESSAGE_USER_SELECT = { id: true, displayName: true } as const satisfies Prisma.UserSelect;
export const MESSAGE_INCLUDE = { user: { select: MESSAGE_USER_SELECT }, recipient: { select: MESSAGE_USER_SELECT } } as const satisfies Prisma.MessageInclude;
export const ROLL_INCLUDE = { user: { select: MESSAGE_USER_SELECT } } as const satisfies Prisma.DiceRollInclude;
type MessageRow = Prisma.MessageGetPayload<{ include: typeof MESSAGE_INCLUDE }>;
type RollRow = Prisma.DiceRollGetPayload<{ include: typeof ROLL_INCLUDE }>;

interface LogReader { userId: string; role: string | undefined }
interface LogPosition { createdAt: Date; id: string }

/** (createdAt, id) < the position, spelled out because Prisma cannot express a row-value comparison. */
export const createdBefore = ({ createdAt, id }: LogPosition) => ({ OR: [{ createdAt: { lt: createdAt } }, { createdAt, id: { lt: id } }] });
const rolledBefore = ({ createdAt, id }: LogPosition) => ({ OR: [{ rolledAt: { lt: createdAt } }, { rolledAt: createdAt, id: { lt: id } }] });

/** A stored message as `viewerId` is sent it. */
export function messageAsSent(row: MessageRow, viewerId: string, isGm: boolean) {
  const msg = gmLineFor(row, isGm, viewerId);
  return {
    id: msg.id,
    userId: msg.userId,
    userName: msg.user?.displayName || null,
    user: msg.user ? { id: msg.user.id, displayName: msg.user.displayName } : null,
    recipientId: msg.recipientId,
    recipientName: msg.recipient?.displayName || null,
    recipient: msg.recipient ? { id: msg.recipient.id, displayName: msg.recipient.displayName } : null,
    content: msg.content,
    type: msg.type,
    metadata: msg.metadata || null,
    createdAt: msg.createdAt.toISOString(),
  };
}

/**
 * Stored rolls this reader may be sent, as they are sent them: shaped to match the `dice.rolled` socket payload, so the
 * client can hold replayed and live rolls in one list without special-casing either.
 */
export async function rollsAsSent(campaignId: string, rolls: readonly RollRow[], reader: LogReader) {
  const isGM = reader.role === 'GM';
  // A roll from a sheet some member may not read whole names it as its reader may know it (utils/logVisibility.ts rollAsSentTo).
  const readsSheet = await rollSheetsRead(campaignId, rolls.map((r) => r.breakdown), reader);
  return rolls.map((roll) => {
    const sent = rollAsSentTo(roll, reader.userId, isGM, readsSheet(roll.breakdown));
    return {
      id: roll.id,
      userId: sent.anonymous ? null : roll.userId,
      userName: sent.anonymous ? null : roll.user?.displayName ?? null,
      breakdown: withoutAudience(roll.breakdown),
      characterName: sent.characterName,
      expression: roll.expression,
      result: roll.result,
      purpose: sent.purpose,
      kind: roll.kind,
      label: sent.label,
      secret: sent.secret,
      timestamp: roll.rolledAt.toISOString(),
      // The token's own name behind a placeholder is the GM's alone.
      ...(isGM ? { realName: roll.realName } : {}),
      ...(roll.combatEventId ? { combatEventId: roll.combatEventId } : {}),
      ...rollFactsSentTo(roll, reader.userId, isGM),
    };
  });
}

type RollSent = Awaited<ReturnType<typeof rollsAsSent>>[number];
export type CampaignLogItem =
  | { kind: 'roll'; roll: RollSent }
  /** `rolls`: the event's own, oldest first, those this reader is sent. */
  | { kind: 'event'; event: CombatEventSent; rolls: RollSent[] }
  | { kind: 'message'; message: ReturnType<typeof messageAsSent> };

/** One page of the log before `cursor` (the newest without one). A fixed number of queries, however many events it holds. */
export async function campaignLogPage(campaignId: string, reader: LogReader, limit: number, cursor: LogPosition | null) {
  const { userId } = reader;
  const isGm = reader.role === 'GM';
  const cleared = (await prisma.campaign.findUnique({ where: { id: campaignId }, select: { rollHistoryClearedAt: true } }))?.rollHistoryClearedAt;
  const rollWhere = { campaignId, ...(cleared && { rolledAt: { gt: cleared } }), ...rollsVisibleTo(userId, isGm) };
  // One row more than the page of each kind: whichever kind is left over says that there is more.
  const take = limit + 1;
  const newestFirst = [{ createdAt: 'desc' as const }, { id: 'desc' as const }];
  const [rolls, events, messages] = await Promise.all([
    prisma.diceRoll.findMany({
      where: { ...rollWhere, combatEventId: null, AND: cursor ? [rolledBefore(cursor)] : [] },
      include: ROLL_INCLUDE, orderBy: [{ rolledAt: 'desc' }, { id: 'desc' }], take,
    }),
    prisma.combatEvent.findMany({
      where: {
        campaignId,
        AND: [
          // One made before the history was cleared and changed after it stays, as on a reload (openCombatEvents).
          ...(cleared ? [{ OR: [{ createdAt: { gt: cleared } }, { updatedAt: { gt: cleared } }] }] : []),
          ...(cursor ? [createdBefore(cursor)] : []),
        ],
      },
      select: { id: true, createdAt: true, data: true }, orderBy: newestFirst, take,
    }),
    prisma.message.findMany({
      where: { campaignId, type: { not: 'DICE_ROLL' }, AND: [messagesVisibleTo(userId, isGm), ...(cursor ? [createdBefore(cursor)] : [])] },
      include: MESSAGE_INCLUDE, orderBy: newestFirst, take,
    }),
  ]);
  const found = [
    ...rolls.map((row) => ({ kind: 'roll' as const, createdAt: row.rolledAt, id: row.id, row })),
    ...events.map((row) => ({ kind: 'event' as const, createdAt: row.createdAt, id: row.id, row })),
    ...messages.map((row) => ({ kind: 'message' as const, createdAt: row.createdAt, id: row.id, row })),
  ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1));
  const page = found.slice(0, limit);
  const hasMore = found.length > limit;

  const pageEvents = page.flatMap((i) => (i.kind === 'event' ? [i.row] : []));
  const past = await pastCombatEvents(campaignId, reader, pageEvents);
  const eventRolls = past.sent.size === 0 ? [] : await prisma.diceRoll.findMany({
    where: { ...rollWhere, combatEventId: { in: [...past.sent.keys()] }, id: { notIn: [...past.kept] } },
    include: ROLL_INCLUDE, orderBy: [{ rolledAt: 'asc' }, { id: 'asc' }],
  });
  const sent = await rollsAsSent(campaignId, [...page.flatMap((i) => (i.kind === 'roll' ? [i.row] : [])), ...eventRolls], reader);
  const free = new Map(sent.flatMap((r) => (r.combatEventId ? [] : [[r.id, r] as const])));
  const items = page.flatMap((i): CampaignLogItem[] => {
    if (i.kind === 'roll') return [{ kind: 'roll', roll: free.get(i.id)! }];
    if (i.kind === 'message') return [{ kind: 'message', message: messageAsSent(i.row, userId, isGm) }];
    const event = past.sent.get(i.id);
    return event ? [{ kind: 'event', event, rolls: sent.filter((r) => r.combatEventId === i.id) }] : [];
  });
  const last = page.at(-1);
  return { items, pagination: { limit, hasMore, nextCursor: hasMore && last ? encodeMessageCursor(last.createdAt, last.id) : null } };
}
