// Added for Mistwarden on 2026-12-25.
/** Library, Tables: the DM's alone; rolled for the DM or for the table; in and out as a file; and the treasure given once. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { chooseOption, optionLabels } from '@/test/select';
import OptionsLibrary from '../OptionsLibrary';
import TablesLibrary from '../TablesLibrary';
import { givesWords, rangeWords } from '../RollTables';
import { useGameStore } from '@/stores/gameStore';
import type { Token } from '@/types';

const seat = vi.hoisted(() => ({ role: 'GM', gameSystem: 'FIFTH_EDITION', effects: 'suggest' }));
vi.mock('@/contexts/CampaignContext', () => ({ useCampaign: () => ({ campaign: { id: 'c1', gameSystem: seat.gameSystem, automation: { effects: seat.effects } }, userRole: seat.role }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me', platformRole: 'USER' } }) }));
const downloadTextFile = vi.hoisted(() => vi.fn());
vi.mock('@/utils/download', () => ({ downloadTextFile }));
const api = vi.hoisted(() => Object.fromEntries([
  'listCampaignCharacterOptions', 'getCampaignSources', 'getCampaignCharacters', 'listCampaignTables', 'listLibraryTables', 'getLibraryTable', 'rollCampaignTable', 'rollLibraryTable', 'copyLibraryTable',
  'createCampaignTable', 'updateCampaignTable', 'deleteCampaignTable', 'giveLoot', 'applyTableResult',
].map((name) => [name, vi.fn()])));
vi.mock('@/services/api', () => ({ api, default: api }));

const refusal = (message: string, status = 400) => Object.assign(new Error('refused'), { response: { status, data: { message } } });
const OWN = { id: 't1', name: 'Roadside finds', die: 'd100', min: 1, max: 100, rows: [{ from: 1, to: 90, text: 'A torn pouch.' }, { from: 91, to: 100, text: 'A strongbox.', libraryTable: { source: 'custom:ash', key: 'hoard' } }] };
const HEAD = { source: 'custom:ash', key: 'hoard', name: 'Lair hoard', die: 'd6', min: 1, max: 6 };
const TEXT = { steps: [{ tableName: 'Roadside finds', die: 'd100', roll: 7, result: 'Sleet.' }], truncated: false, shared: false };
const LOOT = { steps: [{ tableName: 'Lair hoard', die: 'd6', roll: 4, result: 'A satchel.' }], truncated: false, shared: false, coins: { gp: 5 }, items: [{ name: 'Potion of Healing', count: 2, itemId: 'i1' }, { name: 'Azurite', count: 1, value: 10 }] };

const openTables = async () => {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><TablesLibrary isOpen onClose={() => {}} /></QueryClientProvider>);
  await screen.findByRole('button', { name: 'Roadside finds' });
};
const press = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
const pick = (name: string) => userEvent.click(screen.getByRole('menuitem', { name }));
/** A window by its title: the panel is a dialog too. */
const windowOf = (name: string) => screen.findByRole('dialog', { name });
const upload = (text: string) => fireEvent.change(screen.getByLabelText('Table file'), { target: { files: [new File([text], 'table.json', { type: 'application/json' })] } });

beforeEach(() => {
  vi.resetAllMocks();
  seat.role = 'GM';
  seat.gameSystem = 'FIFTH_EDITION';
  seat.effects = 'suggest';
  useGameStore.setState({ tokens: {}, selectedTokenIds: [], selectedTokenId: null });
  api.listCampaignCharacterOptions.mockResolvedValue({ species: [], backgrounds: [], feats: [] });
  api.getCampaignSources.mockResolvedValue({ sources: [{ tag: 'custom:ash', name: 'The Ashen Road', edition: '2014' }] });
  api.getCampaignCharacters.mockResolvedValue({ roster: [{ userName: 'Ida', characters: ['Maren', 'Tovi'].map((name) => ({ id: name.toLowerCase(), name, gameSystem: 'FIFTH_EDITION' })) }] });
  api.listCampaignTables.mockResolvedValue([OWN]);
  api.listLibraryTables.mockResolvedValue([HEAD]);
  api.getLibraryTable.mockResolvedValue({ ...HEAD, rows: [{ from: 1, to: 6, text: 'Coins.' }] });
});

describe('a table’s words', () => {
  it('writes a d100’s ranges as on its dice, and other dice plainly', () => {
    const d100 = { min: 1, max: 100 };
    expect([rangeWords({ from: 1, to: 40 }, d100), rangeWords({ from: 91, to: 100 }, d100), rangeWords({ from: 2, to: 3 }, { min: 2, max: 12 }), rangeWords({ from: 5, to: 5 }, { min: 1, max: 6 })]).toEqual(['01–40', '91–00', '2–3', '5']);
  });

  it('says what a row gives', () => {
    const row = { from: 1, to: 1, text: '', gives: { items: [{ name: 'Potion of Healing' }, { name: 'Azurite', count: '1d4', value: 10 }], coins: [{ dice: '2d6', times: 10, coin: 'gp' as const }], rolls: [{ count: 2, tableId: 'x' }] } };
    expect(givesWords(row, () => 'Lair hoard')).toBe('Potion of Healing, Azurite × 1d4, 2d6 × 10 gp, 2 rolls on Lair hoard');
  });
});

describe('Library › Tables', () => {
  it('is no longer a category of Options', () => {
    render(<QueryClientProvider client={new QueryClient()}><OptionsLibrary isOpen onClose={() => {}} /></QueryClientProvider>);
    expect(optionLabels(screen.getByRole('combobox', { name: 'Category' }))).toEqual(['Races', 'Classes', 'Backgrounds', 'Feats', 'Conditions']);
    expect(api.listCampaignTables).not.toHaveBeenCalled();
  });

  it('shows a player nothing and asks for no table', () => {
    seat.role = 'PLAYER';
    render(<QueryClientProvider client={new QueryClient()}><TablesLibrary isOpen onClose={() => {}} /></QueryClientProvider>);
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(api.listCampaignTables).not.toHaveBeenCalled();
    expect(api.listLibraryTables).not.toHaveBeenCalled();
  });

  it('goes away with the DM’s seat', async () => {
    const client = new QueryClient();
    const view = () => <QueryClientProvider client={client}><TablesLibrary isOpen onClose={() => {}} /></QueryClientProvider>;
    const { rerender } = render(view());
    await screen.findByRole('button', { name: 'Roadside finds' });
    seat.role = 'PLAYER';
    rerender(view());
    expect(screen.queryByRole('button', { name: 'Roadside finds' })).toBeNull();
  });

  it('lists both kinds, and reads a library table’s rows as it opens', async () => {
    await openTables();
    expect(api.getLibraryTable).not.toHaveBeenCalled();
    await press('Lair hoard');
    expect(await screen.findByText('Coins.')).toBeInTheDocument();
    expect(api.getLibraryTable).toHaveBeenCalledExactlyOnceWith('c1', { source: 'custom:ash', key: 'hoard' });
    expect(screen.getByRole('button', { name: 'Lair hoard' }).closest('[data-row-item]')).toHaveTextContent('Source: The Ashen Road');
    await press('Roadside finds');
    expect(within(screen.getByRole('list', { name: 'Rows' })).getByText('1 roll on Lair hoard')).toBeInTheDocument();
    expect(screen.getByText('Your campaign')).toBeInTheDocument();
  });

  it.each([['Roll', false, 'Only you see it', 'Roll again'], ['Roll and tell', true, 'The table reads it in the chat.', 'Roll and tell']])('%s decides before the roll whether the table hears it', async (button, share, words, again) => {
    api.rollCampaignTable.mockResolvedValue({ ...TEXT, shared: share });
    await openTables();
    await press('Roadside finds');
    await press(button);
    const dialog = await windowOf('Roadside finds');
    expect(api.rollCampaignTable).toHaveBeenCalledExactlyOnceWith('c1', 't1', share, [], expect.any(String));
    expect(dialog).toHaveTextContent('d100 came up 7.');
    expect(dialog).toHaveTextContent(words);
    expect(dialog).toHaveTextContent('Sleet.');
    await userEvent.click(within(dialog).getByRole('button', { name: again }));
    expect(api.rollCampaignTable).toHaveBeenLastCalledWith('c1', 't1', share, [], expect.any(String));
  });

  it('says why the chat did not take a roll, and why a roll was refused', async () => {
    api.rollCampaignTable.mockResolvedValueOnce({ ...TEXT, shareError: 'Rate limit: wait 5s between messages.' }).mockRejectedValueOnce(refusal('The result would take more than 100 rolls on tables'));
    await openTables();
    await press('Roadside finds');
    await press('Roll and tell');
    expect(await screen.findByRole('alert')).toHaveTextContent('Rate limit: wait 5s between messages.');
    await userEvent.click(within(await windowOf('Roadside finds')).getByRole('button', { name: 'Roll and tell' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('more than 100 rolls'));
  });

  it('imports a file, and shows what is wrong with one', async () => {
    api.createCampaignTable.mockRejectedValueOnce(refusal('No row covers 6')).mockResolvedValueOnce({ ...OWN, name: 'Omens' });
    await openTables();
    upload('not json');
    expect(await screen.findByText('This file cannot be read as JSON.')).toBeInTheDocument();
    expect(api.createCampaignTable).not.toHaveBeenCalled();
    upload(JSON.stringify({ name: 'Omens', die: 'd6', rows: [], id: 'other' }));
    expect(await screen.findByText('No row covers 6')).toBeInTheDocument();
    expect(api.createCampaignTable).toHaveBeenCalledWith('c1', { name: 'Omens', die: 'd6', rows: [] });
    upload(JSON.stringify({ name: 'Omens', die: 'd6', rows: [] }));
    expect(await screen.findByText('Added Omens.')).toBeInTheDocument();
  });

  it('downloads, replaces and deletes an own table from its menu', async () => {
    api.updateCampaignTable.mockResolvedValue(OWN);
    await openTables();
    await press('Roadside finds');
    await press('More for Roadside finds');
    await pick('Download');
    await waitFor(() => expect(downloadTextFile).toHaveBeenCalledWith('roadside-finds.json', JSON.stringify({ name: OWN.name, die: OWN.die, rows: OWN.rows }, null, 2), 'application/json'));
    await press('More for Roadside finds');
    await pick('Replace with a file');
    upload(JSON.stringify({ name: 'Finds', die: 'd6', rows: [] }));
    await waitFor(() => expect(api.updateCampaignTable).toHaveBeenCalledWith('c1', 't1', { name: 'Finds', die: 'd6', rows: [] }));
    await screen.findByText('Replaced Roadside finds.');
    await press('More for Roadside finds');
    await pick('Delete');
    await userEvent.click(within(await windowOf('Delete table')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.deleteCampaignTable).toHaveBeenCalledExactlyOnceWith('c1', 't1'));
  });

  it('copies a library table by its menu, which has no Delete, opened by a right click too', async () => {
    api.copyLibraryTable.mockResolvedValue({ ...OWN, name: 'Lair hoard' });
    await openTables();
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Lair hoard' }), { button: 2 });
    expect(screen.queryByRole('menuitem', { name: 'Delete' })).toBeNull();
    await pick('Copy to my tables');
    expect(await screen.findByText('Copied Lair hoard to your tables.')).toBeInTheDocument();
    expect(api.copyLibraryTable).toHaveBeenCalledExactlyOnceWith('c1', { source: 'custom:ash', key: 'hoard' });
  });
});

describe('the treasure of a roll', () => {
  const rollLoot = async () => {
    api.rollLibraryTable.mockResolvedValue(LOOT);
    await openTables();
    await press('Lair hoard');
    await press('Roll');
    const dialog = await windowOf('Lair hoard');
    await within(dialog).findByRole('switch', { name: 'Maren shares the coins' });
    return dialog;
  };

  it('shares the coins, gives each item to whom it is meant for, and closes', async () => {
    api.giveLoot.mockResolvedValue({ characterIds: [] });
    const dialog = await rollLoot();
    expect(dialog).toHaveTextContent('5 gp does not divide, one gets 1 gp more.');
    expect(dialog).toHaveTextContent('+3 GP');
    expect(dialog).toHaveTextContent('3 things go to nobody yet.');
    chooseOption(within(dialog).getByRole('combobox', { name: 'Who gets Potion of Healing' }), 'maren');
    expect(dialog).toHaveTextContent('1 thing goes to nobody yet.');
    chooseOption(within(dialog).getByRole('combobox', { name: 'Who gets Azurite' }), 'tovi');
    expect(dialog).not.toHaveTextContent('to nobody yet');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Give' }));
    expect(api.giveLoot).toHaveBeenCalledExactlyOnceWith('c1', { requestId: expect.any(String), gives: [
      { characterId: 'maren', coins: { gp: 3 }, items: [{ itemId: 'i1', quantity: 2 }] },
      { characterId: 'tovi', coins: { gp: 2 }, items: [{ name: 'Azurite', quantity: 1, value: 10 }] },
    ] });
    expect(await screen.findByText('Given to Maren and Tovi.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Lair hoard' })).toBeNull();
  });

  it('gives once: a double press sends one request, and a lost answer sends the same one', async () => {
    let fail: (error: Error) => void = () => undefined;
    api.giveLoot.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; })).mockResolvedValue({ characterIds: [] });
    const dialog = await rollLoot();
    const give = within(dialog).getByRole('button', { name: 'Give' });
    fireEvent.click(give);
    fireEvent.click(give);
    expect(api.giveLoot).toHaveBeenCalledTimes(1);
    fail(new Error('Network Error'));
    expect(await screen.findByRole('alert')).toHaveTextContent('it is given once');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Give' }));
    await waitFor(() => expect(api.giveLoot).toHaveBeenCalledTimes(2));
    expect(api.giveLoot.mock.calls[1]).toEqual(api.giveLoot.mock.calls[0]);
  });

  it('shows a refusal and keeps the window', async () => {
    api.giveLoot.mockRejectedValue(refusal('Maren: The inventory is full'));
    const dialog = await rollLoot();
    await userEvent.click(within(dialog).getByRole('switch', { name: 'Tovi shares the coins' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Give' }));
    expect(api.giveLoot.mock.lastCall![1].gives).toEqual([{ characterId: 'maren', coins: { gp: 5 } }]);
    expect(await screen.findByRole('alert')).toHaveTextContent('Maren: The inventory is full');
  });

  it('offers no Give where nobody can be given a thing (no 5E campaign)', async () => {
    seat.gameSystem = 'FANTASY_D20';
    api.rollLibraryTable.mockResolvedValue(LOOT);
    await openTables();
    await press('Lair hoard');
    await press('Roll');
    expect(within(await windowOf('Lair hoard')).queryByRole('button', { name: 'Give' })).toBeNull();
  });
});

describe('what a result does to creatures', () => {
  const EFFECT = { name: 'Spore Lung', conditions: ['poisoned' as const], rounds: 10 };
  const HARM = { steps: [{ tableName: 'Roadside finds', die: 'd100', roll: 7, result: 'Spores.' }], truncated: false, shared: false, damage: [{ amount: 7, type: 'poison' }], effects: [EFFECT] };
  const ogre = { id: 'ogre', name: 'Ogre', type: 'npc', layer: 'token', visible: true, conditions: [], position: { x: 0, y: 0 }, size: { width: 1, height: 1 } } as unknown as Token;
  const select = () => useGameStore.setState({ tokens: { ogre }, selectedTokenIds: ['ogre'], selectedTokenId: 'ogre' });

  it('is in a row\'s words', () => {
    expect(givesWords({ from: 1, to: 1, text: '', gives: { damage: [{ dice: '2d6', type: 'fire' }, { dice: 3 }], healing: [{ dice: '1d8' }], effects: [EFFECT] } }, () => '')).toBe('2d6 fire damage, 3 damage, 1d8 hit points back, Spore Lung');
    // What is in the way in a chase: what gets past it, then what a failure costs.
    expect(givesWords({ from: 1, to: 1, text: '', gives: { hindrance: { check: { kind: 'skill', skill: 'acrobatics', dc: 12 }, feet: 10 }, damage: [{ dice: '1d6' }] } }, () => '')).toBe('Acrobatics DC 12, 10 feet lost, 1d6 damage');
    expect(givesWords({ from: 1, to: 1, text: '', gives: { hindrance: { check: { kind: 'save', ability: 'dex', dc: 10 } } } }, () => '')).toBe('Dexterity save DC 10');
  });

  it('waits for the DM, who picks whom, and is applied once however often the answer is lost', async () => {
    select();
    api.rollCampaignTable.mockResolvedValue(HARM);
    api.applyTableResult.mockRejectedValueOnce(new Error('lost')).mockResolvedValue([{ name: 'Ogre', done: ['7 poison damage', 'Spore Lung'], problems: [] }]);
    await openTables();
    await press('Roadside finds');
    await press('Roll');
    expect(api.rollCampaignTable).toHaveBeenCalledExactlyOnceWith('c1', 't1', false, [], expect.any(String));
    const window = within(await windowOf('Roadside finds'));
    expect(window.getByText('Each of them gets 7 poison damage and Spore Lung. Nothing happens until you press Apply.')).toBeInTheDocument();
    await userEvent.click(window.getByRole('button', { name: 'Apply to 1' }));
    expect(await window.findByRole('alert')).toHaveTextContent('No answer from the server. Press Apply again, it is applied once.');
    await userEvent.click(window.getByRole('button', { name: 'Apply to 1' }));
    expect(await window.findByText('7 poison damage, Spore Lung.')).toBeInTheDocument();
    const [[, first], [, second]] = api.applyTableResult.mock.calls;
    expect(second).toEqual(first);
    expect(first).toEqual({ requestId: expect.any(String), targets: [{ tokenId: 'ogre' }], damage: HARM.damage, effects: [EFFECT] });
    expect(window.queryByRole('button', { name: /^Apply/ })).toBeNull();
  });

  it('happens at once to the creatures selected with effects on Automatic, which the table says before the roll', async () => {
    seat.effects = 'auto';
    select();
    api.listCampaignTables.mockResolvedValue([{ ...OWN, rows: [{ from: 1, to: 100, text: 'Spores.', gives: { damage: [{ dice: '2d6', type: 'poison' }] } }] }]);
    api.rollCampaignTable.mockResolvedValue({ ...HARM, applied: [{ name: 'Ogre', done: ['7 poison damage'], problems: ['It is immune'] }] });
    await openTables();
    await press('Roadside finds');
    expect(screen.getByText('What it does happens at once to the creatures selected on the map: Ogre.')).toBeInTheDocument();
    await press('Roll');
    expect(api.rollCampaignTable).toHaveBeenCalledExactlyOnceWith('c1', 't1', false, [{ tokenId: 'ogre' }], expect.any(String));
    expect(within(await windowOf('Roadside finds')).getByText('7 poison damage. It is immune.')).toBeInTheDocument();
  });

  it('rolls under the same id until an answer comes, and under a new one after it', async () => {
    seat.effects = 'auto';
    select();
    api.rollCampaignTable.mockRejectedValueOnce(new Error('lost')).mockResolvedValue({ ...HARM, applied: [{ name: 'Ogre', done: ['7 poison damage'], problems: [] }] });
    await openTables();
    await press('Roadside finds');
    await press('Roll');
    await press('Roll');
    await userEvent.click(within(await windowOf('Roadside finds')).getByRole('button', { name: 'Roll again' }));
    const [first, second, third] = api.rollCampaignTable.mock.calls.map((c) => c[4]);
    expect(second).toBe(first);
    expect(third).not.toBe(first);
  });

  it('says that it happens at once where only a further table does something', async () => {
    seat.effects = 'auto';
    select();
    const on = (gives: object) => [{ ...OWN, rows: [{ from: 1, to: 100, text: 'Roll on.', gives }] }];
    api.listCampaignTables.mockResolvedValue(on({ rolls: [{ count: 1, tableId: 't9' }] }));
    await openTables();
    await press('Roadside finds');
    expect(screen.getByText('What it does, or a further table does, happens at once to the creatures selected on the map: Ogre.')).toBeInTheDocument();
  });
});
