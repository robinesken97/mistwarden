// Added for Mistwarden on 2027-01-02.
/** The blocks of a feature from its opened row (feature.use): what each button says and sends, its refusal at the place, a second press, and dice typed in. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { settle } from '@/components/character-sheets/fifth-edition/components/justShown';
import { useGameStore } from '@/stores/gameStore';
import { useTableCards } from '@/stores/tableCardsStore';
import { cancelTargets, useTargets } from '@/stores/targetStore';
import { dieRows } from '@/utils/featureBlocks';
import { blocksWait } from '@/utils/featureUseBlocks';
import { tableDieRoll } from '@/utils/dieRolls';
import Sheet from '../Sheet';
import { aldric, character } from './fixtures';

const table = vi.hoisted(() => ({ role: 'PLAYER', automation: {} as object, map: { id: 'm1', gridSize: 50, gridOffsetX: 0, gridOffsetY: 0 } as object | null }));
const socket = vi.hoisted(() => ({ useFeature: vi.fn(), isConnected: () => true, on: vi.fn(), off: vi.fn() }));
vi.mock('@/contexts/WebSocketContext', async (real) => ({ ...(await real<object>()), useOptionalWebSocket: () => ({ socket }) }));
vi.mock('@/contexts/CampaignContext', async (real) => ({ ...(await real<object>()), useOptionalCampaign: () => ({ campaign: { id: 'k1', automation: table.automation }, userRole: table.role, viewedMap: table.map }) }));
const showToast = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/ToastContext', async (real) => ({ ...(await real<object>()), useToast: () => ({ showToast }) }));
const api = vi.hoisted(() => ({ getCampaignCharacters: vi.fn(), getCharacter: vi.fn() }));
vi.mock('@/services/api', async (real) => ({ ...(await real<object>()), default: api, api }));
vi.mock('@/hooks/useCharacterChoices', () => ({ useCharacterChoices: () => undefined }));
vi.mock('@/hooks/useFeatureMappings', async (real) => ({ ...(await real<object>()), useFeatureOriginsQuery: () => ({ data: {} }) }));

const NAME = 'Test Gift';
const gift = (block: object, entry: object = { uses: { max: 3, used: 1, recharge: 'long' } }) => ({ name: NAME, effects: [{ name: NAME, source: { kind: 'feature', name: NAME }, modifiers: [block] }], ...entry });
const pool = (used: number) => ({ name: 'Test Pool', pool: { max: 5, used, recharge: 'long' } });
const sheetOf = (features: object[], more: object = {}) => ({ ...aldric, concentration: null, spellcasting: undefined, featuresAndTraits: features, ...more });
const slots = (...of: [number, number][]) => ({ spellcasting: { slots: Object.fromEntries(of.map(([total, expended], i) => [i + 1, { total, expended }])) } });
const featurePools = { shift: vi.fn(), set: vi.fn() };
const show = (data: object) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })}>
    <Sheet character={character(data, { campaignId: 'k1' })} onRoll={vi.fn()} onSetFeatureUses={vi.fn()} live={{ slotsOnCast: 'auto', featurePools } as never} />
  </QueryClientProvider>,
);
/** A line of words, whatever symbols its terms carry. */
const line = (words: string | RegExp) => screen.getByText((_, el) => el?.tagName === 'P' && (typeof words === 'string' ? el.textContent === words : words.test(el.textContent ?? '')));
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = (name: string | RegExp) => userEvent.click(button(name));
/** The closed row's own button opens it, and says what the one in there does. */
const CLOSED = new RegExp(`^(?:Ask ally|\\w+) ${NAME}$`);
const open = async (data: object) => { show(data); await press(CLOSED); };
/** One with nothing to use: its "Use" is off, its row opens all the same. */
const openSpent = async (data: object) => { show(data); expect(button(CLOSED)).toBeDisabled(); await press(new RegExp(`^${NAME}`)); };
const sent = () => socket.useFeature.mock.calls.map(([data]) => { const { requestId, characterId, featureIndex, featureName, ...what } = data; expect([typeof requestId, characterId, featureName, typeof featureIndex]).toEqual(['string', 'c1', NAME, 'number']); return what; });
const pick = async (field: string, option: RegExp | string) => { await userEvent.click(screen.getByRole('combobox', { name: field })); await userEvent.click(await screen.findByRole('option', { name: option })); };
/** The map's answer to the choice that is open. */
const onMap = (...marks: string[]) => act(async () => { const { choice } = useTargets.getState(); return choice!.send(marks); });
const toast = () => showToast.mock.calls.map(([text]) => text);

beforeEach(() => {
  settle.ms = 0;
  Object.assign(table, { role: 'PLAYER', automation: {}, map: { id: 'm1', gridSize: 50, gridOffsetX: 0, gridOffsetY: 0 } });
  useGameStore.getState().clearGameState();
  cancelTargets();
  showToast.mockReset();
  socket.useFeature.mockReset().mockResolvedValue({ ok: true });
  api.getCampaignCharacters.mockResolvedValue({ roster: [] });
  useGameStore.setState({ tokens: { t: { id: 't', name: 'Aldric', characterId: 'c1', mapId: 'm1', layer: 'token', conditions: [] }, o: { id: 'o', name: 'Ogre', mapId: 'm1', layer: 'token', conditions: [] } } } as never);
});
afterEach(cleanup);

describe('a trade with the spell slots', () => {
  const trade = { kind: 'slotTrade', from: 'Test Pool', slot: { costs: [2, 3] }, points: { perLevel: 1, highest: 2 }, action: 'bonus' };

  it('makes a slot: the level is asked, the price said, and the points not enough for one are off', async () => {
    await open(sheetOf([pool(3), gift(trade, {})], slots([4, 1], [2, 0])));
    expect(line('A slot costs 2 points of Test Pool and a bonus action. 2 points left.')).toBeInTheDocument();
    await press('Make a slot');
    expect(socket.useFeature).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('combobox', { name: 'Spell slot' }));
    expect(await screen.findByRole('option', { name: /Level 2 slot/ })).toHaveAttribute('aria-disabled', 'true');
    await userEvent.keyboard('{Escape}');
    await press('Make a slot');
    expect(sent()).toEqual([{ do: 'trade', way: 'slot', level: 1 }]);
    await waitFor(() => expect(toast()).toEqual(['Level 1 slot made. To take it back, use the menu beside the button.']));
    expect(screen.queryByRole('group', { name: 'Make a slot' })).toBeNull();
  });

  it('gives a slot up for points, and says a refusal at the place', async () => {
    socket.useFeature.mockResolvedValue({ ok: false, error: 'The bonus action is spent' });
    await open(sheetOf([pool(3), gift(trade, {})], slots([4, 1], [2, 0])));
    await press('Make points');
    await pick('Spell slot', /Level 2 slot/);
    expect(line('Gives 2 points. Costs the slot and a bonus action.')).toBeInTheDocument();
    await press('Make points');
    expect(sent()).toEqual([{ do: 'trade', way: 'points', level: 2 }]);
    expect(await within(screen.getByRole('group', { name: 'Make points' })).findByRole('alert')).toHaveTextContent('The bonus action is spent.');
    expect(showToast).not.toHaveBeenCalled();
  });

  it('has the way back it names where another feature pays, and asks no use of a feature whose uses it gives back', async () => {
    await open(sheetOf([pool(3), gift({ ...trade, points: undefined }, {})], slots([4, 1])));
    await press('Make');
    await press('Make a slot');
    await waitFor(() => expect(toast()[0]).toContain('use the menu beside the button'));
    await press(`More for ${NAME}`);
    expect(await screen.findByRole('button', { name: 'Give back 2 points' })).toBeInTheDocument();
    cleanup();
    showToast.mockReset();
    // All its uses are spent: that is what the slot is given up for.
    await open(sheetOf([gift({ kind: 'slotTrade', points: { each: 1, highest: 1 } }, { uses: { max: 2, used: 2, recharge: 'long' } })], slots([4, 1])));
    await press('Make');
    expect(line('Gives 1 use. Costs the slot.')).toBeInTheDocument();
    await press('Make uses');
    await waitFor(() => expect(toast()).toEqual(['A level 1 slot became 1 use.']));
  });

  it('has nothing to press where the points are full and the slots too dear', async () => {
    await openSpent(sheetOf([pool(0), gift({ ...trade, slot: undefined }, {})], slots([4, 1])));
    expect(button('Make')).toBeDisabled();
    expect(line('Nothing is spent.')).toBeInTheDocument();
  });
});

describe('a price that is chosen', () => {
  const heal = { kind: 'chosenCost', from: 'Test Pool', most: 4, does: { heal: { count: 1, sides: 8 } }, each: { dice: 1 } };

  it('heals for the points picked, with the dice thrown by the app', async () => {
    await open(sheetOf([pool(2), gift(heal, {})]));
    expect(line(/Costs 1 to 3 points of Test Pool\./)).toBeInTheDocument();
    await press('Heal');
    await pick('Points', /^3/);
    expect(line('Costs 3 points of Test Pool. 3 points left.')).toBeInTheDocument();
    await press('Heal');
    expect(sent()).toEqual([{ do: 'spend', points: 3 }]);
  });

  it('gives the points back to the feature they came from, from the menu beside the button', async () => {
    await open(sheetOf([pool(2), gift({ ...heal, least: 2 }, {})]));
    expect(line(/3 points left\./)).toBeInTheDocument();
    await press(`More for ${NAME}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Give back 2 points' }));
    expect(featurePools.shift).toHaveBeenCalledWith(0, 'Test Pool', 2);
  });

  it('takes the question from the map as its row is closed by hand', async () => {
    await open(sheetOf([gift({ kind: 'allyActs', does: ['attack'], feet: 60 })]));
    await press('Ask ally');
    expect(useTargets.getState().choice).not.toBeNull();
    await press(new RegExp(`^${NAME}`));
    expect(useTargets.getState().choice).toBeNull();
  });

  it('sends what real dice showed, and with real dice waits for it', async () => {
    table.automation = { dice: 'table' };
    await open(sheetOf([pool(2), gift(heal, {})]));
    await press('Heal');
    expect(button('Heal')).toBeDisabled();
    const field = screen.getByRole('textbox', { name: 'Total of 1d8' });
    for (const wrong of ['4x', '9', '0']) {
      await userEvent.type(field, wrong);
      expect(line('1d8 shows 1 to 8.')).toBeInTheDocument();
      expect(button('Heal')).toBeDisabled();
      await userEvent.clear(field);
    }
    await userEvent.type(field, '7{Enter}');
    expect(sent()).toEqual([{ do: 'spend', points: 1, typed: { total: 7 } }]);
  });

  it('takes a spell slot: the levels the sheet has, with the dice each gives, a spent one off', async () => {
    const mend = { kind: 'chosenCost', slot: true, most: 9, does: { heal: { count: 1, sides: 8 } }, each: { dice: 1 }, action: 'bonus' };
    await open(sheetOf([gift(mend, {})], slots([4, 4], [3, 1], [2, 0])));
    expect(line(/Costs a spell slot and a bonus action\./)).toBeInTheDocument();
    await press('Heal');
    expect(line('Costs a level 2 slot and a bonus action.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('combobox', { name: 'Spell slot' }));
    expect((await screen.findAllByRole('option')).map((o) => [o.textContent, o.getAttribute('aria-disabled') === 'true'])).toEqual([[expect.stringMatching(/^Level 1 slot/), true], [expect.stringMatching(/^Level 2 slot.*2d8/), false], [expect.stringMatching(/^Level 3 slot.*3d8/), false]]);
    await userEvent.click(screen.getByRole('option', { name: /Level 3 slot/ }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Total of 3d8' }), '14');
    await press('Heal');
    expect(sent()).toEqual([{ do: 'spend', points: 3, typed: { total: 14 } }]);
    expect(toast()).toEqual([`${NAME} used with a level 3 slot. To take it back, change the counter of the spell slots by hand.`]);
  });

  it('says closed what it takes of another feature or the slots, and nothing where its own counter does', () => {
    const closed = (block: object, used: number, more = {}) => { const data = sheetOf([gift(block, {}), pool(used)], more); return blocksWait(data as never, data.featuresAndTraits[0] as never); };
    expect(closed({ ...heal, most: 3 }, 1)).toBe('1 to 3 points of Test Pool');
    expect(closed({ ...heal, most: 3 }, 5)).toBe('Too few points left');
    expect(closed({ ...heal, from: undefined, slot: true, most: 9 }, 0, slots([4, 0]))).toBe('1 spell slot');
    expect(closed({ ...heal, from: NAME, most: 3 }, 0)).toBeUndefined();
  });

  it('gives closed no false reason where its own uses are gone, or another way still works', () => {
    const spent = { name: NAME, uses: { max: 1, used: 1 } };
    const closed = (block: object, used: number, own: object, more = {}) => { const data = sheetOf([gift(block, own), pool(used)], more); return blocksWait(data as never, data.featuresAndTraits[0] as never); };
    expect(closed({ ...heal, most: 3 }, 0, spent)).toBeUndefined();
    expect(closed({ ...heal, from: undefined, slot: true, most: 9 }, 0, spent, slots([4, 0]))).toBeUndefined();
    const trade = { kind: 'slotTrade', from: 'Test Pool', slot: { costs: [2], spent: true }, points: { perLevel: 1 } };
    expect(closed(trade, 5, {}, slots([4, 0]))).toBeUndefined();
  });

  it('is off with no slot left, and outside another shape of a feature where it asks for one', async () => {
    const mend = { kind: 'chosenCost', slot: true, inForm: true, most: 9, does: { heal: { count: 1, sides: 8 } }, each: { dice: 1 } };
    const shaped = (kind: string) => ({ hp: { ...aldric.hp, form: { creatureId: 'wolf', name: 'Wolf', current: 3, maximum: 11, source: { kind, name: 'Test Shape' }, mind: 'own' } } });
    const wild = sheetOf([gift(mend, {}), { name: 'Wild Shape' }], slots([4, 0]));
    expect(blocksWait(wild as never, wild.featuresAndTraits[0] as never)).toBe('Only in Wild Shape');
    for (const [data, why] of [
      [wild, 'Used only in Wild Shape.'],
      [sheetOf([gift(mend, {})], slots([4, 0])), 'Used only in another shape.'],
      [sheetOf([gift(mend, {})], { ...slots([4, 0]), ...shaped('spell') }), 'Used only in another shape.'],
      [sheetOf([gift(mend, {})], { ...slots([4, 4]), ...shaped('feature') }), 'No spell slot left.'],
    ] as const) {
      expect(blocksWait(data as never, data.featuresAndTraits[0] as never)).toBe(why.startsWith('Used only') ? why.replace(/^Used only(.*)\.$/, 'Only$1') : 'No spell slot left');
      await openSpent(data);
      expect(button('Heal')).toBeDisabled();
      expect(line(new RegExp(why))).toBeInTheDocument();
      cleanup();
    }
    await open(sheetOf([gift(mend, {})], { ...slots([4, 0]), ...shaped('feature') }));
    expect(button('Heal')).toBeEnabled();
    cleanup();
    // The server takes the slot from a DM who goes on outside the shape, so the toast names the way back; with no slot left it takes none.
    table.role = 'GM';
    const back = ' To take it back, change the counter of the spell slots by hand.';
    for (const [left, tail] of [[4, back], [0, '']] as const) {
      showToast.mockReset();
      await open(sheetOf([gift(mend, {}), { name: 'Wild Shape' }], slots([4, 4 - left])));
      await press('Heal');
      await press('Heal');
      await waitFor(() => expect(toast()).toEqual([`${NAME} used with a level 1 slot.${tail}`]));
      cleanup();
    }
  });

  it('falls on a creature chosen on the map, and says that a card asks first', async () => {
    socket.useFeature.mockResolvedValue({ ok: true, asked: true });
    await open(sheetOf([pool(2), gift({ ...heal, to: 'one', feet: 30 }, {})]));
    await press('Heal');
    await press('Choose target');
    expect(useTargets.getState().choice).toMatchObject({ mapId: 'm1', actorTokenId: 't', need: { kind: 'one' }, reachFt: { near: 30 }, self: true });
    await onMap('o');
    expect(sent()).toEqual([{ do: 'spend', points: 1, target: { tokenId: 'o' } }]);
    expect(toast()).toEqual(['A card asks first, nothing is spent yet.']);
    expect(screen.queryByRole('group', { name: 'Heal' })).toBeNull();
  });

  it('keeps the points and the total as they are while the creature is chosen on the map', async () => {
    await open(sheetOf([pool(0), gift({ ...heal, to: 'one', feet: 30 }, {})]));
    await press('Heal');
    await pick('Points', /^3/);
    await press('Choose target');
    expect(screen.getByRole('combobox', { name: 'Points' })).toBeDisabled();
    expect(screen.getByRole('textbox', { name: 'Total of 3d8' })).toBeDisabled();
    expect(button('Choose target')).toBeDisabled();
    act(() => cancelTargets());
    await pick('Points', /^4/);
    await press('Choose target');
    await onMap('o');
    expect(sent()).toEqual([{ do: 'spend', points: 4, target: { tokenId: 'o' } }]);
  });

  it.each(['Cancel', 'Escape'])('%s takes the choice off the map too, so a creature pressed then spends nothing', async (way) => {
    await open(sheetOf([pool(2), gift({ ...heal, to: 'one', feet: 30 }, {})]));
    await press('Heal');
    await press('Choose target');
    const cancel = within(screen.getByRole('group', { name: `Heal: ${NAME}` })).getByRole('button', { name: 'Cancel' });
    if (way === 'Cancel') await userEvent.click(cancel);
    else fireEvent.keyDown(cancel, { key: 'Escape' });
    expect(useTargets.getState().choice).toBeNull();
    expect(screen.queryByRole('group', { name: `Heal: ${NAME}` })).toBeNull();
  });

  it('leaves the choice of another block of the same feature alone', async () => {
    await open(sheetOf([pool(2), { ...gift({ ...heal, to: 'one', feet: 30 }, {}), effects: [{ name: NAME, source: { kind: 'feature', name: NAME }, modifiers: [{ ...heal, to: 'one', feet: 30 }, { kind: 'allyActs', does: ['attack'], feet: 60 }] }] }]));
    await press('Ask ally');
    const other = useTargets.getState().choice;
    await press('Heal');
    expect(screen.getByRole('combobox', { name: 'Points' })).toBeEnabled();
    await userEvent.click(within(screen.getByRole('group', { name: `Heal: ${NAME}` })).getByRole('button', { name: 'Cancel' }));
    expect(useTargets.getState().choice).toBe(other);
  });

  it('lets the DM go on without the points, a player not', async () => {
    const broke = sheetOf([pool(5), gift(heal, {})]);
    await openSpent(broke);
    expect(button('Heal')).toBeDisabled();
    expect(line(/Needs 1 point of Test Pool, 0 left\./)).toBeInTheDocument();
    cleanup();
    table.role = 'GM';
    await open(broke);
    expect(button('Heal')).toBeEnabled();
  });

  it('keeps its button off for the DM too where its own uses are gone, which the server refuses', async () => {
    table.role = 'GM';
    await openSpent(sheetOf([pool(2), gift(heal, { uses: { max: 1, used: 1, recharge: 'long' } })]));
    expect(button('Heal')).toBeDisabled();
    expect(line(/Needs 1 use, 0 left\./)).toBeInTheDocument();
    // What it took of the pool is given back all the same.
    await press(`More for ${NAME}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Give back 1 point' }));
    expect(featurePools.shift).toHaveBeenCalledWith(0, 'Test Pool', 1);
  });
});

describe('the one button of an opened row', () => {
  const sign = gift({ kind: 'allyActs', does: ['attack'], feet: 60 });

  it('stands at the row\'s end closed and open; of several each has its place under the row', async () => {
    await open(sheetOf([sign]));
    expect(button('Ask ally').closest('.row-trail')).not.toBeNull();
    cleanup();
    await open(sheetOf([{ ...sign, effects: [{ name: NAME, source: { kind: 'feature', name: NAME }, modifiers: [{ kind: 'allyActs', does: ['attack'], feet: 60 }, { kind: 'showsDefenses', feet: 30 }] }] }]));
    expect(button('Ask ally').closest('.row-trail')).toBeNull();
    expect(button('Inspect')).toBeInTheDocument();
  });

  describe('beside another control of the row', () => {
    const ahead = { kind: 'rollAhead', count: 2, sides: 6, does: 'add', on: ['check'] };
    const source = { kind: 'feature', name: NAME };
    const state = (word?: string, more: object = {}) => ({ name: word ? `${NAME} (${word})` : NAME, source, modifiers: [], state: { key: `gift-${word ?? 'on'}`, duration: { rounds: 10 }, ...(word && { group: 'gift' }), ...more } });
    const mixed = (states: object[], entry: object = { uses: { max: 3, used: 1, recharge: 'long' } }, block: object = ahead) => sheetOf([{ name: NAME, effects: [{ name: NAME, source, modifiers: [block] }, ...states], ...entry }]);
    const openRow = () => press(new RegExp(`^${NAME}`));

    it('stands in the opened row where a state has the row\'s end, or a die to give', async () => {
      show(mixed([state()]));
      await openRow();
      expect(button(`Use ${NAME}`).closest('.row-trail')).not.toBeNull();
      expect(button('Roll').closest('.row-trail')).toBeNull();
      await press('Roll');
      expect(sent()).toEqual([{ do: 'rollAhead' }]);
      cleanup();
      const give = { campaignId: 'k1', selfId: 'c1', send: vi.fn() };
      render(<QueryClientProvider client={new QueryClient()}><Sheet character={character(mixed([], { uses: { max: 3, used: 1, recharge: 'long' }, grant: { die: 6 } }), { campaignId: 'k1' })} onRoll={vi.fn()} onSetFeatureUses={vi.fn()} live={{ slotsOnCast: 'auto', featurePools: { ...featurePools, give } } as never} /></QueryClientProvider>);
      await openRow();
      expect(button(`Give ${NAME}`).closest('.row-trail')).not.toBeNull();
      expect(button('Roll').closest('.row-trail')).toBeNull();
    });

    it('stands under three states to choose from, which stay usable where the block is not', async () => {
      const three = [state('Cup'), state('Bow'), state('Star')];
      await open(mixed(three));
      for (const word of ['Cup', 'Bow', 'Star']) expect(button(`Use ${NAME} (${word})`)).toBeEnabled();
      expect(button('Roll')).toBeEnabled();
      cleanup();
      const shaped = { kind: 'chosenCost', slot: true, inForm: true, most: 9, does: { heal: { count: 1, sides: 8 } }, each: { dice: 1 } };
      show(mixed(three, {}, shaped));
      expect(button(CLOSED)).toBeEnabled();
      await press(CLOSED);
      expect(button(`Use ${NAME} (Cup)`)).toBeEnabled();
      expect(button('Heal')).toBeDisabled();
    });
  });

  it('opens its row with a double click and spends nothing', async () => {
    show(sheetOf([gift({ kind: 'rollAhead', count: 2, sides: 6, does: 'add', on: ['check'] })]));
    fireEvent.click(button(CLOSED), { detail: 1 });
    fireEvent.click(button('Roll'), { detail: 2 });
    expect(socket.useFeature).not.toHaveBeenCalled();
    fireEvent.click(button('Roll'), { detail: 1 });
    expect(sent()).toEqual([{ do: 'rollAhead' }]);
  });

  it('has the mark of a bonus action on its ring, closed and open', async () => {
    const row = () => screen.getByText(NAME, { selector: '.row-title, .row-title *' }).closest<HTMLElement>('[data-row-item]')!;
    show(sheetOf([gift({ kind: 'allyActs', does: ['attack'], feet: 60, action: 'bonus' })]));
    expect(within(row()).getByRole('img', { name: 'Bonus action' })).toBeInTheDocument();
    await press(CLOSED);
    expect(within(row()).getByRole('img', { name: 'Bonus action' })).toBeInTheDocument();
    cleanup();
    show(sheetOf([sign]));
    expect(within(row()).queryByRole('img', { name: 'Bonus action' })).toBeNull();
  });

  it.each(['block', 'state'])('takes the question of another feature\'s %s from the map as it opens its row', async (kind) => {
    const taken = vi.fn();
    show(sheetOf([sign]));
    act(() => { useTargets.setState({ choice: { mapId: 'm1', source: { key: `${kind}:1:other`, name: 'Other', sheet: 'c1' }, need: { kind: 'one' }, send: taken } } as never); });
    await press(CLOSED);
    expect(useTargets.getState().choice).toBeNull();
  });

  it('takes the place of the "Use" that opened it, and the focus', async () => {
    await open(sheetOf([sign]));
    expect(screen.queryByRole('button', { name: `Use ${NAME}` })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Use one' })).toBeNull();
    expect(button('Ask ally')).toHaveFocus();
  });

  it('has the correction of its counter by hand behind the "..."', async () => {
    const set = vi.fn();
    render(<QueryClientProvider client={new QueryClient()}><Sheet character={character(sheetOf([sign]), { campaignId: 'k1' })} onRoll={vi.fn()} onSetFeatureUses={set} live={{ slotsOnCast: 'auto', featurePools } as never} /></QueryClientProvider>);
    await press(CLOSED);
    await press(`More for ${NAME}`);
    await userEvent.click(screen.getByRole('button', { name: 'Give one back' }));
    await press(`More for ${NAME}`);
    await userEvent.click(screen.getByRole('button', { name: 'Use one' }));
    expect(set.mock.calls.map(([, , used]) => used)).toEqual([0, 2]);
    expect(socket.useFeature).not.toHaveBeenCalled();
  });
});

describe('a command, a place and a study', () => {
  it('commands the ally chosen on the map, and the bar says the refusal', async () => {
    await open(sheetOf([gift({ kind: 'allyActs', does: ['attack'], feet: 60, action: 'bonus' })]));
    expect(line('Costs 1 use and a bonus action. An ally may attack at once.')).toBeInTheDocument();
    await press('Ask ally');
    socket.useFeature.mockResolvedValueOnce({ ok: false, error: 'That creature cannot react' });
    expect(await onMap('o')).toEqual({ ok: false, error: 'That creature cannot react.' });
    socket.useFeature.mockResolvedValueOnce({ ok: true, asked: true });
    await onMap('o');
    expect(sent()).toEqual([{ do: 'order', target: { tokenId: 'o' } }, { do: 'order', target: { tokenId: 'o' } }]);
    expect(toast()).toEqual([`Ogre's player is asked. To take it back, use the menu beside the button.`]);
  });

  it('asks for the creature at its place where the map is not open, and takes the one selected', async () => {
    table.map = null;
    await open(sheetOf([gift({ kind: 'allyActs', does: ['attack'], feet: 60 })]));
    await press('Ask ally');
    expect(screen.getByRole('alert')).toHaveTextContent('Select the creature on the map first.');
    act(() => useGameStore.setState({ selectedTokenId: 'o' }));
    await press('Ask ally');
    expect(sent()).toEqual([{ do: 'order', target: { tokenId: 'o' } }]);
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('places its area in the middle of the square chosen, as its preview stood, or where it was placed freely', async () => {
    await open(sheetOf([gift({ kind: 'placesArea', feet: 10, range: 60, lasts: { rounds: 10 }, grants: { resist: ['fire'] } })]));
    await press('Place');
    const { choice } = useTargets.getState();
    expect(choice).toMatchObject({ need: { kind: 'area', area: { shape: 'sphere', sizeFt: 10 } }, reachFt: { near: 60 } });
    await act(async () => { await choice!.send([], { anchorX: 120, anchorY: 80, exact: false } as never); });
    await act(async () => { await choice!.send([], { anchorX: 120, anchorY: 80, exact: true } as never); });
    expect(sent().map(({ at }) => at)).toEqual([{ x: 125, y: 75 }, { x: 120, y: 80 }]);
    expect(sent()[0]).toMatchObject({ do: 'place', mapId: 'm1' });
  });

  it('asks who throws real dice for its temporary hit points first, and sends them with the point', async () => {
    const placed = gift({ kind: 'placesArea', feet: 30, range: 60, lasts: { rounds: 10 }, tempHp: { count: 2, sides: 6 }, grants: { saveAdvantage: 'all' } });
    const choose = () => act(async () => { await useTargets.getState().choice!.send([], { anchorX: 120, anchorY: 80, exact: true } as never); });
    await open(sheetOf([placed]));
    await press('Place');
    await choose();
    expect(sent()).toEqual([{ do: 'place', mapId: 'm1', at: { x: 120, y: 80 } }]);
    cleanup();
    table.automation = { dice: 'table' };
    await open(sheetOf([placed]));
    await press('Place');
    expect(useTargets.getState().choice).toBeNull();
    const field = screen.getByRole('textbox', { name: 'Total of 2d6' });
    await userEvent.type(field, '13');
    expect(button('Choose the point')).toBeDisabled();
    await userEvent.clear(field);
    await userEvent.type(field, '9');
    await press('Choose the point');
    await choose();
    expect(sent()[1]).toEqual({ do: 'place', mapId: 'm1', at: { x: 120, y: 80 }, typed: { total: 9 } });
    expect(screen.queryByRole('group', { name: `Place: ${NAME}` })).toBeNull();
  });

  it('shows what the studied creature is, by the name the viewer is sent', async () => {
    socket.useFeature.mockResolvedValue({ ok: true, shown: { immunities: ['poison'], resistances: [], vulnerabilities: ['cold, fire'], conditions: ['charmed'] } });
    await open(sheetOf([gift({ kind: 'showsDefenses', feet: 30 })]));
    await press('Inspect');
    await onMap('o');
    const list = document.querySelector('[data-fact-list][aria-label="What Ogre is"]')!;
    expect([...list.querySelectorAll('[data-fact]')].map((f) => f.textContent)).toEqual(['StudiedOOgre', expect.stringMatching(/^Immune.*Poison/), 'ResistantNothing', expect.stringMatching(/^Vulnerable.*Cold, .*Fire/), 'ConditionsImmune to Charmed']);
  });
});

describe('an item made', () => {
  const makes = { kind: 'makesItem', item: { name: 'Test Charm', quantity: 2 }, atMost: 2 };

  it('makes it with one press, and a double press once', async () => {
    let answer: (a: object) => void = () => {};
    socket.useFeature.mockReturnValue(new Promise((done) => { answer = done; }));
    await open(sheetOf([gift(makes)]));
    fireEvent.click(button('Make'));
    fireEvent.click(button('Make'));
    expect(sent()).toEqual([{ do: 'make' }]);
    await act(async () => answer({ ok: true, warning: 'The oldest is gone' }));
    expect(toast()).toEqual([`Test Charm is in the inventory. To take it back, use the menu beside the button.`, 'The oldest is gone.']);
  });

  it('offers nothing to take back where the DM went on with too little left', async () => {
    table.role = 'GM';
    socket.useFeature.mockResolvedValue({ ok: true, warning: 'Test Pool has too little left: nothing was spent' });
    await open(sheetOf([gift({ ...makes, cost: { from: 'Test Pool', amount: 2 } }, {}), pool(4)]));
    await press('Make');
    expect(toast()).toEqual(['Test Charm is in the inventory.', 'Test Pool has too little left: nothing was spent.']);
  });

  it('sends the same id again where no answer came, and a new one after the answer', async () => {
    socket.useFeature.mockResolvedValueOnce({ ok: false, error: 'No answer from the server', local: true }).mockResolvedValueOnce({ ok: true, repeated: true });
    await open(sheetOf([gift(makes)]));
    await press('Make');
    expect(await screen.findByRole('alert')).toHaveTextContent('No answer from the server.');
    await press('Make');
    await waitFor(() => expect(toast()).toEqual(['Your earlier use counted.']));
    await press('Make');
    const ids = socket.useFeature.mock.calls.map(([d]) => d.requestId);
    expect([ids[0] === ids[1], ids[1] === ids[2]]).toEqual([true, false]);
  });
});

describe('dice rolled ahead', () => {
  const ahead = { kind: 'rollAhead', count: 2, sides: 6, does: 'add', on: ['check'] };
  const held = { aheadDice: [{ id: 'a', sides: 6, value: 4, feature: NAME }, { id: 'b', sides: 6, value: 2, feature: NAME }] };

  it('rolls them, or takes what each real die showed', async () => {
    let windows = 0;
    socket.useFeature.mockImplementationOnce(async () => { await Promise.resolve(); windows = useTableCards.getState().ownRolls; return { ok: true }; });
    await open(sheetOf([gift(ahead)]));
    await press('Roll');
    expect(sent()).toEqual([{ do: 'rollAhead' }]);
    // The row shows them, so no window for a secret roll opens over it.
    expect([windows, useTableCards.getState().ownRolls]).toEqual([1, 0]);
    cleanup();
    table.automation = { dice: 'table' };
    await open(sheetOf([gift(ahead)]));
    await press('Roll');
    await userEvent.type(screen.getByRole('textbox', { name: 'Die 1' }), '7');
    await userEvent.type(screen.getByRole('textbox', { name: 'Die 2' }), '3');
    expect(button('Roll')).toBeDisabled();
    await userEvent.clear(screen.getByRole('textbox', { name: 'Die 1' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Die 1' }), '5{Enter}');
    expect(sent()[1]).toEqual({ do: 'rollAhead', typed: [5, 3] });
  });

  it("gives one to a roll by hand, by its id", async () => {
    await open(sheetOf([gift(ahead)], held));
    expect(line(/The 2 dice left are replaced\./)).toBeInTheDocument();
    await press('Rolled ahead 2');
    await press("Use the 2 on a roll");
    expect(sent()).toEqual([{ do: 'spendAhead', die: 'b' }]);
    await waitFor(() => expect(toast()).toEqual(['The 2 is used.']));
    expect(screen.queryByRole('button', { name: /^Enter/ })).toBeNull();
  });

  it('offers them in the roll menu of the rolls they are for, and sends the id', () => {
    const data = sheetOf([gift(ahead)], held) as never;
    const rows = dieRows(data, 'check', '1d20+3').filter((r) => r.use.type === 'ahead');
    expect(rows.map((r) => r.label)).toEqual(['Add 4', 'Add 2']);
    expect(rows.map((r) => r.rolled)).toEqual([{ sides: 6, value: 4, group: NAME }, { sides: 6, value: 2, group: NAME }]);
    // Only the server can roll it: none without a table.
    expect(dieRows(data, 'check', '1d20+3', false).filter((r) => r.use.type === 'ahead')).toEqual([]);
    expect(dieRows(data, 'attack', '1d20+3').filter((r) => r.use.type === 'ahead')).toEqual([]);
    expect(tableDieRoll('c1', rows[0].use, '1d20+3', 'Athletics Check')).toEqual({ expression: '1d20+3', purpose: 'Athletics Check', kind: 'check', ahead: { characterId: 'c1', id: 'a' } });
    const given = sheetOf([gift({ ...ahead, does: 'replace', sides: 20, on: undefined })], { aheadDice: [{ id: 'd', sides: 20, value: 17, feature: NAME }] }) as never;
    expect(dieRows(given, 'save', '1d20+3').filter((r) => r.use.type === 'ahead').map((r) => r.label)).toEqual(['Use 17 as the d20']);
    expect(dieRows(given, 'save', '2d20kh1+3').filter((r) => r.use.type === 'ahead')).toEqual([]);
  });
});
