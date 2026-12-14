// Added for Mistwarden on 2026-12-14.
/** The Equipment slots rule on the 5E sheet, one test per mode: Auto takes off and says so, Suggest asks in the row, By hand only warns. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import type { Character } from '@/types';
import type { FifthEditionCharacterData, FifthEditionInventoryItem } from '@/types/game-systems/fifthEdition';
import { useSheetActions } from '../useSheetActions';
import { InventoryList } from '@/components/character-sheets/fifth-edition/components/InventoryList';

const mocks = vi.hoisted(() => ({ getCharacter: vi.fn(), updateCharacter: vi.fn() }));
vi.mock('@/services/api', () => ({ api: { getCharacter: mocks.getCharacter, updateCharacter: mocks.updateCharacter } }));

const score = { score: 10, modifier: 0 };
const sheet = (inventory: FifthEditionInventoryItem[]): FifthEditionCharacterData => ({
  characterName: 'Test', class: 'Fighter', level: 3, race: 'Human', proficiencyBonus: 2,
  stats: { strength: score, dexterity: score, constitution: score, intelligence: score, wisdom: score, charisma: score },
  hp: { maximum: 20, current: 20, temporary: 0 }, inventory,
});

beforeEach(() => { mocks.getCharacter.mockReset(); mocks.updateCharacter.mockReset(); });

describe('Equipment slots at Auto', () => {
  it('takes the shield off when the greatsword is equipped, and says so on the sheet', async () => {
    let stored = sheet([{ name: 'Shield', equipped: true }, { name: 'Greatsword' }]);
    mocks.getCharacter.mockImplementation(async () => ({ character: { id: 'c1', data: stored, updatedAt: 'v1' } }));
    mocks.updateCharacter.mockImplementation(async (_id: string, body: { data: FifthEditionCharacterData }) => {
      stored = body.data;
      return { character: { id: 'c1', data: stored, updatedAt: 'v2' } };
    });
    const character = { id: 'c1', userId: 'u', campaignId: 'camp', updatedAt: 'v1', data: stored } as unknown as Character;
    const hook = renderHook(() => useSheetActions({
      character, setCharacter: vi.fn(), canEdit: true, isGm: false, logLine: vi.fn().mockResolvedValue(true),
      campaign: { id: 'camp', automation: { equipSlots: 'auto' } } as never,
    }));
    const live = () => hook.result.current.sheetProps.live!;
    expect(live().equipSlots).toBe('auto');
    act(() => live().toggleItemStatus(1, 'Greatsword', 'equip'));
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(stored.inventory).toEqual([{ name: 'Shield', equipped: false }, { name: 'Greatsword', equipped: true }]);
    expect(live().equipNote).toBe('Shield taken off: Greatsword needs both hands');
    render(<InventoryList live={live()} inventory={stored.inventory} />);
    expect(screen.getByText('Shield taken off: Greatsword needs both hands')).toBeInTheDocument();
  });
});

describe('Equipment slots at Suggest', () => {
  const inventory = [{ name: 'Shield', equipped: true }, { name: 'Greatsword' }];
  it('asks in the row first, and Take off equips and takes off', () => {
    const live = { equipSlots: 'suggest', toggleItemStatus: vi.fn(), equipTakingOff: vi.fn() };
    render(<InventoryList live={live as never} inventory={inventory} />);
    fireEvent.click(screen.getByRole('switch', { name: 'Greatsword: equipped' }));
    expect(live.toggleItemStatus).not.toHaveBeenCalled();
    expect(screen.getByText('Greatsword needs both hands. Take off the Shield?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Take off' }));
    expect(live.equipTakingOff).toHaveBeenCalledWith(1, 'Greatsword');
    expect(screen.queryByText(/Take off the Shield/)).toBeNull();
  });
  it('Cancel leaves both as they are; a row that fits equips at once', () => {
    const live = { equipSlots: 'suggest', toggleItemStatus: vi.fn(), equipTakingOff: vi.fn() };
    render(<InventoryList live={live as never} inventory={[...inventory, { name: 'Longsword' }]} />);
    fireEvent.click(screen.getByRole('switch', { name: 'Greatsword: equipped' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(live.equipTakingOff).not.toHaveBeenCalled();
    expect(live.toggleItemStatus).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('switch', { name: 'Longsword: equipped' }));
    expect(live.toggleItemStatus).toHaveBeenCalledWith(2, 'Longsword', 'equip');
  });
});

describe('Equipment slots by hand', () => {
  it('refuses nothing and warns in the badge on each row (no line of its own)', () => {
    const live = { equipSlots: 'manual', toggleItemStatus: vi.fn(), equipTakingOff: vi.fn() };
    render(<InventoryList live={live as never} inventory={[{ name: 'Leather', equipped: true }, { name: 'Chain Mail', equipped: true }, { name: 'Shield', equipped: true }, { name: 'Greatsword' }]} />);
    expect(screen.getAllByRole('img', { name: 'Two armors equipped' })).toHaveLength(2);
    expect(screen.queryByText('Two armors equipped')).toBeNull();
    fireEvent.click(screen.getAllByRole('img', { name: 'Two armors equipped' })[0]);
    expect(screen.getByRole('tooltip').textContent).toBe('Two armors equipped.\nFine if your DM allows it.');
    fireEvent.click(screen.getByRole('switch', { name: 'Greatsword: equipped' }));
    expect(live.toggleItemStatus).toHaveBeenCalledWith(3, 'Greatsword', 'equip');
    expect(screen.queryByRole('button', { name: 'Take off' })).toBeNull();
  });
});
