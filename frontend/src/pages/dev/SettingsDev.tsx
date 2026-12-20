// Added for Mistwarden on 2026-12-14.
// ============================================
// The campaign settings with sample data, for ui-check at the five widths: a
// dev-only route (/dev/settings, App.tsx, never in a production build). The
// real CampaignSettings in a sample campaign; the requests it makes are
// answered here, nothing is saved. Query states (combine freely):
//   ?rules     the Rules tab (books: built in, imported, 2024)
//   ?cooldown  Message cooldown on, so its seconds row shows
//   ?ai        AI writing help set up on the server and switched on
//   ?player    a player's view: Members only
//   ?empty     no open invitations
//   ?practice  a practice campaign, so Delete campaign has its Reset row
//   ?nooptional  Feats and Multiclassing off, so the rules that need them show disabled
//   ?unseenoff   Kill features on unseen creatures off (on is the SRD default)
//   ?pushon      Players may push or pull creatures on (off is the SRD default)
//   ?areacentre  Who is in an area on Centre (the line row off with its reason)
//   ?numberson   Players see AC and DC on (off is the default)
// Names are neutral.
// ============================================

import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AuthContext } from '@/contexts/AuthContext';
import { CampaignContext } from '@/contexts/CampaignContext';
import api from '@/services/api';
import { queryKeys } from '@/hooks/queries';
import CampaignSettings from '@/components/campaign/CampaignSettings';

const QUERY = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
const RULES = QUERY.has('rules');
const COOLDOWN = QUERY.has('cooldown');
const AI = QUERY.has('ai');
const PLAYER = QUERY.has('player');
const EMPTY = QUERY.has('empty');
const PRACTICE = QUERY.has('practice');
const NO_OPTIONAL = QUERY.has('nooptional');
const TABLE_RULES = { ...(QUERY.has('unseenoff') && { unseenKillFeatures: false }), ...(QUERY.has('pushon') && { playersPushFreely: true }), ...(QUERY.has('areacentre') && { areaHit: 'centre' as const }) };

const member = (userId: string, displayName: string, role: string, characterIds: string[] = []) => ({
  id: `m-${userId}`, userId, campaignId: 'dev', role, characterIds, joinedAt: '2026-12-01T00:00:00.000Z', user: { id: userId, displayName },
});
const CAMPAIGN = {
  id: 'dev', name: 'The Lantern Road', description: 'A practice campaign for the shared blocks.', gameSystem: 'FIFTH_EDITION',
  chatCooldownEnabled: COOLDOWN, chatCooldownSeconds: 5, playersMayUseAi: AI, aiDraftsPerDay: 10,
  isPractice: PRACTICE, ownerId: 'dm', userRole: PLAYER ? 'PLAYER' : 'GM', rules: TABLE_RULES, playersSeeTargetNumbers: QUERY.has('numberson'), automation: {}, optionalRules: NO_OPTIONAL ? { feats: false, multiclassing: false } : {},
  memberships: [member('dm', 'Arlo', 'GM'), member('p1', 'Ilse', 'PLAYER', ['c1']), member('p2', 'Tomas', 'PLAYER'), member('s1', 'Mara', 'SPECTATOR')],
};
const CONTEXT = { campaign: CAMPAIGN, userRole: PLAYER ? 'PLAYER' : 'GM', refreshCampaign: async () => {}, trackEncumbrance: false } as never;

// The owner is signed in, so Delete campaign shows; in ?player it is one of the players.
const AUTH = { user: PLAYER ? { id: 'p1', displayName: 'Ilse' } : { id: 'dm', displayName: 'Arlo' } } as never;

const book = (tag: string, name: string, edition: '2014' | '2024', builtIn: boolean, allowed: boolean) => ({
  tag, name, edition, builtIn, allowed, isDefault: builtIn, importedAt: '2026-12-01T00:00:00.000Z', counts: {},
});

// The requests the page makes, answered with sample data (a dev page has no server).
const stub = api as unknown as Record<string, unknown>;
stub.listCampaignInvitations = async () => ({ invitations: EMPTY ? [] : [{ id: 'i1', userId: 'u9', createdAt: '2026-12-12T00:00:00.000Z', expiresAt: null, user: { displayName: 'Jonas' } }] });
stub.getCampaignSources = async () => ({
  edition: '2014',
  sources: [book('srd', 'SRD 5.1', '2014', true, true), book('custom:lanterns', 'Tome of Lanterns', '2014', false, false), book('srd52', 'SRD 5.2', '2024', true, false)],
});

export default function SettingsDev() {
  const queryClient = useQueryClient();
  // The server's AI switch, as /api/config would answer it; once, before the page reads it.
  useState(() => queryClient.setQueryData(queryKeys.serverConfig, { ai: { enabled: AI } }));
  // The page opens on Campaign whatever it is given (it seeds itself per campaign): press Rules, as a GM would.
  useEffect(() => {
    if (RULES) document.querySelector<HTMLButtonElement>('nav[aria-label="Settings sections"] button:nth-of-type(2)')?.click();
  }, []);
  return (
    <AuthContext.Provider value={AUTH}>
      <CampaignContext.Provider value={CONTEXT}>
        <CampaignSettings onClose={() => {}} onDeleted={() => {}} />
      </CampaignContext.Provider>
    </AuthContext.Provider>
  );
}
