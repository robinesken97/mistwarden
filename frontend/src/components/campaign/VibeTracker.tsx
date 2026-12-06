/**
 * Time of Day (the vibe tracker; code, data and events keep the vibe name)
 *
 * Displays the current time-of-day period and lets the GM switch between periods.
 * All users see the current period indicator; only the GM can change it or configure periods.
 * Visual effects (CSS filter + hue overlay) are applied to the MapCanvas separately.
 */

import { useState } from 'react';
import { Settings, Sun, Moon, Sunset, Sunrise, Clock } from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import ConfigureVibeModal from '@/components/campaign/ConfigureVibeModal';
import { SEGMENT_BUTTON, SEGMENT_OFF, SEGMENT_ON, SEGMENT_TRACK } from '@/components/ui/ChoiceSegments';

// ============================================
// Period icon helper
// ============================================

function getPeriodIcon(periodName: string) {
  const name = periodName.toLowerCase();
  if (name === 'dawn') return <Sunrise className="w-4 h-4" />;
  if (name === 'day') return <Sun className="w-4 h-4" />;
  if (name === 'dusk') return <Sunset className="w-4 h-4" />;
  if (name === 'night') return <Moon className="w-4 h-4" />;
  return <Clock className="w-4 h-4" />;
}

// ============================================
// Main Component
// ============================================

export default function VibeTracker() {
  const { campaign, userRole, currentVibe } = useCampaign();
  const { socket } = useWebSocket();
  const [isConfigureOpen, setIsConfigureOpen] = useState(false);
  const [isSwitching, setIsSwitching] = useState(false);

  const periods = campaign?.vibeSettings?.periods ?? [];
  const activePeriod = periods.find((p) => p.name === currentVibe);
  // The server refuses a period change while the tracker is off, and treats a
  // missing flag as on; offering the buttons anyway only produced that refusal.
  const vibeEnabled = campaign?.vibeSettings?.enabled !== false;

  // ============================================
  // Period Change (GM only)
  // ============================================

  const handleChangePeriod = async (periodName: string) => {
    if (isSwitching || periodName === currentVibe || !socket) return;
    setIsSwitching(true);
    try {
      // Emit via WebSocket — backend validates, broadcasts vibe.updated to all clients
      // MapCanvas listens for vibe.updated and calls updateVibe() in CampaignContext
      socket.emitVibeUpdate({ period: periodName });
    } finally {
      // Allow another switch after a brief debounce
      setTimeout(() => setIsSwitching(false), 500);
    }
  };

  // ============================================
  // Render
  // ============================================

  return (
    <>
      <div className="space-y-3">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sun className="w-4 h-4 text-accent-ink" />
            <h3 className="text-sm font-semibold text-brand-ink">Time of Day</h3>
          </div>

          {userRole === 'GM' && (
            <button
              onClick={() => setIsConfigureOpen(true)}
              className="touch-target inline-flex items-center justify-center p-1.5 rounded-lg hover:bg-moss-green/10 transition-colors text-stone-gray hover:text-brand-ink"
              title="Configure periods"
              aria-label="Configure periods"
            >
              <Settings className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Current Period Indicator — visible to all users */}
        <div className="flex items-center gap-2.5 p-2.5 rounded-lg bg-parchment/60 border border-moss-green/15">
          {activePeriod ? (
            <>
              <div
                className="w-4 h-4 rounded-full shrink-0 ring-1 ring-ink/40"
                style={{ backgroundColor: activePeriod.hue }}
              />
              <div className="flex items-center gap-2 text-stone-gray">
                {getPeriodIcon(activePeriod.name)}
                <span className="text-sm font-medium capitalize">{activePeriod.name}</span>
              </div>
            </>
          ) : (
            <div className="flex items-center gap-2 text-warm-gray">
              <Clock className="w-4 h-4" />
              <span className="text-sm italic">No time of day set</span>
            </div>
          )}
        </div>

        {/* With the tracker off, saving the period editor turns it on. */}
        {userRole === 'GM' && !vibeEnabled && (
          <p className="text-xs text-warm-gray">
            Time of Day is off for this campaign. Open the period editor
            with the gear above and save its periods to turn it on.
          </p>
        )}

        {/* Period Selection Grid — GM only, while the tracker is on */}
        {userRole === 'GM' && vibeEnabled && periods.length > 0 && (
          <div className={`grid grid-cols-2 ${SEGMENT_TRACK}`}>
            {periods.map((period) => {
              const isActive = currentVibe === period.name;
              return (
                <button
                  key={period.name}
                  onClick={() => handleChangePeriod(period.name)}
                  disabled={isSwitching}
                  title={`Set time of day to ${period.name}`}
                  aria-pressed={isActive}
                  className={`${SEGMENT_BUTTON} ${isActive ? SEGMENT_ON : SEGMENT_OFF}`}
                >
                  <div
                    className="w-3.5 h-3.5 rounded-full shrink-0 ring-1 ring-ink/40"
                    style={{ backgroundColor: period.hue }}
                  />
                  <span className="min-w-0 flex-1 text-left capitalize truncate">{period.name}</span>
                  {isActive && (
                    <span className="ml-auto w-1.5 h-1.5 rounded-full bg-moss-green shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Player-only hint when no vibe is set */}
        {userRole !== 'GM' && !currentVibe && (
          <p className="text-xs text-warm-gray text-center italic">
            Waiting for the GM to set the scene...
          </p>
        )}
      </div>

      {/* Configure Modal */}
      {isConfigureOpen && (
        <ConfigureVibeModal onClose={() => setIsConfigureOpen(false)} />
      )}
    </>
  );
}
