// Added for Mistwarden on 2026-12-23.
/** A chat message on its way: from the box to the server's own copy of it. Pure; who draws and who sends is not known here. */

import { MessageType } from '@/types';
import type { ChatMessageBroadcast, ChatMessageEvent, ChatSystemBroadcast, Message, MessageUser } from '@/types';
import type { WhisperTarget } from '@/utils/chatWhisper';

/**
 * A name for a message being sent, which the server gives back on the
 * sender's copy and uses to post a resent message once. Not
 * crypto.randomUUID, which a page served over plain http does not have.
 */
export function newClientId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** The id a message being sent is shown under until the server names it. */
export const pendingId = (clientId: string) => `temp-${clientId}`;

/** A message still being sent, or not sent: the server has not named it. */
export const isPending = (message: Message) => message.id.startsWith('temp-');

/**
 * What `socket.sendChatMessage` is given for a pending copy, the first time and on Retry: under the name it had, to whoever it was for. The
 * copy holds the type that was asked for, PLAYER or GM, also on a whisper: the server makes it a WHISPER.
 */
export function outgoing(message: Message): ChatMessageEvent & { clientId: string } {
  return {
    content: message.content,
    type: message.type === MessageType.GM ? MessageType.GM : MessageType.PLAYER,
    clientId: message.id.slice('temp-'.length),
    ...(message.recipientId ? { recipientId: message.recipientId } : {}),
  };
}

/** The copy shown while a message is being sent. */
export function pendingMessage(sent: { campaignId: string; clientId: string; from: MessageUser; asGm: boolean; content: string; to: MessageUser | null; createdAt: string }): Message {
  return {
    id: pendingId(sent.clientId),
    campaignId: sent.campaignId,
    userId: sent.from.id,
    user: { id: sent.from.id, displayName: sent.from.displayName },
    recipientId: sent.to?.id ?? null,
    recipient: sent.to,
    type: sent.asGm ? MessageType.GM : MessageType.PLAYER,
    content: sent.content,
    metadata: null,
    createdAt: sent.createdAt,
  };
}

/** A live message as the history sends it. */
export const receivedMessage = (data: ChatMessageBroadcast, campaignId: string): Message => ({
  id: data.id,
  campaignId,
  userId: data.userId,
  user: { id: data.userId, displayName: data.userName },
  recipientId: data.recipientId ?? null,
  recipient: data.recipientId ? { id: data.recipientId, displayName: data.recipientName ?? '' } : null,
  type: data.type,
  content: data.content,
  metadata: data.sheetName ? { sheetName: data.sheetName, ...(data.secret && { secret: true }) } : null,
  createdAt: data.timestamp,
});

/** A live system line as the history sends it, under the server's own id: one made up here would show it twice once history replays it. */
export const receivedSystemMessage = (data: ChatSystemBroadcast, campaignId: string): Message => ({
  id: data.id,
  campaignId,
  userId: null,
  type: MessageType.SYSTEM,
  content: data.content,
  metadata: data.metadata || null,
  createdAt: data.timestamp,
});

/**
 * `messages` with one that just came. Our own comes back with the name it was sent under, and takes the place of the copy shown while it was
 * sending (or marked Not sent, when the answer was lost but the message went through). Anything already shown under its id is not added again.
 */
export function withReceived(messages: Message[], message: Message, clientId?: string): Message[] {
  const pendingIndex = clientId ? messages.findIndex((msg) => msg.id === pendingId(clientId)) : -1;
  const known = messages.some((msg) => msg.id === message.id);
  if (pendingIndex === -1) return known ? messages : [...messages, message];
  const updated = [...messages];
  updated[pendingIndex] = message;
  return known ? updated.filter((msg, i) => i === pendingIndex || msg.id !== message.id) : updated;
}

/** The server took the copy shown as `pending` and stored it as `id`. Usually the message itself has come back first and taken its place. */
export function withSent(messages: Message[], pending: string, id: string): Message[] {
  if (!messages.some((msg) => msg.id === pending)) return messages;
  return messages.some((msg) => msg.id === id)
    ? messages.filter((msg) => msg.id !== pending)
    : messages.map((msg) => (msg.id === pending ? { ...msg, id } : msg));
}

/** A line older versions wrote each time someone connected or dropped. */
export const isJoinLeave = (message: Message): boolean => {
  const action = (message.metadata as { action?: string } | null)?.action;
  return action === 'user.joined' || action === 'user.left';
};

/** The other one in a whisper, or null for a message to everyone. `canReply`: they are still a member, and not the viewer. */
export function whisperOf(message: Message, viewerId: string | undefined, targets: ReadonlyMap<string, WhisperTarget>): { mine: boolean; peer: string; canReply: boolean } | null {
  if (message.type !== MessageType.WHISPER && !message.recipientId) return null;
  const mine = message.userId === viewerId;
  const peerId = mine ? message.recipientId : message.userId;
  const fallback = mine ? message.recipient?.displayName : message.user?.displayName;
  const peer = (peerId ? targets.get(peerId)?.label : undefined) || fallback || 'Unknown User';
  return { mine, peer, canReply: !!peerId && targets.has(peerId) && peerId !== viewerId };
}

/** The same record without `key`. */
export function withoutKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  if (!(key in record)) return record;
  const next = { ...record };
  delete next[key];
  return next;
}
