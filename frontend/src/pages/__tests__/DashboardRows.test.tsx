/**
 * The dashboard's rows: what each "..." holds and who sees it, what a new
 * account is offered, and what a failed list looks like.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CampaignRole, CampaignStatus, type Campaign } from '@/types';

const api = vi.hoisted(() => ({ openPracticeCampaign: vi.fn(), listOwnPlaylists: vi.fn(async () => ({ playlists: [] })), deleteCampaign: vi.fn(async () => undefined) }));
const state = vi.hoisted(() => ({
  platformRole: 'USER',
  mayCreate: undefined as boolean | undefined,
  waiting: 0,
  campaigns: [] as unknown[],
  characters: [] as unknown[],
  failing: null as null | 'campaigns' | 'characters' | 'invitations',
  pending: null as null | 'campaigns' | 'characters' | 'invitations',
  refetch: vi.fn(),
  setQueryData: vi.fn(),
  navigate: vi.fn(),
  logout: vi.fn(),
}));

const query = (name: 'campaigns' | 'characters' | 'invitations', data: unknown[]) => ({
  data: state.failing === name ? undefined : data,
  isPending: state.pending === name,
  error: state.failing === name ? new Error('boom') : null,
  refetch: state.refetch,
});
vi.mock('@/hooks/queries', () => ({
  useCampaignsQuery: () => query('campaigns', state.campaigns),
  useCharactersQuery: () => query('characters', state.characters),
  usePendingInvitationsQuery: () => query('invitations', []),
  usePendingApprovalsQuery: () => ({ data: state.waiting }),
  queryKeys: { campaigns: ['campaigns'], characters: ['characters'], pendingInvitations: ['invitations'] },
}));
vi.mock('@tanstack/react-query', async (original) => ({ ...(await original<object>()), useQueryClient: () => ({ invalidateQueries: vi.fn(), setQueryData: state.setQueryData }) }));
vi.mock('react-router', () => ({ useNavigate: () => state.navigate }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me', displayName: 'Me', platformRole: state.platformRole, mayCreateCampaigns: state.mayCreate }, logout: state.logout }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ mascotUrl: '' }) }));
vi.mock('@/services/api', () => ({ default: api, api }));
vi.mock('@/services/campaign.service', () => ({ default: { deleteCampaign: api.deleteCampaign } }));
vi.mock('@/components/LeftCampaignNotes', () => ({ default: () => null }));
vi.mock('@/components/campaign/CampaignImportDialog', () => ({ default: ({ isOpen }: { isOpen: boolean }) => (isOpen ? <p>Import window</p> : null) }));
vi.mock('@/components/CreateCampaignModal', () => ({ default: ({ isOpen }: { isOpen: boolean }) => (isOpen ? <p>Create window</p> : null) }));

import DashboardPage from '../DashboardPage';

const campaign = (id: string, name: string, ownerId: string, role: CampaignRole): Campaign => ({
  id, name, description: null, ownerId, gameSystem: null, status: CampaignStatus.ACTIVE, lastPlayedAt: null,
  memberships: [{ userId: 'me', role, user: { displayName: 'Me' } }],
} as unknown as Campaign);

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const choose = (name: string) => fireEvent.click(screen.getByRole('menuitem', { name }));

beforeEach(() => {
  vi.clearAllMocks();
  state.platformRole = 'USER';
  state.waiting = 0;
  state.mayCreate = undefined;
  state.failing = null;
  state.pending = null;
  state.characters = [];
  state.campaigns = [campaign('mine', 'My Harbour', 'me', CampaignRole.GM), campaign('theirs', 'Their Winter', 'them', CampaignRole.PLAYER)];
});

describe('where only administrators create campaigns', () => {
  const ASK = 'Ask your DM for an invitation.';
  const offered = () => ['Create campaign', 'Import campaign', 'Practice campaign'].filter((name) => screen.queryAllByRole('button', { name }).length > 0);

  it('says whom to ask in place of the button, and keeps the practice campaign', () => {
    state.mayCreate = false;
    const { unmount } = render(<DashboardPage />);
    expect([screen.queryAllByText(ASK).length, offered()]).toEqual([1, ['Practice campaign']]);
    expect(screen.queryByRole('button', { name: 'More for Create campaign' })).toBeNull();
    unmount();
    state.campaigns = [];
    render(<DashboardPage />);
    expect([screen.queryAllByText(ASK).length, offered()]).toEqual([1, ['Practice campaign']]);
    expect(screen.queryByText(/its Dungeon Master/)).toBeNull();
  });

  it('changes nothing where creating is allowed', () => {
    state.mayCreate = true;
    state.campaigns = [];
    render(<DashboardPage />);
    expect([screen.queryByText(ASK), offered()]).toEqual([null, ['Create campaign', 'Import campaign', 'Practice campaign']]);
  });
});

describe('a campaign row', () => {
  it('opens its campaign', () => {
    render(<DashboardPage />);
    press('Open Their Winter');
    expect(state.navigate).toHaveBeenCalledWith('/campaigns/theirs');
  });

  it('offers deleting to the owner only, and to an admin on every row', () => {
    const { unmount } = render(<DashboardPage />);
    expect(screen.queryByRole('button', { name: 'More for My Harbour' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'More for Their Winter' })).toBeNull();
    unmount();

    state.platformRole = 'ADMIN';
    render(<DashboardPage />);
    expect(screen.queryByRole('button', { name: 'More for Their Winter' })).toBeTruthy();
  });

  it('deletes only after the question, and takes the row out of the list', async () => {
    render(<DashboardPage />);
    press('More for My Harbour');
    choose('Delete campaign');
    expect(api.deleteCampaign).not.toHaveBeenCalled();
    expect(screen.getByText(/with everyone’s notes and handouts/)).toBeTruthy();
    press('Delete forever');
    await waitFor(() => expect(state.setQueryData).toHaveBeenCalled());
    expect(api.deleteCampaign).toHaveBeenCalledWith('mine');
    const keep = state.setQueryData.mock.calls[0]![1] as (prev: Campaign[]) => Campaign[];
    expect(keep(state.campaigns as Campaign[]).map((c) => c.id)).toEqual(['theirs']);
  });
});

describe('a character row', () => {
  it('opens that character, or the list where its system has no page', () => {
    state.characters = [{ id: 'mira', name: 'Mira', gameSystem: 'FIFTH_EDITION' }, { id: 'odo', name: 'Odo', gameSystem: null }];
    render(<DashboardPage />);
    press('Open Mira');
    expect(state.navigate).toHaveBeenLastCalledWith('/characters/mira/play');
    press('Open Odo');
    expect(state.navigate).toHaveBeenLastCalledWith('/characters');
  });

  it('is replaced by the way to a new character where there is none', () => {
    render(<DashboardPage />);
    press('Create character');
    expect(state.navigate).toHaveBeenLastCalledWith('/characters', { state: { create: true } });
  });
});

describe('the other menus', () => {
  it('holds import, and practice once it has been opened, beside "Create campaign"', () => {
    api.openPracticeCampaign.mockReturnValue(new Promise(() => {}));
    state.campaigns = [...state.campaigns, { ...campaign('practice', 'Practice', 'me', CampaignRole.GM), isPractice: true }];
    render(<DashboardPage />);
    expect(screen.queryByRole('button', { name: 'Practice campaign' })).toBeNull();
    press('More for Create campaign');
    choose('Import campaign');
    expect(screen.getByText('Import window')).toBeTruthy();
    press('More for Create campaign');
    choose('Practice campaign');
    expect(api.openPracticeCampaign).toHaveBeenCalled();
  });

  it('holds refresh and sign out at the top', () => {
    render(<DashboardPage />);
    press('More');
    choose('Refresh');
    expect(state.refetch).toHaveBeenCalledTimes(3);
    press('More');
    choose('Sign out');
    expect(state.logout).toHaveBeenCalled();
  });
});

describe('the practice campaign', () => {
  it('keeps a row of its own beside other campaigns until it has been opened once', () => {
    api.openPracticeCampaign.mockReturnValue(new Promise(() => {}));
    render(<DashboardPage />);
    press('More for Create campaign');
    expect(screen.queryByRole('menuitem', { name: 'Practice campaign' })).toBeNull();
    press('Practice campaign');
    expect(api.openPracticeCampaign).toHaveBeenCalled();
  });
});

describe('the way to the admin area', () => {
  it('says how many accounts wait for approval', () => {
    state.platformRole = 'ADMIN';
    state.waiting = 2;
    render(<DashboardPage />);
    expect(screen.getByRole('button', { name: 'Go to Admin Panel. 2 accounts wait for approval.' }).textContent).toBe('2');
  });

  it('shows no number while none waits', () => {
    state.platformRole = 'ADMIN';
    render(<DashboardPage />);
    expect(screen.getByRole('button', { name: 'Go to Admin Panel' }).textContent).toBe('');
  });
});

describe('the foot', () => {
  it('links both guides', () => {
    render(<DashboardPage />);
    expect(screen.getByRole('link', { name: 'Player guide' }).getAttribute('href')).toMatch(/\/docs\/PLAYER_GUIDE\.md$/);
    expect(screen.getByRole('link', { name: 'DM guide' }).getAttribute('href')).toMatch(/\/docs\/GM_GUIDE\.md$/);
  });
});

describe('a new account', () => {
  it('reads which name to give the DM', () => {
    state.campaigns = [];
    render(<DashboardPage />);
    expect(screen.getByText(/^Playing\?/).textContent).toBe('Playing? Tell your DM your name here: Me. The invitation appears on this page.');
  });

  it('sees all three ways to a campaign as rows', () => {
    state.campaigns = [];
    render(<DashboardPage />);
    expect(screen.getByText(/Create a campaign to be its/)).toBeTruthy();
    for (const name of ['Create campaign', 'Import campaign', 'Practice campaign']) expect(screen.getByRole('button', { name })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'More for Create campaign' })).toBeNull();
    press('Create campaign');
    expect(screen.getByText('Create window')).toBeTruthy();
    expect(screen.getByText('No characters yet.')).toBeTruthy();
  });
});

describe('the loading marker (the frame holds the board back for it)', () => {
  it.each(['campaigns', 'characters'] as const)('stands while the %s load', (name) => {
    state.pending = name;
    const { container } = render(<DashboardPage />);
    expect(container.querySelector('[data-page-loading]')).toBeTruthy();
  });

  it('does not wait for the invitations', () => {
    state.pending = 'invitations';
    const { container } = render(<DashboardPage />);
    expect(container.querySelector('[data-page-loading]')).toBeNull();
  });
});

describe('a list that could not be loaded', () => {
  it.each(['campaigns', 'characters', 'invitations'] as const)('says so and asks again (%s)', (name) => {
    state.failing = name;
    render(<DashboardPage />);
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBeTruthy();
    press('Try again');
    expect(state.refetch).toHaveBeenCalledTimes(3);
    // No list is called empty for lack of an answer.
    expect(screen.queryByText(/Create a campaign to be its/)).toBeNull();
    if (name === 'characters') expect(screen.queryByText('No characters yet.')).toBeNull();
    // The way to My Characters stays, whatever failed.
    if (name === 'characters') expect(screen.getByRole('button', { name: 'All characters' })).toBeTruthy();
  });
});
