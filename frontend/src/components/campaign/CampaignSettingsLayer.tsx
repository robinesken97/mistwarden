// Added for Mistwarden on 2026-12-11.
/**
 * Campaign settings over the table, at /campaigns/:id/settings: a floating board
 * beside the rail (a sheet between the top cards and the dock below a desktop),
 * on a clear layer on the body, so the table under it (socket, map, music) stays
 * as it is and in view. The head's X and Escape close it; one reached by its
 * address closes to the table.
 */

import { useCallback, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router';
import { useCampaign } from '@/contexts/CampaignContext';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import type { AccessRevoked } from '@/types';
import CampaignSettings from './CampaignSettings';
import { windowMotion } from '@/components/ui/slideAway';

/** Whether the address is the settings page's. */
export const isSettingsPath = (pathname: string) => /^\/campaigns\/[^/]+\/settings\/?$/.test(pathname);

/** The layer keeps the table's frame free: the top cards above, the rail at the board's left (desktop) or the dock under it. */
export const SETTINGS_LAYER = 'fixed inset-0 z-50 flex justify-center pt-[calc(env(safe-area-inset-top)+4.25rem)] pr-[max(0.5rem,env(safe-area-inset-right))] pb-[calc(max(0.5rem,env(safe-area-inset-bottom))+4.125rem)] pl-[max(0.5rem,env(safe-area-inset-left))] lg:justify-start lg:pb-[max(0.5rem,env(safe-area-inset-bottom))] lg:pl-[calc(max(0.5rem,env(safe-area-inset-left))+5.375rem)] short:landscape:pb-[max(0.5rem,env(safe-area-inset-bottom))]';
/** The board's width: 48 rem at most. */
export const SETTINGS_COLUMN = 'flex min-h-0 w-full max-w-3xl flex-col';

export default function CampaignSettingsLayer({ onDeleted }: { onDeleted: (revoked: AccessRevoked) => void }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { campaign } = useCampaign();
  const open = isSettingsPath(location.pathname);
  // Opened from the table: back where it was. Reached by its address: the table, in its place.
  const fromTable = (location.state as { fromTable?: boolean } | null)?.fromTable === true;
  // An Automation hint (ui/AutomationHint) opens it on the Rules tab, at the rule it names.
  const asked = location.state as { tab?: string; rule?: string } | null;
  const tab = asked?.tab === 'rules' ? 'rules' : undefined;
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
    <div ref={windowMotion} data-settings-layer="" className={SETTINGS_LAYER}>
      <div ref={layerRef} className={SETTINGS_COLUMN}>
        <CampaignSettings onDeleted={onDeleted} onClose={close} initialTab={tab} initialRule={asked?.rule} />
      </div>
    </div>,
    document.body,
  );
}
