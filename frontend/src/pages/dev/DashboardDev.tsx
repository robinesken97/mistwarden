// Added for Mistwarden on 2026-12-25.
// ============================================
// The dashboard with a sample account: a dev-only route (/dev/dashboard,
// App.tsx, never in a production build). The real DashboardPage; its requests
// are answered here, nothing is saved. Query states:
//   ?state=new               an account with nothing yet
//   ?state=loading           nothing has answered yet
//   ?state=error             the campaigns failed to load
//   ?state=error-characters  only the characters failed
//   ?state=error-invitations only the invitations failed
//   ?state=one               one campaign, nothing else
//   ?state=many              many campaigns
//   ?state=long              long names, the rarer statuses, an owner who is not the DM
//   ?state=robin             one campaign, one character, no playlist (the live page of 26.12.)
//   ?state=full              6 campaigns, 9 characters, 4 playlists
//   ?user                    not an administrator
//   ?user&closed             only administrators can create campaigns
// ============================================

import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext } from '@/contexts/AuthContext';
import DashboardPage from '@/pages/DashboardPage';
import api from '@/services/api';

const QUERY = new URLSearchParams(window.location.search);
const STATE = QUERY.get('state') ?? 'default';
const NAME = STATE === 'robin' || STATE === 'full' ? 'Robin' : 'Maren';

const CONTEXT = {
  user: { id: 'dev', email: 'maren@example.com', displayName: NAME, avatarUrl: null, platformRole: QUERY.has('user') ? 'USER' : 'ADMIN', mayCreateCampaigns: !QUERY.has('closed') },
  authenticated: true, loading: false, serverUnreachable: false,
  logout: async () => {}, refreshUser: async () => {},
} as never;

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - (days + 0.25) * DAY).toISOString();

function campaign(name: string, role: 'GM' | 'PLAYER' | 'SPECTATOR', o: {
  status?: string; dm?: string; members?: number; played?: number; system?: string | null; owner?: string;
} = {}) {
  const dm = role === 'GM' ? 'Maren' : o.dm ?? 'Ilse';
  const dmId = role === 'GM' ? 'dev' : `u-${dm}`;
  const memberships = [{ userId: dmId, role: 'GM', user: { displayName: dm } }];
  if (role !== 'GM') memberships.push({ userId: 'dev', role, user: { displayName: 'Maren' } });
  if (o.owner) memberships.push({ userId: 'u-owner', role: 'PLAYER', user: { displayName: o.owner } });
  while (memberships.length < (o.members ?? 2)) memberships.push({ userId: `u-${memberships.length}`, role: 'PLAYER', user: { displayName: `Player ${memberships.length}` } });
  return {
    id: name, name, description: '', ownerId: o.owner ? 'u-owner' : dmId,
    gameSystem: o.system === undefined ? 'FIFTH_EDITION' : o.system,
    status: o.status ?? 'ACTIVE', memberships: memberships.slice(0, Math.max(o.members ?? 2, role === 'GM' ? 1 : 2)),
    lastPlayedAt: o.played === undefined ? null : ago(o.played), isPractice: false,
  };
}

const SKETCH = [
  campaign('Harbour of Glass', 'GM', { members: 5, played: 1 }),
  campaign('The Winter Court of the Ninth Lantern', 'PLAYER', { dm: 'Konstantin Aurelius Weidenbach', status: 'PAUSED', played: 21 }),
  campaign('Ashes of the Old Road', 'SPECTATOR', { status: 'COMPLETED', played: 65 }),
  campaign('Salt and Cinder', 'GM', { status: 'PREPARATION', members: 1 }),
];
const LONG = [
  campaign('The Exceedingly Long Chronicle of the Lighthouse Keepers beneath the Drowned Cathedral of Saint Verrin', 'PLAYER', { dm: 'Bartholomew Maximilian Featherstonehaugh', owner: 'Seraphine of the Upper Glassworks', played: 400 }),
  campaign('Supercalifragilisticexpialidocious-Unbroken-Campaign-Name', 'GM', { status: 'ARCHIVED', system: null, members: 12, played: 0 }),
  campaign('Grey Ledger', 'GM', { status: 'INACTIVE', system: 'FIFTH_EDITION', members: 3, played: 4 }),
];
const SCENE = `data:image/svg+xml;charset=utf-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="980"><rect width="1400" height="980" fill="#c9b894"/><path d="M0 700Q350 520 700 640T1400 430" fill="none" stroke="#5d7f95" stroke-width="90"/><path fill="#8a7a63" d="M180 140h420v280H180zM820 620h300v230H820zM900 120h240v200H900z"/><g fill="#6f8a5c"><circle cx="760" cy="260" r="110"/><circle cx="360" cy="760" r="140"/><circle cx="1240" cy="720" r="90"/></g></svg>')}`;
const own = (name: string, members: number, played?: number) => {
  const c = campaign(name, 'GM', { status: played === undefined ? 'PREPARATION' : 'ACTIVE', members, played });
  c.memberships[0].user.displayName = NAME;
  return { ...c, currentMapId: 'scene', currentMapImageUrl: SCENE };
};
// No scene: the tile then carries the night scene.
const ROBIN = [{ ...own('Harbour of the Ninth Lamp', 1), currentMapId: null, currentMapImageUrl: undefined }];
const FULL = [
  own('Harbour of the Ninth Lamp', 5, 2), own('Harbour of Glass', 8, 9), SKETCH[1], SKETCH[2], own('Salt and Cinder', 1), own('The Long Road North', 4, 30),
];

const CAMPAIGNS = STATE === 'robin' ? ROBIN : STATE === 'full' ? FULL : STATE === 'new' ? [] : STATE === 'one' ? SKETCH.slice(0, 1) : STATE === 'long' ? LONG
  : STATE === 'many' ? Array.from({ length: 14 }, (_, i) => ({ ...SKETCH[i % 4], id: `c${i}`, name: `${SKETCH[i % 4].name} ${i + 1}` })) : SKETCH;

const character = (name: string, i: number) => ({ id: `ch${i}`, userId: 'dev', campaignId: null, gameSystem: i === 1 ? null : 'FIFTH_EDITION', name, data: {}, tokenImageUrl: null, createdAt: ago(9), updatedAt: ago(i), ...(i === 0 ? { classes: [{ name: 'Paladin', level: 5 }], level: 5 } : {}) });
const NAMES = ['Aldric Vane', 'Odalys Thornbury of the Lower Glassworks', 'Brannoc', 'Sister Ysolde', 'Pim Halloran', 'Quill'];
const CHARACTERS = STATE === 'new' || STATE === 'one' ? []
  : STATE === 'robin' ? [{ ...character('Liora Whisperfoot', 0), classes: [{ name: 'Wizard', level: 7 }] }]
  : STATE === 'full' ? ['Liora Whisperfoot', ...NAMES, 'Tamsin', 'Edda Frost'].map(character)
  : NAMES.map(character);

const track = (i: number, seconds: number | null) => ({ id: `t${i}`, assetId: `a${i}`, name: `Track ${i + 1}`, durationSeconds: seconds });
const PLAYLISTS = STATE === 'new' || STATE === 'one' || STATE === 'robin' ? [] : [
  ...(STATE === 'full' ? ['Tavern', 'Battle'].map((name, i) => ({ id: `f${i}`, name, shuffle: false, tracks: Array.from({ length: 8 }, (_, j) => track(j, 200)) })) : []),
  { id: 'p1', name: 'Harbour nights', shuffle: false, tracks: Array.from({ length: 12 }, (_, i) => track(i, 190)) },
  { id: 'p2', name: 'Something is under the floor', shuffle: false, tracks: Array.from({ length: 5 }, (_, i) => track(i, null)) },
];

const INVITATIONS = STATE === 'new' || STATE === 'one' || STATE === 'robin' || STATE === 'full' ? [] : [{
  id: 'i1', campaignId: 'sunken', userId: 'dev', status: 'PENDING', createdAt: ago(1), expiresAt: ago(-6),
  campaign: { id: 'sunken', name: 'The Sunken Abbey', description: '', gameSystem: 'FIFTH_EDITION', status: 'ACTIVE', owner: { displayName: 'Jonas' }, gm: { displayName: 'Jonas' } },
}];
const LEFT = STATE === 'new' || STATE === 'one' || STATE === 'robin' || STATE === 'full' ? [] : [{ id: 'l1', name: 'Crown of Cinders', notes: Array.from({ length: 4 }, (_, i) => ({ id: `n${i}` })), macros: Array.from({ length: 12 }, (_, i) => ({ id: `m${i}` })) }];

const never = () => new Promise<never>(() => {});
const answer = <T,>(value: T, fails = false) => () => (STATE === 'loading' ? never() : fails ? Promise.reject(new Error('Failed to load data.')) : Promise.resolve(value));

Object.assign(api as unknown as Record<string, unknown>, {
  listCampaigns: answer({ campaigns: CAMPAIGNS }, STATE === 'error'),
  listCharacters: answer({ characters: CHARACTERS }, STATE === 'error-characters'),
  getPendingInvitations: answer(INVITATIONS, STATE === 'error-invitations'),
  listOwnPlaylists: answer({ playlists: PLAYLISTS }),
  listLeftCampaigns: answer({ campaigns: LEFT }),
  importCampaign: answer({
    campaignId: 'c1', campaignName: 'Harbour of Glass', mapCount: 12, tokenCount: 214, creatureCount: 38, tokenTemplateCount: 6,
    skipped: [{ kind: 'map', name: 'Old ferry map', reason: 'Its picture is missing from the archive.' }, { kind: 'tokenTemplate', name: 'Gulls at dawn', reason: 'Its picture is missing from the archive.' }],
    warnings: ['The name of one scene was shortened.'],
  }),
  getLeftCampaign: answer({
    campaign: LEFT[0],
    notes: ['The toll at the old bridge', 'What the ferryman said', 'Names we owe', 'Loot not yet split'].map((title, i) => ({ id: `n${i}`, title, updatedAt: ago(40 + i * 9) })),
    macros: [
      { id: 'm0', name: 'Longsword attack', expression: '1d20+5', characterName: 'Aldric Vane', purpose: 'the gate' },
      { id: 'm1', name: 'Healing word', expression: '1d4+3', characterName: null, purpose: null },
    ],
  }),
  getLeftCampaignNote: answer({ note: { id: 'n0', title: 'The toll at the old bridge', content: 'Pay with copper, never silver. The keeper counts twice.' } }),
  getUserPreferences: async () => ({}),
  getPendingApprovals: answer({ count: STATE === 'default' ? 2 : 0 }),
  deleteCampaign: async () => ({ message: 'ok' }),
  openPracticeCampaign: never,
});

export default function DashboardDev() {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } }));
  return (
    <AuthContext.Provider value={CONTEXT}>
      <QueryClientProvider client={client}>
        <DashboardPage />
      </QueryClientProvider>
    </AuthContext.Provider>
  );
}
