import { useState } from 'react';
import { useWebSocket } from '@/contexts/WebSocketContext';

/**
 * The DM's switch of the time of day, shared by the Session panel
 * (VibeTracker) and the top bar (TimeOfDayMenu). Nothing changes here: the
 * period in force is what the server's `vibe.updated` says, so a refused
 * switch keeps the old one.
 */
export function useVibeSwitch(currentVibe: string | null | undefined) {
  const { socket } = useWebSocket();
  const [isSwitching, setIsSwitching] = useState(false);

  const change = (periodName: string) => {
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

  return { change, isSwitching };
}
