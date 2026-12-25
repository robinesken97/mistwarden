// ============================================
// My Characters and Character Templates with a sample account: dev-only routes
// (/dev/characters and /dev/templates, App.tsx, never in a production build).
// The real pages; their requests are answered here, nothing is saved.
// Query states: ?state=loading | error | empty | long
// ============================================

import { useState } from 'react';
import { useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext } from '@/contexts/AuthContext';
import CharactersPage from '@/pages/CharactersPage';
import CharacterTemplatesPage from '@/pages/CharacterTemplatesPage';
import api from '@/services/api';

const STATE = new URLSearchParams(window.location.search).get('state') ?? 'default';

const CONTEXT = {
  user: { id: 'dev', email: 'maren@example.com', displayName: 'Maren', avatarUrl: null, platformRole: 'USER' },
  authenticated: true, loading: false, serverUnreachable: false,
  logout: async () => {}, refreshUser: async () => {},
} as never;

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - (days + 0.25) * DAY).toISOString();

const COURT = { id: 'court', name: 'The Winter Court of the Ninth Lantern' };
const SALT = { id: 'salt', name: 'Salt and Cinder' };

const character = (name: string, days: number, campaign: typeof COURT | null, classes: [string, number][], gameSystem = 'FIFTH_EDITION') => ({
  id: name, createdById: 'dev', userId: 'dev', name, gameSystem, tokenImageUrl: null, createdAt: ago(800), updatedAt: ago(days),
  campaignId: campaign?.id ?? null, campaign,
  ...(classes.length ? { classes: classes.map(([n, level]) => ({ name: n, level })), level: classes.reduce((s, [, l]) => s + l, 0) } : {}),
});

const CHARACTERS = [
  character('Aldric Vane', 0, COURT, [['Paladin', 5]]),
  character('Odalys Thornbury of the Lower Glassworks', 1, COURT, [['Cleric', 4]]),
  character('Ilse Varga', 3, COURT, [['Wizard', 5]]),
  character('Brother Tamsin', 62, SALT, [['Druid', 3]]),
  character('Kesta Rainwater', 14, null, [['Rogue', 2]]),
  character('Old Wenna', 740, null, [], 'FANTASY_D20'),
  ...(STATE === 'long' ? [character('Bartholomew Maximilian Featherstonehaugh the Unbroken, Warden of the Drowned Cathedral', 40, null, [['Barbarian', 3], ['Sorcerer', 9], ['Warlock', 8]])] : []),
];

const template = (name: string, description: string, gameSystem: string | null, owner: 'Maren' | 'Ilse' | 'Aldric') => ({
  id: name, name, description, gameSystem, tokenImageUrl: null, createdAt: ago(30), updatedAt: ago(3),
  createdById: owner === 'Maren' ? 'dev' : owner, createdBy: { id: owner === 'Maren' ? 'dev' : owner, displayName: owner },
});

const TEMPLATES = [
  template('Novice Fighter', 'A straightforward melee character, good for a first session.', 'FIFTH_EDITION', 'Maren'),
  template('Dockside Rogue', 'Quick, quiet and short of coin.', 'FIFTH_EDITION', 'Maren'),
  template('Lantern Keeper', 'A light cleric who keeps the harbour lamps burning.', 'FIFTH_EDITION', 'Ilse'),
  template('Blank sheet', '', null, 'Aldric'),
  ...(STATE === 'long' ? [template('The Exceedingly Long Template of the Lighthouse Keepers beneath the Drowned Cathedral', 'A description that runs on for a while, so that it has to wrap onto a second and a third line on a narrow phone screen.', 'FIFTH_EDITION', 'Ilse')] : []),
];

const never = () => new Promise<never>(() => {});
const answer = <T,>(value: T) => () => (STATE === 'loading' ? never() : STATE === 'error' ? Promise.reject(new Error('Failed to load data.')) : Promise.resolve(value));
const EMPTY = STATE === 'empty';

Object.assign(api as unknown as Record<string, unknown>, {
  listCharacters: answer({ characters: EMPTY ? [] : CHARACTERS }),
  listCampaigns: answer({ campaigns: [COURT, SALT].map((c) => ({ ...c, ownerId: 'dev', gameSystem: 'FIFTH_EDITION', status: 'ACTIVE', memberships: [] })) }),
  listCharacterTemplates: async (params: { search?: string; gameSystem?: string } = {}) => {
    const found = (EMPTY ? [] : TEMPLATES).filter((t) => (!params.search || t.name.toLowerCase().includes(params.search.toLowerCase())) && (!params.gameSystem || (t.gameSystem ?? 'flexible') === params.gameSystem));
    return answer({ templates: found, total: found.length, limit: 100, offset: 0 })();
  },
});

export default function PeopleDev() {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } }));
  const { pathname } = useLocation();
  return (
    <AuthContext.Provider value={CONTEXT}>
      <QueryClientProvider client={client}>
        {pathname === '/dev/templates' ? <CharacterTemplatesPage /> : <CharactersPage />}
      </QueryClientProvider>
    </AuthContext.Provider>
  );
}
