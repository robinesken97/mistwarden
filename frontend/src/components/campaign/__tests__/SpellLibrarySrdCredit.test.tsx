// Modified for Mistwarden on 2026-12-26: comments and test wording name the app Mistwarden.
/**
 * The SRD 5.1 credit in the Spell Library, which its CC BY 4.0 licence asks
 * for wherever the material is shown: at the foot of the library whenever it
 * may list an SRD spell, word for word, with the line saying it was changed.
 */

import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import SpellLibrary from '../SpellLibrary';
import type { SpellSummary } from '@/types/spells';
import { SRD_ATTRIBUTION, SRD_MODIFIED } from '@/constants/gameContentNotices';

const role = vi.hoisted(() => ({ value: 'PLAYER' }));
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({ campaign: { id: 'campaign-1' }, userRole: role.value }),
}));

const api = vi.hoisted(() => ({
  listCampaignSpells: vi.fn(),
  getSpellSeedStatus: vi.fn(),
  getCampaignSpell: vi.fn(),
}));
vi.mock('@/services/api', () => ({ api, default: api }));

function spell(over: Partial<SpellSummary>): SpellSummary {
  return {
    id: 's1', name: 'Ember Rain', source: 'custom', gameSystem: null, campaignId: 'campaign-1', level: 2, school: null,
    castingTime: null, range: null, components: null, duration: null, concentration: false, ritual: false,
    area: null, element: 'none', updatedAt: '2026-12-01T00:00:00.000Z', ...over,
  };
}

function renderLibrary() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><SpellLibrary isOpen onClose={() => {}} /></QueryClientProvider>);
}

const CREDIT = /System Reference Document 5\.1/;

beforeEach(() => vi.clearAllMocks());

describe('the SRD credit in the Spell Library', () => {
  it('shows while the library lists an SRD spell, with the line saying it was changed', async () => {
    api.listCampaignSpells.mockResolvedValue([spell({}), spell({ id: 'srd1', name: 'Fireball', source: 'srd', campaignId: null, level: 3 })]);
    api.getSpellSeedStatus.mockResolvedValue({ srdCount: 319, seedInProgress: false, canSeed: false });
    renderLibrary();

    expect(await screen.findByText('Fireball')).toBeInTheDocument();
    expect(screen.getByText(CREDIT).textContent).toBe(SRD_ATTRIBUTION);
    expect(screen.getByText(SRD_MODIFIED)).toHaveClass('text-xs', 'text-ink-muted');
  });

  it('is not shown while the server holds no SRD spell', async () => {
    api.listCampaignSpells.mockResolvedValue([spell({})]);
    api.getSpellSeedStatus.mockResolvedValue({ srdCount: 0, seedInProgress: false, canSeed: false });
    renderLibrary();

    expect(await screen.findByText('Ember Rain')).toBeInTheDocument();
    expect(screen.queryByText(CREDIT)).not.toBeInTheDocument();
  });

  it('offers a player neither a new spell nor the import, and tells them who imports', async () => {
    api.listCampaignSpells.mockResolvedValue([]);
    api.getSpellSeedStatus.mockResolvedValue({ srdCount: 0, seedInProgress: false, canSeed: false });
    renderLibrary();

    expect(await screen.findByText(/An administrator can import the SRD spells/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /New spell/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Import SRD spells/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Import/ })).not.toBeInTheDocument();
  });
});

describe('the menu of a spell by right click', () => {
  const entries = async (name: string) => {
    fireEvent.contextMenu(await screen.findByText(name));
    await new Promise((resolve) => setTimeout(resolve, 50));
    return screen.queryAllByRole('menuitem').map((entry) => entry.textContent);
  };
  beforeEach(() => {
    api.listCampaignSpells.mockResolvedValue([spell({}), spell({ id: 'srd1', name: 'Fireball', source: 'srd', campaignId: null, level: 3 })]);
    api.getSpellSeedStatus.mockResolvedValue({ srdCount: 319, seedInProgress: false, canSeed: false });
  });
  afterEach(() => { role.value = 'PLAYER'; });

  it('is not there for a player', async () => {
    renderLibrary();
    expect(await entries('Ember Rain')).toEqual([]);
  });

  it('is there for the DM on a spell of the campaign, not on one of the SRD', async () => {
    role.value = 'GM';
    renderLibrary();
    expect(await entries('Fireball')).toEqual([]);
    expect(await entries('Ember Rain')).toEqual(['Edit', 'Delete']);
  });
});

describe("an opened spell's map template", () => {
  it('is named only where the spell has an area', async () => {
    api.listCampaignSpells.mockResolvedValue([spell({}), spell({ id: 's2', name: 'Ring of Frost', area: { shape: 'sphere', sizeFt: 20 } })]);
    api.getSpellSeedStatus.mockResolvedValue({ srdCount: 0, seedInProgress: false, canSeed: false });
    api.getCampaignSpell.mockResolvedValue({ ...spell({}), description: 'Plain.' });
    renderLibrary();

    fireEvent.click(await screen.findByRole('button', { name: /^Ember Rain/ }));
    expect(screen.queryByText('Map area')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Ring of Frost/ }));
    expect(screen.getByText('Map area')).toBeInTheDocument();
  });
});
