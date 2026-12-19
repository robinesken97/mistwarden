// Added for Mistwarden on 2026-12-13.
// Who may read which chat message and dice roll: the one rule the chat and dice history routes
// (routes/campaigns.ts) and the players' AI summary (services/playerAi.ts) share, so a summary
// can never hold a line the history would not show its asker.

import type { Prisma } from '@prisma/client';

/**
 * A whisper only to its sender and its recipient (the type marks it private and the recipient says who it is for;
 * one whose recipient's account was deleted stays its sender's alone), a system line for the GM alone (stored empty, its
 * words in `gmContent`: websocket/utils.ts sendSystemMessage) only to a GM, every other message to all.
 */
export const messagesVisibleTo = (userId: string, isGM = false): Prisma.MessageWhereInput => ({
  OR: [{ type: { not: 'WHISPER' } }, { userId }, { recipientId: userId }],
  ...(!isGM && { NOT: { type: 'SYSTEM', content: '' } }),
});

/** A GM sees every roll, everyone else the public ones and their own secret ones. */
export const rollsVisibleTo = (userId: string, isGM: boolean): Prisma.DiceRollWhereInput =>
  isGM ? {} : { OR: [{ secret: false }, { secret: true, userId }] };
