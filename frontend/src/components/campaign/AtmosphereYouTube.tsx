// Added for Mistwarden on 2026-12-05.
// ============================================
// The YouTube player card every member sees while the table plays a YouTube
// video: YouTube's own player, 200 by 200 CSS pixels, never hidden, moved
// off screen or faded, as YouTube's terms require; it may show ads, which
// nothing here blocks or skips. Top right, left of the map's controls; on a
// phone, bottom left above the tab bar and the map's notices, clear of the
// controls on the right. It sits above the map (z-35) but below the top
// bar's menus, backdrops and panels (z-40 and up), so a menu or panel the
// member opens lies over it until it is closed.
//
// The player is made once per page by YouTube's API in a node React leaves
// alone, so a pause or a new volume never makes the frame again; a new
// video is loaded into the same player. youtubePlayer.ts keeps it with the
// table. A tap anywhere on the page (the Sound on pill too) starts it, as
// Safari wants a gesture before a video plays with sound.
// ============================================

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useAtmosphereStore } from '@/stores/atmosphereStore';
import { VIDEO_CARD_CLASS, CARD_COLUMN } from '@/constants/layout';
import { useTableChrome } from '@/stores/tableChromeStore';
import { useTableLayout } from '@/contexts/LayoutContext';
import { useStatBlockCards } from './map/statCardSlots';
import { cn } from '@/utils/cn';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { YOUTUBE_HOST, YouTubeSync, YT_STATE, loadYouTubeApi } from './youtubePlayer';
import { cardMotion, useMotionRef } from '@/components/ui/slideAway';

export const YOUTUBE_PLAYER_SIZE = 200;

export default function AtmosphereYouTube({ fromGM }: { fromGM: boolean }) {
  const { socket } = useWebSocket();
  const nowPlaying = useAtmosphereStore((s) => s.nowPlaying);
  const clockOffset = useAtmosphereStore((s) => s.clockOffset);
  const blocked = useAtmosphereStore((s) => s.youtubeBlocked);
  const host = useRef<HTMLDivElement>(null);
  const syncRef = useRef<YouTubeSync | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const videoId = nowPlaying?.source === 'youtube' ? nowPlaying.videoId : null;
  const shown = videoId !== null;
  const notices = useTableChrome((s) => s.notices);
  const rail = useTableChrome((s) => s.rail);
  const coverRight = useTableChrome((s) => s.mapCover.right);
  const block = useStatBlockCards((s) => s.cards.length > 0);
  const layout = useTableLayout();
  const sheetHead = useTableChrome((s) => s.sheetHead);
  const card = useRef<HTMLElement>(null);
  // With cards over the map the player takes its small form, the frame alone,
  // and leaves their place: above a phone's notices, else left of their column.
  // YouTube's terms keep it 200 px and uncovered.
  // An upright phone keeps the player's height free of cards (videoRoom), so it is whole on screen however many wait.
  // shortcut: beside a column, a second pinned stat block still reaches under it.
  const crowded = notices > 0 || (block && layout !== 'phone');
  const place = !crowded ? undefined : layout === 'phone'
    ? { bottom: `max(calc(118px + env(safe-area-inset-bottom)), ${notices + 8 + (sheetHead?.height ?? 0)}px)` }
    : { right: `calc(${coverRight + rail + 16}px + ${CARD_COLUMN.rem}rem + 0.5rem)` };

  // Its height, the line under it included when that shows.
  useLayoutEffect(() => {
    if (!shown || layout !== 'phone' || !card.current) return;
    useTableChrome.setState({ videoRoom: card.current.offsetHeight + 8 });
    return () => useTableChrome.setState({ videoRoom: 0 });
  }, [shown, layout, crowded, failure, blocked]);

  // The player, once the first video arrives; kept while the card is shown.
  useEffect(() => {
    if (!shown || !host.current) return;
    const store = useAtmosphereStore.getState();
    let disposed = false;
    let player: { destroy(): void } | null = null;
    const target = document.createElement('div');
    host.current.appendChild(target);
    loadYouTubeApi().then((YT) => {
      if (disposed) return;
      const made = new YT.Player(target, {
        host: YOUTUBE_HOST,
        width: YOUTUBE_PLAYER_SIZE,
        height: YOUTUBE_PLAYER_SIZE,
        playerVars: { playsinline: 1, rel: 0, origin: window.location.origin },
        events: {
          onReady: () => {
            if (disposed) return;
            const sync = new YouTubeSync(made, {
              onEnded: (report) => socket?.emitAtmosphereTrackEnded(report),
              onBlocked: (isBlocked) => store.setYouTubeBlocked(isBlocked),
              onDuration: store.setDuration,
            });
            syncRef.current = sync;
            const { nowPlaying: state, clockOffset: offset } = useAtmosphereStore.getState();
            sync.update(state, offset);
          },
          onStateChange: (e: { data: number }) => {
            if (e.data === YT_STATE.PLAYING) setFailure(null);
            syncRef.current?.stateChanged(e.data);
          },
          onAutoplayBlocked: () => syncRef.current?.autoplayBlocked(),
          // Never reported as ended: the GM picks what plays instead.
          onError: () => setFailure('YouTube will not play this video here.'),
        },
      });
      player = made;
    }, () => setFailure('The YouTube player could not be loaded.'));

    // Any tap or key on the page starts the video, as the Sound on pill does.
    const start = () => { if (useAtmosphereStore.getState().youtubeBlocked) syncRef.current?.start(); };
    const events = ['click', 'touchend', 'keydown'] as const;
    for (const e of events) document.addEventListener(e, start, true);

    return () => {
      disposed = true;
      for (const e of events) document.removeEventListener(e, start, true);
      syncRef.current?.dispose();
      syncRef.current = null;
      player?.destroy();
      target.remove();
      store.setYouTubeBlocked(false);
      setFailure(null);
    };
  }, [shown, socket]);

  useEffect(() => {
    syncRef.current?.update(nowPlaying, clockOffset);
  }, [nowPlaying, clockOffset]);

  const moved = useMotionRef(cardMotion.below, card);
  if (!shown) return null;

  return (
    <aside
      ref={moved}
      aria-label="YouTube player"
      className={`fixed z-35 w-[216px] rounded-2xl border border-float-edge bg-paper/95 p-2 shadow-lg ${VIDEO_CARD_CLASS}`}
      style={place}
    >
      {/* YouTube's API replaces a child of this box with its frame. */}
      <div ref={host} className="size-[200px] overflow-hidden rounded-lg bg-charcoal" />
      {/* The padding keeps descenders inside the truncating box; the margins take it back, so the gaps are to the capitals. */}
      <div className={cn('px-u8 pt-u12 pb-u8', crowded && !failure && !blocked && 'hidden')}>
        <p className="-my-1.5 truncate py-1.5 text-[1rem] font-semibold text-ink [text-box:trim-both_cap_alphabetic]">{nowPlaying?.title ?? 'YouTube video'}</p>
        {/* The one line that says why nothing plays wraps: it must be read whole. */}
        <p className={cn('-mb-1.5 mt-1.5 py-1.5 text-sm text-ink-muted [text-box:trim-both_cap_alphabetic]', !failure && 'truncate')}>
          {failure ?? (blocked ? 'Tap Sound on to play.' : fromGM ? 'For everyone' : 'From the DM')}
        </p>
      </div>
    </aside>
  );
}
