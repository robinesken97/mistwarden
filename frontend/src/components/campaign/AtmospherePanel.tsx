/**
 * AtmospherePanel
 * Atmosphere & Immersion
 *
 * GM-only slide-over panel. Provides:
 *   1. The Now playing card and the playlists (AtmosphereMusic, Mistwarden)
 *   2. Particle overlay selector (rain, mist, leaves, sparkles, snow)
 *
 * Emits atmosphere.effect.set and atmosphere.control WebSocket events.
 * AtmospherePlayer (mounted at CampaignPage level) handles the echo back
 * from the server for all clients.
 */

import {
  Cloud,
  CheckCircle,
  CloudRain,
  Wind,
  Leaf,
  Sparkles,
  Snowflake,
  Square,
} from 'lucide-react';
import SlideOver, { SlideOverClose, SlideOverTitle } from '@/components/ui/SlideOver';
import { useCampaign } from '@/contexts/CampaignContext';
import { useAuth } from '@/contexts/AuthContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { NowPlayingCard, PlaylistLibrary } from './AtmosphereMusic';

// ============================================
// Effect definitions
// ============================================

interface EffectOption {
  id: string;
  label: string;
  icon: React.ReactNode;
  description: string;
}

const EFFECT_OPTIONS: EffectOption[] = [
  { id: 'rain',     label: 'Rain',     icon: <CloudRain className="w-5 h-5" />,  description: 'Falling rain drops' },
  { id: 'mist',     label: 'Mist',     icon: <Cloud className="w-5 h-5" />,      description: 'Drifting fog banks' },
  { id: 'leaves',   label: 'Leaves',   icon: <Leaf className="w-5 h-5" />,       description: 'Falling autumn leaves' },
  { id: 'sparkles', label: 'Sparkles', icon: <Sparkles className="w-5 h-5" />,   description: 'Twinkling magic sparks' },
  { id: 'snow',     label: 'Snow',     icon: <Snowflake className="w-5 h-5" />,  description: 'Gentle snowfall' },
  { id: 'wind',     label: 'Wind',     icon: <Wind className="w-5 h-5" />,       description: 'Sweeping gusts of wind' },
];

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

  // ============================================
  // Handlers
  // ============================================

  const handleEffectSelect = (effectId: string | null) => {
    socket?.emitAtmosphereEffectSet({ effect: effectId });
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
            <p className="text-xs text-warm-gray">Visual effects + ambient audio</p>
          </div>
        </div>
        <SlideOverClose
          className="p-2 rounded-lg hover:bg-stone-gray/10 transition-colors"
          iconClassName="w-5 h-5 text-stone-gray"
        />
      </div>

      <div className="p-6 space-y-8">

        {/* Music (Mistwarden): what plays, and the playlists */}
        <div className="space-y-6">
          <NowPlayingCard currentVibe={currentVibe} />
          <section>
            <h3 className="text-sm font-semibold text-brand-ink uppercase tracking-wide mb-3">
              Music
            </h3>
            {isOpen && campaign && <PlaylistLibrary campaignId={campaign.id} userId={user?.id} />}
          </section>
        </div>

        {/* ============================================
            Section 1: Particle Overlay
            ============================================ */}
        <section>
          <h3 className="text-sm font-semibold text-brand-ink uppercase tracking-wide mb-3">
            Particle Overlay
          </h3>

          <div className="grid grid-cols-3 gap-2 mb-2">
            {EFFECT_OPTIONS.map((opt) => {
              const isActive = activeAtmosphereEffect === opt.id;
              return (
                <button
                  key={opt.id}
                  onClick={() => handleEffectSelect(isActive ? null : opt.id)}
                  title={opt.description}
                  className={`flex flex-col items-center gap-2 p-3 rounded-lg border-2 transition-all ${
                    isActive
                      ? 'border-moss-green bg-moss-green/10 text-brand-ink'
                      : 'border-moss-green/20 bg-parchment/50 text-stone-gray hover:border-moss-green/50 hover:bg-moss-green/5'
                  }`}
                >
                  {opt.icon}
                  <span className="text-xs font-medium">{opt.label}</span>
                  {isActive && (
                    <CheckCircle className="w-3 h-3 text-brand-ink" />
                  )}
                </button>
              );
            })}

            {/* "None" clear button */}
            <button
              onClick={() => handleEffectSelect(null)}
              title="No overlay"
              className={`flex flex-col items-center gap-2 p-3 rounded-lg border-2 transition-all ${
                !activeAtmosphereEffect
                  ? 'border-stone-gray/40 bg-stone-gray/10 text-stone-gray'
                  : 'border-moss-green/20 bg-parchment/50 text-stone-gray hover:border-stone-gray/40 hover:bg-stone-gray/5'
              }`}
            >
              <Square className="w-5 h-5" />
              <span className="text-xs font-medium">None</span>
            </button>
          </div>

          <p className="text-xs text-warm-gray">
            {activeAtmosphereEffect
              ? `Active: ${EFFECT_OPTIONS.find((o) => o.id === activeAtmosphereEffect)?.label ?? activeAtmosphereEffect}. Click again to clear.`
              : 'No overlay active. Click an effect to apply it to all players.'}
          </p>
        </section>

        {/* Info note */}
        <div className="p-3 rounded-lg bg-moss-green/5 border border-moss-green/15">
          <p className="text-xs text-stone-gray">
            Effects and music sync to all players in real time, and the music goes on when your page is closed. Each player taps Sound on once; they can turn their own device down. Atmosphere state is restored when players rejoin.
          </p>
        </div>

      </div>
    </SlideOver>
  );
}
