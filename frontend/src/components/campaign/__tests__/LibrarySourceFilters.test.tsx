/**
 * The Library's filters, the same on every tab: the tab's own value (level,
 * CR, rarity) and the source side by side, the source listing each import's
 * tag under Imported. Creatures ask the server for the imports, as the list
 * comes a page at a time; Spells and Items read them off the list.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import CreatureLibrary from '../CreatureLibrary';
import SpellLibrary from '../SpellLibrary';
import ItemLibrary from '../ItemLibrary';
import type { SpellSummary } from '@/types/spells';
import type { ItemSummary } from '@/types/items';
import { librarySortKey } from '../LibraryRow';

vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({ campaign: { id: 'campaign-1', gameSystem: 'FIFTH_EDITION' }, userRole: 'GM', currentMap: null, viewedMap: null }),
}));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket: null }) }));
vi.mock('@/components/assets/AssetPicker', () => ({ default: () => null }));

const api = vi.hoisted(() => ({
  listCreatures: vi.fn(),
  getSeedStatus: vi.fn(),
  listCreatureFavorites: vi.fn(),
  listCampaignSpells: vi.fn(),
  getSpellSeedStatus: vi.fn(),
  listCampaignItems: vi.fn(),
  getCampaignSources: vi.fn(),
}));
vi.mock('@/services/api', () => ({ api, default: api }));

const withQueries = (ui: React.ReactElement) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

/** A select's entries as "group/label", in order. */
const entries = (select: HTMLElement) =>
  within(select).getAllByRole('option').map((o) => (o.parentElement?.tagName === 'OPTGROUP' ? `${(o.parentElement as HTMLOptGroupElement).label}/` : '') + o.textContent);

/** Items' filter bar: the segment's closed words, and the list a segment opens (one choice per row, the chosen one marked). */
const segment = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) });
const choices = async (name: string) => { await userEvent.click(segment(name)); return within(screen.getByRole('listbox', { name })).getAllByRole('option').map((o) => o.textContent); };
const choose = async (name: string, choice: string) => { await userEvent.click(segment(name)); await userEvent.click(within(screen.getByRole('listbox', { name })).getByRole('option', { name: choice })); };

const SOURCE_ENTRIES = ['All sources', 'Campaign', 'Server', 'SRD 5.1', 'Imported/All imported', 'Imported/GRIMOIRE', 'Imported/TOME'];

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  api.getSeedStatus.mockResolvedValue({ srdCount: 0, customCount: 0, seedInProgress: false, canSeed: false });
  api.listCreatureFavorites.mockResolvedValue({ favoriteIds: [], creatures: [] });
  api.getSpellSeedStatus.mockResolvedValue({ srdCount: 0, seedInProgress: false, canSeed: false });
  api.getCampaignSources.mockResolvedValue({ edition: '2014', sources: [] });
});

describe('Library › Creatures filters', () => {
  it('shows CR and source side by side, not behind a Filters toggle, the source with every import the server names', async () => {
    api.listCreatures.mockResolvedValue({ creatures: [], total: 0, importedSources: ['custom:tome', 'custom:grimoire'] });
    render(<CreatureLibrary isOpen onClose={() => {}} />);

    const source = await screen.findByRole('combobox', { name: 'Source' });
    await waitFor(() => expect(entries(source)).toEqual(SOURCE_ENTRIES));
    const cr = screen.getByRole('combobox', { name: 'Challenge rating' });
    expect(entries(cr).slice(0, 3)).toEqual(['All CRs', 'CR 0', 'CR 1/8']);
    expect(cr.parentElement?.parentElement).toBe(source.parentElement?.parentElement);
    expect(screen.queryByRole('button', { name: 'Filters' })).not.toBeInTheDocument();
  });

  it("asks the server for one import's creatures, and for every import's", async () => {
    api.listCreatures.mockResolvedValue({ creatures: [], total: 0, importedSources: ['custom:tome'] });
    render(<CreatureLibrary isOpen onClose={() => {}} />);
    const source = await screen.findByRole('combobox', { name: 'Source' });
    await waitFor(() => expect(entries(source)).toContain('Imported/TOME'));

    await userEvent.selectOptions(source, 'custom:tome');
    await waitFor(() => expect(api.listCreatures).toHaveBeenLastCalledWith('campaign-1', expect.objectContaining({ source: 'custom:tome' })));
    await userEvent.selectOptions(source, 'imported');
    await waitFor(() => expect(api.listCreatures).toHaveBeenLastCalledWith('campaign-1', expect.objectContaining({ source: 'imported' })));
  });
});

function spell(over: Partial<SpellSummary>): SpellSummary {
  return {
    id: 's1', name: 'Ember Rain', source: 'custom', gameSystem: null, campaignId: 'campaign-1', level: 2, school: null,
    castingTime: null, range: null, components: null, duration: null, concentration: false, ritual: false,
    area: null, element: 'none', updatedAt: '2026-12-01T00:00:00.000Z', ...over,
  };
}

describe('Library › Spells filters', () => {
  it("lists each import's tag under Imported and shows only that import's spells", async () => {
    api.listCampaignSpells.mockResolvedValue([
      spell({}),
      spell({ id: 's2', name: 'Thorn Lattice', source: 'custom:tome', campaignId: null }),
      spell({ id: 's3', name: 'Hollow Echo', source: 'custom:grimoire', campaignId: null }),
    ]);
    withQueries(<SpellLibrary isOpen onClose={() => {}} />);
    expect(await screen.findByText('Hollow Echo')).toBeInTheDocument();

    const source = screen.getByRole('combobox', { name: 'Source' });
    expect(entries(source)).toEqual(SOURCE_ENTRIES);
    await userEvent.selectOptions(source, 'custom:tome');
    expect(screen.getByText('Thorn Lattice')).toBeInTheDocument();
    expect(screen.queryByText('Hollow Echo')).not.toBeInTheDocument();
    expect(screen.queryByText('Ember Rain')).not.toBeInTheDocument();

    await userEvent.selectOptions(source, 'imported');
    expect(screen.getByText('Hollow Echo')).toBeInTheDocument();
    expect(screen.queryByText('Ember Rain')).not.toBeInTheDocument();
  });

  it('filters by Touch or Ranged in the same row as level and source, a Self spell only under All ranges', async () => {
    api.listCampaignSpells.mockResolvedValue([
      spell({ range: 'Touch' }),
      spell({ id: 's2', name: 'Thorn Lattice', range: '60 feet' }),
      spell({ id: 's3', name: 'Hollow Echo', range: 'Self (15-foot cone)' }),
    ]);
    withQueries(<SpellLibrary isOpen onClose={() => {}} />);
    expect(await screen.findByText('Hollow Echo')).toBeInTheDocument();

    const range = screen.getByRole('combobox', { name: 'Range' });
    expect(entries(range)).toEqual(['All ranges', 'Touch', 'Ranged']);
    const row = (select: HTMLElement) => select.closest('.grid');
    expect(row(range)).not.toBeNull();
    expect(row(range)).toBe(row(screen.getByRole('combobox', { name: 'Level' })));
    expect(row(range)).toBe(row(screen.getByRole('combobox', { name: 'Source' })));
    await userEvent.selectOptions(range, 'touch');
    expect(screen.getByText('Ember Rain')).toBeInTheDocument();
    expect(screen.queryByText('Thorn Lattice')).not.toBeInTheDocument();
    expect(screen.queryByText('Hollow Echo')).not.toBeInTheDocument();
    await userEvent.selectOptions(range, 'ranged');
    expect(screen.getByText('Thorn Lattice')).toBeInTheDocument();
    expect(screen.queryByText('Ember Rain')).not.toBeInTheDocument();
    expect(screen.queryByText('Hollow Echo')).not.toBeInTheDocument();
  });

  it("shows a narrow row's short label for each choice, hidden from a screen reader, the select keeping its words", async () => {
    api.listCampaignSpells.mockResolvedValue([spell({ range: 'Touch' }), spell({ id: 's2', name: 'Hollow Echo', source: 'custom:tome' })]);
    withQueries(<SpellLibrary isOpen onClose={() => {}} />);
    expect(await screen.findByText('Hollow Echo')).toBeInTheDocument();

    const short = (name: string) => screen.getByRole('combobox', { name }).nextElementSibling as HTMLElement;
    expect(['Level', 'Range', 'Source'].map((name) => short(name).textContent)).toEqual(['Level', 'Range', 'Source']);
    expect(short('Level')).toHaveAttribute('aria-hidden', 'true');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Level' }), '3');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Range' }), 'touch');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Source' }), 'custom:tome');
    expect(['Level', 'Range', 'Source'].map((name) => short(name).textContent)).toEqual(['Lv 3', 'Touch', 'TOME']);
    expect(screen.getByRole('combobox', { name: 'Level' })).toHaveDisplayValue('Level 3');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Level' }), '0');
    expect(short('Level')).toHaveTextContent('Cantrip');
  });
});

function item(over: Partial<ItemSummary>): ItemSummary {
  return {
    id: 'i1', name: 'Tin Whistle', source: 'custom', gameSystem: null, campaignId: null, kind: 'gear', subtype: null,
    rarity: null, requiresAttunement: false, attunementNote: null, costCp: 20, weightLb: 0.5, damage: null, properties: [],
    armorClass: null, strengthReq: null, bonus: null, stealthDisadvantage: false, hidden: false, baseItemId: null,
    updatedAt: '2026-12-01T00:00:00.000Z', ...over,
  };
}

describe('Library › Items filters', () => {
  it('puts kind and rarity first and the source last, as Spells and Creatures do, the source keeping its own entries and listing each import', async () => {
    api.listCampaignItems.mockResolvedValue([
      item({}),
      item({ id: 'i2', name: 'Moonwater Flask', source: 'custom:vault' }),
      item({ id: 'o2', name: 'Moonwater Flask', source: 'custom:vault', campaignId: 'campaign-1', baseItemId: 'i2' }),
    ]);
    withQueries(<ItemLibrary isOpen onClose={() => {}} />);
    expect(await screen.findByText('Tin Whistle')).toBeInTheDocument();

    const bar = screen.getByRole('group', { name: 'Filters' });
    expect(within(bar).getAllByRole('button').map((b) => b.textContent)).toEqual(['KindAll', 'RarityAll', 'SourceAll']);
    expect(await choices('Source')).toEqual(['All sources', 'Campaign’s own', 'Changed here', 'Server’s', 'Hidden', 'All imported', 'VAULT']);

    await userEvent.click(screen.getByRole('option', { name: 'VAULT' }));
    expect(segment('Source')).toHaveTextContent('SourceVAULT');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.getAllByText('Moonwater Flask')).toHaveLength(2);
    expect(screen.queryByText('Tin Whistle')).not.toBeInTheDocument();
  });

  it('filters by kind, listing the kinds the library holds', async () => {
    api.listCampaignItems.mockResolvedValue([item({}), item({ id: 'i3', name: 'Oak Staff', kind: 'staff' })]);
    withQueries(<ItemLibrary isOpen onClose={() => {}} />);
    expect(await screen.findByText('Tin Whistle')).toBeInTheDocument();
    expect(await choices('Kind')).toEqual(['All kinds', 'Gear', 'Staff']);
    await userEvent.click(screen.getByRole('option', { name: 'Staff' }));
    expect(screen.queryByText('Tin Whistle')).not.toBeInTheDocument();
    expect(screen.getByText('Oak Staff')).toBeInTheDocument();
    // A set filter shows its value; the first row clears it.
    expect(segment('Kind')).toHaveTextContent('KindStaff');
    await choose('Kind', 'All kinds');
    expect(screen.getByText('Tin Whistle')).toBeInTheDocument();
  });
});

describe('Library › Creatures type filter', () => {
  const beast = { id: 'c1', name: 'Wolf', source: 'srd', campaignId: null, challengeRating: '1/4', creatureType: 'Medium beast', statBlock: null };
  const goblin = { ...beast, id: 'c3', name: 'Goblin', creatureType: 'Small humanoid (goblinoid)' };

  it("lists the server's types (not only the loaded page's) and asks the server for the chosen one", async () => {
    api.listCreatures.mockImplementation((_c: string, params?: { type?: string }) => Promise.resolve(params?.type === 'Humanoid'
      ? { creatures: [goblin], total: 1, importedSources: [], creatureKinds: ['Beast', 'Dragon', 'Humanoid'] }
      : { creatures: [beast], total: 90, importedSources: [], creatureKinds: ['Beast', 'Dragon', 'Humanoid'] }));
    render(<CreatureLibrary isOpen onClose={() => {}} />);
    const type = await screen.findByRole('combobox', { name: 'Creature type' });
    // Dragon and Humanoid are on pages not loaded yet; they are still there to choose.
    await waitFor(() => expect(entries(type)).toEqual(['All types', 'Beast', 'Dragon', 'Humanoid']));
    await userEvent.selectOptions(type, 'Humanoid');
    await waitFor(() => expect(api.listCreatures).toHaveBeenLastCalledWith('campaign-1', expect.objectContaining({ type: 'Humanoid', offset: 0 })));
    expect(await screen.findByText('Goblin')).toBeInTheDocument();
    expect(screen.queryByText('Wolf')).not.toBeInTheDocument();
  });
});

describe('Library › one search row and one filter row', () => {
  const names = () => screen.getAllByRole('button').map((b) => b.getAttribute('aria-label')).filter((n) => n && /^(Sort|New|Import)/.test(n));
  const labels = (...filters: string[]) => filters.map((name) => (screen.getByRole('combobox', { name }).nextElementSibling as HTMLElement).textContent);

  it('Creatures: Sort and New in the search row, CR and Source in one row of equal columns', async () => {
    api.listCreatures.mockResolvedValue({ creatures: [], total: 0, importedSources: [] });
    render(<CreatureLibrary isOpen onClose={() => {}} />);
    await screen.findByRole('combobox', { name: 'Source' });
    expect(names()).toEqual(['Sort: name, A to Z', 'New creature']);
    expect(screen.getByRole('searchbox', { name: 'Search creatures' })).toBeInTheDocument();
    expect(labels('Challenge rating', 'Source')).toEqual(['CR', 'Source']);
    expect(screen.getByRole('combobox', { name: 'Source' }).closest('.grid')).toHaveClass('grid-flow-col', 'auto-cols-fr');
  });

  it('Spells: Sort and New, then Level, Range, Source', async () => {
    api.listCampaignSpells.mockResolvedValue([spell({})]);
    withQueries(<SpellLibrary isOpen onClose={() => {}} />);
    expect(await screen.findByText('Ember Rain')).toBeInTheDocument();
    expect(names()).toEqual(['Sort: name, A to Z', 'New spell']);
    expect(labels('Level', 'Range', 'Source')).toEqual(['Level', 'Range', 'Source']);
  });

  it('Items: New alone, then Rarity and Source', async () => {
    api.listCampaignItems.mockResolvedValue([item({})]);
    withQueries(<ItemLibrary isOpen onClose={() => {}} />);
    await screen.findByRole('searchbox', { name: 'Search items' });
    expect(names()).toEqual(['New item']);
    expect(screen.getAllByRole('button').filter((b) => b.closest('[role=group]')).map((b) => b.textContent)).toEqual(['KindAll', 'RarityAll', 'SourceAll']);
  });

  it('draws the empty state the same on every tab: an icon over a centred line', async () => {
    api.listCampaignItems.mockResolvedValue([]);
    api.listCampaignSpells.mockResolvedValue([]);
    api.listCreatures.mockResolvedValue({ creatures: [], total: 0, importedSources: [] });
    for (const ui of [<ItemLibrary isOpen onClose={() => {}} />, <SpellLibrary isOpen onClose={() => {}} />]) {
      const { unmount } = withQueries(ui);
      const line = await screen.findByText(/^No (items|spells) yet/);
      expect(line.parentElement).toHaveClass('items-center', 'text-center');
      expect(line.parentElement?.querySelector('svg')).not.toBeNull();
      unmount();
    }
    render(<CreatureLibrary isOpen onClose={() => {}} />);
    const line = await screen.findByText('No creatures in the library yet.');
    expect(line.parentElement).toHaveClass('items-center', 'text-center');
  });
});

describe('Library sort', () => {
  it('sorts Spells by name, then level lowest first, then highest first, kept on this device', async () => {
    api.listCampaignSpells.mockResolvedValue([
      spell({ id: 'a', name: 'Mind Knot', level: 2 }), spell({ id: 'b', name: 'Kindle Spark', level: 0 }), spell({ id: 'c', name: 'Ember Burst', level: 3 }),
    ]);
    const { unmount } = withQueries(<SpellLibrary isOpen onClose={() => {}} />);
    await screen.findByText('Mind Knot');
    const rows = () => Array.from(document.querySelectorAll('.library-row-name')).map((n) => n.textContent);
    // On the search row, beside the field.
    const button = screen.getByRole('button', { name: 'Sort: name, A to Z' });
    expect(button.parentElement).toBe(screen.getByRole('searchbox', { name: 'Search spells' }).parentElement?.parentElement);
    expect(rows()).toEqual(['Ember Burst', 'Kindle Spark', 'Mind Knot']);

    await userEvent.click(button);
    expect(screen.getByRole('button', { name: 'Sort: level, lowest first' })).toBeInTheDocument();
    expect(rows()).toEqual(['Kindle Spark', 'Mind Knot', 'Ember Burst']);
    await userEvent.click(screen.getByRole('button', { name: 'Sort: level, lowest first' }));
    expect(rows()).toEqual(['Ember Burst', 'Mind Knot', 'Kindle Spark']);
    expect(localStorage.getItem(librarySortKey('spells'))).toBe('down');

    unmount();
    withQueries(<SpellLibrary isOpen onClose={() => {}} />);
    expect(await screen.findByRole('button', { name: 'Sort: level, highest first' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Sort: level, highest first' }));
    expect(screen.getByRole('button', { name: 'Sort: name, A to Z' })).toBeInTheDocument();
  });

  it('asks the server for Creatures by CR, as the list comes a page at a time', async () => {
    api.listCreatures.mockResolvedValue({ creatures: [], total: 0, importedSources: [] });
    render(<CreatureLibrary isOpen onClose={() => {}} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Sort: name, A to Z' }));
    await waitFor(() => expect(api.listCreatures).toHaveBeenLastCalledWith('campaign-1', expect.objectContaining({ sort: 'cr' })));
    await userEvent.click(screen.getByRole('button', { name: 'Sort: CR, lowest first' }));
    await waitFor(() => expect(api.listCreatures).toHaveBeenLastCalledWith('campaign-1', expect.objectContaining({ sort: '-cr' })));
    await userEvent.click(screen.getByRole('button', { name: 'Sort: CR, highest first' }));
    await waitFor(() => expect(api.listCreatures).toHaveBeenLastCalledWith('campaign-1', expect.objectContaining({ sort: undefined })));
  });
});
