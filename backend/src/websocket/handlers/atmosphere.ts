// ============================================
// Atmosphere handlers: atmosphere.effect.set / atmosphere.audio.set, and the
// now-playing state (services/nowPlaying.ts): atmosphere.control (the GM's),
// atmosphere.queue (the queue; players too, where the GM allows), atmosphere.track.ended, atmosphere.listening, atmosphere.state.request
// ============================================

import { Server } from 'socket.io';
import { AuthenticatedSocket } from '../auth';
import logger from '../../utils/logger';
import { ATMOSPHERE_EFFECTS, applyAtmosphereEffect, setCampaignAmbientAudio } from '../../services/atmosphereAudio';
import { withinCeiling } from '../shared';
import { campaignSockets } from '../utils';
import { activateMood, changeQueue, controlNowPlaying, playPlaylist, playYouTube, retintMood, sendNowPlaying, trackEnded, type ControlAction, type QueueRequest } from '../../services/nowPlaying';

const CONTROL_ACTIONS: readonly ControlAction[] = ['pause', 'resume', 'next', 'previous', 'volume', 'crossfade', 'shuffle', 'stop', 'seek'];

/**
 * Tell the campaign's GM sockets how many players hear the music: a player
 * listens when any of their pages has sound unlocked (atmosphere.listening).
 */
async function tellListeners(io: Server, campaignId: string): Promise<void> {
  const sockets = await campaignSockets(io, campaignId);
  const players = new Map<string, boolean>();
  for (const s of sockets) {
    const live = s as unknown as AuthenticatedSocket;
    if (live.role === 'GM' || !live.userId) continue;
    players.set(live.userId, players.get(live.userId) === true || live.audioUnlocked === true);
  }
  const listening = [...players.values()].filter(Boolean).length;
  const counts = { listening, notListening: players.size - listening };
  for (const s of sockets) if ((s as unknown as AuthenticatedSocket).role === 'GM') s.emit('atmosphere.listeners', counts);
}

export function registerAtmosphereHandlers(io: Server, socket: AuthenticatedSocket): void {
  /**
   * ATMOSPHERE.EFFECT.SET — GM sets a visual particle overlay on the map canvas.
   * Valid: 'rain' | 'mist' | 'leaves' | 'sparkles' | 'snow' | 'wind' | null (clear)
   */
  socket.on('atmosphere.effect.set', async (data: { effect: string | null }) => {
    try {
      if (!socket.campaignId) return;
      if (!withinCeiling(socket, 'atmosphere.effect.set')) return;

      if (socket.role !== 'GM') {
        socket.emit('error', { message: 'Only the DM can set atmosphere effects' });
        return;
      }

      const effect = data.effect === null || (ATMOSPHERE_EFFECTS as readonly string[]).includes(data.effect)
        ? data.effect
        : null;

      await applyAtmosphereEffect(io, socket.campaignId, socket.userId, effect);
    } catch (error) {
      logger.error('atmosphere.effect.set failed', { err: error });
      socket.emit('error', { message: 'Failed to set atmosphere effect.' });
    }
  });

  /**
   * ATMOSPHERE.AUDIO.SET — GM queues or stops ambient audio for all players.
   * assetId: UUID of an AUDIO asset, or null to stop.
   *
   * Setting a track is what opens it to the campaign: the read rule lets a
   * member fetch whatever their campaign is playing, because the sound is not
   * relayed through here, each player's browser fetches the file itself. So
   * this handler asks the same question the serving route asks, of the GM. A
   * track the GM cannot read answers the same as one that does not exist, so
   * the reply cannot be used to discover which ids are real.
   */
  socket.on('atmosphere.audio.set', async (data: { assetId: string | null; volume?: number; loop?: boolean }) => {
    try {
      if (!socket.campaignId || !socket.userId) return;
      if (!withinCeiling(socket, 'atmosphere.audio.set')) return;

      if (socket.role !== 'GM') {
        socket.emit('error', { message: 'Only the DM can control ambient audio' });
        return;
      }

      const result = await setCampaignAmbientAudio(io, socket.campaignId, socket.userId, data.assetId ?? null, {
        volume: data.volume,
        loop: data.loop,
      });
      if (!result.ok) {
        socket.emit('error', { message: result.message ?? 'Failed to set atmosphere audio' });
      }
    } catch (error) {
      logger.error('atmosphere.audio.set failed', { err: error });
      socket.emit('error', { message: 'Failed to set atmosphere audio.' });
    }
  });

  /**
   * ATMOSPHERE.CONTROL — the GM plays a playlist, puts a mood in force or works the player.
   * { action: 'play', playlistId } | { action: 'mood', moodId } (null ends the mood's tint)
   * | { action: 'youtube', videoId, title } (Mistwarden: refused unless the instance has YouTube on)
   * | { action: 'pause' | 'resume' | 'next' | 'previous' } | { action: 'stop' } (stops and clears the queue)
   * | { action: 'volume', value: 0..1 } | { action: 'crossfade', value: seconds } | { action: 'shuffle', value: boolean }
   * | { action: 'seek', value: seconds } (the same item from there, playing or paused).
   * Answered with atmosphere.state to the room.
   */
  socket.on('atmosphere.control', async (data: { action?: unknown; playlistId?: unknown; moodId?: unknown; value?: unknown; videoId?: unknown; title?: unknown }) => {
    try {
      if (!socket.campaignId || !socket.userId) return;
      if (!withinCeiling(socket, 'atmosphere.control')) return;

      if (socket.role !== 'GM') {
        socket.emit('error', { message: 'Only the DM can control ambient audio' });
        return;
      }

      const action = data?.action;
      const outcome = action === 'play'
        ? typeof data.playlistId === 'string'
          ? await playPlaylist(io, socket.campaignId, socket.userId, data.playlistId)
          : { ok: false as const, message: 'playlistId is required' }
        : action === 'youtube'
          ? await playYouTube(io, socket.campaignId, socket.userId, { videoId: data.videoId, title: data.title })
        : action === 'mood'
          ? typeof data.moodId === 'string'
            ? await activateMood(io, socket.campaignId, socket.userId, data.moodId)
            : data.moodId === null
              ? { ok: true as const, state: await retintMood(io, socket.campaignId, socket.userId, null, null) }
              : { ok: false as const, message: 'moodId is required' }
        : CONTROL_ACTIONS.includes(action as ControlAction)
          ? await controlNowPlaying(io, socket.campaignId, socket.userId, action as ControlAction, data.value)
          : { ok: false as const, message: 'Unknown atmosphere action' };
      if (!outcome.ok) socket.emit('error', { message: outcome.message });
      // Done, with something for the GM to know: sent the way refusals are, so the page shows it.
      else if ('notice' in outcome && outcome.notice) socket.emit('error', { message: outcome.notice });
    } catch (error) {
      logger.error('atmosphere.control failed', { err: error });
      socket.emit('error', { message: 'Failed to control atmosphere audio.' });
    }
  });

  /**
   * ATMOSPHERE.QUEUE — add to, take from, reorder or open the music queue (Mistwarden).
   * { action: 'add', assetId } | { action: 'add', videoId, title? }
   * with at: 'next' | 'end'; { action: 'remove', itemId }; { action: 'move', itemId, toIndex } (GM);
   * { action: 'players', value } (GM: players may add). Who may do what is checked in changeQueue.
   * Answered with atmosphere.state to the room, or error to the sender.
   */
  socket.on('atmosphere.queue', async (data: QueueRequest) => {
    try {
      if (!socket.campaignId || !socket.userId) return;
      if (!withinCeiling(socket, 'atmosphere.queue')) return;
      const outcome = await changeQueue(io, socket.campaignId, socket.userId, socket.role === 'GM', (data && typeof data === 'object' ? data : {}) as QueueRequest);
      if (!outcome.ok) socket.emit('error', { message: outcome.message });
    } catch (error) {
      logger.error('atmosphere.queue failed', { err: error });
      socket.emit('error', { message: 'Failed to change the queue.' });
    }
  });

  /**
   * ATMOSPHERE.TRACK.ENDED — any member's player finished the track { version, assetId } or video { version, videoId }.
   * The server moves on only for the current version and track; others are ignored.
   */
  socket.on('atmosphere.track.ended', async (data: { version?: unknown; assetId?: unknown; videoId?: unknown }) => {
    try {
      if (!socket.campaignId || !socket.userId) return;
      if (!withinCeiling(socket, 'atmosphere.track.ended')) return;
      await trackEnded(io, socket.campaignId, { version: data?.version, assetId: data?.assetId, videoId: data?.videoId });
    } catch (error) {
      logger.error('atmosphere.track.ended failed', { err: error });
    }
  });

  /** ATMOSPHERE.LISTENING — a member's page says whether its sound is unlocked { unlocked }. */
  socket.on('atmosphere.listening', async (data: { unlocked?: unknown }) => {
    try {
      if (!socket.campaignId) return;
      if (!withinCeiling(socket, 'atmosphere.listening')) return;
      socket.audioUnlocked = data?.unlocked === true;
      await tellListeners(io, socket.campaignId);
    } catch (error) {
      logger.error('atmosphere.listening failed', { err: error });
    }
  });

  /** ATMOSPHERE.STATE.REQUEST — a member asks for the now-playing state and the server's clock, after joining or waking. */
  socket.on('atmosphere.state.request', async () => {
    try {
      if (!socket.campaignId) return;
      if (!withinCeiling(socket, 'atmosphere.state.request')) return;
      await sendNowPlaying(socket, socket.campaignId);
      if (socket.role === 'GM') await tellListeners(io, socket.campaignId);
    } catch (error) {
      logger.error('atmosphere.state.request failed', { err: error });
    }
  });

  // A page that leaves no longer listens; recounted once it has left the room.
  socket.on('disconnect', () => {
    if (socket.campaignId) void tellListeners(io, socket.campaignId).catch(() => undefined);
  });
}
