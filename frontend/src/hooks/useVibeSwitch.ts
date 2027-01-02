import { useEffect, useRef, useState } from 'react';
import { useWebSocket } from '@/contexts/WebSocketContext';

/**
 * The DM's switch of the time of day, in the top bar's card (VibeTracker). Nothing changes here: the
 * period in force is what the server's `vibe.updated` says, so a refused
 * switch keeps the old one.
 */
export function useVibeSwitch(currentVibe: string | null | undefined) {
  const { socket } = useWebSocket();
  const [isSwitching, setIsSwitching] = useState(false);
  const debounce = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Closed meanwhile, there is nothing left to allow again.
  useEffect(() => () => clearTimeout(debounce.current), []);

  const change = (periodName: string) => {
    if (isSwitching || periodName === currentVibe || !socket) return;
    setIsSwitching(true);
    try {
      // Emit via WebSocket — backend validates, broadcasts vibe.updated to all clients
      // MapCanvas listens for vibe.updated and calls updateVibe() in CampaignContext
      socket.emitVibeUpdate({ period: periodName });
    } finally {
      // Allow another switch after a brief debounce
      debounce.current = setTimeout(() => setIsSwitching(false), 500);
    }
  };

  return { change };
}
