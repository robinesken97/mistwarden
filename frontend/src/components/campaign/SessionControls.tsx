/**
 * Session Controls
 * Session State Management
 *
 * The DM's group "Session" of the Session panel: the open session as a row
 * (its state, since when, the time), and Start, Pause, Resume and End
 * (nacht/skizzen/leiste-neu/3a, 2026-12-23). Between sessions the last one
 * can be reopened; under the buttons, when a forgotten one ends by itself.
 */

import { useState, useEffect, useCallback } from 'react';
import { CalendarDays, Clock, Pause, Play } from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import Toast, { useToast } from '@/components/Toast';
import api from '@/services/api';
import { CampaignStatus, type SessionSummary } from '@/types';
import EndSessionModal from '@/components/campaign/EndSessionModal';
import { HandoutRing } from '@/components/campaign/HandoutsDialogs';
import OpenRow, { ROW_CHEVRON } from '@/components/common/OpenRow';
import Button from '@/components/ui/Button';
import { Row, RowGroup } from '@/components/ui/Row';
import { Select } from '@/components/ui/Select';
import { SettingsRow } from '@/components/ui/SettingsBlocks';
import { GHOST_IN_ROW } from './map/cardParts';
import { useGameStore } from '@/stores/gameStore';
import { apiErrorMessage } from '@/utils/errors';
import { cn } from '@/utils/cn';

// ============================================
// Session timer hook
// ============================================

function useSessionTimer(startedAt: string | null, closedMs = 0): string {
  const [elapsed, setElapsed] = useState('');

  useEffect(() => {
    if (!startedAt) {
      setElapsed('');
      return;
    }

    const update = () => {
      const start = new Date(startedAt).getTime();
      const now = Date.now();
      const diffMs = Math.max(0, now - start - closedMs);
      const totalSec = Math.floor(diffMs / 1000);
      const h = Math.floor(totalSec / 3600);
      const m = Math.floor((totalSec % 3600) / 60);
      const s = totalSec % 60;
      setElapsed(
        h > 0
          ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
          : `${m}:${String(s).padStart(2, '0')}`,
      );
    };

    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [startedAt, closedMs]);

  return elapsed;
}

// ============================================
// Main Component
// ============================================

export default function SessionControls() {
  const { campaign, userRole, activeSession, setActiveSession, updateCampaignStatus, refreshCampaign } = useCampaign();
  const { toast, showToast, hideToast } = useToast();

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [isEndModalOpen, setIsEndModalOpen] = useState(false);

  const status = campaign?.status ?? CampaignStatus.PREPARATION;
  // The buttons follow the open session, running or paused, and the status
  // says which: a campaign an older version left marked PAUSED or ACTIVE
  // with its session already ended still offers Start.
  const isPaused = !!activeSession && status === CampaignStatus.PAUSED;
  const isRunning = !!activeSession && !isPaused;
  // The server keeps no time of a pause, so the clock of a paused session goes on from the start, muted.
  const elapsed = useSessionTimer(activeSession?.startedAt ?? null, activeSession?.closedMs);

  // The last session, when it has ended and none is open: the one that can be reopened.
  const [lastEnded, setLastEnded] = useState<SessionSummary | null>(null);
  const campaignId = campaign?.id;
  const openId = activeSession?.id;
  useEffect(() => {
    setLastEnded(null);
    if (!campaignId || openId || userRole !== 'GM') return;
    let current = true;
    api.listSessions(campaignId)
      .then(({ sessions }) => { if (current && sessions[0]?.endedAt) setLastEnded(sessions[0]); })
      // Without the list there is no Reopen button; Start still works.
      .catch(() => undefined);
    return () => { current = false; };
  }, [campaignId, openId, userRole]);

  // ============================================
  // Session Actions
  // ============================================

  const handleStart = useCallback(async () => {
    if (!campaign || isLoading) return;
    setIsLoading(true);
    setError('');
    try {
      const result = await api.startSession(campaign.id);
      // REST broadcast handles WebSocket; also update local state immediately for GM
      updateCampaignStatus(CampaignStatus.ACTIVE);
      setActiveSession({
        id: result.session.id,
        sessionNumber: result.session.sessionNumber,
        startedAt: result.session.startedAt,
      });
      showToast(`Session ${result.session.sessionNumber} started!`, 'success');
    } catch (err) {
      setError(apiErrorMessage(err) || 'Failed to start session.');
    } finally {
      setIsLoading(false);
    }
  }, [campaign, isLoading, updateCampaignStatus, setActiveSession, showToast]);

  const handlePause = useCallback(async () => {
    if (!campaign || !activeSession || isLoading) return;
    setIsLoading(true);
    setError('');
    try {
      await api.pauseSession(campaign.id, activeSession.id);
      updateCampaignStatus(CampaignStatus.PAUSED);
      showToast('Session paused. Game state saved.', 'success');
    } catch (err) {
      setError(apiErrorMessage(err) || 'Failed to pause session.');
    } finally {
      setIsLoading(false);
    }
  }, [campaign, activeSession, isLoading, updateCampaignStatus, showToast]);

  const handleResume = useCallback(async () => {
    if (!campaign || isLoading) return;
    setIsLoading(true);
    setError('');
    try {
      const result = await api.resumeSession(campaign.id);
      updateCampaignStatus(CampaignStatus.ACTIVE);
      // The timer counts from the session's start, as it does for everyone
      // else and after a reload.
      setActiveSession(result.session);
      showToast(`Session ${result.session.sessionNumber} resumed!`, 'success');
    } catch (err) {
      setError(apiErrorMessage(err) || 'Failed to resume session.');
    } finally {
      setIsLoading(false);
    }
  }, [campaign, isLoading, updateCampaignStatus, setActiveSession, showToast]);

  const handleReopen = useCallback(async () => {
    if (!campaign || !lastEnded || isLoading) return;
    setIsLoading(true);
    setError('');
    try {
      const result = await api.reopenSession(campaign.id, lastEnded.id);
      updateCampaignStatus(CampaignStatus.ACTIVE);
      setActiveSession(result.session);
      showToast(`Session ${result.session.sessionNumber} reopened!`, 'success');
    } catch (err) {
      setError(apiErrorMessage(err) || 'Failed to reopen session.');
    } finally {
      setIsLoading(false);
    }
  }, [campaign, lastEnded, isLoading, updateCampaignStatus, setActiveSession, showToast]);

  const handleEndAfter = useCallback(async (hours: number) => {
    if (!campaign) return;
    setError('');
    try {
      await api.updateCampaign(campaign.id, { endSessionAfterHours: hours });
      await refreshCampaign();
    } catch (err) {
      setError(apiErrorMessage(err) || 'Failed to save the setting.');
    }
  }, [campaign, refreshCampaign]);

  // End session goes through the modal
  const handleEndConfirm = useCallback(async (saveState: boolean, notes: string) => {
    if (!campaign || !activeSession || isLoading) return;
    setIsLoading(true);
    setError('');
    try {
      await api.endSession(campaign.id, activeSession.id, saveState, notes);
      updateCampaignStatus(CampaignStatus.INACTIVE);
      setActiveSession(null);
      setIsEndModalOpen(false);
      showToast(`Session ${activeSession.sessionNumber} ended.${saveState ? ' State saved.' : ''}`, 'success');
    } catch (err) {
      setError(apiErrorMessage(err) || 'Failed to end session.');
    } finally {
      setIsLoading(false);
    }
  }, [campaign, activeSession, isLoading, updateCampaignStatus, setActiveSession, showToast]);

  // ============================================
  // Render
  // ============================================

  if (userRole !== 'GM') return null;

  const since = activeSession && new Date(activeSession.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const action = 'w-full';
  const end = (
    <Button variant="soft" className={cn(action, 'text-danger-ink!')} onClick={() => { setError(''); setIsEndModalOpen(true); }} disabled={isLoading}>
      End session
    </Button>
  );

  return (
    <>
      {/* While the End dialog is open the refusal stands in it. */}
      {error && !(isEndModalOpen && activeSession) && <p role="alert" className="mt-6 text-sm leading-5 text-danger-ink text-balance [text-box:trim-both_cap_alphabetic]">{error}</p>}
      <RowGroup title="Session">
        {activeSession ? (
          <Row
            lead={<HandoutRing icon={isPaused ? Pause : Play} />}
            title={`Session ${activeSession.sessionNumber}`}
            line={(
              <span className="library-row-parts text-sm">
                {/* A part of the line is a block (ROWS): the dot is inline-block, raised onto the middle of the capitals. */}
                <span>
                  <i aria-hidden="true" className={cn('mr-1.5 inline-block size-2 rounded-full align-[1px]', isPaused ? 'bg-warning-ink' : 'bg-success-ink')} />
                  {isPaused ? 'Paused' : 'Running'}
                </span>
                <span>Since {since}</span>
              </span>
            )}
            trailing={elapsed && <b className={cn('text-2xl font-bold leading-5 tabular-nums whitespace-nowrap [text-box:trim-both_cap_alphabetic]', isPaused && 'text-ink-muted')}>{elapsed}</b>}
          />
        ) : (
          <Row lead={<HandoutRing icon={Clock} />} title="No session running" />
        )}

        <div className={cn('mt-1 grid gap-2', (activeSession || lastEnded) && 'grid-cols-2')}>
          {!activeSession && (
            <Button variant="soft-accent" data-tour="start-session" className={action} onClick={handleStart} loading={isLoading}>Start session</Button>
          )}
          {!activeSession && lastEnded && (
            <Button variant="soft" className={action} onClick={handleReopen} disabled={isLoading}>Reopen session {lastEnded.sessionNumber}</Button>
          )}
          {isPaused && <Button variant="soft-accent" className={action} onClick={handleResume} loading={isLoading}>Resume</Button>}
          {isRunning && <Button variant="soft" className={action} onClick={handlePause} disabled={isLoading}>Pause</Button>}
          {activeSession && end}
        </div>

        {isPaused && (
          <p className="mt-3 text-sm leading-5 text-ink-muted [text-box:trim-both_cap_alphabetic]">
            Players can’t move tokens. Rolls they make with the dice keys of the log stay on their own screens. Rolls from a sheet or a Roll menu still reach the table.
          </p>
        )}

        <SettingsRow className="mt-3" label="End a forgotten session" hint="After this long without play.">
          <Select className={GHOST_IN_ROW} aria-label="End a forgotten session" value={String(campaign?.endSessionAfterHours ?? 24)} onChange={(e) => { void handleEndAfter(Number(e.target.value)); }}>
            <option value="0">Off</option>
            <option value="12">12 hours</option>
            <option value="24">24 hours</option>
            <option value="48">48 hours</option>
          </Select>
        </SettingsRow>
        <OpenRow
          lead={<HandoutRing icon={CalendarDays} />}
          title="Past sessions"
          line="The recaps, in Notes under Sessions."
          label="Past sessions"
          onOpen={() => { const store = useGameStore.getState(); store.setNotesTab('sessions'); store.setSessionTab('notes'); }}
          trailing={ROW_CHEVRON}
        />
      </RowGroup>

      {/* End Session Modal */}
      {isEndModalOpen && activeSession && (
        <EndSessionModal
          session={activeSession}
          onConfirm={handleEndConfirm}
          onClose={() => { setError(''); setIsEndModalOpen(false); }}
          isSubmitting={isLoading}
          error={error}
        />
      )}

      <Toast message={toast.message} type={toast.type} show={toast.show} onClose={hideToast} />
    </>
  );
}
