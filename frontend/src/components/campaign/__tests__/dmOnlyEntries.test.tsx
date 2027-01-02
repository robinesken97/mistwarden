// Added for Mistwarden on 2027-01-01.
/** A DM only entry in the campaign's Library: its muted line, and the DM's Show and Hide for spells and options as items have them. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { dmOnlyNote } from '@/utils/libraryRowContent';
import OptionsLibrary from '../OptionsLibrary';
import SpellLibrary from '../SpellLibrary';

const campaign = vi.hoisted(() => ({ role: 'GM' }));
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({ campaign: { id: 'c', gameSystem: 'FIFTH_EDITION' }, userRole: campaign.role }),
  useOptionalCampaign: () => null,
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me', platformRole: 'USER' } }) }));
const api = vi.hoisted(() => ({
  listCampaignSpells: vi.fn(), getCampaignSpell: vi.fn(), getSpellSeedStatus: vi.fn(async () => ({ srdCount: 0, canSeed: false })),
  listCampaignCharacterOptions: vi.fn(), setShownEntry: vi.fn(async () => {}), getCampaignSources: vi.fn(async () => ({ sources: [] })),
}));
vi.mock('@/services/api', () => ({ api, default: api }));

const base = { source: 'custom:bell', gameSystem: null, campaignId: null, updatedAt: '' };
const spell = (id: string, name: string, over = {}) => ({ ...base, id, name, level: 1, school: null, castingTime: null, range: null, components: null, duration: null, concentration: false, ritual: false, area: null, element: 'none', ...over });
const species = { ...base, id: 'g', name: 'Gloam Folk', data: { size: 'Small', speed: 30, subspecies: [] }, description: 'They wait.', featureTexts: {}, dmOnly: true, shownToPlayers: true };
const show = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

beforeEach(() => {
  vi.clearAllMocks();
  campaign.role = 'GM';
  api.listCampaignSpells.mockResolvedValue([spell('a', 'Gloam Veil', { dmOnly: true, shownToPlayers: false }), spell('b', 'Plain Light')]);
  api.getCampaignSpell.mockImplementation(async (_c: string, id: string) => ({ ...spell(id, id), description: 'Text.' }));
  api.listCampaignCharacterOptions.mockResolvedValue({ species: [species], backgrounds: [], feats: [] });
});

it('the line says whether the players see it, and nothing of any other entry', () => {
  expect(dmOnlyNote({ dmOnly: true, shownToPlayers: false })).toBe('DM only. Players do not see it.');
  expect(dmOnlyNote({ dmOnly: true, shownToPlayers: true })).toBe('DM only. Shown to the players of this campaign.');
  expect(dmOnlyNote({})).toBeUndefined();
});

describe('a spell', () => {
  it('is shown from its menu, and another spell of the server has none', async () => {
    show(<SpellLibrary isOpen onClose={() => {}} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Plain Light' }));
    expect(screen.getAllByText('Hidden from players')).toHaveLength(1); // on the closed row of Gloam Veil
    expect(screen.queryByText(/^DM only/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'More for Plain Light' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Gloam Veil' }));
    expect(screen.getByText('DM only. Players do not see it.')).toBeInTheDocument();
    const read = api.listCampaignSpells.mock.calls.length;
    await userEvent.click(screen.getByRole('button', { name: 'More for Gloam Veil' }));
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Show to players']);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Show to players' }));
    expect(api.setShownEntry).toHaveBeenCalledWith('c', 'spells', 'a', true);
    expect(await screen.findByText('Players can see Gloam Veil.')).toBeInTheDocument();
    // The row says so at once, still open, and the list of all spells is not read for it.
    expect(screen.getByText('DM only. Shown to the players of this campaign.')).toBeInTheDocument();
    expect(api.listCampaignSpells).toHaveBeenCalledTimes(read);
  });
});

describe('an option', () => {
  it('is hidden again with the button in its open row', async () => {
    show(<OptionsLibrary isOpen onClose={() => {}} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Gloam Folk' }));
    expect(screen.queryByText('Hidden from players')).toBeNull();
    expect(screen.getByText('DM only. Shown to the players of this campaign.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Hide Gloam Folk from players' }));
    expect(api.setShownEntry).toHaveBeenCalledWith('c', 'species', 'g', false);
    await waitFor(() => expect(screen.getByText('Gloam Folk is hidden from players.')).toBeInTheDocument());
  });
});
