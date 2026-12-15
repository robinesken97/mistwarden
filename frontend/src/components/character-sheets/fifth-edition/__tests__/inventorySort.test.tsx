/**
 * The inventory's Sort field (mock invsort): Type, Name, Weight (only where encumbrance is tracked) and Recent; what is in use stays in its group;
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
  it('starts at Type: a group a kind, a row with no kind under Other', () => {
    render(<InventoryList inventory={ROWS} characterId="s1" />);
    expect(groupLabels()).toEqual(['Potions', 'Wondrous items', 'Gear', 'Other']);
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

  it('Name lists one group, A to Z; Weight sorts it by row total, heaviest first', () => {
    render(<InventoryList inventory={ROWS} characterId="s1" />);
    chooseOption(sortField(), 'Name');
    expect(groupLabels()).toEqual(['All items']);
    expect(rowNames('All items')).toEqual(['Bag of Holding', 'Lucky Coin', 'Potion of Healing', 'Rope']);
    chooseOption(sortField(), 'Weight');
    expect(rowNames('All items')).toEqual(['Bag of Holding', 'Rope', 'Potion of Healing', 'Lucky Coin']);
    chooseOption(sortField(), 'Recent');
    expect(rowNames('All items')).toEqual(['Rope', 'Potion of Healing', 'Bag of Holding', 'Lucky Coin']);
  });

  it('keeps the choice for the sheet on this device, and a kept Weight reads as Type where encumbrance is off', () => {
    const first = render(<InventoryList inventory={ROWS} characterId="s1" />);
    chooseOption(sortField(), 'Name');
    first.unmount();
    const again = render(<InventoryList inventory={ROWS} characterId="s1" />);
    expect(sortField()).toHaveTextContent('Sort: Name');
    expect(groupLabels()).toEqual(['All items']);
    again.unmount();
    window.localStorage.setItem('mistwarden.inventorySort.s1', 'weight');
    render(<InventoryList inventory={ROWS} characterId="s1" showWeight={false} />);
    expect(sortField()).toHaveTextContent('Sort: Type');
    expect(groupLabels()).toEqual(['Potions', 'Wondrous items', 'Gear', 'Other']);
  });

  it('lists an item in use once, under its own kind, in every sort', () => {
    render(<InventoryList inventory={ROWS} characterId="s1" />);
    for (const sort of ['Type', 'Name', 'Weight', 'Recent']) {
      chooseOption(sortField(), sort);
      expect(screen.getAllByText('Bag of Holding')).toHaveLength(1);
      expect(groupLabels()).not.toContain('Equipped');
    }
  });
});

describe('the kind word in the grey line', () => {
  it('is left out under the kind\'s sub-header and stays in the Name sort', async () => {
    wrap(<InventoryList inventory={ROWS} campaignId="c1" characterId="s1" />);
    const group = (label: string) => within(document.querySelector(`[data-inventory-group="${label}"]`) as HTMLElement);
    expect(group('Potions').getByText('Potion of Healing')).toBeInTheDocument();
    expect(group('Potions').queryByText('Potion')).toBeNull();
    chooseOption(sortField(), 'Name');
    await waitFor(() => expect(group('All items').getByText('Potion')).toBeInTheDocument());
    expect(group('All items').getByText('Wondrous item')).toBeInTheDocument();
  });
});
