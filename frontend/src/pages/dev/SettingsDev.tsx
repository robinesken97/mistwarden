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
//   ?practice  a practice campaign, so the Reset campaign group shows
//   ?nooptional  Feats and Multiclassing off, so the rules that need them show disabled
//   ?unseenoff   Kill features on unseen creatures off (on is the SRD default)
//   ?pushon      Players may push or pull creatures on (off is the SRD default)
//   ?areacentre  Who is in an area on Centre (the line row off with its reason)
//   ?numberson   Players see AC and DC on (off is the default)
//   ?ruleson     Instant death and Coins have weight on, Material components on All, encumbrance tracked
//   ?norules     no house rules yet (else three, one switched off)
//   ?fullrules   ten house rules, so Add is off
//   ?rulesfail   the house rules cannot be loaded
//   ?rulesrefuse the server refuses every change of the house rules
//   ?sketch      the approved sketch's sample campaign (nacht/skizzen/seiten), to lay the two over each other
// Names are neutral.
// ============================================

import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AuthContext } from '@/contexts/AuthContext';
import { CampaignContext } from '@/contexts/CampaignContext';
import api from '@/services/api';
import { queryKeys } from '@/hooks/queries';
import CampaignSettings from '@/components/campaign/CampaignSettings';
import { PLAYER_COLORS } from '@/utils/memberColors';
import { SETTINGS_COLUMN, SETTINGS_LAYER } from '@/components/campaign/CampaignSettingsLayer';

const QUERY = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
const RULES = QUERY.has('rules');
const COOLDOWN = QUERY.has('cooldown');
const AI = QUERY.has('ai');
const PLAYER = QUERY.has('player');
const EMPTY = QUERY.has('empty');
const PRACTICE = QUERY.has('practice');
const NO_OPTIONAL = QUERY.has('nooptional');
const SKETCH = QUERY.has('sketch');
const TABLE_RULES = { ...(QUERY.has('unseenoff') && { unseenKillFeatures: false }), ...(QUERY.has('pushon') && { playersPushFreely: true }), ...(QUERY.has('ruleson') && { instantDeath: true, coinWeight: true, materialComponents: 'all' as const }), ...(QUERY.has('areacentre') && { areaHit: 'centre' as const }) };

// Everyone holds the next color of the table, as joining gives it.
let joined = 0;
const member = (userId: string, displayName: string, role: string, characterIds: string[] = []) => ({
  id: `m-${userId}`, userId, campaignId: 'dev', role, characterIds, color: PLAYER_COLORS[joined++ % PLAYER_COLORS.length] as string, joinedAt: '2026-12-01T00:00:00.000Z', user: { id: userId, displayName },
});
const CAMPAIGN = {
  id: 'dev', name: SKETCH ? 'Harbour of Glass' : 'The Lantern Road', gameSystem: 'FIFTH_EDITION',
  description: SKETCH
    ? 'A port city built on a drowned glassworks. The tide brings up things the guild would rather keep buried, and someone is paying divers to find them before the new moon. The party arrives on the night boat with a sealed letter for a woman who has been dead for eleven days, and a debt the harbour master is eager to collect. Sessions run every other Friday.'
    : 'A practice campaign for the shared blocks.',
  chatCooldownEnabled: COOLDOWN, chatCooldownSeconds: 5, playersMayUseAi: AI, aiDraftsPerDay: 10,
  isPractice: PRACTICE, ownerId: 'dm', userRole: PLAYER ? 'PLAYER' : 'GM', rules: TABLE_RULES, trackEncumbrance: QUERY.has('ruleson') || undefined, playersSeeTargetNumbers: QUERY.has('numberson'), automation: {}, optionalRules: NO_OPTIONAL ? { feats: false, multiclassing: false } : {},
  memberships: SKETCH
    ? [member('dm', 'Maren', 'GM'), member('p1', 'Ilse', 'PLAYER', ['c1']), member('p2', 'Aldric', 'PLAYER', ['c2', 'c3']), member('p3', 'Konstantin Aurelius Weidenbach', 'PLAYER', ['c4']), member('s1', 'Nadia', 'SPECTATOR')]
    : [member('dm', 'Arlo', 'GM'), member('p1', 'Ilse', 'PLAYER', ['c1']), member('p2', 'Tomas', 'PLAYER'), member('s1', 'Mara', 'SPECTATOR')],
};
const CONTEXT = { campaign: CAMPAIGN, userRole: PLAYER ? 'PLAYER' : 'GM', refreshCampaign: async () => {}, trackEncumbrance: false } as never;

// The owner is signed in, so Delete campaign shows; in ?player it is one of the players.
const AUTH = { user: PLAYER ? { id: 'p1', displayName: 'Ilse' } : { id: 'dm', displayName: 'Arlo' } } as never;

const book = (tag: string, name: string, edition: '2014' | '2024', builtIn: boolean, allowed: boolean) => ({
  tag, name, edition, builtIn, allowed, isDefault: builtIn, importedAt: '2026-12-01T00:00:00.000Z', counts: {},
});

// The requests the page makes, answered with sample data (a dev page has no server).
const stub = api as unknown as Record<string, unknown>;
stub.listCampaignInvitations = async () => ({ invitations: EMPTY ? [] : [{ id: 'i1', userId: 'u9', createdAt: SKETCH ? new Date(Date.now() - 2 * 86_400_000).toISOString() : '2026-12-12T00:00:00.000Z', expiresAt: null, user: { displayName: 'Jonas' } }] });
stub.getCampaignSources = async () => ({
  edition: '2014',
  sources: [book('srd', 'SRD 5.1', '2014', true, true), book('custom:lanterns', 'Tome of Lanterns', '2014', false, false), book('srd52', 'SRD 5.2', '2024', true, false)],
});

const HOUSE_RULES = [
  { id: 'h1', label: 'Lingering wound', when: 'half', who: 'characters', save: { ability: 'con', dc: 12 }, tableId: 't1', note: 'Roll it openly.', on: true },
  { id: 'h2', label: 'Morale of the hired hands from the lower harbour', when: 'bigHit', amount: 20, who: 'creatures', save: { ability: 'wis' }, on: true },
  { id: 'h3', label: 'Fumes in the glassworks', when: 'turnEnd', who: 'both', on: false },
];
let houseRules: object[] = QUERY.has('norules') ? [] : QUERY.has('fullrules') ? Array.from({ length: 10 }, (_, i) => ({ ...HOUSE_RULES[i % 3], id: `f${i}` })) : HOUSE_RULES;
const refuse = (message: string) => Promise.reject({ response: { status: 400, data: { message } } });
stub.getEventPrompts = async () => (QUERY.has('rulesfail') ? refuse('The house rules could not be read.') : houseRules);
stub.putEventPrompts = async (_id: string, prompts: Array<{ id?: string }>) => (QUERY.has('rulesrefuse')
  ? refuse('An event prompt names a table that is not one of this campaign') : (houseRules = prompts.map((p, i) => ({ ...p, id: p.id ?? `n${Date.now()}${i}` }))));
stub.listCampaignTables = async () => [{ id: 't1', name: 'Scars' }, { id: 't2', name: 'What the tide brings' }];

export default function SettingsDev() {
  const queryClient = useQueryClient();
  // The server's AI switch, as /api/config would answer it; once, before the page reads it.
  useState(() => queryClient.setQueryData(queryKeys.serverConfig, { ai: { enabled: AI } }));
  // The page opens on Campaign whatever it is given (it seeds itself per campaign): press Rules, as a GM would.
  useEffect(() => {
    if (RULES) document.querySelector<HTMLButtonElement>('#settings-tab-rules')?.click();
  }, []);
  return (
    <AuthContext.Provider value={AUTH}>
      <CampaignContext.Provider value={CONTEXT}>
        {/* Where the layer places the board over the table. */}
        <div className={SETTINGS_LAYER}>
          <div className={SETTINGS_COLUMN}>
            <CampaignSettings onClose={() => {}} onDeleted={() => {}} />
          </div>
        </div>
      </CampaignContext.Provider>
    </AuthContext.Provider>
  );
}
