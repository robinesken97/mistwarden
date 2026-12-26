// Added for Mistwarden on 2026-12-23.
// ============================================
// The table's Log tab: rolls and messages in one list, the dice and the message box under it.
// Joins useLogStream with the log's parts; the head's eye and "..." go into the panel's header slot.
// ============================================

import { useCallback, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { OpenHitButton } from '@/components/sheet/target/hits';
import { useAuth } from '@/contexts/AuthContext';
import { useCampaign } from '@/contexts/CampaignContext';
import { useCompactLayout } from '@/contexts/LayoutContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useDiceMacros } from '@/hooks/useDiceMacros';
import { useLogStream } from '@/hooks/useLogStream';
import { useTableChrome } from '@/stores/tableChromeStore';
import { CampaignRole, CampaignStatus } from '@/types';
import { cn } from '@/utils/cn';
import LogList from './LogList';
import { useLogReroll } from './useLogReroll';
import { useLogSummon } from './useLogSummon';
import LogComposer, { type LogComposerHandle } from './foot/LogComposer';
import LogFoot from './foot/LogFoot';
import LogHeadActions from './foot/LogHeadActions';

export default function LogPanel() {
  const { socket, status } = useWebSocket();
  const { user } = useAuth();
  const { campaign, userRole } = useCampaign();
  const stream = useLogStream(campaign?.id);
  const saved = useDiceMacros(campaign?.id);
  // A paused table's players roll in this tab only, and a spectator not at all: neither rerolls.
  const off = userRole === CampaignRole.SPECTATOR || (campaign?.status === CampaignStatus.PAUSED && userRole !== CampaignRole.GM);
  const [flood, setFlood] = useState(false);
  const reroll = useLogReroll({ rolls: stream.rolls, user, campaign, socket, off, waiting: flood || status !== 'connected' });
  const summon = useLogSummon({ blocks: stream.blocks, campaign, role: userRole });
  const under = useCallback((key: string) => <>{reroll(key) ?? summon(key)}<OpenHitButton entryKey={key} /></>, [reroll, summon]);
  const panelHeader = useTableChrome((st) => st.panelHeader);
  const head = panelHeader?.tab === 'log' ? panelHeader.el : null;
  const compact = useCompactLayout();
  const composer = useRef<LogComposerHandle>(null);

  return (
    <div className="flex h-full flex-col">
      {head && createPortal(
        <LogHeadActions
          role={userRole}
          hasSecret={stream.hasSecret}
          showSecret={stream.showSecret}
          onShowSecret={stream.setShowSecret}
          socket={socket}
          hasRolls={stream.rolls.length > 0}
          onRemoveJoinLeave={stream.removeJoinLeave}
        />,
        head,
      )}
      <LogList {...stream} under={under} onWhisperBack={(message) => composer.current?.whisperBack(message)} />
      {/* A short sheet: the foot scrolls before it takes the whole list. */}
      <div className={cn('flex min-h-0 flex-col', compact && 'max-h-[max(80%,8rem)] overflow-y-auto overscroll-contain')}>
        <LogFoot
          campaign={campaign}
          role={userRole}
          user={user}
          socket={socket}
          connected={status === 'connected'}
          addLocalRoll={stream.addLocalRoll}
          saved={saved}
          onFlood={setFlood}
        >
          {(roll) => <LogComposer ref={composer} campaign={campaign} user={user} onSend={stream.send} roll={roll} offline={status !== 'connected'} />}
        </LogFoot>
      </div>
    </div>
  );
}
