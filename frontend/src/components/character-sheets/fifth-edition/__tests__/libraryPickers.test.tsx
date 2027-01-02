/**
 * The 5E editor's "Add from library" for items and spells, and the
 * "Library changed — apply?" notice on a linked row. Rows go into the form
 * and reach the server with the sheet's save. Every item and spell here is
 * invented.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { chooseOption, optionLabels } from '@/test/select';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FifthEditionCharacterEditor } from '../FifthEditionCharacterEditor';
import type { CharacterData } from '../../../../types';
import type { ItemSummary } from '@/types/items';
import type { SpellSummary } from '@/types/spells';
import { fifthEditionCharacter } from './fifthEditionFixture';
import { SpellPicker } from '../components/LibraryPicker';
import { EMPTY_STRUCTURE } from '@/utils/rules/effects/itemFields';
import { openNth } from './editorNav';

const api = vi.hoisted(() => ({
  listCampaignItems: vi.fn(),
  getCampaignItem: vi.fn(),
  listCampaignSpells: vi.fn(),
  getCampaignSpell: vi.fn(),
  getServerConfig: vi.fn(),
}));
vi.mock('@/services/api', () => ({ api, default: api }));

const item = (over: Partial<ItemSummary>): ItemSummary => ({
  ...EMPTY_STRUCTURE, id: 'staff', name: 'Ironwood Staff', source: 'custom', gameSystem: null, campaignId: null, kind: 'weapon',
  subtype: 'Simple melee', rarity: null, requiresAttunement: false, attunementNote: null, costCp: 250, weightLb: 4,
  damage: '1d6 bludgeoning', properties: [], armorClass: null, strengthReq: null, bonus: null, stealthDisadvantage: false,
  hidden: false, baseItemId: null, updatedAt: '2026-12-01T10:00:00.000Z', ...over,
});
const spell = (over: Partial<SpellSummary>): SpellSummary => ({
  id: 'sleet', name: 'Sleet Lance', source: 'custom', gameSystem: null, campaignId: 'c1', level: 2, school: 'Evocation',
  castingTime: '1 action', range: '60 feet', components: 'V, S', duration: 'Instantaneous', concentration: true,
  ritual: false, area: null, element: 'none', updatedAt: '2026-12-01T10:00:00.000Z', ...over,
});

const ITEMS = [
  item({}),
  item({ id: 'lamp', name: 'Moth Lamp', kind: 'wondrous', subtype: 'Wondrous item', rarity: 'uncommon', costCp: 5_000, weightLb: 1, damage: null, requiresAttunement: true }),
];
const SPELLS = [spell({}), spell({ id: 'hush', name: 'Hush Bell', level: 1, ritual: true, concentration: false })];

interface Saved {
  inventory: Array<Record<string, unknown>>;
  spellcasting: { spells: Array<Record<string, unknown>> };
}

function open(overrides: Record<string, unknown> = {}, client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  const onSave = vi.fn<(data: CharacterData) => Promise<void>>().mockResolvedValue(undefined);
  const character = { ...fifthEditionCharacter({ spellcasting: { ability: 'Intelligence', spells: [] }, ...overrides }), campaignId: 'c1' };
  render(
    <QueryClientProvider client={client}>
      <FifthEditionCharacterEditor character={character} onSave={onSave} onCancel={vi.fn()} />
    </QueryClientProvider>
  );
  return async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    return onSave.mock.calls[0][0] as unknown as Saved;
  };
}

const tab = (name: RegExp) => fireEvent.click(screen.getByRole('radio', { name }));

beforeEach(() => {
  vi.clearAllMocks();
  api.listCampaignItems.mockResolvedValue(ITEMS);
  api.listCampaignSpells.mockResolvedValue(SPELLS);
  api.getServerConfig.mockResolvedValue({});
  api.getCampaignItem.mockImplementation(async (_c: string, id: string) => ({ ...ITEMS.find((i) => i.id === id), description: 'It hums in the dark.' }));
  api.getCampaignSpell.mockImplementation(async (_c: string, id: string) => ({ ...SPELLS.find((s) => s.id === id), description: 'A lance of sleet.' }));
});

describe('the item picker', () => {
  it('lists the campaign\'s items, filters them, and adds a row copied from one; a second press takes it back, and one more of a row there adds to it', async () => {
    const save = open();
    tab(/Inventory/);
    fireEvent.click(screen.getByRole('button', { name: 'Add from library' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add item from library' });
    await within(dialog).findByRole('button', { name: 'Add Ironwood Staff' });

    chooseOption(within(dialog).getByLabelText('Rarity'), 'uncommon');
    expect(within(dialog).queryByRole('button', { name: 'Add Ironwood Staff' })).toBeNull();
    chooseOption(within(dialog).getByLabelText('Rarity'), '');
    fireEvent.change(within(dialog).getByLabelText('Search items'), { target: { value: 'iron' } });
    expect(within(dialog).queryByRole('button', { name: 'Add Moth Lamp' })).toBeNull();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Add Ironwood Staff' }));
    expect(within(dialog).getByRole('status')).toHaveTextContent(/^Added Ironwood Staff\.$/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Take back Ironwood Staff' }));
    expect(within(dialog).getByRole('status')).toBeEmptyDOMElement();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add Ironwood Staff' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));

    fireEvent.click(screen.getByRole('button', { name: 'Add from library' }));
    for (const press of ['Add', 'Take back', 'Add']) fireEvent.click(await screen.findByRole('button', { name: `${press} Ironwood Staff` }));
    expect(screen.getByText('One more Ironwood Staff.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    const saved = await save();
    expect(saved.inventory.map((r) => r.name)).toEqual(['Rope', 'Ironwood Staff']);
    expect(saved.inventory[1]).toMatchObject({
      quantity: 2, weight: 4, value: 2.5, equippable: true, notes: '1d6 bludgeoning',
      libraryItemId: 'staff', libraryAppliedId: 'staff', librarySyncedAt: '2026-12-01T10:00:00.000Z',
    });
  });

  it('Cancel takes back every item added since it opened, and nothing else of the form', async () => {
    const save = open();
    tab(/Inventory/);
    fireEvent.click(screen.getByRole('button', { name: 'Add from library' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Add Moth Lamp' }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add from library' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Add Ironwood Staff' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add Moth Lamp' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect((await save()).inventory.map((r) => [r.name, r.quantity])).toEqual([['Rope', expect.any(Number)], ['Moth Lamp', 1]]);
  });

  it('reads the instance\'s library for a character in no campaign, spells too', async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <FifthEditionCharacterEditor character={fifthEditionCharacter({ spellcasting: { ability: 'Intelligence', spells: [] } })} onSave={vi.fn()} onCancel={vi.fn()} />
      </QueryClientProvider>
    );
    tab(/Inventory/);
    expect(screen.getByRole('button', { name: 'Add an item' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Add from library' }));
    expect(await screen.findByText('Ironwood Staff')).toBeInTheDocument();
    expect(api.listCampaignItems).toHaveBeenCalledWith(null);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    tab(/Spell/);
    fireEvent.click(screen.getByRole('button', { name: 'Add from library' }));
    expect(await screen.findByText('Sleet Lance')).toBeInTheDocument();
  });
});

describe('the spell picker', () => {
  it('Cancel takes back every spell added since it opened', async () => {
    const save = open();
    tab(/Spells/);
    fireEvent.click(screen.getByRole('button', { name: 'Add from library' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add spell from library' });
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Add Hush Bell' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect((await save()).spellcasting.spells).toEqual([]);
  });

  it('adds an unprepared row with level, ritual and concentration, linked to the spell', async () => {
    const save = open();
    tab(/Spells/);
    fireEvent.click(screen.getByRole('button', { name: 'Add from library' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add spell from library' });
    chooseOption(within(dialog).getByLabelText('Level'), '1');
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Add Hush Bell' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Take back Hush Bell' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add Hush Bell' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));

    expect((await save()).spellcasting.spells).toEqual([{
      name: 'Hush Bell', level: 1, prepared: false, ritual: true, concentration: false,
      librarySpellId: 'hush', libraryAppliedId: 'hush', librarySyncedAt: '2026-12-01T10:00:00.000Z',
    }]);
  });
});

describe('a linked row whose library row changed', () => {
  const old = '2026-11-01T00:00:00.000Z';

  it('offers to apply it to an item, keeping quantity, equipped, attuned and notes; its description is read from the library', async () => {
    const save = open({
      inventory: [{
        name: 'Old lamp', quantity: 2, weight: 9, value: 1, notes: 'mine', equippable: false, equipped: true,
        requiresAttunement: false, attuned: true, libraryItemId: 'lamp', libraryAppliedId: 'lamp', librarySyncedAt: old,
      }],
    });
    tab(/Inventory/);
    openNth(1);
    fireEvent.click(await screen.findByRole('button', { name: 'From the library' }));
    expect(await screen.findByText('It hums in the dark.')).toBeInTheDocument();
    expect(screen.getByText('Library changed — apply?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: "Apply the library's changes to Old lamp" }));
    expect(screen.queryByText('Library changed — apply?')).toBeNull();

    expect((await save()).inventory[0]).toEqual({
      name: 'Moth Lamp', quantity: 2, weight: 1, value: 50, notes: 'mine', equippable: true, equipped: true,
      requiresAttunement: true, attuned: true, kind: 'wondrous', subtype: 'Wondrous item', libraryItemId: 'lamp', libraryAppliedId: 'lamp', librarySyncedAt: '2026-12-01T10:00:00.000Z',
    });
  });

  it('offers to apply it to a spell, keeping prepared', async () => {
    const save = open({
      spellcasting: { ability: 'Intelligence', spells: [{ name: 'Sleet', level: 1, prepared: true, ritual: true, concentration: false, librarySpellId: 'sleet', libraryAppliedId: 'sleet', librarySyncedAt: old }] },
    });
    tab(/Spells/);
    openNth(1);
    fireEvent.click(await screen.findByRole('button', { name: "Apply the library's changes to Sleet" }));
    expect((await save()).spellcasting.spells[0]).toEqual({
      name: 'Sleet Lance', level: 2, prepared: true, ritual: false, concentration: true,
      librarySpellId: 'sleet', libraryAppliedId: 'sleet', librarySyncedAt: '2026-12-01T10:00:00.000Z',
    });
  });

  it('is noticed when the DM changed the item since the list was last read: the editor reads it again as it opens', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(['campaign-items', 'c1'], [item({ updatedAt: old })]);
    open({ inventory: [{ name: 'Staff', quantity: 1, libraryItemId: 'staff', libraryAppliedId: 'staff', librarySyncedAt: old }] }, client);
    tab(/Inventory/);
    // The closed row says so, the offer is inside it.
    expect(await screen.findByText('Library changed')).toBeInTheDocument();
    openNth(1);
    expect(await screen.findByText('Library changed — apply?')).toBeInTheDocument();
    expect(api.listCampaignItems).toHaveBeenCalled();
  });

  it('shows no notice while the row is up to date', async () => {
    open({ spellcasting: { ability: 'Intelligence', spells: [{ name: 'Sleet Lance', level: 2, prepared: true, ritual: false, concentration: true, librarySpellId: 'sleet', libraryAppliedId: 'sleet', librarySyncedAt: '2026-12-01T10:00:00.000Z' }] } });
    tab(/Spells/);
    openNth(1);
    await screen.findByRole('button', { name: 'From the library' });
    expect(screen.queryByText('Library changed — apply?')).toBeNull();
  });
});

describe('the spell picker with a highest level', () => {
  it('lists only spells up to it, and offers only those levels', async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <SpellPicker campaignId="c1" maxLevel={1} onClose={vi.fn()} onPick={() => ''} />
      </QueryClientProvider>
    );
    expect(await screen.findByRole('button', { name: 'Add Hush Bell' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add Sleet Lance' })).not.toBeInTheDocument();
    expect(optionLabels(screen.getByRole('combobox', { name: 'Level' })).some((l) => /2nd/.test(l))).toBe(false);
  });
});

describe('the spell picker groups (Mistwarden, 2026-12-14)', () => {
  it('lists the spells under their levels, lowest first, whatever order the library sends, with the hit count', async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <SpellPicker campaignId="c1" onClose={vi.fn()} onPick={() => ''} />
      </QueryClientProvider>
    );
    await screen.findByRole('button', { name: 'Add Hush Bell' });
    expect(screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'))).toEqual(['Level 1', 'Level 2']);
    // The group's count stands beside its head.
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Level 11', 'Level 21']);
    expect(within(screen.getByRole('region', { name: 'Level 2' })).getByRole('button', { name: 'Add Sleet Lance' })).toBeInTheDocument();
    expect(screen.getByText('2 spells')).toBeInTheDocument();
  });
});

describe('the spell picker description toggle', () => {
  it('shows a spell\'s description only after its toggle, without picking the spell', async () => {
    const onPick = vi.fn().mockReturnValue('Added Sleet Lance.');
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <SpellPicker campaignId="c1" onClose={vi.fn()} onPick={onPick} />
      </QueryClientProvider>
    );
    const toggle = await screen.findByRole('button', { name: 'Sleet Lance' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('A lance of sleet.')).toBeNull();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(await screen.findByText('A lance of sleet.')).toBeInTheDocument();
    expect(screen.getAllByText('Casting Time').length).toBe(1);
    expect(onPick).not.toHaveBeenCalled();
    expect(screen.queryByText('A lance of sleet.')).toBeInTheDocument();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });
});
