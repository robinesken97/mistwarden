// ============================================
// Session Panels: Log, Initiative, Notes, Handouts and Session
//
// All five stay mounted, and the ones not open are hidden with
// `invisible` (visibility: hidden) rather than unmounted or
// display: none. This preserves the log, what is typed and the socket
// listeners across tab switches, and keeps hidden panels' layout
// measurable.
//
// Which one is open is the game store's `sessionTab`, which the wide
// layout's tab column (DesktopTable) and the compact layout's bar set.
// Each panel fills the box it is drawn
// in, so that box is `position: relative` with a height of its own.
//
// On the desktop each panel is a tab panel named by its tab in the rail.
// The compact layout's bar has buttons, not tabs, and none for Notes and
// Session, which More opens, so there each panel is a group with its own
// name.
// ============================================

import { useEffect } from 'react';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useAuth } from '@/contexts/AuthContext';
import { useGameStore } from '@/stores/gameStore';
import { useCompactLayout } from '@/contexts/LayoutContext';
import { useTableChrome } from '@/stores/tableChromeStore';
import { cn } from '@/utils/cn';
import { type SessionTab } from './sessionTabs';
import LogPanel from './log/LogPanel';
import HandoutsPanel from './HandoutsPanel';
import VibeTracker from './VibeTracker';
import InitiativeTracker from './InitiativeTracker';
import SessionControls from './SessionControls';
import SessionHistory from './SessionHistory';
import PersonalNotes from './PersonalNotes';
import type { ChatMessageBroadcast } from '@/types';

/**
 * Count chat messages that arrive while the log is not on screen, as the
 * game store's `unreadChat`, the Log tab's badge. LogPanel stays mounted
 * and handles the messages themselves; this listener only keeps the count.
 */
function useUnreadChatCount() {
  const { socket } = useWebSocket();
  const { user } = useAuth();

  useEffect(() => {
    if (!socket) return;

    const handleChatMessage = (data: ChatMessageBroadcast) => {
      if (user && data.userId === user.id) return; // own messages aren't "unread"
      useGameStore.getState().countUnreadChat();
    };

    socket.onChatMessage(handleChatMessage);
    return () => {
      socket.off('chat.message', handleChatMessage);
    };
  }, [socket, user]);
}

export default function SessionPanels() {
  const activeTab = useGameStore((s) => s.sessionTab);
  const compact = useCompactLayout();
  // The panel head's place for Handouts' list toggle, while its tab is the one shown.
  const handoutsHead = useTableChrome((s) => (s.panelHeader?.tab === 'handouts' ? s.panelHeader.el : null));
  useUnreadChatCount();

  /** What a panel is: a tab panel named by its tab, in the column, the dock or the top bar. */
  const panel = (tab: SessionTab) => ({ role: 'tabpanel', 'aria-labelledby': `session-tab-${tab}` });

  // Content starts under the panel's 16 px title on every layout; narrow ones keep a little less room above and below.
  const pad = compact ? 'px-4 py-2' : 'p-4';
  // A panel that scrolls inside itself clips what is taller than it: the
  // four not shown stay in the page, only invisible, and one taller than the
  // sheet made the sheet itself scroll on past its content, whichever tab was
  // open. Initiative and Session scroll as a whole instead.
  const clipped = 'overflow-hidden';

  return (
    <>
      <div
        id="session-tabpanel-log"
        data-tour="panel-log"
        {...panel('log')}
        // No padding of its own: the list and the foot bring theirs, and the foot's rule runs from edge to edge.
        className={cn('absolute inset-0', clipped, activeTab === 'log' ? 'animate-fade-in' : 'invisible')}
      >
        <LogPanel />
      </div>

      <div
        id="session-tabpanel-initiative"
        data-tour="panel-initiative"
        {...panel('initiative')}
        className={cn(
          // scroll-py: a control focused at the edge scrolls in with its focus ring.
          'absolute inset-0 p-4 overflow-y-auto scroll-py-u8',
          activeTab === 'initiative' ? 'animate-fade-in' : 'invisible'
        )}
      >
        <InitiativeTracker />
      </div>

      <div
        id="session-tabpanel-notes"
        {...panel('notes')}
        className={cn(
          'absolute inset-0', pad, clipped,
          activeTab === 'notes' ? 'animate-fade-in' : 'invisible'
        )}
      >
        <PersonalNotes />
      </div>

      <div
        id="session-tabpanel-handouts"
        data-tour="panel-handouts"
        {...panel('handouts')}
        // No padding of its own: the search row stays put and the list scrolls under it (LibraryScroll), as Scenes'.
        className={cn('absolute inset-0', clipped, activeTab === 'handouts' ? 'animate-fade-in' : 'invisible')}
      >
        <HandoutsPanel headSlot={handoutsHead} />
      </div>

      <div
        id="session-tabpanel-session"
        data-tour="panel-session"
        {...panel('session')}
        className={cn(
          'absolute inset-0 p-4 overflow-y-auto scroll-py-u8 space-y-4',
          activeTab === 'session' ? 'animate-fade-in' : 'invisible'
        )}
      >
        <VibeTracker />
        {/* SessionControls renders nothing for players */}
        <SessionControls />
        {/* Everyone: the notes the GM wrote when each session ended */}
        <SessionHistory />
      </div>
    </>
  );
}
