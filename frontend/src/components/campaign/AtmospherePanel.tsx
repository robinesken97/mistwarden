/**
 * AtmospherePanel
 * Atmosphere & Immersion
 *
 * Slide-over panel. The GM's provides:
 *   1. The Now playing card and the queue under it (AtmosphereMusic, Mistwarden)
 *   2. Moods: tint, weather and playlist in one tap (AtmosphereMoods, Mistwarden)
 *   3. The playlists (AtmosphereMusic)
 *   4. The weather (particle overlay: rain, mist, leaves, sparkles, snow, wind)
 *
 * A player's (Mistwarden) shows what plays and the queue, read-only, and
 * adding to the queue while the GM lets players add.
 *
 * Emits atmosphere.effect.set, atmosphere.control and atmosphere.queue WebSocket events.
 * AtmospherePlayer (mounted at CampaignPage level) handles the echo back
 * from the server for all clients.
 */

import { Cloud } from 'lucide-react';
import SlideOver, { SlideOverClose, useSlideOverTitleId } from '@/components/ui/SlideOver';
import { PanelHeader } from '@/components/ui/PanelHeader';
import { useCampaign } from '@/contexts/CampaignContext';
import { useAuth } from '@/contexts/AuthContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useAtmosphereStore } from '@/stores/atmosphereStore';
import { MusicSources, NowPlayingCard, QueueList } from './AtmosphereMusic';
import { MoodGrid, WeatherPills, useMoods } from './AtmosphereMoods';
import { BlockHeader } from '@/components/ui/Block';

// ============================================
// Props
// ============================================

interface AtmospherePanelProps {
  isOpen: boolean;
  onClose: () => void;
}

// ============================================
// Component
// ============================================

/** The head: the shared tall panel head (tile, title, line under it) with the dialogs' X; its 24 px sides are the body's, so the tile starts on the body's left line and the X's ink ends on its right line; it names the dialog. The line's own -5 px bottom margin is dropped so the tile and the X stand on the middle of the two lines' ink. */
function AtmosphereHead({ subtitle }: { subtitle: string }) {
  const titleId = useSlideOverTitleId();
  return <PanelHeader icon={Cloud} title="Atmosphere" titleId={titleId} subtitle={subtitle} actions={<SlideOverClose />} className="sticky top-0 z-10 bg-soft-cream px-6! [&_p]:mb-0" />;
}

export default function AtmospherePanel({ isOpen, onClose }: AtmospherePanelProps) {
  const { campaign, activeAtmosphereEffect, userRole } = useCampaign();
  const isGM = userRole === 'GM';
  const playersMayQueue = useAtmosphereStore((s) => !!s.nowPlaying?.playersMayQueue);
  const { user } = useAuth();
  const { socket } = useWebSocket();
  const moodList = useMoods(isOpen && isGM ? campaign?.id : undefined);
  const moodId = useAtmosphereStore((s) => s.nowPlaying?.mood?.id ?? null);
  const moodName = moodList.moods?.find((m) => m.id === moodId)?.name ?? null;

  // ============================================
  // Handlers
  // ============================================

  // The chosen weather again clears it, as before the pills.
  const handleEffectSelect = (effectId: string | null) => {
    socket?.emitAtmosphereEffectSet({ effect: effectId === activeAtmosphereEffect ? null : effectId });
  };

  // ============================================
  // Render
  // ============================================

  return (
    <SlideOver
      open={isOpen}
      onClose={onClose}
      className="max-w-md bg-soft-cream border-l border-moss-green/20 shadow-2xl overflow-y-auto"
    >
      {/* Header */}
      <AtmosphereHead subtitle={isGM ? 'Moods, music and weather' : 'The music at the table'} />

      {isGM ? (
      <div className="p-6 space-y-6">

        <NowPlayingCard moodName={moodName} />

        <QueueList isGM userId={user?.id} />

        {isOpen && campaign && <MoodGrid campaignId={campaign.id} {...moodList} />}

        {/* Music (Mistwarden): the playlists, and YouTube where the server allows it */}
        <section>
          <BlockHeader tone="sub" className="mb-(--sub-gap)">Music</BlockHeader>
          {isOpen && campaign && <MusicSources campaignId={campaign.id} userId={user?.id} />}
        </section>

        {/* Weather: the particle overlay on its own */}
        <section>
          <BlockHeader tone="sub" className="mb-(--sub-gap)">Weather</BlockHeader>
          <WeatherPills label="Weather" value={activeAtmosphereEffect} onChange={handleEffectSelect} />
        </section>

        {/* Info note */}
        <div className="p-3 rounded-lg bg-moss-green/5 border border-moss-green/15">
          <p className="text-xs text-stone-gray">
            Moods, weather and music sync to all players in real time, and the music goes on when your page is closed. Each player taps Sound on once; they can turn their own device down. Atmosphere state is restored when players rejoin.
          </p>
        </div>

      </div>
      ) : (
      <div className="p-6 space-y-6">
        <NowPlayingCard readOnly />
        <QueueList isGM={false} userId={user?.id} />
        {playersMayQueue && isOpen && campaign && (
          <section>
            <BlockHeader tone="sub" className="mb-(--sub-gap)">Add to the queue</BlockHeader>
            <MusicSources campaignId={campaign.id} userId={user?.id} forPlayer />
          </section>
        )}
      </div>
      )}
    </SlideOver>
  );
}
