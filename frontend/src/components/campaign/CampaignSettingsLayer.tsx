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
import { useFocusTrap } from '@/hooks/useFocusTrap';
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
  // An Automation hint (ui/AutomationHint) opens it on the Rules tab.
  const tab = (location.state as { tab?: string } | null)?.tab === 'rules' ? 'rules' : undefined;
  const close = useCallback(() => {
    if (fromTable) navigate(-1);
    else if (campaign) navigate(`/campaigns/${campaign.id}`, { replace: true });
  }, [fromTable, navigate, campaign]);

  // A dialog's trap: Tab stays in the layer, Escape closes it unless a dialog
  // it opened is on top, and the table's keys stand aside (isAnyTrapOpen).
  // The address, not a held history place, answers the browser's Back.
  const layerRef = useFocusTrap(open && !!campaign, close, { closesOnBack: false });

  useEffect(() => {
    if (!open) return;
    // The table under the layer takes no focus, clicks or map keys meanwhile (MapCanvas).
    const table = document.querySelector('[data-table-page]');
    table?.setAttribute('inert', '');
    return () => table?.removeAttribute('inert');
  }, [open]);

  if (!open || !campaign) return null;
  return createPortal(
    <div ref={layerRef} data-settings-layer="" className="fixed inset-0 z-50 overflow-y-auto overscroll-contain bg-canvas pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]">
      <CampaignSettings onDeleted={onDeleted} onClose={close} initialTab={tab} />
    </div>,
    document.body,
  );
}
