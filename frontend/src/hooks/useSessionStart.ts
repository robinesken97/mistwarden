// Added for Mistwarden on 2027-01-01.
/** Starting a session, for every button that does: the Session tab's, the top bar's and the banner's. One start at a time. */
import { useCallback, useRef, useState } from 'react';
import { useCampaign } from '@/contexts/CampaignContext';
import api from '@/services/api';
import { CampaignStatus } from '@/types';
import { apiErrorMessage } from '@/utils/errors';

export function useSessionStart(say: (message: string, type: 'success' | 'error') => void): { start: () => Promise<void>; starting: boolean } {
  const { campaign, setActiveSession, updateCampaignStatus } = useCampaign();
  const [starting, setStarting] = useState(false);
  const running = useRef(false);
  const campaignId = campaign?.id;
  const start = useCallback(async () => {
    if (!campaignId || running.current) return;
    running.current = true;
    setStarting(true);
    try {
      const { session } = await api.startSession(campaignId);
      // The server tells every page; this one shows it at once.
      updateCampaignStatus(CampaignStatus.ACTIVE);
      setActiveSession({ id: session.id, sessionNumber: session.sessionNumber, startedAt: session.startedAt });
      say(`Session ${session.sessionNumber} started. Players can move their tokens.`, 'success');
    } catch (err) {
      say(apiErrorMessage(err) || 'Failed to start session.', 'error');
    } finally {
      running.current = false;
      setStarting(false);
    }
  }, [campaignId, updateCampaignStatus, setActiveSession, say]);
  return { start, starting };
}
