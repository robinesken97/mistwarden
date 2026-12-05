/**
 * AtmospherePanel
 * Atmosphere & Immersion
 *
 * GM-only slide-over panel. Provides:
 *   1. The Now playing card (AtmosphereMusic, Mistwarden)
 *   2. Moods: tint, weather and playlist in one tap (AtmosphereMoods, Mistwarden)
 *   3. The playlists (AtmosphereMusic)
 *   4. The weather (particle overlay: rain, mist, leaves, sparkles, snow, wind)
 *
 * Emits atmosphere.effect.set and atmosphere.control WebSocket events.
 * AtmospherePlayer (mounted at CampaignPage level) handles the echo back
 * from the server for all clients.
 */

import { Cloud } from 'lucide-react';
import SlideOver, { SlideOverClose, SlideOverTitle } from '@/components/ui/SlideOver';
import { useCampaign } from '@/contexts/CampaignContext';
import { useAuth } from '@/contexts/AuthContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useAtmosphereStore } from '@/stores/atmosphereStore';
import { MusicSources, NowPlayingCard } from './AtmosphereMusic';
import { MoodGrid, WeatherPills, useMoods } from './AtmosphereMoods';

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

export default function AtmospherePanel({ isOpen, onClose }: AtmospherePanelProps) {
  const { campaign, currentVibe, activeAtmosphereEffect } = useCampaign();
  const { user } = useAuth();
  const { socket } = useWebSocket();
  const moodList = useMoods(isOpen ? campaign?.id : undefined);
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
      <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 bg-soft-cream border-b border-moss-green/20">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-moss-green/10">
            <Cloud className="w-5 h-5 text-brand-ink" />
          </div>
          <div>
            <SlideOverTitle className="text-lg font-bold text-brand-ink">Atmosphere</SlideOverTitle>
            <p className="text-xs text-warm-gray">Moods, music and weather for the table</p>
          </div>
        </div>
        <SlideOverClose
          className="p-2 rounded-lg hover:bg-stone-gray/10 transition-colors"
          iconClassName="w-5 h-5 text-stone-gray"
        />
      </div>

      <div className="p-6 space-y-6">

        <NowPlayingCard currentVibe={currentVibe} moodName={moodName} />

        {isOpen && campaign && <MoodGrid campaignId={campaign.id} {...moodList} />}

        {/* Music (Mistwarden): the playlists, and YouTube where the server allows it */}
        <section>
          <h3 className="text-sm font-semibold text-brand-ink uppercase tracking-wide mb-3">
            Music
          </h3>
          {isOpen && campaign && <MusicSources campaignId={campaign.id} userId={user?.id} />}
        </section>

        {/* Weather: the particle overlay on its own */}
        <section>
          <h3 className="text-sm font-semibold text-brand-ink uppercase tracking-wide mb-3">
            Weather
          </h3>
          <WeatherPills label="Weather" value={activeAtmosphereEffect} onChange={handleEffectSelect} />
        </section>

        {/* Info note */}
        <div className="p-3 rounded-lg bg-moss-green/5 border border-moss-green/15">
          <p className="text-xs text-stone-gray">
            Moods, weather and music sync to all players in real time, and the music goes on when your page is closed. Each player taps Sound on once; they can turn their own device down. Atmosphere state is restored when players rejoin.
          </p>
        </div>

      </div>
    </SlideOver>
  );
}
