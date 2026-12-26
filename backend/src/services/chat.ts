/**
 * A chat message sent: checked, stored and sent to each member who may read
 * it, for the socket's chat.message and REST alike.
 *
 * The type comes from the sender's role, never from the request. With a
 * `recipientId` it is a WHISPER to that member (whisperRecipient in
 * services/permissions.ts), sent to the sender's and the recipient's sockets
 * in this campaign and to no one else, the GM included. The campaign's chat
 * cooldown, when the GM turns it on, holds for every sender, the GM too, and
 * the socket and REST share it.
 *
 * A line said for a character sheet (`sheet`: a cast, an item used, a
 * feature's use; Mistwarden, 2026-12-22) goes where the sheet's rolls go
 * (services/dice.ts). The sender must be a GM, the sheet's owner or the
 * player its token is handed to, and the server puts the name before it. For
 * a sheet every member reads it is a message to everyone. For any other the
 * GMs read it under the sheet's name, and a member only where they are sent
 * the creature, as they are told it (services/sheetHp.ts creatureToldTo). One
 * for a sheet with no token on any map goes to everyone, as "Unknown
 * creature" (under its own name for a sheet of the GM's never marked an
 * NPC's: services/dice.ts unmarkedAlone).
 * For either, one said in secret, for a hidden token or for a token on a map
 * the table is not shown goes to the GMs and the sender alone. A line not
 * the same for everyone is stored empty (or, with no token, as "Unknown
 * creature"'s, for who joins later), with what each reader was told in its
 * metadata (`gmContent`, `told`, `sentTo`), which is never sent: the history
 * and the players' AI summary read it back (websocket/utils.ts gmLineFor).
 */

import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { foreignKeyConstraint } from '../utils/errors';
import { chatMessageLimiter } from '../websocket/shared';
import { campaignSockets } from '../websocket/utils';
import { withoutNames } from '../utils/logVisibility';
import { toJson } from '../utils/prisma-json';
import { characterRollPublicName, UNKNOWN_CREATURE } from '../utils/tokenDisplayName';
import { rolledToken, unmarkedAlone } from './dice';
import { creatureToldTo, hasToken, sheetReadByAll, sheetReadRule } from './sheetHp';
import type { AuthenticatedSocket } from '../websocket/auth';
import type { ChatMessageBroadcast } from '../websocket/handlers/chat';
import { WHISPER_RECIPIENT_REFUSAL, WHISPER_SELF_REFUSAL } from '../validators/chat';
import { whisperRecipient } from './permissions';
import { playsSheet } from '../utils/standIns';

export interface ChatSender {
  campaignId: string;
  userId: string;
  role: string | undefined;
}

export interface ChatInput {
  /** Trimmed and bounded already (validators/chat.ts). */
  content: string;
  /** What a GM asked to speak as; ignored for anyone else. */
  type?: 'PLAYER' | 'GM';
  recipientId?: string;
  /** The sheet the message is said for, `content` then being what it did, without its name. */
  sheet?: { characterId: string; tokenId?: string; mapId?: string; secret?: boolean };
}

/**
 * A sheet's line: to everyone as `content`, or, with `told`, to the GMs as `content` and to these members as each is told it; `open` is
 * how anyone else reads it, where they may. `name`, `names` and `openName` are the name each of the three starts with, which heads the
 * line in the log.
 */
interface SheetLine { content: string; name?: string; told?: Record<string, string>; names?: Record<string, string>; open?: string; openName?: string }

async function sheetLine(sender: ChatSender, text: string, asked: NonNullable<ChatInput['sheet']>): Promise<SheetLine | null> {
  const { campaignId, userId, role } = sender;
  const sheet = await prisma.character.findFirst({ where: { id: asked.characterId, campaignId }, select: { id: true, userId: true, name: true, npc: true } });
  if (!sheet || role === 'SPECTATOR') return null;
  const everyone = await sheetReadByAll(campaignId, sheet);
  const mine = role === 'GM' || playsSheet(userId, sheet) || (!everyone && (await sheetReadRule(campaignId, [sheet], [sender])).whole(sender, sheet));
  if (!mine) return null;
  const found = await rolledToken(sender, asked.tokenId, asked.mapId);
  const token = found?.token.characterId === sheet.id ? found.token : undefined;
  const own = `${sheet.name} ${text}`;
  const secret = asked.secret === true || (token !== undefined && (token.visible === false || !found!.shown));
  if (everyone && !secret) {
    const name = characterRollPublicName(token, userId) ?? sheet.name;
    return { content: `${name} ${text}`, name };
  }
  const placed = !!token || await hasToken(campaignId, sheet.id);
  if (!secret && unmarkedAlone(sender, sheet, placed)) return { content: own, name: sheet.name };
  const named = (name: string) => `${name} ${withoutNames({ characterName: null, purpose: text, label: null }, [sheet.name], name).purpose}`;
  const told: Record<string, string> = {};
  const names: Record<string, string> = {};
  const tell = (id: string, name: string, line: string) => { names[id] = name; told[id] = line; };
  if (!secret) {
    for (const [id, as] of await creatureToldTo(campaignId, sheet, token?.id)) if (as.whole || as.sent || !placed) tell(id, as.whole ? sheet.name : as.name, as.whole ? own : named(as.name));
  }
  if (role !== 'GM') tell(userId, sheet.name, own);
  return { content: own, name: sheet.name, told, names, ...(!secret && !placed && { open: named(UNKNOWN_CREATURE), openName: UNKNOWN_CREATURE }) };
}

export interface ChatOptions {
  /** Sent back on the sender's own copies only, to match the one they show. */
  clientId?: string;
  /** Called as the write starts, with the stored message's id to come. */
  onWrite?: (id: Promise<string>) => void;
}

export type ChatOutcome =
  | { ok: true; message: ChatMessageBroadcast }
  | { ok: false; status: 400 | 404 | 429; error: string };

/** The sender's account was deleted between authenticating and sending. */
class UserGoneError extends Error {}

export async function sendChatMessage(io: Server, sender: ChatSender, input: ChatInput, opts: ChatOptions = {}): Promise<ChatOutcome> {
  const { campaignId, userId } = sender;

  // Who a whisper is for, asked before the cooldown, so a refused whisper
  // does not use it up.
  let whisperTo: { id: string; displayName: string } | null = null;
  if (input.recipientId !== undefined) {
    if (input.recipientId === userId) return { ok: false, status: 400, error: WHISPER_SELF_REFUSAL };
    whisperTo = await whisperRecipient(campaignId, userId, input.recipientId);
    if (!whisperTo) return { ok: false, status: 400, error: WHISPER_RECIPIENT_REFUSAL };
  }

  // A line for a sheet: named by the server, for who may know what the creature does.
  const line: SheetLine | null = input.sheet && !whisperTo ? await sheetLine(sender, input.content, input.sheet) : { content: input.content };
  if (!line) return { ok: false, status: 404, error: 'Character not found' };
  const { told, open, name, names, openName } = line;
  // No other member is told it: the log draws it as secret as the creature's secret rolls beside it.
  const secret = !!told && open === undefined && Object.keys(told).every((id) => id === userId);

  // The type is decided by the sender's role, not by the request: a
  // player's message is always PLAYER. The GM's is GM unless they ask to
  // speak as a player (out of character). A whisper is a WHISPER whoever
  // sends it.
  const type: 'PLAYER' | 'GM' | 'WHISPER' = whisperTo ? 'WHISPER' : sender.role === 'GM' ? (input.type ?? 'GM') : 'PLAYER';

  const campaignSettings = await prisma.campaign.findUnique({
    where: { id: campaignId },
    select: { chatCooldownEnabled: true, chatCooldownSeconds: true },
  });
  if (campaignSettings?.chatCooldownEnabled) {
    const windowMs = (campaignSettings.chatCooldownSeconds ?? 5) * 1000;
    if (!chatMessageLimiter.check(`${userId}:${campaignId}`, 1, windowMs)) {
      return { ok: false, status: 429, error: `Rate limit: wait ${campaignSettings.chatCooldownSeconds}s between messages.` };
    }
  }

  const write = (async () => {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { displayName: true },
    });
    if (!user) throw new UserGoneError();
    const message = await prisma.message.create({
      data: {
        campaignId, userId, type, recipientId: whisperTo?.id ?? null,
        ...(told
          ? { content: open ?? '', metadata: toJson({ gmContent: line.content, told, sentTo: Object.keys(told), gmName: name, toldNames: names, sheetName: openName, ...(secret && { secret }) }) }
          : { content: line.content, ...(name !== undefined && { metadata: toJson({ sheetName: name }) }) }),
      },
    });
    return { user, message };
  })();
  opts.onWrite?.(write.then(({ message }) => message.id));

  let written: Awaited<typeof write>;
  try {
    written = await write;
  } catch (error) {
    if (error instanceof UserGoneError) return { ok: false, status: 404, error: 'User not found' };
    // The recipient's account was deleted after they were looked up. Any
    // other missing row, such as the campaign deleted meanwhile, is a
    // failure to send.
    if (whisperTo && foreignKeyConstraint(error) === 'Message_recipientId_fkey') {
      return { ok: false, status: 400, error: WHISPER_RECIPIENT_REFUSAL };
    }
    throw error;
  }
  const { user, message } = written;

  const payload: ChatMessageBroadcast = {
    id: message.id,
    userId,
    userName: user.displayName,
    content: line.content,
    type,
    timestamp: message.createdAt.toISOString(),
    ...(secret && { secret }),
    ...(whisperTo ? { recipientId: whisperTo.id, recipientName: whisperTo.displayName } : {}),
  };

  // Who may read a message is decided for each member here, as it is for
  // a secret roll: every member a message to everyone, and only the
  // sender's and the recipient's sockets in this campaign a whisper.
  // Never the user's own room, which spans every campaign they have open.
  // Nothing is awaited between fetching the sockets and the emits.
  const { clientId } = opts;
  for (const s of await campaignSockets(io, campaignId)) {
    const reader = s as unknown as AuthenticatedSocket;
    if (whisperTo && reader.userId !== userId && reader.userId !== whisperTo.id) continue;
    const content = told && reader.role !== 'GM' ? told[reader.userId ?? ''] ?? open : payload.content;
    if (content === undefined) continue;
    const sheetName = told && reader.role !== 'GM' ? names?.[reader.userId ?? ''] ?? openName : name;
    s.emit('chat.message', { ...payload, content, ...(sheetName !== undefined && { sheetName }), ...(reader.userId === userId && clientId !== undefined && { clientId }) });
  }
  return { ok: true, message: payload };
}
