// Modified for Mistwarden on 2026-12-05: plays the server's now-playing state (rewritten)
/**
 * AtmospherePlayer
 * Ambient Audio
 *
 * Mounts once at the CampaignPage level so audio persists regardless of panel
 * open state. Plays what the server says the table is playing
 * (atmosphere.state) through AtmosphereEngine, and shows the Sound on pill
 * while the browser will not play until a tap.
 *
 * Responsibilities:
 * - Ask for the state and the server's clock on every join and when the page
 *   is shown again; hand each state to the engine (stores/atmosphereStore)
 * - Tell the server when a track ends here, which moves the table on
 *   (Mistwarden: the GM's page is no longer needed for that)
 * - Tell the server whether this page's sound is on, for the GM's count
 * - Listen for atmosphere.effect.updated and update CampaignContext
 * - Show the YouTube player card while the table plays a YouTube video
 *   (AtmosphereYouTube, Mistwarden); the Sound on pill starts it too
 */

import { useEffect, useRef } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useAtmosphereStore } from '@/stores/atmosphereStore';
import { AtmosphereEngine } from './atmosphereEngine';
import AtmosphereYouTube from './AtmosphereYouTube';
import { UNDER_HEADER_CLASS } from '@/constants/layout';
import type { AtmosphereEffectUpdatedBroadcast, AtmosphereListenersBroadcast, AtmosphereStateBroadcast } from '@/types';

export default function AtmospherePlayer() {
  const { userRole, updateAtmosphereEffect } = useCampaign();
  const { socket, joinedEpoch } = useWebSocket();
  const engineRef = useRef<AtmosphereEngine | null>(null);
  const nowPlaying = useAtmosphereStore((s) => s.nowPlaying);
  const clockOffset = useAtmosphereStore((s) => s.clockOffset);
  const blocked = useAtmosphereStore((s) => s.blocked);
  const youtubeBlocked = useAtmosphereStore((s) => s.youtubeBlocked);

  // The engine and its two elements, once.
  useEffect(() => {
    const store = useAtmosphereStore.getState();
    const engine = new AtmosphereEngine({
      makeAudio: () => new Audio(),
      onEnded: (report) => socket?.emitAtmosphereTrackEnded(report),
      onBlocked: (isBlocked) => {
        store.setBlocked(isBlocked);
        socket?.emitAtmosphereListening(engine.unlocked);
      },
      onDuration: store.setDuration,
    });
    engineRef.current = engine;
    const { nowPlaying: known, clockOffset: offset } = useAtmosphereStore.getState();
    if (known) engine.update(known, offset);

    // Any tap or key on the page turns the sound on, as the pill does.
    const unlock = () => {
      if (engine.unlocked) return;
      void engine.unlock().then((ok) => socket?.emitAtmosphereListening(ok));
    };
    const events = ['click', 'touchend', 'keydown'] as const;
    for (const e of events) document.addEventListener(e, unlock, true);

    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      socket?.emitAtmosphereStateRequest();
      engine.wake();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      for (const e of events) document.removeEventListener(e, unlock, true);
      document.removeEventListener('visibilitychange', onVisible);
      engine.dispose();
      engineRef.current = null;
    };
  }, [socket]);

  // Nothing of one campaign's music is left for the next.
  useEffect(() => () => useAtmosphereStore.getState().reset(), []);

  useEffect(() => {
    if (!socket) return;
    const onState = (data: AtmosphereStateBroadcast) => useAtmosphereStore.getState().setNowPlaying(data.state, data.serverNow);
    const onListeners = (data: AtmosphereListenersBroadcast) => useAtmosphereStore.getState().setListeners(data);
    socket.onAtmosphereState(onState);
    socket.onAtmosphereListeners(onListeners);
    return () => {
      socket.off('atmosphere.state', onState);
      socket.off('atmosphere.listeners', onListeners);
    };
  }, [socket]);

  // The state and the server's clock, on every join (the first and after a drop), and in a new role: the DM's has every title.
  useEffect(() => {
    if (!socket || joinedEpoch === 0) return;
    socket.emitAtmosphereStateRequest();
    if (engineRef.current) socket.emitAtmosphereListening(engineRef.current.unlocked);
  }, [socket, joinedEpoch, userRole]);

  useEffect(() => {
    engineRef.current?.update(nowPlaying, clockOffset);
  }, [nowPlaying, clockOffset]);

  // ============================================
  // WebSocket: atmosphere.effect.updated
  // ============================================

  useEffect(() => {
    if (!socket) return;

    const handleEffectUpdated = (data: AtmosphereEffectUpdatedBroadcast) => {
      updateAtmosphereEffect(data.effect);
    };

    socket.onAtmosphereEffectUpdated(handleEffectUpdated);
    return () => socket.off('atmosphere.effect.updated', handleEffectUpdated);
  }, [socket, updateAtmosphereEffect]);

  const playing = !!nowPlaying?.assetId && nowPlaying.pausedAt === null;
  const playingVideo = nowPlaying?.source === 'youtube' && !!nowPlaying.videoId && nowPlaying.pausedAt === null;
  const youtube = <AtmosphereYouTube fromGM={userRole === 'GM'} />;
  if (!(blocked && playing) && !(youtubeBlocked && playingVideo)) return youtube;

  // The browser waits for a tap: one tap here starts both players (and the
  // YouTube player, whose own listener hears the same tap).
  return (
    <>
    {youtube}
    <div
      role="status"
      className={`fixed left-1/2 ${UNDER_HEADER_CLASS} z-[60] flex -translate-x-1/2 items-center gap-u12 whitespace-nowrap rounded-full border border-float-edge bg-paper py-u8 pr-u8 pl-u16 font-semibold text-ink shadow-lg`}
    >
      <VolumeX className="size-[18px] shrink-0 text-ink-muted" aria-hidden="true" />
      <span className="[text-box:trim-both_cap_alphabetic]">{userRole === 'GM' ? 'Music is playing.' : 'The DM is playing music.'}</span>
      <button
        type="button"
        onClick={() => { void engineRef.current?.unlock().then((ok) => socket?.emitAtmosphereListening(ok)); }}
        className="touch-hit inline-flex h-9 items-center gap-1.5 rounded-full bg-brand px-u12 text-sm font-semibold text-brand-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        <Volume2 className="size-4" aria-hidden="true" />
        <span className="[text-box:trim-both_cap_alphabetic]">Sound on</span>
      </button>
    </div>
    </>
  );
}
