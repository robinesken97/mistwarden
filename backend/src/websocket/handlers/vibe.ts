// ============================================
// Time of Day (vibe) handler: vibe.update
// ============================================

import { Server } from 'socket.io';
import { AuthenticatedSocket } from '../auth';
import { switchVibe } from '../../services/vibeSave';
import { withinCeiling } from '../shared';
import logger from '../../utils/logger';

export function registerVibeHandlers(io: Server, socket: AuthenticatedSocket): void {
  /**
   * VIBE.UPDATE - GM changes the time of day (the current vibe period).
   * Updates campaign.currentVibe and broadcasts the period's look to all
   * members; music and a mood in force are left alone
   * (services/vibeSave.ts switchVibe, shared with REST).
   */
  socket.on('vibe.update', async (data: { period: string }) => {
    try {
      if (!socket.campaignId || !socket.userId) {
        socket.emit('error', { message: 'Not authenticated to a campaign' });
        return;
      }
      if (!withinCeiling(socket, 'vibe.update')) return;

      // GM only
      if (socket.role !== 'GM') {
        socket.emit('error', { message: 'Only the DM can change the time of day' });
        return;
      }

      const outcome = await switchVibe(io, socket.campaignId, socket.userId, data.period);
      if (!outcome.ok) {
        socket.emit('error', { message: outcome.error });
        return;
      }
    } catch (error) {
      logger.error('vibe.update failed', { err: error });
      socket.emit('error', { message: 'Failed to change the time of day.' });
    }
  });
}
