// Added for Mistwarden on 2026-12-26.
// ============================================
// A player's question about an item (services/itemSecrets.ts):
// item.identify.ask.
//
// Answered through its acknowledgement, `{ ok: true, asked: true }` or
// `{ ok: false, error }`, the same whether or not there is anything to
// identify. The DMs alone are sent `item.identify.asked`.
// ============================================

import { Server } from 'socket.io';
import { prisma } from '../../config/database';
import { characterInCampaign } from '../../utils/characterCampaign';
import { AuthenticatedSocket } from '../auth';
import logger from '../../utils/logger';
import { askToIdentify } from '../../services/itemSecrets';
import { IdentifyAskSchema } from '../../validators/itemSecrets';
import { ackFrom, refuseRequest } from '../ack';
import { withinCeiling } from '../shared';
import { playsSheet } from '../../utils/standIns';

export function registerItemSecretHandlers(io: Server, socket: AuthenticatedSocket): void {
  /** ITEM.IDENTIFY.ASK — the character's owner alone asks the DM what an item in its inventory is (IdentifyAskSchema); answered with `asked` alone, whatever the item is. */
  socket.on('item.identify.ask', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'item.identify.ask', ack)) return;
      if (socket.role === 'SPECTATOR') return refuse('Spectators cannot ask about an item');
      const parsed = IdentifyAskSchema.safeParse(data);
      if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'That request is not valid');
      const { campaignId } = socket;
      const character = await prisma.character.findUnique({ where: { id: parsed.data.characterId } });
      if (!character || !(await characterInCampaign(character, campaignId))) return refuse('Character not found');
      if (!playsSheet(socket.userId, character)) return refuse('Only the character\'s owner can ask about its items');
      if (character.gameSystem !== 'FIFTH_EDITION') return refuse('Items are identified this way on a 5E character only');
      const outcome = askToIdentify(io, campaignId, socket.userId!, character, parsed.data);
      if (!outcome.ok) return refuse(outcome.error);
      ack?.(outcome);
    } catch (error) {
      logger.error('item.identify.ask failed', { err: error });
      refuse('That did not work. Try again.');
    }
  });
}
