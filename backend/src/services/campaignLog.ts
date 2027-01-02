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
 * event never stands alone, but for a player's own damage or healing of a cast this reader has no copy of (freeCastRolls). An event kept from the reader leaves no trace: it takes no place on the page, moves no
 * cursor and is not behind `hasMore`. Only events are judged after they are read, so only they are read on in rounds
 * (EVENT_ROUNDS), until the page is full or the history ends.
 */

import type { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import type { CombatEventSent } from '../utils/rules/effects/combatEvent';
import { eventsSince, historyFrom, messagesSince, messagesVisibleTo, rollAudience, rollsSince, rollAsSentTo, rollFactsSentTo, rollsVisibleTo, withoutAudience } from '../utils/logVisibility';
import { encodeMessageCursor } from '../utils/messageCursor';
import { gmLineFor } from '../websocket/utils';
import { freeCastRolls, pastCombatEvents } from './combatEvents';
import { rollSheetsRead } from './sheetHp';

/** The account fields a chat message carries for its author. */
export const MESSAGE_USER_SELECT = { id: true, displayName: true } as const satisfies Prisma.UserSelect;
export const MESSAGE_INCLUDE = { user: { select: MESSAGE_USER_SELECT }, recipient: { select: MESSAGE_USER_SELECT } } as const satisfies Prisma.MessageInclude;
export const ROLL_INCLUDE = { user: { select: MESSAGE_USER_SELECT } } as const satisfies Prisma.DiceRollInclude;
type MessageRow = Prisma.MessageGetPayload<{ include: typeof MESSAGE_INCLUDE }>;
type RollRow = Prisma.DiceRollGetPayload<{ include: typeof ROLL_INCLUDE }>;

interface LogReader { userId: string; role: string | undefined }
/** `joinedAt`: since when they are a member. */
type LogMember = LogReader & { joinedAt: Date | undefined }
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
      // Kept from some members alone: no roll of the GM's own.
      ...(isGM && roll.secret && rollAudience(roll.breakdown).sentTo.length > 0 ? { toMembers: true as const } : {}),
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

/** How often a page reads on in the events, and how many at a time after the first round. */
export const EVENT_ROUNDS = 4;
export const EVENT_BATCH = 300;

/** Newest first over every kind. */
const newestFirst = (a: LogPosition, b: LogPosition) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id === b.id ? 0 : a.id < b.id ? 1 : -1);

/**
 * One page of the log before `cursor` (the newest without one). At most EVENT_ROUNDS rounds of a fixed number of queries,
 * one round where nothing is kept from the reader. Where even the last round does not fill the page, it is short with
 * `hasMore` true: going on from its last entry, or, where it has none, from a position that names no row.
 */
export async function campaignLogPage(campaignId: string, reader: LogMember, limit: number, cursor: LogPosition | null) {
  const { userId } = reader;
  const isGm = reader.role === 'GM';
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { rollHistoryClearedAt: true, showOlderMessages: true } });
  const cleared = campaign?.rollHistoryClearedAt;
  const from = historyFrom(reader, campaign?.showOlderMessages === true);
  const rollWhere = { campaignId, AND: [rollsSince(userId, cleared, from), rollsVisibleTo(userId, isGm)] };
  // One more than the page of each kind: whichever is left over says that there is more.
  const take = limit + 1;
  const order = [{ createdAt: 'desc' as const }, { id: 'desc' as const }];
  const [rolls, messages, untold] = await Promise.all([
    prisma.diceRoll.findMany({
      where: { AND: [rollWhere, { combatEventId: null }, ...(cursor ? [rolledBefore(cursor)] : [])] },
      include: ROLL_INCLUDE, orderBy: [{ rolledAt: 'desc' }, { id: 'desc' }], take,
    }),
    prisma.message.findMany({
      where: { campaignId, type: { not: 'DICE_ROLL' }, AND: [messagesVisibleTo(userId, isGm), messagesSince(userId, from), ...(cursor ? [createdBefore(cursor)] : [])] },
      include: MESSAGE_INCLUDE, orderBy: order, take,
    }),
    isGm ? [] : freeCastRolls(campaignId, userId, take, cursor, cleared),
  ]);
  // Without the cast: nothing of the roll tells of it.
  if (untold.length) rolls.push(...(await prisma.diceRoll.findMany({ where: { ...rollWhere, id: { in: untold } }, include: ROLL_INCLUDE })).map((r) => ({ ...r, combatEventId: null })));
  type Found = LogPosition & ({ kind: 'roll'; row: RollRow } | { kind: 'event'; event: CombatEventSent } | { kind: 'message'; row: MessageRow });
  let found: Found[] = [
    ...rolls.map((row) => ({ kind: 'roll' as const, createdAt: row.rolledAt, id: row.id, row })),
    ...messages.map((row) => ({ kind: 'message' as const, createdAt: row.createdAt, id: row.id, row })),
  ];
  const kept = new Set<string>();
  // How far down the events are read; null once they are read to their end.
  let read = cursor;
  for (let round = 0; round < EVENT_ROUNDS; round += 1) {
    const size = round === 0 ? take : EVENT_BATCH;
    const events = await prisma.combatEvent.findMany({
      where: {
        campaignId,
        AND: [
          // One made before the history was cleared and changed after it stays, as on a reload (openCombatEvents).
          ...(cleared ? [{ OR: [{ createdAt: { gt: cleared } }, { updatedAt: { gt: cleared } }] }] : []),
          eventsSince(userId, from),
          ...(read ? [createdBefore(read)] : []),
        ],
      },
      select: { id: true, createdAt: true, data: true, unansweredAt: true }, orderBy: order, take: size,
    });
    const past = await pastCombatEvents(campaignId, reader, events);
    for (const { id, createdAt } of events) {
      const event = past.sent.get(id);
      if (event) found.push({ kind: 'event', createdAt, id, event });
    }
    for (const id of past.kept) kept.add(id);
    read = events.length < size ? null : events[events.length - 1];
    const down = read;
    if (!down || found.filter((i) => newestFirst(i, down) <= 0).length > limit) break;
  }
  // A roll or a message further down than the events are read may have one before it.
  const end = read;
  if (end) found = found.filter((i) => newestFirst(i, end) <= 0);
  found.sort(newestFirst);
  const page = found.slice(0, limit);
  const hasMore = end !== null || found.length > limit;

  const pageEvents = page.flatMap((i) => (i.kind === 'event' ? [i.id] : []));
  const eventRolls = pageEvents.length === 0 ? [] : (await prisma.diceRoll.findMany({
    where: { ...rollWhere, combatEventId: { in: pageEvents } },
    include: ROLL_INCLUDE, orderBy: [{ rolledAt: 'asc' }, { id: 'asc' }],
  })).filter((r) => !kept.has(r.id));
  const sent = await rollsAsSent(campaignId, [...page.flatMap((i) => (i.kind === 'roll' ? [i.row] : [])), ...eventRolls], reader);
  const free = new Map(sent.flatMap((r) => (r.combatEventId ? [] : [[r.id, r] as const])));
  const items = page.map((i): CampaignLogItem => {
    if (i.kind === 'roll') return { kind: 'roll', roll: free.get(i.id)! };
    if (i.kind === 'message') return { kind: 'message', message: messageAsSent(i.row, userId, isGm) };
    return { kind: 'event', event: i.event, rolls: sent.filter((r) => r.combatEventId === i.id) };
  });
  const last = page.at(-1);
  // With nothing to go on from: just before the last event read, with an id that sorts before every row's.
  const next = last ?? (end && { createdAt: new Date(end.createdAt.getTime() + 1), id: '0' });
  return { items, pagination: { limit, hasMore, nextCursor: hasMore && next ? encodeMessageCursor(next.createdAt, next.id) : null } };
}
