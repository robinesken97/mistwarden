/**
 * A creature list sorted by challenge rating stands in one group a rating, so
 * it says apart from them how many creatures there are, and "Load more" how
 * many are still to come.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import type { CreatureTemplate } from '@/types';
import CreatureLibrary from '../CreatureLibrary';

vi.mock('@/contexts/CampaignContext', () => ({
  useOptionalCampaign: () => null,
  useCampaign: () => ({ campaign: { id: 'campaign-1', gameSystem: 'FIFTH_EDITION' }, currentMap: null, viewedMap: null }),
}));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket: null }) }));
vi.mock('@/components/assets/AssetPicker', () => ({ default: () => null }));

const api = vi.hoisted(() => ({
  listCreatures: vi.fn(),
  getSeedStatus: vi.fn(),
  listCreatureFavorites: vi.fn(),
  deleteCreature: vi.fn(),
}));
vi.mock('@/services/api', () => ({ api, default: api }));

const statBlock = { ac: 12, speed: '30 ft.', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } };

function creature(over: Partial<CreatureTemplate>): CreatureTemplate {
  return {
    id: 'c1', name: 'Boss Bat', source: 'custom', challengeRating: '1', imageUrl: null, statBlock,
    size: { width: 1, height: 1 }, disposition: 'hostile', displayMode: 'pog', campaignId: 'campaign-1',
    ...over,
  } as unknown as CreatureTemplate;
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  localStorage.setItem('mistwarden.librarySort.creatures', 'up');
  api.getSeedStatus.mockResolvedValue({ srdCount: 1 });
  api.listCreatureFavorites.mockResolvedValue({ favoriteIds: [], creatures: [] });
});

const two = [creature({}), creature({ id: 'srd1', name: 'Goblin', source: 'srd' })];

describe('a list sorted by challenge rating', () => {
  it('says how many there are in all, and how many "Load more" still brings', async () => {
    api.listCreatures.mockResolvedValue({ creatures: two, total: 40 });
    render(<CreatureLibrary isOpen onClose={() => {}} />);
    expect(await screen.findByText('40 creatures in all')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Load more, 38 left' })).toBeInTheDocument();
  });

  it('says one creature as one', async () => {
    api.listCreatures.mockResolvedValue({ creatures: [two[0]], total: 1 });
    render(<CreatureLibrary isOpen onClose={() => {}} />);
    expect(await screen.findByText('1 creature in all')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Load more/ })).toBeNull();
  });
});

describe('the library opened again', () => {
  it('shows what was changed meanwhile, and a creature left as it was in the same row', async () => {
    api.listCreatures.mockResolvedValueOnce({ creatures: two, total: 2 });
    const { rerender } = render(<CreatureLibrary isOpen onClose={() => {}} />);
    await screen.findByText('Goblin');
    rerender(<CreatureLibrary isOpen={false} onClose={() => {}} />);
    let answer: (value: unknown) => void = () => undefined;
    api.listCreatures.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    rerender(<CreatureLibrary isOpen onClose={() => {}} />);
    const again = screen.getByText('Goblin');
    await act(async () => answer({ creatures: structuredClone([{ ...two[0], name: 'Boss Bat the Elder' }, two[1]]), total: 2 }));
    expect(screen.getByText('Boss Bat the Elder')).toBeInTheDocument();
    expect(screen.queryByText('Boss Bat')).toBeNull();
    expect(screen.getByText('Goblin')).toBe(again);
  });
});
