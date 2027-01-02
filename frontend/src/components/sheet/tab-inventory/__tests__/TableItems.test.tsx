// Added for Mistwarden on 2026-12-25.
/**
 * What the table does with an inventory row, inside the real Sheet: gear used on somebody, a weapon coated, the owner's question, and
 * the DM's side of unidentified and cursed items. The payloads, who sees which control, a refusal said, one press sending once, and
 * nothing of the DM's asked for or drawn on a player's page.
 */
import type React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import ToastContainer from '@/components/common/ToastContainer';
import { CampaignContext } from '@/contexts/CampaignContext';
import { ToastProvider } from '@/contexts/ToastContext';
import { WebSocketContext } from '@/contexts/WebSocketContext';
import { api } from '@/services/api';
import { useGameStore } from '@/stores/gameStore';
import { srdFeatureBlocks } from '@/utils/rules/fifthEdition';
import { PREVIEW_OFF, useTableChrome } from '@/stores/tableChromeStore';
import type { Token } from '@/types';
import type { ItemSecretEntry } from '@/types/itemSecrets';
import { aldric, character } from '../../__tests__/fixtures';
import Sheet from '../../Sheet';

const CURSE = { text: 'You cannot let go of it.', bindsAttunement: true, bindsWearing: false };
const inventory = [
  { name: "Healer's Kit", quantity: 1, charges: { max: 10, used: 1, recharge: 'none' } },
  { name: 'Antitoxin (vial)', quantity: 2, consumable: true },
  { name: 'Basic poison (vial)', quantity: 1 },
  { name: 'Longsword', weight: 3, equippable: true, equipped: true },
  { name: 'Club', equippable: true },
  { name: 'Odd Ring', requiresAttunement: true },
  { name: 'Black Shield', equippable: true, attuned: true, curse: CURSE },
];
const SECRETS: ItemSecretEntry[] = [
  { id: 's1', kind: 'unidentified', visibleName: 'Odd Ring', rows: [{ inventoryIndex: 5, quantity: 1 }], trueName: 'Ring of Evasion, rare', notCounted: ['charges not counted'],
    trueRow: { name: 'Ring of Evasion', curse: { ...CURSE, text: 'It whispers.', revealOn: 'attune' } } },
  { id: 's2', kind: 'curse', visibleName: 'Club', rows: [{ inventoryIndex: 4, quantity: 1 }], curse: { ...CURSE, text: 'It turns on you.', revealOn: 'dm' } },
  { id: 's3', kind: 'unidentified', visibleName: 'Old Cloak', rows: [], trueName: 'Cloak of Protection, uncommon', notCounted: [], trueRow: { name: 'Cloak of Protection' } },
];

type Ack = { ok: true; [key: string]: unknown } | { ok: false; error: string; local?: true };
const heard: Record<string, (data: never) => void> = {};
const socket = {
  on: vi.fn(), off: vi.fn(), applyItem: vi.fn(async (_: unknown): Promise<Ack> => ({ ok: true, done: true, spent: true, left: 8 })), askAboutItem: vi.fn(async (_: unknown): Promise<Ack> => ({ ok: true })),
  burningLeft: vi.fn(async (_: string): Promise<Ack> => ({ ok: true, left: {} })),
  onItemSecretsChanged: (cb: (data: never) => void) => { heard.secrets = cb; },
};
const fake = (over: Partial<SheetLive> = {}) => ({
  pickEquipment: vi.fn(), equipSlots: 'auto', setItemQuantity: vi.fn(), drinkItem: vi.fn(), useUpItem: vi.fn(), useItem: vi.fn(), setCharges: vi.fn(), changeCoins: vi.fn(), ammoCharges: 'auto',
  changeItem: vi.fn(), removeItem: vi.fn(), addItems: vi.fn(), ...over,
} as unknown as SheetLive);

const list = vi.spyOn(api, 'listItemSecrets');
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
interface At { choosing?: boolean; hero?: object; role?: 'GM' | 'PLAYER' | 'SPECTATOR'; live?: SheetLive | undefined; table?: boolean; queries?: QueryClient; rows?: object[]; realDice?: boolean }
// Real dice is the sheet's own switch (its menu, kept per character), and a sheet that cannot roll has none.
const page = ({ role = 'PLAYER', live = fake(), table = true, queries = client(), rows = inventory, realDice, hero, choosing }: At = {}) => {
  const shown = character((hero ?? { ...aldric, inventory: rows }) as typeof aldric, { campaignId: 'k1', userId: 'u1' });
  localStorage.setItem(`sheet-view:${shown.id}`, JSON.stringify({ realDice }));
  return (
  <QueryClientProvider client={queries}><ToastProvider><ToastContainer />
    <WebSocketContext.Provider value={{ socket } as unknown as React.ContextType<typeof WebSocketContext>}>
      <CampaignContext.Provider value={(table ? { campaign: { id: 'k1', automation: {}, characters: [{ id: 'c1', userId: 'u1' }, { id: 'c2', userId: 'u1' }, { id: 'c3', userId: 'u2' }] }, userRole: role } : undefined) as unknown as React.ContextType<typeof CampaignContext>}>
        <Sheet character={shown} live={live} onChoicesChanged={choosing ? vi.fn() : undefined} onRoll={realDice ? () => {} : undefined} />
      </CampaignContext.Provider>
    </WebSocketContext.Provider>
  </ToastProvider></QueryClientProvider>
  );
};
const show = (at: At = {}) => { const made = render(page(at)); fireEvent.click(screen.getByRole('tab', { name: 'Inventory' })); return made; };
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const open = (name: string) => fireEvent.click(screen.getAllByRole('button', { name })[0]);
const menu = (name: string) => { press(`More for ${name}`); return screen.getAllByRole('menuitem').map((i) => i.textContent); };
const item = (name: string) => fireEvent.click(screen.getByRole('menuitem', { name }));
const choose = (box: string, option: string) => { fireEvent.click(screen.getByRole('combobox', { name: box })); fireEvent.click(screen.getByRole('option', { name: option })); };
const options = (box: string) => { fireEvent.click(screen.getByRole('combobox', { name: box })); return screen.getAllByRole('option').map((o) => o.textContent); };
const said = (text: string | RegExp) => waitFor(() => expect(screen.getAllByRole('alert').some((a) => (typeof text === 'string' ? a.textContent!.includes(text) : text.test(a.textContent!)))).toBe(true));

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  list.mockResolvedValue(SECRETS);
  socket.burningLeft.mockResolvedValue({ ok: true, left: {} });
  socket.applyItem.mockResolvedValue({ ok: true, done: true, spent: true, left: 8 });
  useGameStore.getState().clearGameState();
  const token = (id: string, name: string, more: object = {}) => [id, { id, name, type: 'npc', characterId: null, ...more } as unknown as Token] as const;
  useGameStore.setState({ tokens: Object.fromEntries([token('t1', 'Aldric', { characterId: 'c1' }), token('t2', 'Odo', { characterId: 'c2' }), token('t3', 'Vex', { characterId: 'c3' }), token('t4', 'Crate', { type: 'object' })]) });
});

describe('gear used on somebody', () => {
  it('names a player no creature they have not selected, as the map may not draw it, and the DM every one', () => {
    const { unmount } = show();
    open("Healer's Kit");
    press("Use Healer's Kit on someone");
    expect(screen.getByText('Select the creature on the map first.')).toBeInTheDocument();
    expect(options('Target')).toEqual(['Aldric', 'Odo']);
    expect(document.body.textContent).not.toContain('Vex');
    act(() => useGameStore.setState({ selectedTokenId: 't3' }));
    expect(screen.queryByText('Select the creature on the map first.')).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Target' })).toHaveTextContent('Vex');
    unmount();
    useGameStore.setState({ selectedTokenId: null });
    show({ role: 'GM' });
    open("Healer's Kit");
    press("Use Healer's Kit on someone");
    expect(screen.queryByText('Select the creature on the map first.')).toBeNull();
    expect(options('Target')).toEqual(['Aldric', 'Odo', 'Vex']);
  });

  it('sends the target, once for a double press, and leaves the count to the server', async () => {
    const live = fake();
    show({ live });
    open("Healer's Kit");
    expect(screen.queryByRole('button', { name: "Use Healer's Kit" })).toBeNull();
    press("Use Healer's Kit on someone");
    choose('Target', 'Odo');
    const use = screen.getByRole('button', { name: 'Use' });
    fireEvent.click(use);
    fireEvent.click(use);
    await said("Healer's Kit used on Odo. 8 left.");
    expect(socket.applyItem).toHaveBeenCalledExactlyOnceWith({ characterId: 'c1', itemIndex: 0, itemName: "Healer's Kit", targetTokenId: 't2', requestId: expect.any(String) });
    expect(live.useItem).not.toHaveBeenCalled();
    expect(live.setCharges).not.toHaveBeenCalled();
    expect(screen.queryByRole('combobox', { name: 'Target' })).toBeNull();
  });

  it('starts on the creature selected on the map, and on the character itself without one', () => {
    show();
    open("Healer's Kit");
    press("Use Healer's Kit on someone");
    expect(screen.getByRole('combobox', { name: 'Target' })).toHaveTextContent('Aldric');
    act(() => useGameStore.setState({ selectedTokenId: 't3' }));
    expect(screen.getByRole('combobox', { name: 'Target' })).toHaveTextContent('Vex');
  });

  it('offers a player\'s antitoxin to their own characters alone, the DM\'s to anyone, and names nobody for the character itself', async () => {
    const { unmount } = show();
    open('Antitoxin (vial)');
    expect(screen.queryByRole('button', { name: /^(Drink|Use) Antitoxin \(vial\)$/ })).toBeNull();
    press('Use Antitoxin (vial) on someone');
    expect(options('Target')).toEqual(['Aldric', 'Odo']);
    fireEvent.click(screen.getByRole('option', { name: 'Aldric' }));
    press('Use');
    await waitFor(() => expect(socket.applyItem).toHaveBeenCalledWith({ characterId: 'c1', itemIndex: 1, itemName: 'Antitoxin (vial)', requestId: expect.any(String) }));
    unmount();
    show({ role: 'GM' });
    open('Antitoxin (vial)');
    press('Use Antitoxin (vial) on someone');
    expect(options('Target')).toEqual(['Aldric', 'Odo', 'Vex']);
  });

  it('coats a weapon that cuts or pierces, never a club, by its name', async () => {
    show();
    open('Basic poison (vial)');
    press('Coat a weapon with Basic poison (vial)');
    expect(options('Weapon')).toEqual(['Longsword']);
    fireEvent.click(screen.getByRole('option', { name: 'Longsword' }));
    press('Coat');
    await said('Longsword is coated with Basic poison (vial). 8 left.');
    expect(socket.applyItem).toHaveBeenCalledExactlyOnceWith({ characterId: 'c1', itemIndex: 2, itemName: 'Basic poison (vial)', weapon: 'Longsword', requestId: expect.any(String) });
  });

  it('coats as the bonus action for Fast Hands, in a fight, and not once that is used', async () => {
    const fight = (bonus = false) => useGameStore.setState({ combat: { active: true, round: 1, currentTokenId: 't1', turnId: 'r1', combatants: [{ tokenId: 't1', mapId: 'm1', name: 'Aldric', characterId: 'c1', economy: { action: false, bonus, reaction: false, movementFt: 0 } }] } as never });
    const thief = { ...aldric, inventory, featuresAndTraits: [{ name: 'Fast Hands', description: '', ...srdFeatureBlocks('Fast Hands') }] };
    const draw = () => render(page({ hero: thief }));
    fight();
    let made = draw();
    fireEvent.click(screen.getByRole('tab', { name: 'Inventory' }));
    open('Basic poison (vial)');
    expect(menu('Basic poison (vial)')).toContain('Coat as a bonus action');
    item('Coat as a bonus action');
    press('Coat');
    await waitFor(() => expect(socket.applyItem).toHaveBeenLastCalledWith(expect.objectContaining({ weapon: 'Longsword', slot: 'bonus' })));
    made.unmount();
    fight(true);
    made = draw();
    fireEvent.click(screen.getByRole('tab', { name: 'Inventory' }));
    open('Basic poison (vial)');
    menu('Basic poison (vial)');
    expect(screen.getByRole('menuitem', { name: /Coat as a bonus action/ })).toBeDisabled();
    made.unmount();
    show();
    open('Basic poison (vial)');
    expect(menu('Basic poison (vial)')).not.toContain('Coat as a bonus action');
  });

  it('says a refusal and keeps the question; where the campaign asks, the use may go uncounted', async () => {
    socket.applyItem.mockResolvedValueOnce({ ok: false, error: "The healer's kit cannot help that creature" });
    show({ live: fake({ ammoCharges: 'suggest' }) });
    open("Healer's Kit");
    press("Use Healer's Kit on someone");
    press('Use');
    await said("The healer's kit cannot help that creature.");
    press('Do not count');
    await waitFor(() => expect(socket.applyItem).toHaveBeenLastCalledWith({ characterId: 'c1', itemIndex: 0, itemName: "Healer's Kit", spend: false, requestId: expect.any(String) }));
  });

  it('sends a use that got no answer again with its id, after the row was closed too, and another use with a new one', async () => {
    const id = (n: number) => (socket.applyItem.mock.calls[n][0] as { requestId: string }).requestId;
    socket.applyItem.mockResolvedValueOnce({ ok: false, error: 'No answer from the server.', local: true }).mockResolvedValueOnce({ ok: true, done: true, spent: true, left: 9, repeated: true });
    const first = show();
    open("Healer's Kit");
    press("Use Healer's Kit on someone");
    press('Use');
    await said('No answer from the server.');
    first.unmount();
    show();
    open("Healer's Kit");
    press("Use Healer's Kit on someone");
    press('Use');
    await waitFor(() => expect(socket.applyItem).toHaveBeenCalledTimes(2));
    expect(id(1)).toBe(id(0));
    await said('Your earlier use counted: 9 left.');
    press("Use Healer's Kit on someone");
    press('Use');
    await waitFor(() => expect(socket.applyItem).toHaveBeenCalledTimes(3));
    expect(id(2)).not.toBe(id(0));
  });

  it('uses a hunting trap and a climber\'s kit on who carries them, asking for no creature', async () => {
    show({ rows: [{ name: 'Hunting Trap', quantity: 2 }, { name: "Climber's Kit", quantity: 1 }] });
    useGameStore.setState({ selectedTokenId: 't2' });
    open('Hunting Trap');
    press('Use Hunting Trap');
    expect(screen.queryByRole('combobox', { name: 'Target' })).toBeNull();
    await waitFor(() => expect(socket.applyItem).toHaveBeenCalledExactlyOnceWith({ characterId: 'c1', itemIndex: 0, itemName: 'Hunting Trap', requestId: expect.any(String) }));
    open("Climber's Kit");
    await waitFor(() => press("Use Climber's Kit"));
    await waitFor(() => expect(socket.applyItem).toHaveBeenLastCalledWith({ characterId: 'c1', itemIndex: 1, itemName: "Climber's Kit", requestId: expect.any(String) }));
  });

  it('asks where the campaign asks whether a trap counts, still for no creature', async () => {
    show({ rows: [{ name: 'Hunting Trap', quantity: 2 }], live: fake({ ammoCharges: 'suggest' }) });
    open('Hunting Trap');
    press('Use Hunting Trap');
    expect(screen.queryByRole('combobox', { name: 'Target' })).toBeNull();
    press('Do not count');
    await waitFor(() => expect(socket.applyItem).toHaveBeenCalledExactlyOnceWith({ characterId: 'c1', itemIndex: 0, itemName: 'Hunting Trap', spend: false, requestId: expect.any(String) }));
  });

  it('has the plain use and nothing of the table on a character\'s own page', () => {
    const live = fake();
    show({ table: false, live });
    open("Healer's Kit");
    expect(screen.queryByRole('button', { name: "Use Healer's Kit on someone" })).toBeNull();
    press("Use Healer's Kit");
    expect(live.useItem).toHaveBeenCalled();
    expect(menu("Healer's Kit")).toEqual(['Edit', 'Remove']);
    expect(list).not.toHaveBeenCalled();
  });
});

describe('a healing potion', () => {
  const rows = [{ name: 'Potion of Healing', quantity: 2, consumable: true }];
  const sent = { characterId: 'c1', itemIndex: 0, itemName: 'Potion of Healing', requestId: expect.any(String) };

  it('is drunk with one press, rolled by the server, and says what it healed', async () => {
    socket.applyItem.mockResolvedValueOnce({ ok: true, done: true, spent: true, left: 1, item: 'healingPotion', rolled: 7, healed: 7 });
    const live = fake();
    show({ rows, live });
    open('Potion of Healing');
    press('Drink Potion of Healing');
    await said(/regains 7 hit points\. Potions left: 1\./);
    expect(socket.applyItem).toHaveBeenCalledExactlyOnceWith(sent);
    expect(live.drinkItem).not.toHaveBeenCalled();
  });

  it('is neither drunk nor given by a player at 0 hit points, and says who can help; the DM does both', () => {
    const hero = { ...aldric, inventory: rows, hp: { ...aldric.hp, current: 0 } };
    const { unmount } = show({ hero });
    open('Potion of Healing');
    expect(screen.getByRole('button', { name: 'Drink Potion of Healing' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Drink Potion of Healing' })).toHaveAccessibleDescription('At 0 hit points: no actions. Somebody else can give you one.');
    expect(screen.getByRole('button', { name: 'Give Potion of Healing to someone' })).toBeDisabled();
    unmount();
    show({ hero, role: 'GM' });
    open('Potion of Healing');
    expect(screen.getByRole('button', { name: 'Drink Potion of Healing' })).toBeEnabled();
  });

  it('is given to somebody else, never to oneself, and tells a player what was rolled, not what another was healed', async () => {
    socket.applyItem.mockResolvedValueOnce({ ok: true, done: true, spent: true, left: 1, item: 'healingPotion', rolled: 7 });
    show({ rows });
    open('Potion of Healing');
    press('Give Potion of Healing to someone');
    expect(options('Target')).toEqual(['Odo']);
    act(() => useGameStore.setState({ selectedTokenId: 't3' }));
    fireEvent.click(screen.getAllByRole('option', { name: 'Vex' })[0]);
    press('Give');
    await said('Potion of Healing given to Vex: 7 rolled. Potions left: 1.');
    expect(socket.applyItem).toHaveBeenCalledExactlyOnceWith({ ...sent, targetTokenId: 't3' });
  });

  it('takes the total of real dice beside Drink, a whole number only, and sends a repeated one with the same id', async () => {
    socket.applyItem.mockResolvedValueOnce({ ok: false, error: 'No answer from the server.', local: true });
    show({ rows });
    open('Potion of Healing');
    expect(document.body).toHaveTextContent(/Heals ?2d4 \+ 2/);
    const field = screen.getByRole('textbox', { name: /^Total/ });
    fireEvent.change(field, { target: { value: '1x' } });
    expect(screen.getByRole('button', { name: 'Drink Potion of Healing' })).toBeDisabled();
    for (const total of [7, 6]) {
      fireEvent.change(field, { target: { value: String(total) } });
      press('Drink Potion of Healing');
      await waitFor(() => expect(socket.applyItem).toHaveBeenLastCalledWith({ ...sent, typed: { total } }));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Drink Potion of Healing' })).toBeEnabled());
    }
    const [first, second] = socket.applyItem.mock.calls.map(([d]) => (d as { requestId: string }).requestId);
    expect(second).toBe(first);
  });

  it('says to take one off where ammunition and charges are counted by hand', async () => {
    socket.applyItem.mockResolvedValueOnce({ ok: true, done: true, spent: false, item: 'healingPotion', rolled: 7, healed: 7 });
    show({ rows, live: fake({ ammoCharges: 'manual' }) });
    open('Potion of Healing');
    press('Drink Potion of Healing');
    await said(/Take one off by hand\./);
  });

  it('asks whether it counts where the campaign asks, and is the sheet\'s own on a character\'s own page', async () => {
    const { unmount } = show({ rows, live: fake({ ammoCharges: 'suggest' }) });
    open('Potion of Healing');
    press('Drink Potion of Healing');
    expect(screen.queryByRole('combobox', { name: 'Target' })).toBeNull();
    press('Do not count');
    await waitFor(() => expect(socket.applyItem).toHaveBeenCalledWith({ ...sent, spend: false }));
    unmount();
    const live = fake();
    show({ rows, live, table: false });
    open('Potion of Healing');
    press('Drink Potion of Healing');
    expect(live.drinkItem).toHaveBeenCalledWith(0, 'Potion of Healing');
  });
});

describe('a light', () => {
  const rows = [{ name: 'Torch', quantity: 3 }, { name: 'Lantern, hooded', quantity: 1 }];
  const burn = (light: object | undefined, gearLight?: string) => act(() => useGameStore.setState((s) => ({ tokens: { ...s.tokens, t1: { ...s.tokens.t1, light, metadata: { gearLight } } as unknown as Token } })));
  const shown = (name: string) => screen.getAllByRole('button', { name })[0].closest('[data-row], li, .row')!.textContent;

  it('is lit and put out in its row without a question, and says what is left as time passes', async () => {
    socket.burningLeft.mockResolvedValue({ ok: true, left: { torch: 60, lantern: 360 } });
    socket.applyItem.mockResolvedValue({ ok: true, done: true, spent: false, left: 3 });
    show({ rows });
    await waitFor(() => expect(socket.burningLeft).toHaveBeenCalledWith('c1'));
    expect(shown('Torch')).not.toContain('left');
    open('Torch');
    press('Light Torch');
    await said('Torch is lit.');
    expect(socket.applyItem).toHaveBeenCalledExactlyOnceWith({ characterId: 'c1', itemIndex: 0, itemName: 'Torch', light: 'lit', requestId: expect.any(String) });
    burn({ enabled: true, brightRadius: 4 }, 'Torch');
    await waitFor(() => expect(shown('Torch')).toContain('1 hour left'));
    expect(shown('Torch')).toContain('Lit');
    const told = socket.on.mock.calls.filter(([event]) => event === 'item.burning').slice(-1)[0]![1] as (data: object) => void;
    act(() => told({ characterId: 'c2', left: { torch: 5 } }));
    act(() => told({ characterId: 'c1', left: { torch: 38 } }));
    expect(shown('Torch')).toContain('38 minutes left');
    press('Put out Torch');
    await said('Torch is out.');
    expect(socket.applyItem).toHaveBeenLastCalledWith({ characterId: 'c1', light: 'out', requestId: expect.any(String) });
    // Put out half burned, it still says what is left.
    burn(undefined);
    await waitFor(() => expect(shown('Torch')).not.toContain('Lit'));
  });

  it('has a hood on a lantern that burns, and only says that it is lit where no time is counted', async () => {
    show({ rows });
    open('Lantern, hooded');
    expect(screen.queryByRole('button', { name: /^Hood/ })).toBeNull();
    burn({ enabled: true, brightRadius: 6 }, 'Lantern');
    await waitFor(() => expect(shown('Lantern, hooded')).toContain('Lit'));
    expect(shown('Lantern, hooded')).not.toContain('left');
    press('Hood down: Lantern, hooded');
    await waitFor(() => expect(socket.applyItem).toHaveBeenLastCalledWith(expect.objectContaining({ itemName: 'Lantern, hooded', light: 'hooded' })));
  });
});

describe('a feature\'s option in an item', () => {
  const giver = (items: unknown[] = []) => ({ feature: 'class:artificer:infusions', name: 'Infusions', className: 'artificer', classLevel: 2, count: 4, picked: [{ option: 'enhanced weapon', name: 'Enhanced Weapon' }], open: 0, options: [], imbue: { active: 2, items } });

  it('is put into the row from its menu through the picker, and marked and taken out where the row holds it', async () => {
    const list = vi.spyOn(api, 'getCharacterChoices').mockResolvedValue({ choices: [giver() as never] });
    const put = vi.spyOn(api, 'imbueItem').mockResolvedValue({ character: character(aldric), choice: giver() as never });
    const held = inventory.map((row) => (row.name === 'Club' ? { ...row, imbued: { feature: 'class:artificer:infusions', option: 'enhanced weapon', name: 'Enhanced Weapon', order: 1 } } : row));
    show({ choosing: true, rows: held });
    open('Longsword');
    await waitFor(() => expect(list).toHaveBeenCalled());
    await waitFor(() => expect(menu('Longsword')).toContain('Put an option in'));
    item('Put an option in');
    press('Choose Enhanced Weapon');
    await waitFor(() => expect(put).toHaveBeenLastCalledWith('c1', { feature: 'class:artificer:infusions', option: 'enhanced weapon', item: { index: 3, name: 'Longsword' } }));
    expect(screen.getByRole('button', { name: 'Club' }).closest('[data-row], li, .row')!.textContent).toContain('Enhanced Weapon');
    open('Club');
    expect(menu('Club')).toContain('Take Enhanced Weapon out');
    item('Take Enhanced Weapon out');
    await waitFor(() => expect(put).toHaveBeenLastCalledWith('c1', { feature: 'class:artificer:infusions', option: 'enhanced weapon' }));
  });

  it('names the item that lost its option over the limit, and no other', async () => {
    const at = (option: string, item: string, index: number) => ({ option, name: option, item, index });
    const list = vi.spyOn(api, 'getCharacterChoices').mockResolvedValue({ choices: [giver([at('returning weapon', 'Club', 0), at('repeating shot', 'Dart', 1)]) as never] });
    vi.spyOn(api, 'imbueItem').mockResolvedValue({ character: character(aldric), choice: giver([at('repeating shot', 'Dart', 1), at('enhanced weapon', 'Longsword', 3)]) as never });
    show({ choosing: true });
    open('Longsword');
    await waitFor(() => expect(list).toHaveBeenCalled());
    await waitFor(() => expect(menu('Longsword')).toContain('Put an option in'));
    item('Put an option in');
    press('Choose Enhanced Weapon');
    expect(await screen.findByText('Put into Longsword. Club has lost its option.')).toBeTruthy();
  });
});

describe('the owner\'s question', () => {
  it('may be asked of any item, so that it can be asked tells nothing', async () => {
    show();
    for (const name of ['Longsword', 'Odd Ring']) {
      open(name);
      expect(menu(name)).toEqual(['Ask DM', 'Edit', 'Remove']);
      item('Ask DM');
      await said(`Asked about ${name}.`);
    }
    expect(socket.askAboutItem).toHaveBeenLastCalledWith({ characterId: 'c1', inventoryIndex: 5, name: 'Odd Ring' });
    socket.askAboutItem.mockResolvedValueOnce({ ok: false, error: 'The inventory changed: open the sheet again' });
    menu('Odd Ring');
    item('Ask DM');
    await said('The inventory changed: open the sheet again.');
  });
});

describe('what the DM alone knows', () => {
  it('is never asked for by a player\'s page or a spectator\'s, nor drawn there', () => {
    for (const role of ['PLAYER', 'SPECTATOR'] as const) {
      const { container, unmount } = show({ role });
      open('Odd Ring');
      open('Club');
      expect(container.ownerDocument.body.textContent).not.toMatch(/Evasion|whispers|turns on you|Cloak of Protection|DM only/);
      expect(screen.queryByRole('button', { name: /Identify|Reveal|Lift/ })).toBeNull();
      unmount();
    }
    expect(list).not.toHaveBeenCalled();
  });

  it('leaves the page and its cache once the DM is a player', async () => {
    const queries = client();
    const { rerender, container } = show({ role: 'GM', queries });
    open('Odd Ring');
    await screen.findByText('Ring of Evasion, rare');
    rerender(page({ role: 'PLAYER', queries }));
    await waitFor(() => expect(JSON.stringify(queries.getQueryCache().getAll().map((q) => q.state.data ?? null))).not.toContain('Evasion'));
    expect(container.ownerDocument.body.textContent).not.toContain('Evasion');
  });

  it('names the true item and identifies it, the curse by the DM\'s choice', async () => {
    const identify = vi.spyOn(api, 'identifyItem').mockResolvedValue({ item: { name: 'Ring of Evasion' }, typedAttacks: [], curse: { revealed: false } });
    show({ role: 'GM' });
    open('Odd Ring');
    await screen.findByText('Ring of Evasion, rare');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Hidden curse. It whispers. Shows itself when attuned.');
    press('Identify Ring of Evasion');
    choose('How', 'The Identify spell');
    choose('Its curse', 'Keep it hidden');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Identify' }));
    await said('Ring of Evasion is identified. Its curse stays hidden.');
    expect(identify).toHaveBeenCalledExactlyOnceWith('k1', 'c1', 's1', { how: 'spell', inventoryIndex: 5, expectedName: 'Odd Ring', curseToo: false });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('is found by the name whatever its capitals, as the server finds it', async () => {
    show({ role: 'GM', rows: inventory.map((row) => (row.name === 'Club' ? { ...row, name: ' club' } : row)) });
    fireEvent.click(await screen.findByRole('button', { name: /^\s?club$/i }));
    expect(await screen.findByRole('button', { name: 'Reveal the curse of Club' })).toBeInTheDocument();
  });

  it('gives an item whose row is gone back as a new row, or forgets it after a question', async () => {
    const identify = vi.spyOn(api, 'identifyItem').mockResolvedValue({ item: { name: 'Cloak of Protection' }, typedAttacks: [{ name: 'X', note: '' }], chatError: 'Slow down' });
    const forget = vi.spyOn(api, 'forgetItemSecret').mockResolvedValue();
    show({ role: 'GM' });
    fireEvent.click(await screen.findByRole('button', { name: 'Identify Cloak of Protection' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Identify' }));
    await said('Check the numbers of X.');
    expect(identify).toHaveBeenCalledWith('k1', 'c1', 's3', { how: 'dm', asNewRow: true });
    press('Forget Cloak of Protection');
    expect(forget).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Forget' }));
    await waitFor(() => expect(forget).toHaveBeenCalledExactlyOnceWith('k1', 'c1', 's3'));
  });

  it('sets a curse by the row, changes a hidden one by its entry, and removes it last in the menu', async () => {
    const set = vi.spyOn(api, 'setItemCurse').mockResolvedValue();
    const remove = vi.spyOn(api, 'removeItemCurse').mockResolvedValue();
    show({ role: 'GM' });
    open('Longsword');
    await waitFor(() => expect(list).toHaveBeenCalled());
    expect(menu('Longsword')).toEqual(['Curse', 'Edit', 'Remove']);
    item('Curse');
    press('Save');
    expect(screen.getByText('Say what the curse does.')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'What it does' }), { target: { value: ' It hums. ' } });
    fireEvent.click(screen.getByRole('switch', { name: 'Cannot be taken off' }));
    choose('Shows itself', 'When worn or held');
    press('Save');
    await said('The curse of Longsword is set.');
    expect(set).toHaveBeenCalledExactlyOnceWith('k1', 'c1', { inventoryIndex: 3, expectedName: 'Longsword' }, { text: 'It hums.', bindsAttunement: true, bindsWearing: true, revealOn: 'equip' });
    open('Club');
    expect(menu('Club')).toEqual(['Change curse', 'Edit', 'Remove curse', 'Remove']);
    item('Remove curse');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(remove).toHaveBeenCalledExactlyOnceWith('k1', 'c1', { secretId: 's2' }));
  });

  it('reveals a hidden curse and lifts a shown one, each after a question; a refusal is said and the list read again', async () => {
    const reveal = vi.spyOn(api, 'revealItemCurse').mockRejectedValue({ response: { status: 409, data: { message: 'The inventory changed' } }, isAxiosError: true });
    const lift = vi.spyOn(api, 'liftItemCurse').mockResolvedValue();
    show({ role: 'GM' });
    open('Club');
    fireEvent.click(await screen.findByRole('button', { name: 'Reveal the curse of Club' }));
    const reads = list.mock.calls.length;
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reveal' }));
    await waitFor(() => expect(reveal).toHaveBeenCalledExactlyOnceWith('k1', 'c1', 's2', { inventoryIndex: 4, expectedName: 'Club' }));
    await said('The inventory changed.');
    await waitFor(() => expect(list.mock.calls.length).toBeGreaterThan(reads));
    open('Black Shield');
    press('Lift the curse of Black Shield');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Lift' }));
    await said('The curse of Black Shield is lifted.');
    expect(lift).toHaveBeenCalledExactlyOnceWith('k1', 'c1', { inventoryIndex: 6, expectedName: 'Black Shield' });
  });

  it('reads the list again as another DM changes it, for this character alone', async () => {
    show({ role: 'GM' });
    await waitFor(() => expect(list).toHaveBeenCalledTimes(1));
    act(() => heard.secrets({ characterId: 'other' } as never));
    expect(list).toHaveBeenCalledTimes(1);
    list.mockResolvedValue([]);
    act(() => heard.secrets({ characterId: 'c1' } as never));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Identify Cloak of Protection' })).toBeNull());
  });
});

describe('a row', () => {
  it('shows its curse to who reads the sheet, once it has shown itself', () => {
    show({ role: 'SPECTATOR', live: undefined, table: false });
    open('Black Shield');
    expect(screen.getByRole('tabpanel')).toHaveTextContent(/You cannot let go of it\.\s*The curse holds the attunement\./);
  });

  it('has three buttons at most, the others in its menu', () => {
    const live = fake({ markWeapon: vi.fn() });
    const sword = { name: 'Greatsword', equippable: true, equipped: true, requiresAttunement: true, attuned: true, charges: { max: 3, used: 0, recharge: 'dawn' } };
    const data = { ...aldric, inventory: [sword], attacks: [{ name: 'Greatsword', damageRoll: '2d6+4', attackBonus: 7, range: 5 }], features: [{ name: 'Pact of the Blade', description: '' }] };
    render(<QueryClientProvider client={client()}><Sheet character={character(data)} live={live} onRoll={() => {}} /></QueryClientProvider>);
    fireEvent.click(screen.getByRole('tab', { name: 'Inventory' }));
    open('Greatsword');
    for (const name of ['Use Greatsword', 'Attack with Greatsword', 'Pact weapon: Greatsword']) expect(screen.getByRole('button', { name })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Unattune Greatsword' })).toBeNull();
    expect(menu('Greatsword')).toEqual(['Unattune', 'Edit', 'Remove']);
    item('Unattune');
    expect(live.pickEquipment).toHaveBeenCalledWith('attuned', { index: 0, name: 'Greatsword' }, null);
  });

  it('opens for what its menu asks in it', async () => {
    // The kit's own button stands fourth: the DM has two entries of this name and a hidden curse before it.
    list.mockResolvedValue([1, 2].map((n) => ({ ...SECRETS[0], id: `k${n}`, visibleName: "Healer's Kit", rows: [{ inventoryIndex: 0, quantity: 1 }] }) as ItemSecretEntry));
    show({ role: 'GM' });
    await waitFor(() => expect(list).toHaveBeenCalled());
    await act(async () => {});
    fireEvent.contextMenu(screen.getByRole('button', { name: "Healer's Kit" }));
    item('Use on');
    expect(screen.getByRole('button', { name: "Healer's Kit" })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('combobox', { name: 'Target' })).toBeInTheDocument();
  });
});

describe('the DM looking through a player\'s eyes', () => {
  it('has "Ask DM" off, with the reason', () => {
    useTableChrome.setState({ playerPreview: true });
    try {
      show({ role: 'GM' });
      open('Club');
      press('More for Club');
      const ask = screen.getByRole('menuitem', { name: /^Ask DM/ });
      expect(ask).toBeDisabled();
      expect(ask).toHaveTextContent(PREVIEW_OFF);
      fireEvent.click(ask);
      expect(socket.askAboutItem).not.toHaveBeenCalled();
    } finally {
      useTableChrome.setState({ playerPreview: false });
    }
  });

  it('asks for none of the hidden notes and draws none', async () => {
    useTableChrome.setState({ playerPreview: true });
    try {
      show({ role: 'GM' });
      open('Club');
      await act(async () => {});
      expect(list).not.toHaveBeenCalled();
      expect(document.body.textContent).not.toContain('It turns on you.');
      expect(document.body.textContent).not.toContain('Cloak of Protection');
    } finally {
      useTableChrome.setState({ playerPreview: false });
    }
  });
});
