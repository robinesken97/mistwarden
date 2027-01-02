/**
 * The Library's filters, the same on every tab: the tab's own value (level,
 * CR, rarity) and the source side by side, the source choosing several, with
 * each import under its edition's books. Creatures ask the server for the imports, as the list
 * comes a page at a time; Spells and Items read them off the list.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import CreatureLibrary from '../CreatureLibrary';
import SpellLibrary from '../SpellLibrary';
import ItemLibrary from '../ItemLibrary';
import type { SpellSummary } from '@/types/spells';
import type { ItemSummary } from '@/types/items';
import { librarySortKey } from '../LibraryRow';
import { chooseOption, nativeSelect } from '@/test/select';
import { EMPTY_STRUCTURE } from '@/utils/rules/effects/itemFields';

vi.mock('@/contexts/CampaignContext', () => ({
  useOptionalCampaign: () => null,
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

/** A select's entries, in order. */
const entries = (select: HTMLElement) => Array.from(nativeSelect(select).options, (o) => o.text);
/** The panel takes the focus a frame after it opens (useFocusTrap); a menu opened before that would lose it and close. */
const panelFocused = () => waitFor(() => expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement));
/** The rows a Source menu shows checked. */
const checked = () => within(screen.getByRole('listbox', { name: 'Source' })).getAllByRole('option', { selected: true }).map((o) => o.textContent);

// The books' editions are not known here (getCampaignSources sends none), so they stand in one group.
const SOURCE_ENTRIES = ['All sources', 'Origin', 'Campaign', 'Server', 'SRD 5.1', 'Books', 'GRIMOIRE', 'TOME'];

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
    expect(cr.closest('[role=group]')).toBe(source.closest('[role=group]'));
    expect(screen.queryByRole('button', { name: 'Filters' })).not.toBeInTheDocument();
  });

  const lastSource = () => (api.listCreatures.mock.lastCall![1] as { source?: string }).source;

  it('asks the server for one source as before, for several as one value with commas, and for none without it', async () => {
    api.listCreatures.mockResolvedValue({ creatures: [], total: 0, importedSources: ['custom:tome', 'custom:grimoire'] });
    render(<CreatureLibrary isOpen onClose={() => {}} />);
    const source = await screen.findByRole('combobox', { name: 'Source' });
    await waitFor(() => expect(entries(source)).toContain('TOME'));
    expect(lastSource()).toBeUndefined();

    chooseOption(source, 'custom:tome');
    await waitFor(() => expect(lastSource()).toBe('custom:tome'));
    chooseOption(source, 'srd');
    await waitFor(() => expect(lastSource()).toBe('custom:tome,srd'));
    expect(source).toHaveTextContent('Source 2');
    // The head takes its whole group along; a group's head is never sent.
    chooseOption(source, 'Books');
    await waitFor(() => expect(lastSource()).toBe('custom:tome,srd,custom:grimoire'));
    expect(checked()).toEqual(['SRD 5.1', 'Books', 'GRIMOIRE', 'TOME']);
    chooseOption(source, 'Books');
    await waitFor(() => expect(lastSource()).toBe('srd'));
    chooseOption(source, 'All sources');
    await waitFor(() => expect(lastSource()).toBeUndefined());
    expect(checked()).toEqual(['All sources']);
  });

  it('offers only the sources the server names, so it never asks for one it refuses', async () => {
    api.listCreatures.mockResolvedValue({ creatures: [], total: 0, importedSources: ['custom:tome'] });
    render(<CreatureLibrary isOpen onClose={() => {}} />);
    const source = await screen.findByRole('combobox', { name: 'Source' });
    await waitFor(() => expect(entries(source)).toEqual(['All sources', 'Origin', 'Campaign', 'Server', 'SRD 5.1', 'Books', 'TOME']));
    for (const o of nativeSelect(source).options) if (o.value && !o.value.startsWith('group:')) expect(o.value).toMatch(/^(campaign|instance|srd|custom:[a-z]+)$/);
  });

  it('still names a picked book the server no longer lists, and All sources clears it', async () => {
    api.listCreatures.mockImplementation((_c: string, p?: { source?: string }) =>
      Promise.resolve({ creatures: [], total: 0, importedSources: p?.source ? [] : ['custom:tome'] }));
    render(<CreatureLibrary isOpen onClose={() => {}} />);
    const source = await screen.findByRole('combobox', { name: 'Source' });
    await waitFor(() => expect(entries(source)).toContain('TOME'));
    chooseOption(source, 'custom:tome');
    await waitFor(() => expect(entries(source)).not.toContain('TOME'));
    expect(source).toHaveTextContent('TOME');
    expect(screen.queryAllByRole('option', { selected: true })).toEqual([]);
    chooseOption(source, 'All sources');
    await waitFor(() => expect(lastSource()).toBeUndefined());
    expect(source).toHaveTextContent(/^Source$/);
  });

  it("keeps the newest picks' list when an older answer comes last", async () => {
    const creature = (name: string) => ({ id: name, name, source: 'srd', campaignId: null, challengeRating: '1', creatureType: 'beast', statBlock: null });
    let late: (v: unknown) => void = () => {};
    api.listCreatures.mockImplementation((_c: string, p?: { source?: string }) => (p?.source === 'srd'
      ? new Promise((done) => { late = done; })
      : Promise.resolve({ creatures: [creature(p?.source ? 'Newest' : 'First')], total: 1, importedSources: [] })));
    render(<CreatureLibrary isOpen onClose={() => {}} />);
    await screen.findByText('First');
    const source = screen.getByRole('combobox', { name: 'Source' });
    chooseOption(source, 'srd');
    await waitFor(() => expect(lastSource()).toBe('srd'));
    chooseOption(source, 'campaign');
    expect(await screen.findByText('Newest')).toBeInTheDocument();
    await act(async () => late({ creatures: [creature('Stale')], total: 1, importedSources: [] }));
    expect(screen.queryByText('Stale')).toBeNull();
    expect(screen.getByText('Newest')).toBeInTheDocument();
  });

  it("does not ask for the filters' entries again while somebody types, and keeps those it has", async () => {
    const creature = { id: 'c1', name: 'Wolf', source: 'srd', campaignId: null, challengeRating: '1', creatureType: 'beast', statBlock: null };
    // As the route answers: without the entries where the request leaves them out.
    api.listCreatures.mockImplementation((_c: string, p?: { menus?: string }) =>
      Promise.resolve({ creatures: [creature], total: 1, ...(p?.menus !== '0' && { importedSources: ['custom:tome'], creatureKinds: ['Beast'] }) }));
    render(<CreatureLibrary isOpen onClose={() => {}} />);
    const source = await screen.findByRole('combobox', { name: 'Source' });
    await waitFor(() => expect(entries(source)).toContain('TOME'));
    const asked = () => api.listCreatures.mock.calls.map((c) => c[1] as { search?: string; menus?: string });
    expect(asked().map((p) => p.menus)).toEqual([undefined]);

    // Three letters, one request.
    for (const typed of ['w', 'wo', 'wol']) fireEvent.change(screen.getByRole('searchbox'), { target: { value: typed } });
    await waitFor(() => expect(asked()).toHaveLength(2));
    expect(asked()[1]).toMatchObject({ search: 'wol', menus: '0' });
    await screen.findByText('Results');
    expect(entries(source)).toContain('TOME');
    expect(entries(screen.getByRole('combobox', { name: 'Creature type' }))).toEqual(['All types', 'Beast']);

    // A filter reads them anew.
    chooseOption(source, 'srd');
    await waitFor(() => expect(asked()).toHaveLength(3));
    expect(asked()[2].menus).toBeUndefined();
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
  it("lists each import under Books and shows the spells of every picked source", async () => {
    api.listCampaignSpells.mockResolvedValue([
      spell({}),
      spell({ id: 's2', name: 'Thorn Lattice', source: 'custom:tome', campaignId: null }),
      spell({ id: 's3', name: 'Hollow Echo', source: 'custom:grimoire', campaignId: null }),
    ]);
    withQueries(<SpellLibrary isOpen onClose={() => {}} />);
    expect(await screen.findByText('Hollow Echo')).toBeInTheDocument();

    const source = screen.getByRole('combobox', { name: 'Source' });
    expect(entries(source)).toEqual(SOURCE_ENTRIES);
    chooseOption(source, 'custom:tome');
    expect(screen.getByText('Thorn Lattice')).toBeInTheDocument();
    expect(screen.queryByText('Hollow Echo')).not.toBeInTheDocument();
    expect(screen.queryByText('Ember Rain')).not.toBeInTheDocument();

    // A second one adds its spells; the menu is still open.
    chooseOption(source, 'custom:grimoire');
    expect(source).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Thorn Lattice')).toBeInTheDocument();
    expect(screen.getByText('Hollow Echo')).toBeInTheDocument();
    expect(screen.queryByText('Ember Rain')).not.toBeInTheDocument();
    chooseOption(source, 'campaign');
    expect(screen.getByText('Ember Rain')).toBeInTheDocument();
    // None left is every source.
    chooseOption(source, '');
    expect(screen.getByText('Ember Rain')).toBeInTheDocument();
    expect(source).toHaveTextContent(/^Source$/);
  });

  it("names the books by title under their edition, with a search field from eight on that finds a tag too, and the keys work in it", async () => {
    const tags = ['aaa', 'bbb', 'ccc', 'ddd', 'eee', 'fff', 'ggg', 'hhh'];
    api.getCampaignSources.mockResolvedValue({ edition: '2014', sources: tags.map((t, i) => ({ tag: `custom:${t}`, name: `Book ${i + 1}`, edition: i < 5 ? '2014' : '2024' })) });
    api.listCampaignSpells.mockResolvedValue(tags.map((t, i) => spell({ id: t, name: `Charm ${i + 1}`, source: `custom:${t}`, campaignId: null })));
    withQueries(<SpellLibrary isOpen onClose={() => {}} />);
    await screen.findByText('Charm 8');
    const source = screen.getByRole('combobox', { name: 'Source' });
    await waitFor(() => expect(entries(source)).toEqual(['All sources', 'Origin', 'Campaign', 'Server', 'SRD 5.1', '2014 books', 'Book 1', 'Book 2', 'Book 3', 'Book 4', 'Book 5', '2024 books', 'Book 6', 'Book 7', 'Book 8']));
    await panelFocused();
    source.focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.tab();
    expect(screen.getByRole('searchbox', { name: 'Search sources' })).toHaveFocus();
    await userEvent.keyboard('ggg{ArrowDown}{ArrowDown}{Enter}');
    expect(source).toHaveTextContent('GGG');
    expect(screen.getByText('Charm 7')).toBeInTheDocument();
    expect(screen.queryByText('Charm 6')).toBeNull();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(source).toHaveFocus();
    // The whole library stays open, and the row tells its source only once it is open.
    await userEvent.click(screen.getByRole('button', { name: /^Charm 7/ }));
    expect(screen.getByText(/^Source:/).parentElement).toHaveTextContent('Source: Book 7');
  });

  it('has no search field with seven books', async () => {
    api.listCampaignSpells.mockResolvedValue(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((t) => spell({ id: t, name: `Charm ${t}`, source: `custom:${t}`, campaignId: null })));
    withQueries(<SpellLibrary isOpen onClose={() => {}} />);
    await screen.findByText('Charm g');
    await panelFocused();
    await userEvent.click(screen.getByRole('combobox', { name: 'Source' }));
    expect(screen.queryByRole('searchbox', { name: 'Search sources' })).toBeNull();
    // Touch rows are 44 px, a mouse's 32.
    expect(screen.getByRole('option', { name: 'All sources' })).toHaveClass('min-h-8', 'pointer-coarse:min-h-11');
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
    const row = (select: HTMLElement) => select.closest('[role=group]');
    expect(row(range)).not.toBeNull();
    expect(row(range)).toBe(row(screen.getByRole('combobox', { name: 'Level' })));
    expect(row(range)).toBe(row(screen.getByRole('combobox', { name: 'Source' })));
    chooseOption(range, 'touch');
    expect(screen.getByText('Ember Rain')).toBeInTheDocument();
    expect(screen.queryByText('Thorn Lattice')).not.toBeInTheDocument();
    expect(screen.queryByText('Hollow Echo')).not.toBeInTheDocument();
    chooseOption(range, 'ranged');
    expect(screen.getByText('Thorn Lattice')).toBeInTheDocument();
    expect(screen.queryByText('Ember Rain')).not.toBeInTheDocument();
    expect(screen.queryByText('Hollow Echo')).not.toBeInTheDocument();
  });

  it("shows a narrow row's short label for each choice, hidden from a screen reader, the select keeping its words", async () => {
    api.listCampaignSpells.mockResolvedValue([spell({ range: 'Touch' }), spell({ id: 's2', name: 'Hollow Echo', source: 'custom:tome' })]);
    withQueries(<SpellLibrary isOpen onClose={() => {}} />);
    expect(await screen.findByText('Hollow Echo')).toBeInTheDocument();

    // The button shows the short label; its aria-label (the name looked up here) stays the full words.
    const short = (name: string) => screen.getByRole('combobox', { name });
    expect(['Level', 'Range', 'Source'].map((name) => short(name).textContent)).toEqual(['Level', 'Range', 'Source']);
    chooseOption(screen.getByRole('combobox', { name: 'Level' }), '3');
    chooseOption(screen.getByRole('combobox', { name: 'Range' }), 'touch');
    chooseOption(screen.getByRole('combobox', { name: 'Source' }), 'custom:tome');
    expect(['Level', 'Range', 'Source'].map((name) => short(name).textContent)).toEqual(['Lv 3', 'Touch', 'TOME']);
    expect(nativeSelect(screen.getByRole('combobox', { name: 'Level' })).selectedOptions[0].text).toBe('Level 3');
    chooseOption(screen.getByRole('combobox', { name: 'Level' }), '0');
    expect(short('Level')).toHaveTextContent('Cantrip');
  });
});

function item(over: Partial<ItemSummary>): ItemSummary {
  return {
    ...EMPTY_STRUCTURE, id: 'i1', name: 'Tin Whistle', source: 'custom', gameSystem: null, campaignId: null, kind: 'gear', subtype: null,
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
    expect(within(bar).getAllByRole('combobox').map((c) => c.textContent)).toEqual(['Kind', 'Rarity', 'Source']);
    const source = screen.getByRole('combobox', { name: 'Source' });
    expect(entries(source)).toEqual(['All sources', 'Origin', 'Campaign', 'Server', 'SRD 5.1', 'Books', 'VAULT', 'State', 'Changed here', 'Hidden']);

    chooseOption(source, 'VAULT');
    expect(source).toHaveTextContent('VAULT');
    // The book's item and this campaign's version of it.
    expect(screen.getAllByText('Moonwater Flask')).toHaveLength(2);
    expect(screen.queryByText('Tin Whistle')).not.toBeInTheDocument();
  });

  it('adds the picked sources up, narrows them by each picked state, and All sources leaves the states alone', async () => {
    api.listCampaignItems.mockResolvedValue([
      item({ id: 'own', name: 'Own Thing', campaignId: 'campaign-1' }),
      item({ id: 'srd', name: 'Rope', source: 'srd' }),
      item({ id: 'server', name: 'Tin Whistle', hidden: true }),
      item({ id: 'book', name: 'Moonwater Flask', source: 'custom:vault' }),
      item({ id: 'changed', name: 'Changed Flask', source: 'custom:vault', campaignId: 'campaign-1', baseItemId: 'b' }),
      item({ id: 'both', name: 'Changed Rope', source: 'srd', campaignId: 'campaign-1', baseItemId: 'r', hidden: true }),
    ]);
    withQueries(<ItemLibrary isOpen onClose={() => {}} />);
    expect(await screen.findByText('Own Thing')).toBeInTheDocument();
    const names = () => Array.from(document.querySelectorAll('.row-title'), (n) => n.textContent);
    const source = screen.getByRole('combobox', { name: 'Source' });

    chooseOption(source, 'srd');
    expect(names()).toEqual(['Rope', 'Changed Rope']);
    chooseOption(source, 'custom:vault');
    expect(names()).toEqual(['Rope', 'Moonwater Flask', 'Changed Flask', 'Changed Rope']);
    chooseOption(source, 'changed');
    expect(names()).toEqual(['Changed Flask', 'Changed Rope']);
    expect(source).toHaveTextContent('Source 3');
    chooseOption(source, 'hidden');
    expect(names()).toEqual(['Changed Rope']);
    chooseOption(source, 'changed');
    // The sources go, Hidden stays; All sources is checked beside it.
    chooseOption(source, '');
    expect(checked()).toEqual(['All sources', 'Hidden']);
    expect(source).toHaveTextContent('Hidden');
    expect(names()).toEqual(['Tin Whistle', 'Changed Rope']);
    chooseOption(source, 'hidden');
    expect(names()).toHaveLength(6);
  });

  it('marks each rarity with its colour in the menu', async () => {
    api.listCampaignItems.mockResolvedValue([item({ rarity: 'rare' })]);
    withQueries(<ItemLibrary isOpen onClose={() => {}} />);
    await screen.findByText('Tin Whistle');
    await panelFocused();
    await userEvent.click(screen.getByRole('combobox', { name: 'Rarity' }));
    expect(screen.getByRole('option', { name: 'Rare' }).querySelector('i')).toHaveStyle({ background: '#4f8fe0' });
  });

  it('filters by kind, listing the kinds the library holds', async () => {
    api.listCampaignItems.mockResolvedValue([item({}), item({ id: 'i3', name: 'Oak Staff', kind: 'staff' })]);
    withQueries(<ItemLibrary isOpen onClose={() => {}} />);
    expect(await screen.findByText('Tin Whistle')).toBeInTheDocument();
    const kind = screen.getByRole('combobox', { name: 'Kind' });
    expect(entries(kind)).toEqual(['All kinds', 'Gear', 'Staff']);
    chooseOption(kind, 'staff');
    expect(screen.queryByText('Tin Whistle')).not.toBeInTheDocument();
    expect(screen.getByText('Oak Staff')).toBeInTheDocument();
    // A set filter shows its value; the first row clears it.
    expect(kind).toHaveTextContent('Staff');
    chooseOption(kind, '');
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
    chooseOption(type, 'Humanoid');
    await waitFor(() => expect(api.listCreatures).toHaveBeenLastCalledWith('campaign-1', expect.objectContaining({ type: 'Humanoid', offset: 0 })));
    expect(await screen.findByText('Goblin')).toBeInTheDocument();
    expect(screen.queryByText('Wolf')).not.toBeInTheDocument();
  });
});

describe('Library › one search row and one filter row', () => {
  const names = () => screen.getAllByRole('button').map((b) => b.getAttribute('aria-label')).filter((n) => n && /^(Sort|New|Add|Import)/.test(n));
  const labels = (...filters: string[]) => filters.map((name) => screen.getByRole('combobox', { name }).textContent);

  const HOUND = { id: 'c1', name: 'Ash Hound', source: 'srd', campaignId: null, challengeRating: '1/4', creatureType: 'beast', statBlock: null };

  it('Creatures: New in the search row, then CR and Source in one row, and Sort in the list\'s head', async () => {
    api.listCreatures.mockResolvedValue({ creatures: [HOUND], total: 1, importedSources: [] });
    render(<CreatureLibrary isOpen onClose={() => {}} />);
    await screen.findByText('Ash Hound');
    expect(names()).toEqual(['New creature']);
    expect(screen.getByRole('searchbox', { name: 'Search creatures' })).toBeInTheDocument();
    expect(labels('Challenge rating', 'Source')).toEqual(['CR', 'Source']);
    expect(screen.getByRole('combobox', { name: 'Source' }).closest('[role=group]')).toHaveClass('library-filter-track');
    expect(screen.getByRole('combobox', { name: 'Sort' }).closest('.row-group')).toHaveTextContent('All creatures');
  });

  it('Spells: New in the search row, then Level, Range, Source, and Sort in the list\'s head', async () => {
    api.listCampaignSpells.mockResolvedValue([spell({})]);
    withQueries(<SpellLibrary isOpen onClose={() => {}} />);
    expect(await screen.findByText('Ember Rain')).toBeInTheDocument();
    expect(names()).toEqual(['New spell']);
    expect(labels('Level', 'Range', 'Source')).toEqual(['Level', 'Range', 'Source']);
    expect(screen.getByRole('combobox', { name: 'Sort' })).toHaveTextContent('A to Z');
  });

  it('Items: New alone, then Rarity and Source', async () => {
    api.listCampaignItems.mockResolvedValue([item({})]);
    withQueries(<ItemLibrary isOpen onClose={() => {}} />);
    await screen.findByRole('searchbox', { name: 'Search items' });
    expect(names()).toEqual(['New item']);
    expect(labels('Kind', 'Rarity', 'Source')).toEqual(['Kind', 'Rarity', 'Source']);
  });

  it('draws the empty state the same on every tab: one centred line', async () => {
    api.listCampaignItems.mockResolvedValue([]);
    api.listCreatures.mockResolvedValue({ creatures: [], total: 0, importedSources: [] });
    const { unmount } = withQueries(<ItemLibrary isOpen onClose={() => {}} />);
    const items = await screen.findByText(/^No items yet/);
    expect(items).toHaveClass('text-center');
    unmount();
    render(<CreatureLibrary isOpen onClose={() => {}} />);
    const line = await screen.findByText(/SRD creatures have not been imported on this server/);
    expect(line).toHaveClass('text-center');
  });
});

describe('Library sort', () => {
  it('sorts Spells by name, then level lowest first, then highest first, kept on this device', async () => {
    api.listCampaignSpells.mockResolvedValue([
      spell({ id: 'a', name: 'Mind Knot', level: 2 }), spell({ id: 'b', name: 'Kindle Spark', level: 0 }), spell({ id: 'c', name: 'Ember Burst', level: 3 }),
    ]);
    const { unmount } = withQueries(<SpellLibrary isOpen onClose={() => {}} />);
    await screen.findByText('Mind Knot');
    const rows = () => ['Ember Burst', 'Kindle Spark', 'Mind Knot'].map((n) => screen.getByText(n))
      .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)).map((e) => e.textContent);
    const sort = () => screen.getByRole('combobox', { name: 'Sort' });
    // The dialog takes the focus a frame after it opens, which would close a menu opened before that.
    const choose = async (option: string) => {
      await waitFor(() => expect(document.activeElement).not.toBe(document.body));
      await userEvent.click(sort());
      await userEvent.click(screen.getByRole('option', { name: option }));
    };
    expect(rows()).toEqual(['Ember Burst', 'Kindle Spark', 'Mind Knot']);

    await choose('Level, lowest first');
    expect(rows()).toEqual(['Kindle Spark', 'Mind Knot', 'Ember Burst']);
    await choose('Level, highest first');
    expect(rows()).toEqual(['Ember Burst', 'Mind Knot', 'Kindle Spark']);
    expect(localStorage.getItem(librarySortKey('spells'))).toBe('down');

    unmount();
    withQueries(<SpellLibrary isOpen onClose={() => {}} />);
    expect(await screen.findByRole('combobox', { name: 'Sort' })).toHaveTextContent('Level, high first');
    await choose('Name, A to Z');
    expect(rows()).toEqual(['Ember Burst', 'Kindle Spark', 'Mind Knot']);
  });

  it('asks the server for Creatures by CR, as the list comes a page at a time', async () => {
    api.listCreatures.mockResolvedValue({ creatures: [{ id: 'c1', name: 'Ash Hound', source: 'srd', campaignId: null, challengeRating: '1/4', creatureType: 'beast', statBlock: null }], total: 1, importedSources: [] });
    render(<CreatureLibrary isOpen onClose={() => {}} />);
    await screen.findByText('Ash Hound');
    for (const [to, sort] of [['up', 'cr'], ['down', '-cr'], ['name', undefined]] as const) {
      chooseOption(screen.getByRole('combobox', { name: 'Sort' }), to);
      await waitFor(() => expect(api.listCreatures).toHaveBeenLastCalledWith('campaign-1', expect.objectContaining({ sort })));
    }
  });
});
