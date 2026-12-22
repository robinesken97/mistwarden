/**
 * An item's own actions in its opened inventory row (components/character/useItemActions.tsx): a Spell Scroll read by the
 * server, a spell cast from a staff, ammunition spent by hand and searched for. The player is told the server's answer.
 */
import { useState } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { socketClient } from '@/services/socket';
import type { FifthEditionCharacterData, FifthEditionInventoryItem } from '@/types/game-systems/fifthEdition';
import { useItemActions } from '@/components/character/useItemActions';
import { InventoryList } from '../components/InventoryList';
import type { SheetLive } from '../sheetLive';

const api = vi.hoisted(() => ({ listCampaignItems: vi.fn(), getCampaignItem: vi.fn() }));
vi.mock('@/services/api', () => ({ api, default: api }));

const ROWS: FifthEditionInventoryItem[] = [
  { name: 'Spell Scroll (Fireball)', quantity: 1 },
  { name: 'Staff of Fire', charges: { max: 10, used: 8, recharge: 'dawn' } },
  { name: 'Arrows', quantity: 1, ammoSpent: 6 },
  { name: 'Sling bullets', quantity: 0 },
];

const socket = { readScroll: vi.fn(), castFromItem: vi.fn(), recoverAmmo: vi.fn() };
const said = vi.fn(async () => {});

interface Setup { table?: boolean; campaign?: boolean; isGm?: boolean; inFight?: boolean; readOnly?: boolean; charges?: 'auto' | 'suggest' }

function Sheet({ table = true, campaign = true, isGm = false, inFight = false, readOnly, charges = 'auto' }: Setup) {
  const [data, setData] = useState({ inventory: ROWS } as unknown as FifthEditionCharacterData);
  const campaignId = campaign ? 'c1' : null;
  const actions = useItemActions({
    socket: table ? (socket as unknown as typeof socketClient) : null, characterId: 's1', campaignId, isGm, inFight, rollMode: 'normal',
    move: async (change) => { setData((sheet) => change(sheet)); return true; }, say: said, reload: () => {},
  });
  const live = readOnly ? undefined : { items: actions.items, ammoCharges: charges, useItem: vi.fn(), drinkItem: vi.fn(), setCharges: vi.fn() } as unknown as SheetLive;
  return <><InventoryList inventory={data.inventory} characterId="s1" campaignId={campaignId} live={live} />{actions.dialog}</>;
}

const show = (setup: Setup = {}) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Sheet {...setup} /></QueryClientProvider>);
const open = (name: string) => fireEvent.click(screen.getByRole('button', { name: `Details of ${name}` }));
const button = (name: string) => screen.getByRole('button', { name });
const none = (name: string | RegExp) => expect(screen.queryByRole('button', { name })).toBeNull();
const dialog = () => screen.findByRole('dialog');

beforeEach(() => {
  vi.clearAllMocks();
  api.listCampaignItems.mockResolvedValue([]);
});

describe('a Spell Scroll', () => {
  it('is read by the server once however often Read is tapped, and the dialog says the check and the cast', async () => {
    socket.readScroll.mockResolvedValue({ ok: true, outcome: 'cast', saveDc: 15, attackBonus: 7, spell: 'Fireball', level: 3, usedUp: true, check: { total: 16, dc: 13 } });
    show();
    open('Spell Scroll (Fireball)');
    none('Use Spell Scroll (Fireball)');
    fireEvent.click(button('Read Spell Scroll (Fireball)'));
    fireEvent.click(button('Read Spell Scroll (Fireball)'));
    const box = await dialog();
    expect(box).toHaveTextContent('Ability check 16 against DC 13: passed.');
    expect(box).toHaveTextContent('Fireball is cast at level 3.');
    expect(box).toHaveTextContent('Save DC 15, attack bonus +7.');
    expect(socket.readScroll).toHaveBeenCalledTimes(1);
    expect(socket.readScroll).toHaveBeenCalledWith({ characterId: 's1', itemIndex: 0, itemName: 'Spell Scroll (Fireball)' });
    expect(said).toHaveBeenCalledTimes(1);
  });

  it('says a failed check and a refusal as the server answers them', async () => {
    socket.readScroll.mockResolvedValueOnce({ ok: true, outcome: 'failed', dc: 13, spell: 'Fireball', level: 3, usedUp: true, check: { total: 9, dc: 13 } });
    show();
    open('Spell Scroll (Fireball)');
    fireEvent.click(button('Read Spell Scroll (Fireball)'));
    expect(await dialog()).toHaveTextContent('Ability check 9 against DC 13: failed. Fireball is lost and the scroll is used up.');
    fireEvent.click(within(await dialog()).getByRole('button', { name: 'Done' }));
    socket.readScroll.mockResolvedValueOnce({ ok: false, error: 'The scroll was used or moved meanwhile' });
    fireEvent.click(button('Read Spell Scroll (Fireball)'));
    expect(await dialog()).toHaveTextContent('The scroll was used or moved meanwhile.');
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
    expect(await dialog()).toHaveTextContent('It is not used up.');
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

describe('a spell from an item', () => {
  const answer = { ok: true, spell: 'Burning Hands', level: 1, charges: 1, from: 'wielder', saveDc: 13, attackBonus: 5, spent: true, left: 1, lastChargeD20: false };

  it('is cast once, with level, save DC, attack bonus and charges left; a spell with too few charges is off with the reason', async () => {
    socket.castFromItem.mockResolvedValue(answer);
    show();
    open('Staff of Fire');
    expect(button('Cast Fireball from Staff of Fire')).toBeDisabled();
    expect(screen.getByText('Needs 3 charges')).toBeInTheDocument();
    fireEvent.click(button('Cast Burning Hands from Staff of Fire'));
    fireEvent.click(button('Cast Burning Hands from Staff of Fire'));
    const box = await dialog();
    expect(box).toHaveTextContent('Burning Hands is cast at level 1. Save DC 13, attack bonus +5. 1 charge spent, 1 left.');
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

  it('has no button away from the table', () => {
    show({ campaign: false, table: false });
    open('Staff of Fire');
    none(/^Cast /);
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
    expect(screen.getByText('None left.')).toBeInTheDocument();
    none(/^Recover /);
  });

  it('is searched for after the fight, the GM at any time, and the dialog lists what came back', async () => {
    socket.recoverAmmo.mockResolvedValue({ ok: true, recovered: [{ index: 2, name: 'Arrows', count: 3 }] });
    const fighting = show({ inFight: true });
    open('Arrows');
    expect(button('Recover Arrows')).toBeDisabled();
    expect(screen.getByText('6 spent, 3 to recover. Search for it after the fight.')).toBeInTheDocument();
    fighting.unmount();
    show({ inFight: true, isGm: true });
    open('Arrows');
    open('Sling bullets');
    expect(button('Recover Sling bullets')).toBeDisabled();
    expect(screen.getByText('Nothing spent to recover yet.')).toBeInTheDocument();
    fireEvent.click(button('Recover Arrows'));
    fireEvent.click(button('Recover Arrows'));
    expect(await dialog()).toHaveTextContent('Arrows: 3 back.');
    expect(socket.recoverAmmo).toHaveBeenCalledTimes(1);
  });
});

describe('a reader of another sheet', () => {
  it('has none of these buttons', () => {
    show({ readOnly: true });
    for (const name of ['Spell Scroll (Fireball)', 'Staff of Fire', 'Arrows']) {
      const details = screen.queryByRole('button', { name: `Details of ${name}` });
      if (details) fireEvent.click(details);
    }
    none(/^(Read|Use|Cast|Spend|Recover) /);
  });
});
