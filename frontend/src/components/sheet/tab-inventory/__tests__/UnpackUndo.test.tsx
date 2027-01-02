// Added for Mistwarden on 2027-01-02.
/** A pack unpacked from its opened row, and taken back with Undo in the message, on a sheet that changes with each. */
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ToastContainer from '@/components/common/ToastContainer';
import { ToastProvider } from '@/contexts/ToastContext';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import type { FifthEditionInventoryItem } from '@/types/game-systems';
import { api } from '@/services/api';
import { character } from '../../__tests__/fixtures';
import Sheet from '../../Sheet';

let now: FifthEditionInventoryItem[] = [];
let change: (rows: FifthEditionInventoryItem[]) => void;
const refused = vi.fn();

function Table() {
  const [inventory, setInventory] = useState<FifthEditionInventoryItem[]>([{ name: "Priest's pack" }, { name: 'Candle', quantity: 1 }]);
  now = inventory;
  change = setInventory;
  const live = {
    setItemQuantity: vi.fn(),
    addItems: async (add: NonNullable<Parameters<NonNullable<SheetLive['addItems']>>[0]>) => {
      try { setInventory(add(inventory)); return true; } catch (error) { refused((error as Error).message); return false; }
    },
  } as unknown as SheetLive;
  return <Sheet character={character({ inventory }, { campaignId: null })} live={live} />;
}

async function unpack() {
  vi.spyOn(api, 'listCampaignItems').mockResolvedValue([]);
  render(<QueryClientProvider client={new QueryClient()}><ToastProvider><Table /><ToastContainer /></ToastProvider></QueryClientProvider>);
  fireEvent.click(screen.getByRole('tab', { name: 'Inventory' }));
  fireEvent.click(screen.getAllByRole('button', { name: "Priest's pack" })[0]);
  fireEvent.click(screen.getByRole('button', { name: "Unpack Priest's pack" }));
  await waitFor(() => expect(now[0].name).toBe('Backpack'));
  return screen.findByRole('button', { name: 'Undo' });
}

afterEach(() => { vi.restoreAllMocks(); refused.mockClear(); });

describe('Undo after Unpack', () => {
  it('puts the pack back together', async () => {
    const undo = await unpack();
    expect(now.find((row) => row.name === 'Candle')?.quantity).toBe(11);
    fireEvent.click(undo);
    await waitFor(() => expect(now).toEqual([{ name: "Priest's pack" }, { name: 'Candle', quantity: 1 }]));
  });

  it('says so, and changes nothing, where the inventory has changed since', async () => {
    const undo = await unpack();
    act(() => change([...now, { name: 'Shield' }]));
    fireEvent.click(undo);
    await waitFor(() => expect(refused).toHaveBeenCalledWith('The inventory has changed since. Take the things out by hand.'));
    expect(now).toHaveLength(11);
  });
});
