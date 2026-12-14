// Added for Mistwarden on 2026-12-14.
// ============================================
// The campaign settings with sample data, for ui-check at the five widths: a
// dev-only route (/dev/settings, App.tsx, never in a production build). The
// real CampaignSettings in a sample campaign; the requests it makes are
// answered here, nothing is saved. /dev/settings?rules opens the Rules tab.
// Names are neutral.
// ============================================

import { useEffect } from 'react';
import { CampaignContext } from '@/contexts/CampaignContext';
import api from '@/services/api';
import CampaignSettings from '@/components/campaign/CampaignSettings';

const member = (userId: string, displayName: string, role: string, characterIds: string[] = []) => ({
  id: `m-${userId}`, userId, campaignId: 'dev', role, characterIds, joinedAt: '2026-12-01T00:00:00.000Z', user: { id: userId, displayName },
});
const CAMPAIGN = {
  id: 'dev', name: 'The Keep on the Border', description: 'A practice campaign for the shared blocks.', gameSystem: 'FIFTH_EDITION',
  chatCooldownEnabled: false, chatCooldownSeconds: 0, ownerId: 'dm', userRole: 'GM', rules: {}, automation: {},
  memberships: [member('dm', 'Robin', 'GM'), member('p1', 'Ilse', 'PLAYER', ['c1']), member('p2', 'Tomas', 'PLAYER'), member('s1', 'Mara', 'SPECTATOR')],
};
const CONTEXT = { campaign: CAMPAIGN, userRole: 'GM', refreshCampaign: async () => {}, trackEncumbrance: false } as never;

// The requests the page makes, answered with sample data (a dev page has no server).
const stub = api as unknown as Record<string, unknown>;
stub.listCampaignInvitations = async () => ({ invitations: [{ id: 'i1', userId: 'u9', createdAt: '2026-12-12T00:00:00.000Z', expiresAt: null, user: { displayName: 'Jonas' } }] });
stub.getCampaignSources = async () => ({ edition: '2014', sources: [{ tag: 'srd', name: 'SRD 5.1', allowed: true, builtin: true }] });

const RULES = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('rules');

export default function SettingsDev() {
  // The page opens on Campaign whatever it is given (it seeds itself per campaign): press Rules, as a GM would.
  useEffect(() => {
    if (RULES) document.querySelector<HTMLButtonElement>('nav[aria-label="Settings sections"] button:nth-of-type(2)')?.click();
  }, []);
  return (
    <CampaignContext.Provider value={CONTEXT}>
      <CampaignSettings onClose={() => {}} onDeleted={() => {}} />
    </CampaignContext.Provider>
  );
}
