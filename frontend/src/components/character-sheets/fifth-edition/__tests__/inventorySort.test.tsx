/**
 * The inventory's Sort field (mock invsort): Type, Name, Weight (only where encumbrance is tracked) and Recent; Equipped always first;
 * the choice kept per sheet; under a kind's sub-header the grey line leaves the kind word out.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { FifthEditionInventoryItem } from '@/types/game-systems';
import type { ItemSummary } from '@/types/items';
import { chooseOption, optionLabels } from '@/test/select';
import { InventoryList } from '../components/InventoryList';

const api = vi.hoisted(() => ({ listCampaignItems: vi.fn(), getCampaignItem: vi.fn() }));
vi.mock('@/services/api', () => ({ api, default: api }));

const lib = (id: string, name: string, kind: string): ItemSummary => ({ id, name, kind, subtype: null, armorClass: null, damage: null, properties: [], updatedAt: '2026-12-14T00:00:00.000Z', baseItemId: null, requiresAttunement: false, rarity: null } as unknown as ItemSummary);
const LIBRARY = [lib('heal', 'Potion of Healing', 'potion'), lib('bag', 'Bag of Holding', 'wondrous')];

const ROWS: FifthEditionInventoryItem[] = [
  { name: 'Rope', kind: 'gear', weight: 10, quantity: 1 },
  { name: 'Potion of Healing', kind: 'potion', libraryItemId: 'heal', quantity: 2, weight: 0.5 },
  { name: 'Bag of Holding', kind: 'wondrous', libraryItemId: 'bag', quantity: 1, weight: 15, equipped: true, equippable: true },
  { name: 'Lucky Coin', quantity: 1, weight: 0.02 },
];

const wrap = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const groupLabels = () => [...document.querySelectorAll('[data-inventory-group]')].map((g) => g.getAttribute('data-inventory-group'));
const rowNames = (group: string) => [...document.querySelectorAll(`[data-inventory-group="${group}"] [data-item-row] .library-row-name`)].map((n) => n.textContent);
const sortField = () => screen.getByRole('combobox', { name: 'Sort inventory' });

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  api.listCampaignItems.mockResolvedValue(LIBRARY);
});

describe('the inventory Sort field', () => {
  it('starts at Type: Equipped first, the kinds after, a row with no kind under Other', () => {
    render(<InventoryList inventory={ROWS} characterId="s1" />);
    expect(groupLabels()).toEqual(['Equipped', 'Potions', 'Gear', 'Other']);
    expect(rowNames('Other')).toEqual(['Lucky Coin']);
    expect(sortField()).toHaveTextContent('Sort: Type');
  });

  it('offers Type, Name, Weight and Recent where the campaign tracks encumbrance, and no Weight where it does not', () => {
    const { unmount } = render(<InventoryList inventory={ROWS} characterId="s1" />);
    expect(optionLabels(sortField())).toEqual(['Type', 'Name', 'Weight', 'Recent']);
    unmount();
    render(<InventoryList inventory={ROWS} characterId="s1" showWeight={false} />);
    expect(optionLabels(sortField())).toEqual(['Type', 'Name', 'Recent']);
  });

  it('Name lists Equipped and then one Backpack, A to Z; Weight sorts the Backpack by row total, heaviest first', () => {
    render(<InventoryList inventory={ROWS} characterId="s1" />);
    chooseOption(sortField(), 'Name');
    expect(groupLabels()).toEqual(['Equipped', 'Backpack']);
    expect(rowNames('Backpack')).toEqual(['Lucky Coin', 'Potion of Healing', 'Rope']);
    chooseOption(sortField(), 'Weight');
    expect(rowNames('Backpack')).toEqual(['Rope', 'Potion of Healing', 'Lucky Coin']);
    chooseOption(sortField(), 'Recent');
    expect(rowNames('Backpack')).toEqual(['Rope', 'Potion of Healing', 'Lucky Coin']);
  });

  it('keeps the choice for the sheet on this device, and a kept Weight reads as Type where encumbrance is off', () => {
    const first = render(<InventoryList inventory={ROWS} characterId="s1" />);
    chooseOption(sortField(), 'Name');
    first.unmount();
    const again = render(<InventoryList inventory={ROWS} characterId="s1" />);
    expect(sortField()).toHaveTextContent('Sort: Name');
    expect(groupLabels()).toEqual(['Equipped', 'Backpack']);
    again.unmount();
    window.localStorage.setItem('mistwarden.inventorySort.s1', 'weight');
    render(<InventoryList inventory={ROWS} characterId="s1" showWeight={false} />);
    expect(sortField()).toHaveTextContent('Sort: Type');
    expect(groupLabels()).toEqual(['Equipped', 'Potions', 'Gear', 'Other']);
  });

  it('shows an equipped item only under Equipped, in every sort', () => {
    render(<InventoryList inventory={ROWS} characterId="s1" />);
    for (const sort of ['Type', 'Name', 'Weight', 'Recent']) {
      chooseOption(sortField(), sort);
      expect(screen.getAllByText('Bag of Holding')).toHaveLength(1);
      expect(groupLabels()[0]).toBe('Equipped');
    }
  });
});

describe('the kind word in the grey line', () => {
  it('is left out under the kind\'s sub-header and stays under Equipped and in the Name sort', async () => {
    wrap(<InventoryList inventory={ROWS} campaignId="c1" characterId="s1" />);
    // Bag of Holding is equipped: the kind word stays there.
    await waitFor(() => expect(within(document.querySelector('[data-inventory-group="Equipped"]') as HTMLElement).getByText('Wondrous item')).toBeInTheDocument());
    const potions = document.querySelector('[data-inventory-group="Potions"]') as HTMLElement;
    expect(within(potions).getByText('Potion of Healing')).toBeInTheDocument();
    expect(within(potions).queryByText('Potion')).toBeNull();
    chooseOption(sortField(), 'Name');
    await waitFor(() => expect(within(document.querySelector('[data-inventory-group="Backpack"]') as HTMLElement).getByText('Potion')).toBeInTheDocument());
  });
});
