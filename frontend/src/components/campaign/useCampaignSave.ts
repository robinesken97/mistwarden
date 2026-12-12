// Added for Mistwarden on 2026-12-12.
// The Campaign and Rules tabs save every change at once: shown at once, put
// back with a toast when the server refuses it.

import { useState } from 'react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useToast } from '@/contexts/ToastContext';
import campaignService from '@/services/campaign.service';
import { apiErrorMessage } from '@/utils/errors';
import type { UpdateCampaignRequest } from '@/types';

export function useCampaignSave() {
  const { campaign, refreshCampaign } = useCampaign();
  const { showToast } = useToast();
  // Each field as just chosen, until the campaign read after its save shows it.
  const [shown, setShown] = useState<UpdateCampaignRequest>({});

  const save = async (patch: UpdateCampaignRequest, failed: string, done?: string): Promise<boolean> => {
    if (!campaign) return false;
    setShown((s) => ({ ...s, ...patch }));
    let saved = false;
    try {
      await campaignService.updateCampaign(campaign.id, patch);
      await refreshCampaign();
      saved = true;
      if (done) showToast(done, 'success');
    } catch (err) {
      showToast(apiErrorMessage(err) ?? failed, 'error');
    } finally {
      // Only what this save showed: a later choice of the same field stays.
      setShown((s) => {
        const next: Record<string, unknown> = { ...s };
        for (const [key, value] of Object.entries(patch)) if (next[key] === value) delete next[key];
        return next as UpdateCampaignRequest;
      });
    }
    return saved;
  };

  return { shown, save };
}
