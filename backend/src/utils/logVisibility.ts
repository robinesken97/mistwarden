// Added for Mistwarden on 2026-12-13.
// Who may read which chat message and dice roll: the one rule the chat and dice history routes
// (routes/campaigns.ts) and the players' AI summary (services/playerAi.ts) share, so a summary
// can never hold a line the history would not show its asker.

import type { Prisma } from '@prisma/client';

/**
 * A whisper only to its sender and its recipient (the type marks it private and the recipient says who it is for;
 * one whose recipient's account was deleted stays its sender's alone), every other message to all.
 */
export const messagesVisibleTo = (userId: string): Prisma.MessageWhereInput => ({
  OR: [{ type: { not: 'WHISPER' } }, { userId }, { recipientId: userId }],
});

/** A GM sees every roll, everyone else the public ones and their own secret ones. */
export const rollsVisibleTo = (userId: string, isGM: boolean): Prisma.DiceRollWhereInput =>
  isGM ? {} : { OR: [{ secret: false }, { secret: true, userId }] };
