// ============================================
// The DM's event prompt cards (services/eventPrompts.ts): event.prompt.close.
// ============================================

import { Server } from 'socket.io';
import { AuthenticatedSocket } from '../auth';
import logger from '../../utils/logger';
import { giveBoons } from '../../services/companions';
import { boonsAsked, closeEventPrompt } from '../../services/eventPrompts';
import { EventPromptCloseSchema } from '../../validators/eventPrompts';
import { ackFrom, refuseRequest } from '../ack';
import { withinCeiling } from '../shared';

export function registerEventPromptHandlers(io: Server, socket: AuthenticatedSocket): void {
  /** EVENT.PROMPT.CLOSE — the GM is done with a card, `{ id, apply? }`: it goes from every GM's page. With `apply` the creatures a card with `boons` names are first given what their summoner's features give. Answered `{ ok: true }` or `{ ok: false, error }`. */
  socket.on('event.prompt.close', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'event.prompt.close', ack)) return;
      if (socket.role !== 'GM') { refuse('Only the DM can close an event prompt'); return; }
      const parsed = EventPromptCloseSchema.safeParse(data);
      if (!parsed.success) return refuse('id (string) is required');
      if (parsed.data.apply) {
        const boons = boonsAsked(socket.campaignId, parsed.data.id);
        if (!boons) return refuse('Nothing of that card is left to apply');
        await giveBoons(socket.campaignId, boons);
      }
      await closeEventPrompt(io, socket.campaignId, parsed.data.id);
      ack?.({ ok: true });
    } catch (error) {
      logger.error('event.prompt.close failed', { err: error });
      refuse('Failed to close it');
    }
  });
}
