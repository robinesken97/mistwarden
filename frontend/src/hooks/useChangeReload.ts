import { useEffect, useRef } from 'react';
import { useWebSocket } from '@/contexts/WebSocketContext';

const LISTEN = { 'documents.changed': 'onDocumentsChanged', 'gallery.changed': 'onGalleryChanged' } as const;

/** How long the events must pause before the list is read: filing a whole folder sends one per item. */
export const CHANGE_RELOAD_MS = 300;

/** Runs `reload` once after `event` says this campaign's list changed; none for another campaign, or without one. */
export function useChangeReload(event: keyof typeof LISTEN, campaignId: string | undefined, reload: () => void): void {
  const { socket } = useWebSocket();
  const latest = useRef(reload);
  latest.current = reload;
  useEffect(() => {
    if (!socket || !campaignId) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onChanged = (data: { campaignId: string }) => {
      if (data.campaignId !== campaignId) return;
      clearTimeout(timer);
      timer = setTimeout(() => latest.current(), CHANGE_RELOAD_MS);
    };
    socket[LISTEN[event]](onChanged);
    return () => {
      clearTimeout(timer);
      socket.off(event, onChanged);
    };
  }, [socket, event, campaignId]);
}
