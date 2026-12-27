/**
 * An item's own actions in its opened row of the Inventory tab (components/character/useItemActions.tsx): a Spell Scroll read by the
 * server, a spell cast from a staff, ammunition spent by hand and searched for. The player is told the server's answer.
 */
import { useState } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, renderHook, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { socketClient } from '@/services/socket';
import type { FifthEditionCharacterData, FifthEditionInventoryItem } from '@/types/game-systems/fifthEdition';
import { useItemActions, type TellItemCast } from '@/components/character/useItemActions';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import { character } from '../../__tests__/fixtures';
import SheetUnderTest from '../../Sheet';

const api = vi.hoisted(() => ({ listCampaignItems: vi.fn(), getCampaignItem: vi.fn(), listCampaignSpells: vi.fn(), getCampaignSpell: vi.fn() }));
vi.mock('@/services/api', () => ({ api, default: api }));

const ROWS: FifthEditionInventoryItem[] = [
  { name: 'Spell Scroll (Fireball)', quantity: 1 },
  { name: 'Staff of Fire', charges: { max: 10, used: 8, recharge: 'dawn' } },
  { name: 'Arrows', quantity: 1, ammoSpent: 6 },
  { name: 'Sling bullets', quantity: 0 },
];

const SPELLS = [
  { id: 'fb', name: 'Fireball', level: 3, damage: '8d6 fire', saveAbility: 'dexterity', higherLevel: '1d6' },
  { id: 'bh', name: 'Burning Hands', level: 1, damage: '3d6 fire', saveAbility: 'dexterity', higherLevel: '1d6' },
];
const rolled = vi.fn();
const useItem = vi.fn();

const socket = { readScroll: vi.fn(), castFromItem: vi.fn(), recoverAmmo: vi.fn() };
const said = vi.fn(async () => {});

interface Setup { table?: boolean; campaign?: boolean; isGm?: boolean; inFight?: boolean; readOnly?: boolean; charges?: 'auto' | 'suggest'; rows?: FifthEditionInventoryItem[]; slow?: boolean; filed?: { characterName: string }; typedRoll?: () => Promise<{ total: number } | null>; tell?: TellItemCast }

function Harness({ table = true, campaign = true, isGm = false, inFight = false, readOnly, charges = 'auto', rows = ROWS, slow, filed, typedRoll, tell }: Setup) {
  const [data, setData] = useState({ inventory: rows } as unknown as FifthEditionCharacterData);
  const campaignId = campaign ? 'c1' : null;
  const actions = useItemActions({
    socket: table ? (socket as unknown as typeof socketClient) : null, characterId: 's1', campaignId, isGm, inFight, rollMode: 'normal',
    // `slow`: shown at once as the sheet shows it, the save never answering.
    sheet: { ...data, level: 5, spellcasting: { ability: 'intelligence' } } as unknown as FifthEditionCharacterData, filed, typedRoll, onRoll: rolled, tell,
    move: (change) => { setData((sheet) => change(sheet)); return slow ? new Promise<boolean>(() => {}) : Promise.resolve(true); }, say: said, reload: () => {},
  });
  const live = readOnly ? undefined : { items: actions.items, ammoCharges: charges, useItem, drinkItem: vi.fn(), setCharges: vi.fn() } as unknown as SheetLive;
  return <><SheetUnderTest character={character(data, { id: 's1', campaignId })} live={live} />{actions.dialog}</>;
}

const show = (setup: Setup = {}) => {
  const view = render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Harness {...setup} /></QueryClientProvider>);
  fireEvent.click(screen.getByRole('tab', { name: 'Inventory' }));
  return view;
};
const open = (name: string) => fireEvent.click(screen.getAllByRole('button', { name })[0]);
const button = (name: string) => screen.getByRole('button', { name });
const none = (name: string | RegExp) => expect(screen.queryByRole('button', { name })).toBeNull();
const dialog = () => screen.findByRole('dialog');

beforeEach(() => {
  vi.clearAllMocks();
  api.listCampaignItems.mockResolvedValue([]);
  api.listCampaignSpells.mockResolvedValue(SPELLS);
});

describe('a Spell Scroll', () => {
  it('is read by the server once however often Read is tapped, and the dialog is a cast head with the check and the die', async () => {
    socket.readScroll.mockResolvedValue({ ok: true, outcome: 'cast', saveDc: 15, attackBonus: 7, spell: 'Fireball', level: 3, usedUp: true, check: { total: 16, dc: 13 } });
    show();
    open('Spell Scroll (Fireball)');
    none('Use Spell Scroll (Fireball)');
    fireEvent.click(button('Read Spell Scroll (Fireball)'));
    fireEvent.click(button('Read Spell Scroll (Fireball)'));
    const box = await dialog();
    expect(box).toHaveTextContent(/Fireball ?3rd level/);
    await waitFor(() => expect(box).toHaveTextContent(/DC 15 ?DEX/));
    // Fireball makes no attack: the scroll's attack bonus is not shown.
    expect(box).not.toHaveTextContent('to hit');
    expect(box).toHaveTextContent(/INT check 16 vs DC 13 ?Success/);
    expect(box).toHaveTextContent('The scroll is used up.');
    // The check line: the dice beside what was rolled, the target beside the DC.
    const line = box.querySelector('[data-cast-check]')!;
    expect(line.querySelector('.lucide-dices')).not.toBeNull();
    expect(line.querySelector('[data-dc] [aria-hidden]')).not.toBeNull();
    fireEvent.click(within(box).getByRole('button', { name: 'Roll damage 8d6 fire for Fireball' }));
    expect(rolled).toHaveBeenCalledWith('8d6', 'Fireball Damage (3rd level)', [{ expression: '8d6', type: 'fire' }]);
    expect(socket.readScroll).toHaveBeenCalledTimes(1);
    expect(socket.readScroll).toHaveBeenCalledWith({ characterId: 's1', itemIndex: 0, itemName: 'Spell Scroll (Fireball)' });
    expect(said).toHaveBeenCalledTimes(1);
  });

  const check = { ok: true, outcome: 'check', dc: 13, spell: 'Fireball', level: 3, usedUp: false };

  it('with real dice has the server roll nothing, asks for the d20 and sends the total', async () => {
    socket.readScroll.mockResolvedValueOnce(check).mockResolvedValueOnce({ ok: true, outcome: 'failed', dc: 13, spell: 'Fireball', level: 3, usedUp: true, check: { total: 9, dc: 13 } });
    const typedRoll = vi.fn(async () => ({ total: 9 }));
    show({ typedRoll });
    open('Spell Scroll (Fireball)');
    fireEvent.click(button('Read Spell Scroll (Fireball)'));
    await dialog();
    expect(typedRoll).toHaveBeenCalledWith(expect.stringMatching(/^1d20[+-]?\d*$/), 'Reading check, DC 13', expect.anything());
    expect(socket.readScroll.mock.calls.map(([sent]) => [sent.byHand, sent.typed])).toEqual([[true, undefined], [undefined, { total: 9 }]]);
  });

  it('leaves the scroll where the window for the check is closed', async () => {
    socket.readScroll.mockResolvedValue(check);
    show({ typedRoll: vi.fn(async () => null) });
    open('Spell Scroll (Fireball)');
    fireEvent.click(button('Read Spell Scroll (Fireball)'));
    await waitFor(() => expect(button('Read Spell Scroll (Fireball)')).toBeEnabled());
    expect(socket.readScroll).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('sends how the page files its rolls', async () => {
    socket.readScroll.mockResolvedValue({ ok: false, error: 'No' });
    show({ filed: { characterName: 'Mira' } });
    open('Spell Scroll (Fireball)');
    fireEvent.click(button('Read Spell Scroll (Fireball)'));
    await dialog();
    expect(socket.readScroll).toHaveBeenCalledWith(expect.objectContaining({ roll: { characterName: 'Mira' } }));
  });

  it('says a failed check and a refusal under the same head', async () => {
    socket.readScroll.mockResolvedValueOnce({ ok: true, outcome: 'failed', dc: 13, spell: 'Fireball', level: 3, usedUp: true, check: { total: 9, dc: 13 } });
    show();
    open('Spell Scroll (Fireball)');
    fireEvent.click(button('Read Spell Scroll (Fireball)'));
    expect(await dialog()).toHaveTextContent(/INT check 9 vs DC 13 ?Fail ?Fireball is lost and the scroll is used up\./);
    expect(within(await dialog()).queryByRole('button', { name: /^Roll / })).toBeNull();
    fireEvent.click(within(await dialog()).getByRole('button', { name: 'Done' }));
    socket.readScroll.mockResolvedValueOnce({ ok: false, error: 'The scroll was used or moved meanwhile' });
    fireEvent.click(button('Read Spell Scroll (Fireball)'));
    expect(await dialog()).toHaveTextContent('The scroll was used or moved meanwhile.');
    expect(await dialog()).toHaveTextContent('Fireball');
    expect(said).toHaveBeenCalledTimes(1);
  });

  it('says that a lost answer leaves it open, and sends nothing again', async () => {
    socket.readScroll.mockResolvedValue({ ok: false, error: 'No answer from the server.', local: true });
    show();
    open('Spell Scroll (Fireball)');
    fireEvent.click(button('Read Spell Scroll (Fireball)'));
    expect(await dialog()).toHaveTextContent('No answer from the server. Check the inventory before you try again.');
    expect(socket.readScroll).toHaveBeenCalledTimes(1);
  });

  it('off the class list stays; the GM alone may read it anyway', async () => {
    socket.readScroll.mockResolvedValue({ ok: true, outcome: 'unintelligible', spell: 'Fireball', level: 3, usedUp: false });
    const player = show();
    open('Spell Scroll (Fireball)');
    fireEvent.click(button('Read Spell Scroll (Fireball)'));
    expect(await dialog()).toHaveTextContent(/Cannot read ?Fireball is not on the reader's class list, so the scroll cannot be read\. It is not used up\./);
    none('Read anyway');
    player.unmount();
    show({ isGm: true });
    open('Spell Scroll (Fireball)');
    fireEvent.click(button('Read Spell Scroll (Fireball)'));
    fireEvent.click(within(await dialog()).getByRole('button', { name: 'Read anyway' }));
    await waitFor(() => expect(socket.readScroll).toHaveBeenLastCalledWith({ characterId: 's1', itemIndex: 0, itemName: 'Spell Scroll (Fireball)', onClassList: true }));
  });

  it('stays Use without a campaign, the check left to the table', () => {
    show({ campaign: false, table: false });
    open('Spell Scroll (Fireball)');
    expect(button('Use Spell Scroll (Fireball)')).toBeEnabled();
    expect(screen.getByText('Whether you can read it is up to the table.')).toBeInTheDocument();
    none(/^Read /);
  });

  it('of a campaign away from the table cannot be used up', () => {
    show({ table: false });
    open('Spell Scroll (Fireball)');
    none(/^(Read|Use) /);
    expect(screen.getByText('Read it at the table.')).toBeInTheDocument();
  });
});

describe('an item with charges named like a scroll', () => {
  it('keeps the Use that spends a charge and has no button that removes it', () => {
    show({ rows: [{ name: 'Scroll of Sending', quantity: 1, charges: { max: 3, used: 0, recharge: 'dawn' } }] });
    open('Scroll of Sending');
    fireEvent.click(button('Use Scroll of Sending'));
    expect(useItem).toHaveBeenCalledWith(0, 'Scroll of Sending', 1, true);
    none(/^Read /);
  });
});

describe('a spell from an item', () => {
  const answer = { ok: true, spell: 'Burning Hands', level: 1, charges: 1, from: 'wielder', saveDc: 13, attackBonus: 5, spent: true, left: 1, lastChargeD20: false };

  it('is cast once, with level, save DC and charges left; a spell with too few charges is off with the reason', async () => {
    socket.castFromItem.mockResolvedValue(answer);
    show();
    open('Staff of Fire');
    expect(button('Cast Fireball from Staff of Fire')).toBeDisabled();
    expect(screen.getByText(/needs 3 charges/)).toBeInTheDocument();
    fireEvent.click(button('Cast Burning Hands from Staff of Fire'));
    fireEvent.click(button('Cast Burning Hands from Staff of Fire'));
    const box = await dialog();
    expect(box).toHaveTextContent(/Burning Hands ?1st level/);
    await waitFor(() => expect(box).toHaveTextContent(/DC 13 ?DEX/));
    expect(box).toHaveTextContent('1 charge spent, 1 left.');
    expect(within(box).getByRole('button', { name: 'Roll damage 3d6 fire for Burning Hands' })).toBeEnabled();
    expect(socket.castFromItem).toHaveBeenCalledTimes(1);
    expect(socket.castFromItem).toHaveBeenCalledWith({ characterId: 's1', itemIndex: 1, itemName: 'Staff of Fire', spell: 'Burning Hands' });
  });

  it('asks first under Suggest, and Just cast spends nothing', async () => {
    socket.castFromItem.mockResolvedValue({ ...answer, spent: false, left: 2 });
    show({ charges: 'suggest' });
    open('Staff of Fire');
    fireEvent.click(button('Cast Burning Hands from Staff of Fire'));
    expect(socket.castFromItem).not.toHaveBeenCalled();
    fireEvent.click(button('Just cast'));
    expect(await dialog()).toHaveTextContent('No charge was taken, 2 left.');
    expect(socket.castFromItem).toHaveBeenCalledWith({ characterId: 's1', itemIndex: 1, itemName: 'Staff of Fire', spell: 'Burning Hands', spend: false });
  });

  it('has no plain Use beside its Cast rows, only Charges by hand; away from the table Use stays', () => {
    const table = show();
    open('Staff of Fire');
    none(/^Use Staff of Fire/);
    expect(screen.getByRole('button', { name: 'Staff of Fire: charge 1 of 10' })).toBeEnabled();
    table.unmount();
    show({ campaign: false, table: false });
    open('Staff of Fire');
    expect(screen.getByRole('button', { name: /^Use Staff of Fire/ })).toBeEnabled();
  });

  it('has no button away from the table', () => {
    show({ campaign: false, table: false });
    open('Staff of Fire');
    none(/^Cast /);
  });
});

describe('a cast from an item where the character has a token on the map', () => {
  const cast = { ok: true, outcome: 'cast', saveDc: 15, attackBonus: 7, spell: 'Fireball', level: 3, usedUp: true };
  /** The server takes it: what the item spends follows. */
  const taken = () => vi.fn<TellItemCast>(async ({ run }) => { await run(); return true; });
  const readIt = () => { open('Spell Scroll (Fireball)'); fireEvent.click(button('Read Spell Scroll (Fireball)')); fireEvent.click(button('Read Spell Scroll (Fireball)')); };

  it('is told to the server before a charge is taken, once, and the chat has no second line', async () => {
    socket.castFromItem.mockResolvedValue({ ok: true, spell: 'Burning Hands', level: 1, charges: 1, spent: true, left: 1, saveDc: 15, attackBonus: 7, lastChargeD20: false });
    const tell = taken();
    show({ tell });
    open('Staff of Fire');
    fireEvent.click(button('Cast Burning Hands from Staff of Fire'));
    fireEvent.click(button('Cast Burning Hands from Staff of Fire'));
    expect(await dialog()).toHaveTextContent('1 charge spent');
    expect(tell).toHaveBeenCalledTimes(1);
    expect(tell).toHaveBeenCalledWith(expect.objectContaining({ item: 'Staff of Fire', spell: { name: 'Burning Hands', level: 1 }, castFrom: 'item' }));
    expect(tell.mock.invocationCallOrder[0]).toBeLessThan(socket.castFromItem.mock.invocationCallOrder[0]);
    expect(socket.castFromItem).toHaveBeenCalledTimes(1);
    expect(said).not.toHaveBeenCalled();
  });

  it('is told at the level its charges give, and the server is asked for as many', async () => {
    socket.castFromItem.mockResolvedValue({ ok: true, spell: 'Magic Missile', level: 3, charges: 3, spent: true, left: 4, lastChargeD20: false });
    const tell = taken();
    const cast = renderHook(() => useItemActions({
      socket: socket as unknown as typeof socketClient, characterId: 's1', campaignId: 'c1', isGm: false, inFight: false, rollMode: 'normal', onRoll: rolled, tell, say: said, reload: () => {},
      sheet: { inventory: [{ name: 'Wand of Magic Missiles', charges: { max: 7, used: 0, recharge: 'dawn' } }] } as unknown as FifthEditionCharacterData, move: () => Promise.resolve(true),
    })).result.current.items!.table!.cast;
    act(() => cast(0, 'Wand of Magic Missiles', 'Magic Missile', undefined, 3));
    await waitFor(() => expect(socket.castFromItem).toHaveBeenCalledWith({ characterId: 's1', itemIndex: 0, itemName: 'Wand of Magic Missiles', spell: 'Magic Missile', charges: 3 }));
    expect(tell).toHaveBeenCalledWith(expect.objectContaining({ item: 'Wand of Magic Missiles', spell: { name: 'Magic Missile', level: 3 }, castFrom: 'item' }));
  });

  it('spends nothing where the server refuses it, and what is pressed later in the bar still casts', async () => {
    socket.castFromItem.mockResolvedValue({ ok: true, spell: 'Burning Hands', level: 1, charges: 1, spent: true, left: 1, saveDc: 15, attackBonus: 7, lastChargeD20: false });
    socket.readScroll.mockResolvedValue({ ...cast, usedUp: false });
    const tell = vi.fn<TellItemCast>(async () => false);
    show({ tell });
    readIt();
    await waitFor(() => expect(tell).toHaveBeenCalledWith(expect.objectContaining({ item: 'Spell Scroll (Fireball)', spell: { name: 'Fireball', level: 3 }, castFrom: 'scroll' })));
    expect(socket.readScroll.mock.calls.map(([sent]) => sent.look)).toEqual([true]);
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(button('Read Spell Scroll (Fireball)')).toBeEnabled());
    socket.readScroll.mockResolvedValue(cast);
    await act(async () => { await tell.mock.calls[0][0].run(); });
    expect(socket.readScroll.mock.calls.map(([sent]) => sent.look)).toEqual([true, undefined]);
    expect(await dialog()).toHaveTextContent('The scroll is used up.');
  });

  it('writes no chat line while a creature is still picked for it, and writes it where the pick is put away', async () => {
    socket.readScroll.mockImplementation(async (sent) => (sent.look ? { ok: true, outcome: 'check', dc: 13, spell: 'Remove Curse', level: 3, usedUp: false } : { ...cast, spell: 'Remove Curse', check: { total: 16, dc: 13 } }));
    const tell = vi.fn<TellItemCast>(async () => false);
    show({ tell, rows: [{ name: 'Spell Scroll (Remove Curse)', quantity: 1 }] });
    open('Spell Scroll (Remove Curse)');
    fireEvent.click(button('Read Spell Scroll (Remove Curse)'));
    fireEvent.click(button('Read Spell Scroll (Remove Curse)'));
    await waitFor(() => expect(tell).toHaveBeenCalledTimes(1));
    expect(said).not.toHaveBeenCalled();
    act(() => tell.mock.calls[0][0].dropped!());
    expect(said).toHaveBeenCalledTimes(1);
  });

  it('is told for a scroll with a check once the check is passed, and not where it fails', async () => {
    const tell = taken();
    socket.readScroll.mockImplementation(async (sent) => (sent.look ? { ok: true, outcome: 'check', dc: 13, spell: 'Fireball', level: 3, usedUp: false } : { ...cast, check: { total: 16, dc: 13 } }));
    show({ tell });
    readIt();
    expect(await dialog()).toHaveTextContent('The scroll is used up.');
    await waitFor(() => expect(tell).toHaveBeenCalledTimes(1));
    expect(socket.readScroll).toHaveBeenCalledTimes(2);
    expect(said).not.toHaveBeenCalled();
    socket.readScroll.mockImplementation(async (sent) => ({ ok: true, outcome: sent.look ? 'check' : 'failed', dc: 13, spell: 'Fireball', level: 3, usedUp: !sent.look, ...(!sent.look && { check: { total: 9, dc: 13 } }) }));
    fireEvent.click(button('Done'));
    fireEvent.click(button('Read Spell Scroll (Fireball)'));
    expect(await dialog()).toHaveTextContent('Fireball is lost');
    expect(tell).toHaveBeenCalledTimes(1);
    expect(said).toHaveBeenCalledTimes(1);
  });

  it('leaves the chat line of a scroll used up by its check where the server then refuses the cast', async () => {
    const tell = vi.fn<TellItemCast>(async () => false);
    socket.readScroll.mockImplementation(async (sent) => (sent.look ? { ok: true, outcome: 'check', dc: 13, spell: 'Fireball', level: 3, usedUp: false } : { ...cast, check: { total: 16, dc: 13 } }));
    show({ tell });
    readIt();
    expect(await dialog()).toHaveTextContent('The scroll is used up.');
    await waitFor(() => expect(said).toHaveBeenCalledTimes(1));
    expect(tell).toHaveBeenCalledTimes(1);
  });
});

describe('ammunition', () => {
  it('is spent by hand once per tap and stops at none with the reason', async () => {
    show({ campaign: false, table: false });
    open('Arrows');
    fireEvent.click(button('Spend one of Arrows'));
    fireEvent.click(button('Spend one of Arrows'));
    expect(await screen.findByText('7 spent, 3 to recover.')).toBeInTheDocument();
    expect(button('Spend one of Arrows')).toBeDisabled();
    none(/^Recover /);
  });

  it('counts two quick taps as two, the first save still out', () => {
    show({ campaign: false, table: false, slow: true, rows: [{ name: 'Arrows', quantity: 5 }] });
    open('Arrows');
    fireEvent.click(button('Spend one of Arrows'));
    fireEvent.click(button('Spend one of Arrows'));
    expect(screen.getByText('2 spent, 1 to recover.')).toBeInTheDocument();
  });

  it('is searched for after the fight, the GM at any time, and the dialog lists what came back', async () => {
    socket.recoverAmmo.mockResolvedValue({ ok: true, recovered: [{ index: 2, name: 'Arrows', count: 3 }] });
    const fighting = show({ inFight: true });
    open('Arrows');
    expect(button('Recover Arrows')).toBeDisabled();
    expect(screen.getByText('6 spent, 3 to recover. Search for it after the fight.')).toBeInTheDocument();
    fighting.unmount();
    show({ inFight: true, isGm: true });
    open('Sling bullets');
    expect(button('Recover Sling bullets')).toBeDisabled();
    expect(screen.getByText('Nothing spent to recover yet.')).toBeInTheDocument();
    open('Arrows');
    fireEvent.click(button('Recover Arrows'));
    fireEvent.click(button('Recover Arrows'));
    expect(await dialog()).toHaveTextContent('Arrows: 3 back.');
    expect(socket.recoverAmmo).toHaveBeenCalledTimes(1);
  });
});

describe('a request that is out', () => {
  it.each([
    ['Spell Scroll (Fireball)', 'Read Spell Scroll (Fireball)', 'readScroll'],
    ['Staff of Fire', 'Cast Burning Hands from Staff of Fire', 'castFromItem'],
    ['Arrows', 'Recover Arrows', 'recoverAmmo'],
  ] as const)('shows %s busy on its button until the server answers', (row, name, call) => {
    socket[call].mockReturnValue(new Promise(() => {}));
    show();
    open(row);
    expect(button(name)).not.toHaveAttribute('aria-busy');
    fireEvent.click(button(name));
    expect(button(name)).toHaveAttribute('aria-busy', 'true');
    expect(button(name)).toBeDisabled();
  });
});

describe('a reader of another sheet', () => {
  it('has none of these buttons', () => {
    show({ readOnly: true });
    for (const name of ['Spell Scroll (Fireball)', 'Staff of Fire', 'Arrows']) {
      const details = screen.queryAllByRole('button', { name })[0];
      if (details) fireEvent.click(details);
    }
    none(/^(Read|Use|Cast|Spend|Recover) /);
  });
});
