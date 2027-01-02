// Added for Mistwarden on 2026-12-05.
/**
 * The GM's Library › Items: a server item changed for the campaign becomes
 * its override (and a save that changes nothing makes none), Reset deletes
 * the override, a campaign item is hidden in place, and Give sends the
 * give-item request for the character chosen.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ItemLibrary, { unchanged } from '../ItemLibrary';
import { draftInput, draftOf } from '../ItemEditor';
import type { ItemInput, ItemSummary } from '@/types/items';
import { EMPTY_STRUCTURE } from '@/utils/rules/effects/itemFields';

const ctx = vi.hoisted(() => ({ trackEncumbrance: undefined as boolean | undefined }));
vi.mock('@/contexts/CampaignContext', () => ({ useOptionalCampaign: () => null,
  useCampaign: () => ({ campaign: { id: 'campaign-1' }, userRole: 'GM', trackEncumbrance: ctx.trackEncumbrance }),
}));

const api = vi.hoisted(() => ({
  listCampaignItems: vi.fn(),
  getCampaignItem: vi.fn(),
  createCampaignItem: vi.fn(),
  updateCampaignItem: vi.fn(),
  deleteCampaignItem: vi.fn(),
  overrideCampaignItem: vi.fn(),
  giveItem: vi.fn(),
  getCampaignCharacters: vi.fn(),
  getCampaignSources: vi.fn(),
  getItemSeedStatus: vi.fn(),
  seedSrdItems: vi.fn(),
}));
vi.mock('@/services/api', () => ({ api, default: api }));

function item(over: Partial<ItemSummary>): ItemSummary {
  return {
    ...EMPTY_STRUCTURE, id: 'i1', name: 'Tin Whistle', source: 'custom', gameSystem: null, campaignId: null, kind: 'gear', subtype: null,
    rarity: null, requiresAttunement: false, attunementNote: null, costCp: 20, weightLb: 0.5, damage: null, properties: [],
    armorClass: null, strengthReq: null, bonus: null, stealthDisadvantage: false, hidden: false, baseItemId: null,
    updatedAt: '2026-12-01T00:00:00.000Z', ...over,
  };
}

const WHISTLE = item({});
const LANTERN = item({ id: 'c1', name: 'Ferry Lantern', campaignId: 'campaign-1', costCp: 500, weightLb: 2 });
const OVERRIDE = item({ id: 'o1', campaignId: 'campaign-1', baseItemId: 'i1', costCp: 30 });

function renderLibrary(items: ItemSummary[]) {
  api.listCampaignItems.mockResolvedValue(items);
  api.getCampaignItem.mockImplementation(async (_c: string, id: string) => ({ ...items.find((i) => i.id === id), description: 'Plain.' }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><ItemLibrary isOpen onClose={() => {}} /></QueryClientProvider>);
}

const open = async (name: string) => fireEvent.click(await screen.findByRole('button', { name: new RegExp(`^${name}`) }));
/** The whole row by its item's name: the button that opens it holds only the name. */
const rowOf = async (name: string) => (await screen.findByRole('button', { name: new RegExp(`^${name}`) })).closest<HTMLElement>('[data-row-item]')!;
/** An entry of an opened row's "..." menu. */
const pick = (name: string, label: string) => {
  fireEvent.click(screen.getByRole('button', { name: `More for ${name}` }));
  fireEvent.click(screen.getByRole('menuitem', { name: label }));
};

beforeEach(() => {
  vi.clearAllMocks();
  ctx.trackEncumbrance = undefined;
  api.getItemSeedStatus.mockResolvedValue({ srdCount: 0, seedInProgress: false, canSeed: false });
  api.getCampaignSources.mockResolvedValue({ edition: '2014', sources: [{ tag: 'custom:vault', name: 'The Vault Of Odds' }] });
});

describe('Library › Items', () => {
  it('credits the SRD at the end of a list that holds SRD items, and only there', async () => {
    const credit = () => screen.queryByText(/System Reference Document/);
    renderLibrary([item({ source: 'srd' })]);
    await rowOf('Tin Whistle');
    expect(credit()).not.toBeNull();
    cleanup();
    renderLibrary([item({ source: 'custom:vault' })]);
    await rowOf('Tin Whistle');
    expect(credit()).toBeNull();
  });

  it.each([[0, 'Import SRD items'], [400, 'Update SRD items']])('offers an administrator, with %i SRD items there, "%s" beside New item, and says what it did', async (srdCount, label) => {
    api.getItemSeedStatus.mockResolvedValue({ srdCount, seedInProgress: false, canSeed: true });
    api.seedSrdItems.mockResolvedValue({ fetched: 400, created: 2, updated: 3, unchanged: 395, rejected: 0, skipped: 0 });
    renderLibrary([]);

    fireEvent.click(await screen.findByRole('button', { name: 'Add or import' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: label }));

    expect(await screen.findByText('Imported the SRD items: 2 new, 3 brought up to date.')).toBeInTheDocument();
  });

  it('offers anyone else New item alone', async () => {
    renderLibrary([LANTERN]);
    await rowOf('Ferry Lantern');
    expect(screen.getByRole('button', { name: 'New item' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add or import' })).not.toBeInTheDocument();
  });

  it('lists each item with its kind first, then weight, price and "Hidden from players"; the facts and the source only once open', async () => {
    renderLibrary([LANTERN, item({ id: 'c2', name: 'Sealed Letter', campaignId: 'campaign-1', kind: 'trade', costCp: null, weightLb: null, hidden: true }), item({ id: 'i2', name: 'Moon Charm', kind: 'wondrous', rarity: 'uncommon', requiresAttunement: true, source: 'custom:vault', costCp: 1_250_000 })]);
    const letter = await rowOf('Sealed Letter');
    expect(letter.querySelector('.library-row-parts')).toHaveTextContent(/^TradeHidden from players$/);
    const charm = await rowOf('Moon Charm');
    expect(charm.querySelector('.library-row-parts')).toHaveTextContent(/^Attunement12\.5k gp$/);
    await open('Ferry Lantern');
    const lantern = await rowOf('Ferry Lantern');
    // Open, the line drops what the facts repeat.
    expect(lantern.querySelector('.library-row-parts')).toHaveTextContent(/^Gear$/);
    expect(lantern).toHaveTextContent('Weight2 lbCost5GP');
    expect(lantern).toHaveTextContent('Source: This campaign');
    await open('Moon Charm');
    expect(charm).toHaveTextContent('RarityUncommonAttunementRequired');
    expect(charm).toHaveTextContent('Source: The Vault Of Odds');
    await open('Sealed Letter');
    expect(letter).toHaveTextContent('Hidden from playersYes');
  });

  it('names a mixed price as its coins, not as one sum of the smallest', async () => {
    renderLibrary([item({ id: 'c3', name: 'Lamp Oil', campaignId: 'campaign-1', costCp: 1550, weightLb: 1 })]);
    await open('Lamp Oil');
    expect(await rowOf('Lamp Oil')).toHaveTextContent('Cost15GP5SP');
  });

  it('opens a row with nothing to read on its facts and actions alone: no placeholder', async () => {
    const bare = item({ weightLb: null });
    api.listCampaignItems.mockResolvedValue([bare]);
    api.getCampaignItem.mockResolvedValue({ ...bare, description: '' });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><ItemLibrary isOpen onClose={() => {}} /></QueryClientProvider>);
    await open('Tin Whistle');
    await waitFor(() => expect(api.getCampaignItem).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText('Loading description.')).not.toBeInTheDocument());
    expect(screen.queryByText(/No description/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Give to a character' })).toHaveTextContent(/^Give$/);
  });

  it("says in the open row that the campaign changed a server item", async () => {
    renderLibrary([OVERRIDE]);
    await open('Tin Whistle');
    expect(await rowOf('Tin Whistle')).toHaveTextContent('Changed hereYes, by the DM');
  });

  it("names an armor's Strength requirement and Stealth in the open row, and drops the AC from its line", async () => {
    renderLibrary([item({ id: 'a1', name: 'Chain Mail', kind: 'armor', subtype: 'heavy', armorClass: '16', strengthReq: 13, stealthDisadvantage: true, costCp: 7500, weightLb: 55 })]);
    const row = await rowOf('Chain Mail');
    expect(within(row).getByText('AC 16')).toBeInTheDocument();
    await open('Chain Mail');
    expect(within(row).queryByText('AC 16')).toBeNull();
    expect(row).toHaveTextContent('Armor Class16RequirementSTR 13StealthDisadvantageWeight55 lbCost75GP');
  });

  it('opens the menu of a closed row by right click', async () => {
    renderLibrary([LANTERN]);
    fireEvent.contextMenu(await rowOf('Ferry Lantern'));
    expect(screen.getByRole('menuitem', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeInTheDocument();
  });

  it("saves a server item's new price as the campaign's own version of it", async () => {
    api.overrideCampaignItem.mockResolvedValue({ ...WHISTLE, id: 'o1', campaignId: 'campaign-1', baseItemId: 'i1' });
    api.updateCampaignItem.mockResolvedValue({});
    renderLibrary([WHISTLE]);
    await open('Tin Whistle');
    pick('Tin Whistle', 'Change');
    const dialog = await screen.findByRole('dialog', { name: 'Edit item' });
    fireEvent.change(within(dialog).getByLabelText('Value, sp'), { target: { value: '3' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(api.updateCampaignItem).toHaveBeenCalledWith('campaign-1', 'o1', expect.objectContaining({ costCp: 30, name: 'Tin Whistle' })));
    expect(api.overrideCampaignItem).toHaveBeenCalledWith('campaign-1', 'i1');
    expect(await screen.findByText('Saved Tin Whistle for this campaign.')).toBeInTheDocument();
  });

  it('deletes the override it made when the change is refused, and shows why', async () => {
    api.overrideCampaignItem.mockResolvedValue({ ...WHISTLE, id: 'o1' });
    api.updateCampaignItem.mockRejectedValue({ response: { status: 400, data: { message: 'An item needs a name' } } });
    api.deleteCampaignItem.mockResolvedValue(undefined);
    renderLibrary([WHISTLE]);
    await open('Tin Whistle');
    pick('Tin Whistle', 'Change');
    const dialog = await screen.findByRole('dialog', { name: 'Edit item' });
    fireEvent.change(within(dialog).getByLabelText('Value, gp'), { target: { value: '1' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await within(dialog).findByText('An item needs a name')).toBeInTheDocument();
    expect(api.deleteCampaignItem).toHaveBeenCalledWith('campaign-1', 'o1');
  });

  it('makes no override for a save that changes nothing, which would flag every sheet holding the item', () => {
    const input = draftInput(draftOf(WHISTLE, 'Plain.')) as ItemInput;
    expect(unchanged(input, WHISTLE, 'Plain.')).toBe(true);
    // A list in the input (properties) compares by its entries.
    expect(unchanged({ ...input, properties: [] }, WHISTLE, 'Plain.')).toBe(true);
    expect(unchanged({ ...input, properties: ['Light'] }, WHISTLE, 'Plain.')).toBe(false);
    expect(unchanged({ ...input, costCp: 30 }, WHISTLE, 'Plain.')).toBe(false);
    expect(unchanged(input, WHISTLE, 'Other.')).toBe(false);
  });

  it('creates an item of the campaign’s own from the form', async () => {
    api.createCampaignItem.mockResolvedValue({});
    renderLibrary([]);
    fireEvent.click(await screen.findByRole('button', { name: 'New item' }));
    const dialog = await screen.findByRole('dialog', { name: 'New item' });
    fireEvent.change(within(dialog).getByLabelText(/^Name/), { target: { value: 'Brass Compass' } });
    fireEvent.change(within(dialog).getByLabelText('Value, gp'), { target: { value: '12' } });
    fireEvent.change(within(dialog).getByLabelText('Value, sp'), { target: { value: '5' } });
    fireEvent.click(within(dialog).getByRole('switch', { name: 'Magical' }));
    fireEvent.click(within(dialog).getByRole('switch', { name: 'Requires attunement' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));

    await waitFor(() => expect(api.createCampaignItem).toHaveBeenCalledWith('campaign-1', expect.objectContaining({
      name: 'Brass Compass', kind: 'gear', rarity: 'uncommon', bonus: null, requiresAttunement: true, attunementNote: null,
      costCp: 1250, weightLb: null, description: '', hidden: false, material: 'none', properties: [],
    })));
    expect(await screen.findByText('Saved Brass Compass.')).toBeInTheDocument();
  });

  it('says nothing changed, and makes no override, when a server item is saved as it was', async () => {
    renderLibrary([WHISTLE]);
    await open('Tin Whistle');
    pick('Tin Whistle', 'Change');
    const dialog = await screen.findByRole('dialog', { name: 'Edit item' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Nothing changed; Tin Whistle is still the server’s.')).toBeInTheDocument();
    expect(api.overrideCampaignItem).not.toHaveBeenCalled();
  });

  it("resets an override by deleting it, after asking", async () => {
    api.deleteCampaignItem.mockResolvedValue(undefined);
    renderLibrary([OVERRIDE]);
    await open('Tin Whistle');
    pick('Tin Whistle', 'Reset');
    const dialog = await screen.findByRole('dialog', { name: 'Reset item' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reset' }));
    await waitFor(() => expect(api.deleteCampaignItem).toHaveBeenCalledWith('campaign-1', 'o1'));
  });

  it('hides a campaign item in place, and a server item by way of an override', async () => {
    api.updateCampaignItem.mockResolvedValue({});
    api.overrideCampaignItem.mockResolvedValue({});
    renderLibrary([LANTERN, WHISTLE]);
    await open('Ferry Lantern');
    pick('Ferry Lantern', 'Hide from players');
    await waitFor(() => expect(api.updateCampaignItem).toHaveBeenCalledWith('campaign-1', 'c1', { hidden: true }));
    await open('Tin Whistle');
    pick('Tin Whistle', 'Hide from players');
    await waitFor(() => expect(api.overrideCampaignItem).toHaveBeenCalledWith('campaign-1', 'i1', { hidden: true }));
  });

  it('shows what the server answered at once: the search, the row and its place stay, and the list is not read again', async () => {
    renderLibrary([LANTERN, WHISTLE]);
    await open('Tin Whistle');
    const search = screen.getByRole('searchbox');
    fireEvent.change(search, { target: { value: 'whistle' } });
    const read = api.listCampaignItems.mock.calls.length;
    // The server's whole row, its description with it.
    api.overrideCampaignItem.mockResolvedValue({ ...WHISTLE, id: 'o9', campaignId: 'campaign-1', baseItemId: 'i1', hidden: true, description: 'Shrill.' });
    pick('Tin Whistle', 'Hide from players');
    expect(await screen.findByText('Tin Whistle is hidden from players.')).toBeInTheDocument();
    expect(search).toHaveValue('whistle');
    expect(screen.getByRole('button', { name: /Tin Whistle/, expanded: true })).toBeInTheDocument();
    expect(api.listCampaignItems).toHaveBeenCalledTimes(read);
    // Its next change is the campaign's own version's.
    api.updateCampaignItem.mockResolvedValue({ ...WHISTLE, id: 'o9', campaignId: 'campaign-1', baseItemId: 'i1', hidden: false });
    pick('Tin Whistle', 'Show to players');
    await waitFor(() => expect(api.updateCampaignItem).toHaveBeenCalledWith('campaign-1', 'o9', { hidden: false }));
    expect(await screen.findByText('Players can see Tin Whistle.')).toBeInTheDocument();
  });

  it('reads the list again where another entry has the name: which one is listed changes with it', async () => {
    const book = item({ id: 'b1', name: 'Block and Tackle', source: 'Gear Book' });
    renderLibrary([book, { ...item({ id: 's1', name: 'Block-and-Tackle', source: 'srd' }), sameAs: 'b1' }]);
    await open('Block and Tackle');
    const own = { ...book, id: 'o3', campaignId: 'campaign-1', baseItemId: 'b1', hidden: true };
    api.overrideCampaignItem.mockResolvedValue(own);
    api.listCampaignItems.mockResolvedValue([own, item({ id: 's1', name: 'Block-and-Tackle', source: 'srd' })]);
    expect(screen.getAllByRole('button', { name: /^Block.and.Tackle/ })).toHaveLength(1);
    pick('Block and Tackle', 'Hide from players');
    await waitFor(() => expect(screen.getAllByRole('button', { name: /^Block.and.Tackle/ })).toHaveLength(2));
  });

  // The marks are worked out for the list alone: the answer to a change has the bare row, its own mark empty or not there.
  it.each([['no mark', {}], ['an empty mark', { dmOnly: null }]])('says of a DM only item at once whether the players see it, the answer having %s', async (_, bare) => {
    const secret = { ...item({ id: 'i7', name: 'Sealed Casket', hidden: true }), dmOnly: true as const, shownToPlayers: false };
    renderLibrary([secret]);
    await open('Sealed Casket');
    expect(screen.getByText('DM only. Players do not see it.')).toBeInTheDocument();
    const own = { ...item({ id: 'o7', name: 'Sealed Casket', campaignId: 'campaign-1', baseItemId: 'i7' }), ...bare } as ItemSummary;
    api.overrideCampaignItem.mockResolvedValue({ ...own, hidden: false });
    pick('Sealed Casket', 'Show to players');
    expect(await screen.findByText('Players can see Sealed Casket.')).toBeInTheDocument();
    expect(screen.getByText('DM only. Shown to the players of this campaign.')).toBeInTheDocument();

    api.updateCampaignItem.mockResolvedValue({ ...own, hidden: true });
    pick('Sealed Casket', 'Hide from players');
    expect(await screen.findByText('Sealed Casket is hidden from players.')).toBeInTheDocument();
    expect(screen.getByText('DM only. Players do not see it.')).toBeInTheDocument();
  });

  it('reads the list again when the server refuses', async () => {
    renderLibrary([LANTERN]);
    await open('Ferry Lantern');
    const read = api.listCampaignItems.mock.calls.length;
    api.updateCampaignItem.mockRejectedValue(new Error('no'));
    pick('Ferry Lantern', 'Hide from players');
    await waitFor(() => expect(api.listCampaignItems.mock.calls.length).toBeGreaterThan(read));
  });

  it('gives the chosen 5E character the quantity asked for', async () => {
    api.getCampaignCharacters.mockResolvedValue({ roster: [
      { userName: 'Ana', characters: [{ id: 'ch1', name: 'Wren', gameSystem: 'FIFTH_EDITION' }, { id: 'ch2', name: 'Other', gameSystem: 'FANTASY_D20' }] },
      { userName: 'Ben', characters: [{ id: 'ch3', name: 'Oswin', gameSystem: 'FIFTH_EDITION' }] },
    ] });
    api.giveItem.mockResolvedValue(undefined);
    renderLibrary([LANTERN]);
    await open('Ferry Lantern');
    fireEvent.click(screen.getByRole('button', { name: 'Give to a character' }));
    const dialog = await screen.findByRole('dialog', { name: 'Give item' });
    expect((await within(dialog).findAllByRole('radio')).map((r) => r.closest('label')!.querySelector('.row-title')!.textContent)).toEqual(['Wren', 'Oswin']);
    expect(within(dialog).getByText('Played by Ana')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('radio', { name: /Oswin/ }));
    fireEvent.change(within(dialog).getByLabelText('Quantity'), { target: { value: '3' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Give' }));

    await waitFor(() => expect(api.giveItem).toHaveBeenCalledWith('campaign-1', 'ch3', { itemId: 'c1', quantity: 3 }));
    expect(await screen.findByText('Gave 3 × Ferry Lantern to Oswin.')).toBeInTheDocument();
  });

  it('gives a cursed SRD item only under an unidentified name', async () => {
    api.getCampaignCharacters.mockResolvedValue({ roster: [{ userName: 'Ana', characters: [{ id: 'ch1', name: 'Wren', gameSystem: 'FIFTH_EDITION' }] }] });
    api.giveItem.mockResolvedValue(undefined);
    renderLibrary([item({ id: 'axe', name: 'Berserker Axe', campaignId: 'campaign-1', kind: 'weapon' })]);
    await open('Berserker Axe');
    fireEvent.click(screen.getByRole('button', { name: 'Give to a character' }));
    const dialog = await screen.findByRole('dialog', { name: 'Give item' });
    const field = await within(dialog).findByLabelText('Unidentified name');
    expect(within(dialog).getByRole('button', { name: 'Give' })).toBeDisabled();
    fireEvent.change(field, { target: { value: ' Old axe ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Give' }));
    await waitFor(() => expect(api.giveItem).toHaveBeenCalledWith('campaign-1', 'ch1', { itemId: 'axe', quantity: 1, unidentified: { name: 'Old axe' } }));
  });

  /** The Give item window of the one listed item, for Wren. */
  async function openGive(given: ItemSummary) {
    api.getCampaignCharacters.mockResolvedValue({ roster: [{ userName: 'Ana', characters: [{ id: 'ch1', name: 'Wren', gameSystem: 'FIFTH_EDITION' }] }] });
    renderLibrary([given]);
    await open(given.name);
    fireEvent.click(screen.getByRole('button', { name: 'Give to a character' }));
    const dialog = await screen.findByRole('dialog', { name: 'Give item' });
    await within(dialog).findByLabelText('Unidentified name');
    return { dialog, give: () => fireEvent.click(within(dialog).getByRole('button', { name: 'Give' })) };
  }

  it('gives an item with a curse, beside the unidentified name', async () => {
    api.giveItem.mockResolvedValue(undefined);
    const { dialog, give } = await openGive(LANTERN);
    expect(within(dialog).queryByLabelText('What it does')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cursed' }));
    fireEvent.change(within(dialog).getByLabelText('What it does'), { target: { value: ' It calls the fog. ' } });
    fireEvent.click(within(dialog).getByRole('switch', { name: 'Cannot be taken off' }));
    fireEvent.change(within(dialog).getByLabelText('Unidentified name'), { target: { value: 'Old lamp' } });
    give();
    await waitFor(() => expect(api.giveItem).toHaveBeenCalledWith('campaign-1', 'ch1', {
      itemId: 'c1', quantity: 1, unidentified: { name: 'Old lamp' }, curse: { text: 'It calls the fog.', bindsAttunement: true, bindsWearing: true, revealOn: 'attune' },
    }));
  });

  it('asks what a curse does once its switches are set, and says a refusal', async () => {
    api.giveItem.mockRejectedValue({ response: { status: 400, data: { message: 'The sheet cannot take the item' } }, isAxiosError: true });
    const { dialog, give } = await openGive(LANTERN);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cursed' }));
    fireEvent.click(within(dialog).getByRole('switch', { name: 'Cannot be taken off' }));
    give();
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Say what the curse does.');
    expect(api.giveItem).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByLabelText('What it does'), { target: { value: 'It calls the fog.' } });
    give();
    expect(await within(dialog).findByText('The sheet cannot take the item')).toBeInTheDocument();
  });

  it('offers no curse for a cursed SRD item, which brings its own', async () => {
    const { dialog } = await openGive(item({ id: 'axe', name: 'Berserker Axe', campaignId: 'campaign-1', kind: 'weapon' }));
    expect(within(dialog).queryByRole('button', { name: 'Cursed' })).toBeNull();
  });

  it('takes a die without a number as one', () => {
    const club = item({ id: 'club', name: 'Club', kind: 'weapon' });
    expect(draftInput({ ...draftOf(club, ''), damageDice: 'd4', versatileDie: 'd6' })).toMatchObject({ damageDice: '1d4', versatileDie: '1d6' });
  });

  // Mistwarden, 2026-12-14 (p12): magic variants from the open row, and weight only with encumbrance.
  const CHAIN = item({ id: 'chain', name: 'Chain Mail', kind: 'armor', subtype: 'Heavy armor', armorClass: '16', strengthReq: 13, costCp: 7500, weightLb: 55 });
  const BREAST = item({ id: 'breast', name: 'Breastplate', kind: 'armor', subtype: 'Medium armor', armorClass: '14 + Dex modifier (max 2)', costCp: 40000, weightLb: 20 });
  const ADAMANTINE = item({ id: 'adam', name: 'Adamantine Armor', kind: 'armor', subtype: 'Armor (medium or heavy, but not hide)', rarity: 'uncommon', costCp: null, weightLb: null });
  const roster = () => api.getCampaignCharacters.mockResolvedValue({ roster: [{ userName: 'Ana', characters: [{ id: 'ch1', name: 'Wren', gameSystem: 'FIFTH_EDITION' }] }] });

  it('gives a base armor as +2: Give as, the copy\'s name and AC, and the bonus in the request', async () => {
    roster();
    api.giveItem.mockResolvedValue(undefined);
    renderLibrary([CHAIN]);
    await open('Chain Mail');
    const plus2 = await screen.findByRole('radio', { name: '+2' });
    expect(screen.getByRole('radio', { name: 'Base' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(plus2);
    // The bonus after the name, as every item name is shown (Robin 14.12.); the request names the stored item.
    expect(screen.getByText('Chain Mail +2').parentElement).toHaveTextContent('Chain Mail +2 AC 18');
    fireEvent.click(screen.getByRole('button', { name: 'Give to a character' }));
    const dialog = await screen.findByRole('dialog', { name: 'Give item' });
    await within(dialog).findByRole('radio', { name: /Wren/ });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Give' }));
    await waitFor(() => expect(api.giveItem).toHaveBeenCalledWith('campaign-1', 'ch1', { itemId: 'chain', quantity: 1, bonus: 2 }));
    expect(await screen.findByText('Gave 1 × Chain Mail +2 to Wren.')).toBeInTheDocument();
  });

  it('gives a base-dependent entry on a base picked from the items that fit it, with no bonus', async () => {
    roster();
    api.giveItem.mockResolvedValue(undefined);
    renderLibrary([ADAMANTINE, BREAST, CHAIN, item({ id: 'hide', name: 'Hide', kind: 'armor', subtype: 'Medium armor', armorClass: '12 + Dex modifier (max 2)' }), LANTERN]);
    await open('Adamantine Armor');
    expect(screen.queryByRole('radio', { name: '+1' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: /Choose a base armor/ }));
    const picker = await screen.findByRole('dialog', { name: 'Choose a base armor' });
    // Medium or heavy, but not hide; no lantern.
    expect(within(picker).getByRole('button', { name: 'Use Breastplate' })).toBeInTheDocument();
    expect(within(picker).getByRole('button', { name: 'Use Chain Mail' })).toBeInTheDocument();
    expect(within(picker).queryByRole('button', { name: 'Use Hide' })).toBeNull();
    expect(within(picker).queryByRole('button', { name: 'Use Ferry Lantern' })).toBeNull();
    fireEvent.click(within(picker).getByRole('button', { name: 'Use Breastplate' }));
    expect(screen.getByText('Adamantine Armor (Breastplate)').parentElement).toHaveTextContent('AC 14 + Dex');
    fireEvent.click(screen.getByRole('button', { name: 'Give to a character' }));
    const dialog = await screen.findByRole('dialog', { name: 'Give item' });
    await within(dialog).findByRole('radio', { name: /Wren/ });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Give' }));
    await waitFor(() => expect(api.giveItem).toHaveBeenCalledWith('campaign-1', 'ch1', { itemId: 'adam', quantity: 1, baseItemId: 'breast' }));
  });

  it('writes a plain weapon copy\'s damage as a dice term', async () => {
    renderLibrary([item({ id: 'sword', name: 'Longsword', kind: 'weapon', damage: '1d8 slashing' })]);
    await open('Longsword');
    await screen.findByRole('radio', { name: 'Base' });
    const copy = screen.getByText('Longsword', { selector: 'b' }).parentElement!;
    expect(copy.querySelector('[data-dice-term]')).toHaveTextContent('1d8');
  });

  it('offers no Give as for an item that takes no bonus', async () => {
    renderLibrary([LANTERN]);
    await open('Ferry Lantern');
    await waitFor(async () => expect(await rowOf('Ferry Lantern')).toHaveTextContent('Source: This campaign'));
    expect(screen.queryByText('Give as')).toBeNull();
  });

  it('hides the weight in the open row where the campaign does not track encumbrance', async () => {
    ctx.trackEncumbrance = false;
    renderLibrary([LANTERN]);
    await open('Ferry Lantern');
    await waitFor(async () => expect(await rowOf('Ferry Lantern')).toHaveTextContent('Source: This campaign'));
    expect(screen.queryByText('2 lb')).toBeNull();
  });
});
