// Added for Mistwarden on 2026-12-25.
/** What features do at the table from the new sheet: healing, turning, Action Surge, Hide, the bonus actions, the rage line, the notes and "Update features". */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { turnSheetKey } from '@/hooks/useSheetOf';
import { PLACE_TELEPORT_EVENT } from '@/utils/spells';
import { settle } from '@/components/character-sheets/fifth-edition/components/justShown';
import { useGameStore } from '@/stores/gameStore';
import type { TurnEconomy } from '@/types/economy';
import { useHidden } from '../tab-sheet/hiding';
import Sheet from '../Sheet';
import type { SheetProps } from '../types';
import { aldric, character } from './fixtures';

const table = vi.hoisted(() => ({ on: true, role: 'PLAYER', automation: {} as object, map: { id: 'm1' } as object | null }));
const socket = vi.hoisted(() => ({
  rollDice: vi.fn(), healByFeature: vi.fn(), chanceByFeature: vi.fn(), turnUndead: vi.fn(), takeStandardAction: vi.fn(), rollStealth: vi.fn(), clearStealth: vi.fn(),
  setEconomy: vi.fn(), isConnected: () => true, on: vi.fn(), off: vi.fn(), emitEffectEnd: vi.fn(), emitEffectApply: vi.fn(),
}));
vi.mock('@/contexts/WebSocketContext', async (real) => ({ ...(await real<object>()), useOptionalWebSocket: () => (table.on ? { socket } : null) }));
vi.mock('@/contexts/CampaignContext', async (real) => ({ ...(await real<object>()), useOptionalCampaign: () => (table.on ? { campaign: { id: 'k1', automation: table.automation }, userRole: table.role, viewedMap: table.map } : null) }));
const showToast = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/ToastContext', async (real) => ({ ...(await real<object>()), useToast: () => ({ showToast }) }));
const api = vi.hoisted(() => ({ syncFeatures: vi.fn(), getCampaignCharacters: vi.fn(), getCharacter: vi.fn(), updateCharacter: vi.fn() }));
vi.mock('@/services/api', async (real) => ({ ...(await real<object>()), default: api, api }));
vi.mock('@/hooks/useCharacterChoices', () => ({ useCharacterChoices: () => undefined }));
vi.mock('@/hooks/useFeatureMappings', async (real) => ({ ...(await real<object>()), useFeatureOriginsQuery: () => ({ data: {} }) }));

const uses = (max: number, used = 0) => ({ uses: { max, used, recharge: 'short' } });
const pool = (max: number, used = 0) => ({ pool: { max, used, recharge: 'long' } });
const of = (name: string, level: number, features: object[], more: object = {}) => ({ ...aldric, class: name, level, classes: [{ name, level }], spellcasting: undefined, concentration: null, featuresAndTraits: features, ...more });
const paladin = of('Paladin', 5, [{ name: 'Lay on Hands', ...pool(25, 5) }]);
const monk = of('Monk', 7, [{ name: 'Ki', ...pool(7) }, { name: 'Slow Fall' }, { name: 'Stillness of Mind' }]);
const fighter = of('Fighter', 5, [{ name: 'Action Surge', ...uses(1) }, { name: 'Second Wind', ...uses(1) }]);
const cleric = (more: object[] = [{ name: 'Turn Undead' }], subclass = 'Life Domain') => of('Cleric', 6, [{ name: 'Channel Divinity', ...uses(2) }, ...more], { classes: [{ name: 'Cleric', level: 6, subclass }] });

const setUses = vi.fn();
const changed = vi.fn();
const show = (data: object, over: Partial<SheetProps> = {}) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(turnSheetKey('c1'), data);
  return render(
    <QueryClientProvider client={client}>
      <Sheet character={character(data, { campaignId: table.on ? 'k1' : null })} onRoll={vi.fn()} onSetFeatureUses={setUses} onChoicesChanged={changed} live={{ slotsOnCast: 'auto' } as never} {...over} />
    </QueryClientProvider>,
  );
};
const button = (name: string | RegExp) => screen.getByRole('button', { name });
/** The dialog takes the focus a frame after it opens; what is typed before that is lost. */
const dialogReady = () => waitFor(() => expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement));
const openWindow = async (name: string) => {
  await userEvent.click(button(name));
  await dialogReady();
};
const noButton = (name: string | RegExp) => expect(screen.queryByRole('button', { name })).toBeNull();
const onMap = (...more: object[]) => useGameStore.setState({ tokens: Object.fromEntries([{ id: 't', name: 'Aldric', characterId: 'c1', layer: 'token', conditions: [] }, ...more].map((t) => [(t as { id: string }).id, t])) } as never);
const fight = (economy: Partial<TurnEconomy> = {}) => useGameStore.setState({ combat: { active: true, round: 1, currentTokenId: 't', combatants: [{ tokenId: 't', mapId: 'm1', name: 'Aldric', imageUrl: '', initiative: 12, hp: null, type: 'player', disposition: null, characterId: 'c1', economy: { action: false, bonus: false, reaction: false, movementFt: 0, budgetFt: 30, ...economy } }] } } as never);

beforeEach(() => {
  settle.ms = 0;
  Object.assign(table, { on: true, role: 'PLAYER', automation: {}, map: { id: 'm1' } });
  useGameStore.getState().clearGameState();
  useHidden.setState({}, true);
  for (const f of [setUses, changed, showToast, ...Object.values(api)]) f.mockReset();
  socket.healByFeature.mockReset().mockResolvedValue({ ok: true, total: 5, healed: [] });
  socket.turnUndead.mockReset().mockResolvedValue({ ok: true });
  socket.takeStandardAction.mockReset().mockResolvedValue({ ok: true, spent: true, economy: { action: true, bonus: false, reaction: false, movementFt: 0 } });
  socket.rollStealth.mockReset().mockResolvedValue({ ok: true, tokenId: 't', total: 17, rollId: 'r' });
  socket.clearStealth.mockReset().mockResolvedValue({ ok: true });
  api.getCampaignCharacters.mockResolvedValue({ roster: [{ role: 'PLAYER', characters: [{ id: 'maren', name: 'Maren', gameSystem: 'FIFTH_EDITION' }] }] });
  onMap();
});
afterEach(cleanup);

describe('healing by a feature', () => {
  it('Lay on Hands asks whom and how much, and leaves the pool to the server', async () => {
    show(paladin);
    await openWindow('Use Lay on Hands');
    const dialog = within(screen.getByRole('dialog', { name: 'Lay on Hands' }));
    expect(dialog.getByRole('button', { name: 'Heal' })).toBeDisabled();
    await userEvent.click(await dialog.findByRole('combobox', { name: 'Target' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Maren' }));
    await waitFor(() => expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true));
    await userEvent.type(dialog.getByRole('textbox', { name: 'Points' }), '21');
    expect(dialog.getByRole('alert')).toHaveTextContent('Only 20 left.');
    await userEvent.clear(dialog.getByRole('textbox', { name: 'Points' }));
    await userEvent.type(dialog.getByRole('textbox', { name: 'Points' }), '7');
    await userEvent.click(dialog.getByRole('switch', { name: 'End a disease or poison' }));
    expect(dialog.getByText('12 of 20 points')).toBeTruthy();
    await userEvent.click(dialog.getByRole('button', { name: 'Heal' }));
    expect(socket.healByFeature).toHaveBeenCalledWith({ requestId: expect.any(String), characterId: 'c1', featureIndex: 0, featureName: 'Lay on Hands', targets: [{ characterId: 'maren', points: 7, cures: 1 }] });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(setUses).not.toHaveBeenCalled();
  });

  it('Lay on Hands without a pool says why Use is off', () => {
    show(of('Paladin', 5, [{ name: 'Lay on Hands' }]));
    expect(button('Use Lay on Hands')).toBeDisabled();
    expect(screen.getByText('No points on the sheet')).toBeTruthy();
    cleanup();
    show(paladin);
    expect(screen.queryByText('No points on the sheet')).toBeNull();
  });

  it('offers the creature selected on the map, under the name this viewer may read', async () => {
    onMap({ id: 'w', name: '', obscured: true, characterId: null, layer: 'token' });
    act(() => useGameStore.setState({ selectedTokenId: 'w' }));
    show(paladin);
    await openWindow('Use Lay on Hands');
    await userEvent.type(screen.getByRole('textbox', { name: 'Points' }), '5');
    expect(screen.getByRole('combobox', { name: 'Target' })).toHaveTextContent('Unknown creature');
    await userEvent.click(button('Heal'));
    expect(socket.healByFeature).toHaveBeenCalledWith(expect.objectContaining({ targets: [{ tokenId: 'w', points: 5 }] }));
  });

  it('shares Preserve Life out over several', async () => {
    show(cleric([{ name: 'Channel Divinity: Preserve Life' }]));
    await openWindow('Use Channel Divinity: Preserve Life');
    await userEvent.type(screen.getByRole('textbox', { name: 'Points for Aldric' }), '10');
    await userEvent.type(await screen.findByRole('textbox', { name: 'Points for Maren' }), '20');
    await userEvent.click(button('Heal'));
    expect(socket.healByFeature).toHaveBeenCalledWith(expect.objectContaining({ targets: [{ characterId: 'c1', points: 10 }, { characterId: 'maren', points: 20 }] }));
  });

  it('an amount for several creatures asks whom, up to its number; one that needs a healer\'s kit is off without', async () => {
    const own = (name: string, heal: object) => ({ name, effects: [{ name, source: { kind: 'feature', name }, modifiers: [{ kind: 'heal', action: 'action', ...heal }] }] });
    const rally = own('Test Rally', { amount: 8, temp: true, to: 'several', atMost: 2, feet: 30, oncePerTarget: 'short' });
    const mend = own('Test Mend', { amount: 4, kit: true, to: 'one', feet: 5, oncePerTarget: 'short' });
    onMap({ id: 'w', name: 'Wolf', characterId: null, layer: 'token' });
    act(() => useGameStore.setState({ selectedTokenId: 'w' }));
    show(of('Fighter', 5, [rally, mend], { inventory: [] }));
    expect(button('Use Test Mend')).toBeDisabled();
    expect(screen.getByText('No healer\'s kit')).toBeTruthy();
    await openWindow('Use Test Rally');
    const dialog = within(screen.getByRole('dialog', { name: 'Test Rally' }));
    expect(dialog.getByRole('button', { name: 'Use' })).toBeDisabled();
    await userEvent.click(await dialog.findByRole('switch', { name: 'Maren' }));
    const switches = dialog.getAllByRole('switch');
    expect(switches).toHaveLength(3);
    await userEvent.click(dialog.getByRole('switch', { name: 'Wolf' }));
    expect(dialog.getByText('2 of 2')).toBeTruthy();
    await userEvent.click(switches[0]);
    expect(dialog.getByRole('alert')).toHaveTextContent('Choose at most 2.');
    await userEvent.click(switches[0]);
    await userEvent.click(dialog.getByRole('button', { name: 'Use' }));
    expect(socket.healByFeature).toHaveBeenCalledWith(expect.objectContaining({ featureName: 'Test Rally', targets: [{ characterId: 'maren' }, { tokenId: 'w' }] }));
    cleanup();
    show(of('Fighter', 5, [mend], { inventory: [{ name: 'Healer\'s Kit', quantity: 1 }] }));
    expect(button('Use Test Mend')).toBeEnabled();
  });

  it('Second Wind and Stillness of Mind ask for no target; a question is answered with Use anyway, under a new id', async () => {
    show(fighter);
    await userEvent.click(button('Use Second Wind'));
    expect(socket.healByFeature.mock.lastCall![0]).not.toHaveProperty('targets');
    expect(setUses).not.toHaveBeenCalled();
    cleanup();
    socket.healByFeature.mockResolvedValueOnce({ ok: false, ask: 'cures', error: 'Nothing to be seen makes the character charmed or frightened' });
    show(monk);
    await userEvent.click(button('Use Stillness of Mind'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Nothing to be seen makes the character charmed or frightened.');
    const [first] = socket.healByFeature.mock.lastCall!;
    await userEvent.click(button('Use anyway'));
    expect(socket.healByFeature).toHaveBeenLastCalledWith({ ...first, anyway: true, requestId: expect.any(String) });
    expect(socket.healByFeature.mock.lastCall![0].requestId).not.toBe(first.requestId);
  });

  it('Cleansing Touch asks whom and no points; none left, no Use', async () => {
    show(of('Paladin', 14, [{ name: 'Cleansing Touch', ...uses(4, 1) }]));
    await openWindow('Use Cleansing Touch');
    const dialog = within(screen.getByRole('dialog', { name: 'Cleansing Touch' }));
    expect(dialog.queryByRole('textbox')).toBeNull();
    await userEvent.click(dialog.getByRole('button', { name: 'Use' }));
    expect(socket.healByFeature).toHaveBeenCalledWith({ requestId: expect.any(String), characterId: 'c1', featureIndex: 0, featureName: 'Cleansing Touch', targets: [{ characterId: 'c1' }] });
    expect(setUses).not.toHaveBeenCalled();
    cleanup();
    show(of('Paladin', 14, [{ name: 'Cleansing Touch', ...uses(4, 4) }]));
    expect(button('Use Cleansing Touch')).toBeDisabled();
  });

  it('Cleansing Touch: which spell ends is picked by name where the server asks, with the answer given before it', async () => {
    const spells = [{ id: 'e1', name: 'Bless' }, { id: 'e2', name: 'Longstrider' }];
    show(of('Paladin', 14, [{ name: 'Cleansing Touch', ...uses(4, 1) }]));
    await openWindow('Use Cleansing Touch');
    socket.healByFeature.mockResolvedValueOnce({ ok: false, ask: 'range', error: 'It may be out of reach' })
      .mockResolvedValueOnce({ ok: false, ask: 'spell', error: 'No spell to be seen harms the target: choose the one to end', spells });
    await userEvent.click(button('Use'));
    await userEvent.click(await screen.findByRole('button', { name: 'Use anyway' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('choose the one to end.');
    expect(screen.queryByRole('button', { name: 'Use anyway' })).toBeNull();
    const [asked] = socket.healByFeature.mock.lastCall!;
    await userEvent.click(screen.getByRole('combobox', { name: 'Spell' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Longstrider' }));
    await userEvent.click(button('End spell'));
    expect(socket.healByFeature).toHaveBeenLastCalledWith({ ...asked, anyway: true, spell: 'e2', requestId: expect.any(String) });
    expect(socket.healByFeature.mock.lastCall![0].requestId).not.toBe(asked.requestId);
  });

  it('Draconic Presence has a button for awe and one for fear, off with too few points; its cost is the server\'s to take', async () => {
    const sorcerer = (used: number) => of('Sorcerer', 18, [{ name: 'Draconic Presence' }, { name: 'Sorcery Points', ...pool(18, used) }], { classes: [{ name: 'Sorcerer', level: 18, subclass: 'Draconic Bloodline' }] });
    socket.emitEffectApply.mockResolvedValue({ ok: true });
    show(sorcerer(0));
    expect(button('Use Draconic Presence (Awe)')).toHaveTextContent('Awe');
    await userEvent.click(button('Use Draconic Presence (Fear)'));
    expect(socket.emitEffectApply).toHaveBeenCalledWith({ targets: [{ characterId: 'c1' }], sourceCharacterId: 'c1', dice: 'screen', effect: expect.objectContaining({ name: 'Draconic Presence (Fear)', concentration: true }) });
    expect(setUses).not.toHaveBeenCalled();
    cleanup();
    show(sorcerer(14));
    expect(button('Use Draconic Presence (Awe)')).toBeDisabled();
  });

  // The server's answer to a use that failed after it was written (backend services/answeredOnce.ts COUNTED_ALL_THE_SAME).
  it('takes a use that counted and failed after it as done: says so, and the next press is a use of its own', async () => {
    const warning = 'It counted, but something after it failed. Look at the sheet and the map before you do it again';
    socket.healByFeature.mockResolvedValue({ ok: false, error: 'No answer from the server.', local: true });
    show(fighter);
    await userEvent.click(button('Use Second Wind'));
    socket.healByFeature.mockResolvedValue({ ok: true, total: 7, healed: [], warning });
    await userEvent.click(button('Use Second Wind'));
    expect(showToast.mock.calls.slice(1)).toEqual([[`${warning}.`, expect.not.stringMatching(/^error$/)]]);
    await userEvent.click(button('Use Second Wind'));
    const ids = socket.healByFeature.mock.calls.map(([r]) => r.requestId);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
  });

  it('says a refusal, and sends the same id again where no answer came', async () => {
    socket.healByFeature.mockResolvedValue({ ok: false, error: 'No answer from the server.', local: true });
    show(fighter);
    await userEvent.click(button('Use Second Wind'));
    expect(showToast).toHaveBeenCalledWith('No answer from the server.', 'error');
    await userEvent.click(button('Use Second Wind'));
    const [[a], [b]] = socket.healByFeature.mock.calls;
    expect(b.requestId).toBe(a.requestId);
    socket.healByFeature.mockResolvedValue({ ok: true, total: 7, points: { spent: 1, left: 9 }, healed: [], repeated: true });
    await userEvent.click(button('Use Second Wind'));
    expect(showToast).toHaveBeenLastCalledWith('Your earlier use counted: 9 left.', 'info');
    await userEvent.click(button('Use Second Wind'));
    const ids = socket.healByFeature.mock.calls.map(([r]) => r.requestId);
    expect(ids[2]).toBe(a.requestId);
    expect(ids[3]).not.toBe(a.requestId);
  });

  it('away from a table the use is spent by hand as before; at one it still can be, in the opened row', async () => {
    table.on = false;
    show(fighter);
    await userEvent.click(button('Use Second Wind'));
    expect(setUses).toHaveBeenCalledWith(1, 'Second Wind', 1);
    expect(socket.healByFeature).not.toHaveBeenCalled();
    cleanup();
    table.on = true;
    show(fighter);
    await userEvent.click(button(/^Second Wind/));
    await userEvent.click(button('Use one'));
    expect(setUses).toHaveBeenCalledTimes(2);
  });

  it('is absent for who only reads the sheet', () => {
    show(monk, { onSetFeatureUses: undefined, onChoicesChanged: undefined, onRoll: undefined, live: undefined });
    noButton(/^Use (?!an Object)/);
  });
});

describe('Channel Divinity', () => {
  it('Turn Undead: the server does not take the use, so the sheet spends it once it is answered', async () => {
    show(cleric());
    await userEvent.click(button('Use Turn Undead'));
    expect(socket.turnUndead).toHaveBeenCalledWith({ tokenId: 't', mapId: 'm1' });
    expect(setUses.mock.calls).toEqual([[0, 'Channel Divinity', 1]]);
  });

  it('spends nothing on a refusal or a repeated press', async () => {
    show(cleric());
    socket.turnUndead.mockResolvedValueOnce({ ok: false, error: 'The cleric cannot act now' }).mockResolvedValueOnce({ ok: true, repeated: true });
    await userEvent.click(button('Use Turn Undead'));
    expect(showToast).toHaveBeenCalledWith('The cleric cannot act now', 'error');
    await userEvent.click(button('Use Turn Undead'));
    expect(setUses).not.toHaveBeenCalled();
  });

  it('Turn the Unholy: the server takes the use, the sheet spends none', async () => {
    show(of('Paladin', 5, [{ name: 'Channel Divinity', ...uses(1) }, { name: 'Channel Divinity: Turn the Unholy' }], { classes: [{ name: 'Paladin', level: 5, subclass: 'Oath of Devotion' }] }));
    await userEvent.click(button('Use Turn the Unholy'));
    expect(socket.turnUndead).toHaveBeenCalledWith({ tokenId: 't', mapId: 'm1', feature: 'Turn the Unholy' });
    expect(setUses).not.toHaveBeenCalled();
  });

  it('stands in Channel Divinity\'s opened row where the sheet lists it nowhere else, whose own Use stays', async () => {
    show(cleric([]));
    await userEvent.click(button(/^Channel Divinity/));
    await userEvent.click(button('Turn Undead'));
    expect(socket.turnUndead).toHaveBeenCalledTimes(1);
    await userEvent.click(button('Use Channel Divinity'));
    expect(setUses).toHaveBeenLastCalledWith(0, 'Channel Divinity', 1);
  });

  it('stands there for a cleric as the builder writes it, under the name of the class table', async () => {
    show(of('Cleric', 2, [{ name: 'Channel Divinity (1/rest)', ...uses(1), origin: { kind: 'class', owner: 'Cleric', level: 2 } }, { name: 'Channel Divinity: Preserve Life', cost: { from: 'Channel Divinity' }, origin: { kind: 'subclass', owner: 'Life Domain', level: 2 } }]));
    await userEvent.click(button(/^Channel Divinity \(1\/rest\)/));
    await userEvent.click(button('Turn Undead'));
    expect(socket.turnUndead).toHaveBeenCalledTimes(1);
  });

  it('is off without a use left for a player, not for the DM, and absent without a token', () => {
    const spent = of('Cleric', 6, [{ name: 'Channel Divinity', ...uses(2, 2) }, { name: 'Turn Undead' }]);
    show(spent);
    expect(button('Use Turn Undead')).toBeDisabled();
    cleanup();
    table.role = 'GM';
    show(spent);
    expect(button('Use Turn Undead')).toBeEnabled();
    cleanup();
    act(() => useGameStore.setState({ tokens: {} }));
    show(spent);
    noButton('Use Turn Undead');
  });
});

describe('Action Surge', () => {
  it('frees the action in a fight and spends the use only where the server did', async () => {
    fight({ action: true });
    show(fighter);
    socket.takeStandardAction.mockResolvedValueOnce({ ok: true, spent: false, warning: 'The action is not used yet: nothing was spent' });
    await userEvent.click(button('Use Action Surge'));
    expect(socket.takeStandardAction).toHaveBeenCalledWith({ tokenId: 't', action: 'actionSurge' });
    expect(setUses).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith('The action is not used yet: nothing was spent.', 'info');
    await userEvent.click(button('Use Action Surge'));
    expect(setUses.mock.calls).toEqual([[0, 'Action Surge', 1]]);
  });

  it.each([['out of a fight', false, {}], ['where the campaign counts no actions', true, { standardActions: 'manual' }]])('%s it is spent by hand as before', async (_when, inFight, automation) => {
    table.automation = automation;
    if (inFight) fight();
    show(fighter);
    await userEvent.click(button('Use Action Surge'));
    expect(socket.takeStandardAction).not.toHaveBeenCalled();
    expect(setUses).toHaveBeenCalledWith(0, 'Action Surge', 1);
  });
});

describe('Divine Intervention', () => {
  const priest = (used = 0) => of('Cleric', 10, [{ name: 'Divine Intervention', uses: { max: 1, used, recharge: 'long' } }]);
  beforeEach(() => { socket.chanceByFeature.mockReset(); });

  it('asks the server for the roll, says what came of it, and leaves the use to the server', async () => {
    socket.chanceByFeature.mockResolvedValueOnce({ ok: true, success: false, rolled: 63, atMost: 10 }).mockResolvedValueOnce({ ok: true, success: true, rolled: 4, atMost: 10 });
    show(priest());
    await userEvent.click(button('Use Divine Intervention'));
    expect(socket.chanceByFeature).toHaveBeenCalledWith({ requestId: expect.any(String), characterId: 'c1', featureIndex: 0, featureName: 'Divine Intervention' });
    expect(showToast).toHaveBeenLastCalledWith('Divine Intervention: no success, 63 on 10 or lower.', 'info');
    await userEvent.click(button('Use Divine Intervention'));
    expect(showToast).toHaveBeenLastCalledWith('Divine Intervention: success, 4 on 10 or lower.', 'info');
    socket.chanceByFeature.mockResolvedValueOnce({ ok: true, success: true, rolled: 4, atMost: 10, repeated: true });
    await userEvent.click(button('Use Divine Intervention'));
    expect(showToast).toHaveBeenLastCalledWith('Your earlier use counted. Divine Intervention: success, 4 on 10 or lower.', 'info');
    expect(setUses).not.toHaveBeenCalled();
  });

  it('is off once used, and a refusal is said', async () => {
    show(priest(1));
    expect(button('Use Divine Intervention')).toBeDisabled();
    cleanup();
    socket.chanceByFeature.mockResolvedValueOnce({ ok: false, error: 'Divine Intervention helped already: 6 days until it can be used again' });
    show(priest());
    await userEvent.click(button('Use Divine Intervention'));
    expect(showToast).toHaveBeenLastCalledWith(expect.stringContaining('6 days'), 'error');
  });
});

describe('actions', () => {
  const pick = async (name: string, way: RegExp) => { await userEvent.click(screen.getByRole('combobox', { name: `Use ${name}` })); await userEvent.click(screen.getByRole('option', { name: way })); };

  it('Fast Hands uses an object, Patient Defense dodges as a bonus action, only for who has it', async () => {
    fight();
    show(of('Rogue', 3, [{ name: 'Fast Hands' }]));
    await userEvent.click(button('More'));
    await pick('Use an Object', /^Bonus action/);
    expect(socket.takeStandardAction).toHaveBeenLastCalledWith({ tokenId: 't', action: 'useObject', slot: 'bonus' });
    expect(screen.queryByRole('combobox', { name: 'Use Dodge' })).toBeNull();
    cleanup();
    api.getCharacter.mockResolvedValue({ character: { id: 'c1', data: monk, updatedAt: 'now' } });
    api.updateCharacter.mockImplementation(async (_id: string, body: { data: object }) => ({ character: { id: 'c1', data: body.data } }));
    show(monk);
    await userEvent.click(screen.getByRole('combobox', { name: 'Use Dodge' }));
    expect(screen.getByRole('option', { name: /^Bonus action/ })).toHaveTextContent('1 ki, 7 left');
    expect(screen.queryByText('Jump distance doubled')).toBeNull();
    await userEvent.click(screen.getByRole('option', { name: /^Bonus action/ }));
    await waitFor(() => expect(socket.takeStandardAction).toHaveBeenLastCalledWith({ tokenId: 't', action: 'dodge', slot: 'bonus', ki: true }));
    expect(api.updateCharacter).toHaveBeenCalledTimes(1);
  });

  it('Hide takes the action, then rolls; the total is the server\'s, and Stop hiding forgets it', async () => {
    fight();
    show(fighter, { rollMode: 'advantage' });
    await userEvent.click(button('More'));
    await userEvent.click(button('Use Hide'));
    expect(socket.takeStandardAction).toHaveBeenCalledWith({ tokenId: 't', action: 'hide' });
    expect(socket.rollStealth).toHaveBeenCalledWith({ tokenId: 't', mode: 'advantage' });
    expect(await screen.findByText('Stealth 17')).toBeTruthy();
    await userEvent.click(button('Stop hiding'));
    expect(socket.clearStealth).toHaveBeenCalledWith('t');
    expect(screen.queryByText('Stealth 17')).toBeNull();
  });

  it('rolls nothing where the action is refused, and forgets the total as the fight ends', async () => {
    fight();
    show(fighter);
    await userEvent.click(button('More'));
    socket.takeStandardAction.mockResolvedValueOnce({ ok: false, error: 'The action is used this turn.' });
    await userEvent.click(button('Use Hide'));
    expect(showToast).toHaveBeenCalledWith('The action is used this turn.', 'error');
    expect(socket.rollStealth).not.toHaveBeenCalled();
    act(() => useHidden.setState({ t: { mapId: 'm1', total: 12 } }));
    expect(screen.getByText('Stealth 12')).toBeTruthy();
    act(() => useGameStore.setState((s) => ({ combat: { ...s.combat, active: false } })));
    expect(useHidden.getState()).toEqual({});
  });

  it('forgets the total as the fight ends with the sheet closed, so the next fight offers Hide', async () => {
    fight();
    show(fighter);
    await userEvent.click(button('More'));
    await userEvent.click(button('Use Hide'));
    expect(await screen.findByText('Stealth 17')).toBeTruthy();
    cleanup();
    useGameStore.setState((s) => ({ combat: { ...s.combat, active: false } }));
    fight();
    show(fighter);
    await userEvent.click(button('More'));
    expect(button('Use Hide')).toBeTruthy();
    expect(screen.queryByText('Stealth 17')).toBeNull();
  });

  it('gives the action back where the roll is refused, only one this press marked, and not where no answer came', async () => {
    const marked = (action: boolean) => ({ ok: true, economy: { action, bonus: false, reaction: false, movementFt: 0 } });
    socket.setEconomy.mockReset().mockResolvedValue(marked(false));
    const hide = async (economy: Partial<TurnEconomy>, refusal: object) => {
      cleanup();
      fight(economy);
      socket.takeStandardAction.mockResolvedValueOnce(marked(true));
      socket.rollStealth.mockResolvedValueOnce({ ok: false, error: 'It cannot hide.', ...refusal });
      show(fighter);
      await userEvent.click(button('More'));
      await userEvent.click(button('Use Hide'));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith('It cannot hide.', 'error'));
      showToast.mockReset();
    };
    await hide({}, {});
    await waitFor(() => expect(socket.setEconomy.mock.calls).toEqual([[{ tokenId: 't', patch: { action: false } }]]));
    await hide({}, { local: true });
    // By hand, a slot ticked before stays ticked.
    table.automation = { standardActions: 'manual' };
    await hide({ action: true }, {});
    expect(socket.setEconomy).toHaveBeenCalledTimes(1);
  });

  it('out of a fight Hide rolls alone, and is absent without a token or for a reader', async () => {
    show(fighter);
    await userEvent.click(button('Actions: what each one does'));
    // Its row stands in Hide's place among the others, once.
    expect([...document.querySelectorAll('[data-sheet-actions] .row-title')].map((t) => t.textContent).slice(3, 6)).toEqual(['Help', 'Hide', 'Ready']);
    expect(screen.getAllByText('Hide')).toHaveLength(1);
    await userEvent.click(button('Use Hide'));
    expect(socket.takeStandardAction).not.toHaveBeenCalled();
    expect(await screen.findByText('Stealth 17')).toBeTruthy();
    cleanup();
    show(fighter, { onRoll: undefined });
    noButton('Stop hiding');
    cleanup();
    act(() => useGameStore.setState({ tokens: {} }));
    useHidden.setState({}, true);
    show(fighter);
    noButton('Use Hide');
  });
});

describe('what the sheet says', () => {
  it('a feature\'s note stands in its row', () => {
    show(monk);
    expect(screen.getByText('Reaction when you fall: 35 less falling damage')).toBeTruthy();
  });

  it('a rage is named on the Spells tab, and only then', async () => {
    const casting = { spellcasting: aldric.spellcasting };
    show(of('Paladin', 5, [], { ...casting, activeEffects: [{ id: 'r', name: 'Rage', until: 'long' }] }));
    await userEvent.click(screen.getByRole('tab', { name: /Spells/ }));
    expect(screen.getByText(/^Raging: .* until the rage ends\.$/)).toBeTruthy();
    cleanup();
    show(of('Paladin', 5, [], casting));
    await userEvent.click(screen.getByRole('tab', { name: /Spells/ }));
    expect(screen.queryByText(/^Raging/)).toBeNull();
  });
});

describe('Update features', () => {
  const openIt = () => { fireEvent.click(button('Sheet menu')); fireEvent.click(screen.getByRole('menuitem', { name: 'Update features' })); };
  const found = {
    dryRun: true, changes: [{ index: 0, feature: 'Action Surge', key: 'uses', before: { max: 1 }, after: { max: 2 } }, { index: 0, feature: 'Action Surge', key: 'origin', before: undefined, after: {} }],
    unmapped: [{ index: 1, feature: 'A lucky coin', reason: 'none', candidates: [] }], otherConflicts: [{ kind: 'save', key: 'wisdom', other: 2, effects: ['Ring of Protection'] }],
  };

  it('shows what would change before anything is written, then takes the sheet the server answers', async () => {
    api.syncFeatures.mockResolvedValueOnce(found).mockResolvedValueOnce({ ...found, dryRun: false, character: { id: 'c1' } });
    show(fighter);
    openIt();
    const dialog = within(await screen.findByRole('dialog', { name: 'Update features' }));
    expect(await dialog.findByText('Uses 1 to 2')).toBeTruthy();
    for (const text of ['Not in the library', 'WIS save', 'Other +2 beside Ring of Protection']) expect(dialog.getByText(text)).toBeTruthy();
    expect(api.syncFeatures.mock.calls).toEqual([['c1', true]]);
    await userEvent.click(dialog.getByRole('button', { name: 'Update' }));
    expect(api.syncFeatures).toHaveBeenLastCalledWith('c1', false);
    expect(changed).toHaveBeenCalledWith({ id: 'c1' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('says what is removed', async () => {
    api.syncFeatures.mockResolvedValueOnce({ ...found, changes: [{ index: 0, feature: 'Rage', key: 'uses', before: { max: 6 } }] });
    show(fighter);
    openIt();
    expect(await screen.findByText('Uses removed')).toBeTruthy();
  });

  it('says uses that begin later, and ones without a limit', async () => {
    api.syncFeatures.mockResolvedValueOnce({ ...found, changes: [{ index: 0, feature: 'Stone Mantle', key: 'uses', after: 'later' }, { index: 1, feature: 'Mist Veil', key: 'uses', before: 'later' }] });
    show(fighter);
    openIt();
    expect(await screen.findByText('Uses begin at a later level')).toBeTruthy();
    expect(screen.getByText('Uses unlimited')).toBeTruthy();
  });

  it('names an item of its own beside the feature at the same place in the other list', async () => {
    api.syncFeatures.mockResolvedValueOnce({ ...found, changes: [found.changes[0], { item: true, index: 0, feature: 'Mist belt', key: 'effects', after: [] }] });
    show(fighter);
    openIt();
    const dialog = within(await screen.findByRole('dialog', { name: 'Update features' }));
    expect(await dialog.findByText('Mist belt')).toBeTruthy();
    for (const text of ['Action Surge', 'Uses 1 to 2', 'Effects added']) expect(dialog.getByText(text)).toBeTruthy();
  });

  it('writes nothing where all is up to date, and says a refusal', async () => {
    api.syncFeatures.mockResolvedValueOnce({ dryRun: true, changes: [], unmapped: [], otherConflicts: [] });
    show(fighter);
    openIt();
    await userEvent.click(await screen.findByRole('button', { name: 'Done' }));
    expect(api.syncFeatures).toHaveBeenCalledTimes(1);
    api.syncFeatures.mockResolvedValueOnce(found).mockRejectedValueOnce(new Error('x'));
    openIt();
    await userEvent.click(await screen.findByRole('button', { name: 'Update' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The features could not be updated.');
    expect(changed).not.toHaveBeenCalled();
  });

  it('is absent for who may not save the sheet', () => {
    show(fighter, { onChoicesChanged: undefined });
    fireEvent.click(button('Sheet menu'));
    expect(screen.queryByRole('menuitem', { name: 'Update features' })).toBeNull();
  });
});

describe('the states of features', () => {
  const holy = (used = 0) => of('Paladin', 20, [{ name: 'Holy Nimbus', ...uses(1, used) }]);
  const barbarian = (used = 0, more: object = {}) => of('Barbarian', 5, [{ name: 'Rage', ...uses(3, used) }], more);
  /** The table's effect a state is on by, as the server sends it. */
  const on = (key: string, name: string, more: object = {}) => ({
    id: `on-${key}`, targetCharacterId: 'c1', remainingRounds: 10, pending: false, concentration: false, canEnd: true, canAccept: false,
    effect: { name, source: { kind: 'feature', name }, modifiers: [], duration: { rounds: 10 }, inState: { key } }, ...more,
  });
  const withEffects = (...effects: object[]) => act(() => useGameStore.setState({ effects: effects as never }));
  beforeEach(() => {
    socket.emitEffectApply.mockReset().mockResolvedValue({ ok: true, applied: ['e'], pending: [] });
    socket.emitEffectEnd.mockReset().mockResolvedValue({ ok: true });
  });

  it('a feature with more than two states has one button beside its name, and the states in its opened row', async () => {
    const form = (name: string) => ({ name: `Test Form (${name})`, source: { kind: 'feature', name: 'Test Form' }, modifiers: [{ kind: 'bonus', target: 'save.wis', amount: 1, when: [`state:${name.toLowerCase()}`] }], state: { key: name.toLowerCase(), duration: { rounds: 100 }, action: 'bonus', group: 'form' } });
    const druid = of('Druid', 10, [{ name: 'Test Form', effects: ['Bow', 'Cup', 'Serpent'].map(form) }]);
    const { unmount } = show(druid);
    expect(screen.queryByRole('button', { name: 'Use Test Form (Cup)' })).toBeNull();
    await userEvent.click(button('Open Test Form'));
    // Under the shared group head, each with what it does.
    expect(screen.getByRole('heading', { name: 'Choose one' })).toBeInTheDocument();
    expect(screen.getAllByText('Cup').pop()!.closest('p')).toHaveTextContent('Cup: a bonus action, +1 to WIS save.');
    await userEvent.click(button('Use Test Form (Cup)'));
    expect(socket.emitEffectApply).toHaveBeenCalledWith(expect.objectContaining({ effect: expect.objectContaining({ name: 'Test Form (Cup)' }) }));
    unmount();
    withEffects(on('cup', 'Test Form (Cup)', { remainingRounds: 7 }));
    show(druid);
    expect(screen.getByText('Cup')).toBeInTheDocument();
    expect(screen.getByText('7 rounds left')).toBeInTheDocument();
    expect(button('End Test Form (Cup)')).toHaveTextContent('End');
  });

  it.each([
    ['a use and the action of a start', {}, uses(3), false, 'Bow: 1 use and an action.'],
    ['a change alone takes no use', { change: { action: 'bonus' } }, uses(3), true, 'Bow: a bonus action.'],
    ['a change without an action is free', { action: undefined, change: {} }, uses(3), true, 'Bow: free.'],
  ])('says what a form costs: %s', async (_, more, count, changes, line) => {
    const form = (name: string) => ({ name: `Test Form (${name})`, source: { kind: 'feature', name: 'Test Form' }, modifiers: [], state: { key: name.toLowerCase(), duration: { rounds: 100 }, action: 'action', group: 'form', ...more } });
    if (changes) withEffects(on('cup', 'Test Form (Cup)'));
    show(of('Druid', 10, [{ name: 'Test Form', ...count, effects: ['Bow', 'Cup', 'Serpent'].map(form) }]));
    await userEvent.click(screen.getByRole('button', { name: changes ? 'Test Form' : 'Open Test Form' }));
    expect(screen.getAllByText('Bow').pop()!.closest('p')).toHaveTextContent(line);
  });

  it('five forms or more wrap into as many columns as fit, up to four stand in one row', async () => {
    const form = (name: string) => ({ name: `Test Form (${name})`, source: { kind: 'feature', name: 'Test Form' }, modifiers: [], state: { key: name.toLowerCase(), duration: { rounds: 100 }, group: 'form' } });
    for (const [names, wraps] of [[['Bow', 'Cup', 'Serpent', 'Crown'], false], [['Bow', 'Cup', 'Serpent', 'Crown', 'Key'], true]] as const) {
      show(of('Druid', 10, [{ name: 'Test Form', effects: names.map(form) }]));
      await userEvent.click(button('Open Test Form'));
      expect(button('Use Test Form (Cup)').closest('.grid')!.className.includes('auto-fit')).toBe(wraps);
      cleanup();
    }
  });

  it('Use starts it at the table and leaves the use to the server; a refusal and what the rules say are told', async () => {
    socket.emitEffectApply.mockResolvedValueOnce({ ok: false, error: 'Too many effects' });
    show(holy());
    await userEvent.click(button('Use Holy Nimbus'));
    expect(showToast).toHaveBeenLastCalledWith('Too many effects', 'error');
    socket.emitEffectApply.mockResolvedValueOnce({ ok: true, applied: ['e'], pending: [], warning: 'The action is used this turn' });
    await userEvent.click(button('Use Holy Nimbus'));
    expect(socket.emitEffectApply).toHaveBeenLastCalledWith({ targets: [{ characterId: 'c1' }], sourceCharacterId: 'c1', dice: 'screen', effect: expect.objectContaining({ name: 'Holy Nimbus', duration: { rounds: 10 }, inState: { key: 'holy-nimbus' } }) });
    expect(showToast).toHaveBeenLastCalledWith('The action is used this turn.', 'info');
    expect(setUses).not.toHaveBeenCalled();
    cleanup();
    show(holy(1));
    expect(button('Use Holy Nimbus')).toBeDisabled();
  });

  it('Use says where the dice are rolled, so the server ends no rage it cannot see kept up', async () => {
    for (const [realDice, dice] of [[false, 'screen'], [true, 'hand']] as const) {
      localStorage.setItem('sheet-view:c1', JSON.stringify({ realDice }));
      show(barbarian(0));
      await userEvent.click(button('Use Rage'));
      expect(socket.emitEffectApply).toHaveBeenLastCalledWith(expect.objectContaining({ dice }));
      cleanup();
    }
    localStorage.clear();
  });

  it('Rage: Use, then Undo while it can be taken back, then End, whatever uses are left', async () => {
    show(barbarian(0));
    await userEvent.click(button('Use Rage'));
    expect(socket.emitEffectApply).toHaveBeenLastCalledWith(expect.objectContaining({ effect: expect.objectContaining({ name: 'Rage', inState: { key: 'rage', ends: ['unconscious', 'idle'] } }) }));
    cleanup();
    withEffects(on('rage', 'Rage', { canUndo: true }));
    show(barbarian(3));
    expect(screen.getByText('On')).toBeTruthy();
    await userEvent.click(button('Undo Rage'));
    expect(socket.emitEffectEnd).toHaveBeenLastCalledWith('on-rage', true);
    withEffects(on('rage', 'Rage', { remainingRounds: 7 }));
    await userEvent.click(button('End Rage'));
    expect(socket.emitEffectEnd).toHaveBeenLastCalledWith('on-rage', undefined);
  });

  it('kept by hand on the sheet it is on, and ended in the Effects tab', () => {
    show(barbarian(1, { activeEffects: [{ id: 'r', name: 'Rage', until: 'manual' }] }));
    expect(button('Use Rage')).toBeDisabled();
    expect(button('Use Rage')).toHaveTextContent('On');
  });

  it('where the campaign keeps effects by hand, and away from a table, Use only ticks the use off', async () => {
    table.automation = { effects: 'manual' };
    show(barbarian());
    await userEvent.click(button('Use Rage'));
    expect(setUses.mock.calls).toEqual([[0, 'Rage', 1]]);
    cleanup();
    table.on = false;
    show(barbarian());
    await userEvent.click(button('Use Rage'));
    expect(setUses).toHaveBeenCalledTimes(2);
    expect(socket.emitEffectApply).not.toHaveBeenCalled();
  });

  it('one that costs another feature\'s uses and has no row of its own stands in that one\'s opened row', async () => {
    const paladin = (used = 0) => of('Paladin', 5, [{ name: 'Channel Divinity', ...uses(1, used) }], { classes: [{ name: 'Paladin', level: 5, subclass: 'Oath of Devotion' }] });
    show(paladin());
    await userEvent.click(screen.getByText('Channel Divinity'));
    await userEvent.click(button('Sacred Weapon'));
    expect(socket.emitEffectApply).toHaveBeenLastCalledWith(expect.objectContaining({ effect: expect.objectContaining({ name: 'Sacred Weapon' }) }));
    withEffects(on('sacred-weapon', 'Sacred Weapon', { canUndo: true }));
    expect(button('Undo Sacred Weapon')).toBeTruthy();
    cleanup();
    withEffects();
    show(paladin(1));
    await userEvent.click(screen.getByText('Channel Divinity'));
    expect(button('Sacred Weapon')).toBeDisabled();
  });

  it('one that names a creature asks for it: refused with none selected, sent with the one that is', async () => {
    const oath = { name: 'Test Oath', source: { kind: 'feature', name: 'Test Oath' }, modifiers: [], state: { key: 'test-oath', duration: { rounds: 10 }, foeWithin: 10 } };
    const sworn = of('Paladin', 5, [{ name: 'Test Oath', ...uses(1), effects: [oath] }]);
    localStorage.setItem('sheet-view:c1', JSON.stringify({ realDice: true }));
    show(sworn);
    await userEvent.click(button('Use Test Oath'));
    expect(showToast).toHaveBeenLastCalledWith('Select the creature on the map first.', 'error');
    expect(socket.emitEffectApply).not.toHaveBeenCalled();
    act(() => { onMap({ id: 'orc', name: 'Orc', layer: 'token', conditions: [] }); useGameStore.setState({ selectedTokenId: 'orc' } as never); });
    await userEvent.click(button('Use Test Oath'));
    expect(socket.emitEffectApply).toHaveBeenLastCalledWith(expect.objectContaining({ markTarget: { tokenId: 'orc' }, effect: expect.objectContaining({ inState: { key: 'test-oath' } }) }));
    localStorage.clear();
  });

  describe('one of several', () => {
    const form = (name: string, key: string, state: object = {}) => ({ name: `Test Form (${name})`, source: { kind: 'feature', name: 'Test Form' }, modifiers: [], state: { key, duration: { rounds: 100 }, group: 'form', ...state } });
    const shaper = (state: object, used = 0) => of('Druid', 5, [{ name: 'Test Form', ...uses(2, used), effects: [form('Bow', 'bow', state), form('Cup', 'cup', state)] }]);

    it('offers each by its name, and the others beside the one that is on, for no use, where it may be changed', async () => {
      show(shaper({ change: {} }, 2));
      expect(button('Use Test Form (Bow)')).toBeDisabled();
      withEffects(on('bow', 'Test Form (Bow)'));
      expect(button('End Test Form (Bow)')).toHaveTextContent('End');
      noButton('Use Test Form (Bow)');
      await userEvent.click(button('Use Test Form (Cup)'));
      expect(socket.emitEffectApply).toHaveBeenLastCalledWith(expect.objectContaining({ effect: expect.objectContaining({ inState: { key: 'cup' } }) }));
    });

    it('offers no other where it may not', () => {
      show(shaper({}));
      withEffects(on('bow', 'Test Form (Bow)'));
      noButton('Use Test Form (Cup)');
    });

    it('offers what goes with a state only while that is on', () => {
      show(of('Barbarian', 5, [{ name: 'Rage', ...uses(3) }, { name: 'Test Form', effects: [form('Bow', 'bow', { with: 'rage' }), form('Cup', 'cup', { with: 'rage' })] }]));
      noButton(/Test Form/);
      withEffects(on('rage', 'Rage'));
      expect(button('Use Test Form (Bow)')).toHaveTextContent('Bow');
    });
  });

  it('a price the sheet counts nowhere is not none left: Use works, and the server says what it took', async () => {
    const oath = { classes: [{ name: 'Paladin', level: 5, subclass: 'Oath of Devotion' }] };
    show(of('Paladin', 5, [{ name: 'Channel Divinity: Sacred Weapon', ...uses(1) }], oath));
    await userEvent.click(button(/^Use .*Sacred Weapon/));
    expect(socket.emitEffectApply).toHaveBeenLastCalledWith(expect.objectContaining({ effect: expect.objectContaining({ name: 'Sacred Weapon' }) }));
    cleanup();
    show(of('Paladin', 5, [{ name: 'Channel Divinity: Sacred Weapon', ...uses(1, 1) }], oath));
    expect(button(/^Use .*Sacred Weapon/)).toBeDisabled();
    cleanup();
    show(of('Monk', 18, [{ name: 'Empty Body' }]));
    expect(screen.queryByText('Too few points left')).toBeNull();
    await userEvent.click(button('Use Empty Body'));
    expect(socket.emitEffectApply).toHaveBeenLastCalledWith(expect.objectContaining({ effect: expect.objectContaining({ name: 'Empty Body' }) }));
    cleanup();
    // Counted and too few: off, as before.
    show(of('Monk', 18, [{ name: 'Empty Body' }, { name: 'Ki', pool: { max: 18, used: 16, recharge: 'short' } }]));
    expect(button('Use Empty Body')).toBeDisabled();
  });

  it('Countercharm counts nothing and has its Use all the same', async () => {
    show(of('Bard', 6, [{ name: 'Countercharm' }]));
    await userEvent.click(button('Use Countercharm'));
    expect(socket.emitEffectApply).toHaveBeenCalledTimes(1);
  });

  it('a rage of the table is named on the Spells tab', async () => {
    withEffects(on('rage', 'Rage'));
    show(of('Paladin', 5, [], { spellcasting: aldric.spellcasting }));
    await userEvent.click(screen.getByRole('tab', { name: /Spells/ }));
    expect(screen.getByText(/^Raging: .* until the rage ends\.$/)).toBeTruthy();
  });

  it('while Rage is on its damage is on at the attack by itself, else a switch that is off', () => {
    const axe = { inventory: [{ name: 'Greataxe', equipped: true, quantity: 1 }], features: undefined, stats: { ...aldric.stats, strength: { score: 18, modifier: 4 } } };
    const raging = of('Barbarian', 5, [{ name: 'Rage', ...uses(3), rider: { bonus: { class: 'barbarian', steps: [{ level: 1, value: 2 }] }, when: ['noHeavyArmor'] } }], axe);
    show(raging);
    expect(screen.getByRole('switch', { name: /Rage .*Greataxe|Greataxe.*Rage|Add Rage/ })).not.toBeChecked();
    withEffects(on('rage', 'Rage'));
    expect(screen.getByRole('switch', { name: /Rage .*Greataxe|Greataxe.*Rage|Add Rage/ })).toBeChecked();
  });
});

describe('help for another creature\'s roll', () => {
  const helper = (used = 0, die: object = {}) => of('Bard', 5, [{ name: 'Steady Word', ...uses(1, used), die: { do: 'add', on: ['check', 'attack'], flat: 10, whose: 'other', feet: 30, ...die } }]);

  it('is asked of the server, which takes the use; a refusal is said', async () => {
    socket.rollDice.mockReset().mockResolvedValueOnce({ ok: true, id: 'r' }).mockResolvedValue({ ok: false, error: 'That attack did not miss' });
    show(helper());
    await userEvent.click(button('Use Steady Word'));
    expect(socket.rollDice).toHaveBeenCalledWith({ expression: '1d20', kind: 'attack', purpose: 'Another creature\'s attack', characterId: 'c1', dieAction: { characterId: 'c1', featureIndex: 0, featureName: 'Steady Word', other: true } });
    await userEvent.click(button('Use Steady Word'));
    expect(showToast).toHaveBeenCalledWith('That attack did not miss', 'error');
    expect(setUses).not.toHaveBeenCalled();
  });

  it('is off with nothing left; one for its user\'s own rolls stands in the roll menu, not here', async () => {
    show(helper(1));
    expect(button('Use Steady Word')).toBeDisabled();
    cleanup();
    socket.rollDice.mockReset();
    show(helper(0, { whose: 'own', feet: undefined }));
    await userEvent.click(button('Use Steady Word'));
    expect(socket.rollDice).not.toHaveBeenCalled();
  });
});

describe('an effect a feature gives', () => {
  const giving = (heal: object = {}, more: object = {}) => ({ name: 'Test Blessing', ...uses(1), ...more, effects: [{ name: 'Test Blessing', source: { kind: 'feature', name: 'Test Blessing' }, modifiers: [
    { kind: 'heal', to: 'one', feet: 5, action: 'action', gives: { modifiers: [{ kind: 'bonus', target: 'ac', amount: 2 }], duration: { rounds: 10 } }, ...heal }, ...((more as { also?: object[] }).also ?? []),
  ] }] });

  it('asks whom, never its user where it is for others, and says Use', async () => {
    show(of('Cleric', 5, [giving({ others: true, free: true }, uses(1, 1))]));
    await openWindow('Use Test Blessing');
    const dialog = within(screen.getByRole('dialog', { name: 'Test Blessing' }));
    await userEvent.click(await dialog.findByRole('combobox', { name: 'Target' }));
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual(['Maren']);
    await userEvent.click(screen.getByRole('option', { name: 'Maren' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Use' }));
    expect(socket.healByFeature).toHaveBeenCalledWith(expect.objectContaining({ featureName: 'Test Blessing', targets: [{ characterId: 'maren' }] }));
    expect(setUses).not.toHaveBeenCalled();
  });

  it('counts the creatures its formula says', async () => {
    show(of('Cleric', 5, [giving({ to: 'several', atMost: { proficiency: true } })]));
    await openWindow('Use Test Blessing');
    expect(screen.getByText('0 of 3')).toBeTruthy();
  });

  it('where the campaign keeps effects by hand, Use only ticks the use off', async () => {
    table.automation = { effects: 'manual' };
    show(of('Cleric', 5, [giving()]));
    await userEvent.click(button('Use Test Blessing'));
    expect(socket.healByFeature).not.toHaveBeenCalled();
    expect(setUses).toHaveBeenCalled();
  });

  it('stands beside the turning of the same row', async () => {
    const turning = { kind: 'turning', types: ['fiend'], class: 'Paladin', cost: { from: 'Channel Divinity' } };
    show(of('Paladin', 5, [{ ...giving({ cost: { from: 'Channel Divinity' } }, { also: [turning] }), name: 'Channel Divinity' }]));
    await userEvent.click(button('Turn Channel Divinity'));
    expect(socket.turnUndead).toHaveBeenCalledWith(expect.objectContaining({ feature: 'Channel Divinity' }));
    await openWindow('Use Channel Divinity');
    expect(screen.getByRole('dialog', { name: 'Channel Divinity' })).toBeTruthy();
  });
});

describe('a teleport by a feature', () => {
  const hop = (name: string, ...modifiers: object[]) => ({ name, ...uses(1), effects: [{ name, source: { kind: 'feature', name }, modifiers }] });
  const asked = vi.fn();
  const listen = (e: Event) => asked((e as CustomEvent).detail);
  beforeEach(() => { asked.mockReset(); window.addEventListener(PLACE_TELEPORT_EVENT, listen); });
  afterEach(() => window.removeEventListener(PLACE_TELEPORT_EVENT, listen));

  it('asks the map for the card of its own token; two ways have a button each', async () => {
    const own = { kind: 'teleport', feet: 60, action: 'bonus' };
    const other = { kind: 'teleport', feet: 30, action: 'action', who: 'other' };
    show(of('Druid', 3, [hop('Lantern Road', own, other)]));
    await userEvent.click(button('Use Lantern Road'));
    await userEvent.click(button('Move Lantern Road'));
    expect(asked.mock.calls.map(([d]) => d)).toEqual([
      { tokenId: 't', name: 'Lantern Road', index: 0, teleport: own },
      { tokenId: 't', name: 'Lantern Road', index: 0, teleport: other },
    ]);
  });

  it('is off with its uses spent; without a token the sheet only counts, as before', async () => {
    const spent = { ...hop('Shadow Hop', { kind: 'teleport', feet: 30 }), ...uses(1, 1) };
    show(of('Sorcerer', 3, [spent]));
    expect(button('Use Shadow Hop')).toBeDisabled();
    cleanup();
    useGameStore.setState({ tokens: {}, combat: { active: false, combatants: [] } } as never);
    show(of('Sorcerer', 3, [hop('Shadow Hop', { kind: 'teleport', feet: 30 })]));
    await userEvent.click(button('Use Shadow Hop'));
    expect(setUses).toHaveBeenCalled();
    expect(asked).not.toHaveBeenCalled();
  });
});

describe('a turning a feature names', () => {
  const turning = (more: object = {}) => ({ name: 'Grove Rebuke', effects: [{ name: 'Grove Rebuke', source: { kind: 'feature', name: 'Grove Rebuke' }, modifiers: [{ kind: 'turning', types: ['fey'], class: 'Cleric', cost: { from: 'Channel Divinity' }, ...more }] }] });
  const onSheet = (more: object = {}, used = 0) => of('Cleric', 6, [{ name: 'Channel Divinity', ...uses(2, used) }, turning(more)]);

  it('asks the server by its name and leaves the use to it', async () => {
    show(onSheet());
    await userEvent.click(button('Use Grove Rebuke'));
    await waitFor(() => expect(socket.turnUndead).toHaveBeenCalledWith({ tokenId: 't', mapId: 'm1', feature: 'Grove Rebuke' }));
    expect(setUses).not.toHaveBeenCalled();
  });

  it('is off with no use left, and one of one creature asks which first', async () => {
    show(onSheet({}, 2));
    expect(button('Use Grove Rebuke')).toBeDisabled();
    cleanup();
    show(onSheet({ one: true }));
    await userEvent.click(button('Use Grove Rebuke'));
    expect(socket.turnUndead).not.toHaveBeenCalled();
  });
});
