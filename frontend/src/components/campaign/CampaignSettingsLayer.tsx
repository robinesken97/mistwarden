// Added for Mistwarden on 2026-12-11.
/**
 * Campaign settings over the table, at /campaigns/:id/settings: a full-screen
 * layer on the body, so the table under it (socket, map, music) stays as it
 * is. Back and Escape close it; one reached by its address closes to the table.
 */

import { useCallback, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router';
import { useCampaign } from '@/contexts/CampaignContext';
import { isAnyTrapOpen } from '@/hooks/useFocusTrap';
import type { AccessRevoked } from '@/types';
import CampaignSettings from './CampaignSettings';

/** Whether the address is the settings page's. */
export const isSettingsPath = (pathname: string) => /^\/campaigns\/[^/]+\/settings\/?$/.test(pathname);

export default function CampaignSettingsLayer({ onDeleted }: { onDeleted: (revoked: AccessRevoked) => void }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { campaign } = useCampaign();
  const open = isSettingsPath(location.pathname);
  // Opened from the table: back where it was. Reached by its address: the table, in its place.
  const fromTable = (location.state as { fromTable?: boolean } | null)?.fromTable === true;
  const close = useCallback(() => {
    if (fromTable) navigate(-1);
    else if (campaign) navigate(`/campaigns/${campaign.id}`, { replace: true });
  }, [fromTable, navigate, campaign]);

  useEffect(() => {
    if (!open) return;
    // The table under the layer takes no focus, clicks or map keys meanwhile.
    const table = document.querySelector('[data-table-page]');
    table?.setAttribute('inert', '');
    // A dialog the page opened takes its own Escape.
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !isAnyTrapOpen()) close(); };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); table?.removeAttribute('inert'); };
  }, [open, close]);

  if (!open || !campaign) return null;
  return createPortal(
    <div data-settings-layer="" className="fixed inset-0 z-50 overflow-y-auto overscroll-contain bg-canvas pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]">
      <CampaignSettings onDeleted={onDeleted} onClose={close} />
    </div>,
    document.body,
  );
}
