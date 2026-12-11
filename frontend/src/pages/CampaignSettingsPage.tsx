// Added for Mistwarden on 2026-12-11.
/** The campaign settings page, /campaigns/:id/settings: the campaign's own page, without the table. */

import { CampaignProvider } from '@/contexts/CampaignContext';
import { useAccessRevoked } from '@/hooks/useAccessRevoked';
import CampaignSettings from '@/components/campaign/CampaignSettings';

function CampaignSettingsContent() {
  // Deleting the campaign: say so once and go to the dashboard, as the table does.
  const endTable = useAccessRevoked();
  return <CampaignSettings onDeleted={endTable} />;
}

export default function CampaignSettingsPage() {
  return (
    <CampaignProvider>
      <CampaignSettingsContent />
    </CampaignProvider>
  );
}
