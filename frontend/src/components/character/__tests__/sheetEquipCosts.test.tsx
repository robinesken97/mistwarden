// Added for Mistwarden on 2026-12-15.
/**
 * What changing equipment costs in a fight, on the sheet (useSheetActions.tsx), driven from the Inventory tab: after a pick is saved
 * the table's server is told which kind of change it was (`economy.equip`, never a cost, never `spend`); its warning is a toast;
 * a refused or lost call leaves the sheet saved and says so; the menu's foot says what the change costs now.
 */
import { useState } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type { Character, CombatState } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type socketClient from '@/services/socket';
import { useGameStore } from '@/stores/gameStore';
import Sheet from '@/components/sheet/Sheet';
import { openPlaces, openRow, put, attune } from './equipOnSheet';
import { useSheetActions } from '../useSheetActions';

const mocks = vi.hoisted(() => ({ getCharacter: vi.fn(), updateCharacter: vi.fn(), showToast: vi.fn() }));
vi.mock('@/services/api', () => ({ api: mocks, default: mocks }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: mocks.showToast }), useOptionalToast: () => mocks.showToast }));

const score = { score: 10, modifier: 0 };
let stored: FifthEditionCharacterData;
const equipChange = vi.fn();
const socket = { equipChange, on: vi.fn(), off: vi.fn(), emitDeathSaveProposalsRequest: vi.fn() } as unknown as typeof socketClient;

interface Options { socket?: typeof socketClient | null; campaign?: boolean; standardActions?: string; rules?: Record<string, unknown> }

function Harness({ socket: given = socket, campaign = true, standardActions, rules }: Options) {
  const [character, setCharacter] = useState(() => ({ id: 'c1', userId: 'u', campaignId: campaign ? 'camp' : null, updatedAt: 'v1', data: stored }) as unknown as Character);
  const { sheetProps } = useSheetActions({
    character, setCharacter, canEdit: true, isGm: false, socket: given,
    campaign: (campaign ? { id: 'camp', automation: { equipSlots: 'auto', ...(standardActions && { standardActions }) }, rules } : null) as never,
  });
  return <Sheet character={character} {...sheetProps} />;
}

const fight = (over: Partial<CombatState> & { weaponChanges?: number; onTurn?: boolean } = {}) => {
  const { weaponChanges, onTurn = true, ...state } = over;
  useGameStore.getState().setCombatState({
    active: true, round: 1, currentTokenId: onTurn ? 't1' : 't2',
    combatants: [
      { tokenId: 't1', mapId: 'm', name: 'Brann', imageUrl: '', initiative: 12, hp: null, type: 'player', disposition: null, characterId: 'c1', economy: { action: false, bonus: false, reaction: false, movementFt: 0, ...(weaponChanges !== undefined && { weaponChanges }) } },
      { tokenId: 't2', mapId: 'm', name: 'Goblin', imageUrl: '', initiative: 8, hp: null, type: 'npc', disposition: 'hostile', characterId: null },
    ],
    ...state,
  });
};

const show = (inventory: FifthEditionCharacterData['inventory'], options: Options = {}) => {
  stored = {
    characterName: 'Test', class: 'Fighter', level: 3, race: 'Human', proficiencyBonus: 2,
    stats: { strength: score, dexterity: score, constitution: score, intelligence: score, wisdom: score, charisma: score }, hp: { maximum: 20, current: 20, temporary: 0 }, inventory,
  };
  return openPlaces(<Harness {...options} />);
};
const saved = async (times = 1) => { await waitFor(() => expect(mocks.updateCharacter).toHaveBeenCalledTimes(times)); await act(async () => {}); };

const PACK: FifthEditionCharacterData['inventory'] = [
  { name: 'Longsword' }, { name: 'Greatsword' }, { name: 'Shield' }, { name: 'Plate Armor' }, { name: 'Ring of Protection', requiresAttunement: true },
  { name: 'Boots of Elvenkind', equippable: true },
];
const HELD: FifthEditionCharacterData['inventory'] = [
  { name: 'Longsword', equipped: true, hand: 'main', hands: 1 }, { name: 'Shield', equipped: true, hand: 'off' }, { name: 'Plate Armor', equipped: true },
  { name: 'Ring of Protection', requiresAttunement: true, attuned: true, equipped: true }, { name: 'Handaxe' },
];

beforeEach(() => {
  useGameStore.getState().setCombatState({ active: false, round: 0, currentTokenId: null, combatants: [] });
  equipChange.mockReset().mockResolvedValue({ ok: true, economy: { action: false, bonus: false, reaction: false, movementFt: 0 }, cost: 'free', spent: false });
  mocks.showToast.mockReset();
  mocks.getCharacter.mockReset().mockImplementation(async () => ({ character: { id: 'c1', data: stored, updatedAt: 'v1' } }));
  mocks.updateCharacter.mockReset().mockImplementation(async (_id: string, body: { data: FifthEditionCharacterData }) => {
    stored = body.data;
    return { character: { id: 'c1', data: stored, updatedAt: 'v2' } };
  });
});

describe('the call after a saved pick', () => {
  it('tells the server a weapon was drawn, once the sheet is saved, with the token and the kind and nothing else', async () => {
    fight();
    show(PACK);
    put('Longsword', 'Main hand');
    await saved();
    await waitFor(() => expect(equipChange).toHaveBeenCalledTimes(1));
    expect(equipChange).toHaveBeenCalledWith({ tokenId: 't1', change: 'weapon' });
    expect(mocks.updateCharacter.mock.invocationCallOrder[0]).toBeLessThan(equipChange.mock.invocationCallOrder[0]);
  });

  it.each([
    ['Shield', 'Off hand', 'shield'],
    ['Plate Armor', 'Worn', 'armor'],
    ['Ring of Protection', 'Attune', 'worn'],
    ['Boots of Elvenkind', 'Worn', 'worn'],
  ])('%s: %s is a %s change', async (item, spot, kind) => {
    fight();
    show(PACK);
    if (spot === 'Attune') attune(item);
    else put(item, spot);
    await saved();
    await waitFor(() => expect(equipChange).toHaveBeenCalledWith({ tokenId: 't1', change: kind }));
    expect(equipChange).toHaveBeenCalledTimes(1);
  });

  it('is one call for a pick that takes other things off with it, of the kind of what was put on', async () => {
    fight();
    show([{ name: 'Shield', equipped: true, hand: 'off' }, { name: 'Greatsword' }]);
    put('Greatsword', 'Main hand');
    await saved();
    await waitFor(() => expect(equipChange).toHaveBeenCalledTimes(1));
    expect(equipChange).toHaveBeenCalledWith({ tokenId: 't1', change: 'weapon' });
  });

  it('a re-grip to two hands sends no change, also when it takes the shield off', async () => {
    fight();
    show([{ name: 'Longsword', equipped: true, hand: 'main', hands: 1 }, { name: 'Shield', equipped: true, hand: 'off' }]);
    put('Longsword', 'Main hand, 2 hands');
    await saved();
    expect(equipChange).not.toHaveBeenCalled();
  });

  it('takes off a shield or armor with a change, a weapon without one', async () => {
    fight();
    show(HELD);
    put('Longsword', 'Not held');
    await saved();
    await act(async () => {});
    expect(equipChange).not.toHaveBeenCalled();
    put('Plate Armor', 'Not worn');
    await saved(2);
    await waitFor(() => expect(equipChange).toHaveBeenCalledWith({ tokenId: 't1', change: 'armor' }));
  });

  it.each(['auto', 'suggest', 'manual'])('standard actions at %s: no `spend`, no cost', async (mode) => {
    fight();
    show(PACK, { standardActions: mode });
    put('Plate Armor', 'Worn');
    await saved();
    await waitFor(() => expect(equipChange).toHaveBeenCalledTimes(1));
    expect(Object.keys(equipChange.mock.calls[0][0]).sort()).toEqual(['change', 'tokenId']);
  });

  it('sends it off the creature\'s own turn too: the server knows the turn and says so', async () => {
    fight({ onTurn: false });
    show(PACK);
    equipChange.mockResolvedValue({ ok: true, economy: { action: false, bonus: false, reaction: false, movementFt: 0 }, cost: 'free', spent: false, warning: 'It is not this creature\'s turn, so nothing is marked' });
    put('Longsword', 'Main hand');
    await saved();
    await waitFor(() => expect(equipChange).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mocks.showToast).toHaveBeenCalledWith('It is not this creature\'s turn, so nothing is marked', 'warning'));
  });

  it('says nothing when the answer has no warning', async () => {
    fight();
    show(PACK);
    put('Longsword', 'Main hand');
    await saved();
    await waitFor(() => expect(equipChange).toHaveBeenCalledTimes(1));
    await act(async () => {});
    expect(mocks.showToast).not.toHaveBeenCalled();
  });
});

describe('no call', () => {
  it('without a campaign', async () => {
    fight();
    show(PACK, { campaign: false });
    put('Longsword', 'Main hand');
    await saved();
    await act(async () => {});
    expect(equipChange).not.toHaveBeenCalled();
  });

  it('with no socket', async () => {
    fight();
    show(PACK, { socket: null });
    put('Longsword', 'Main hand');
    await saved();
    await act(async () => {});
    expect(equipChange).not.toHaveBeenCalled();
  });

  it('when the character is not in the fight, or no fight has started', async () => {
    show(PACK);
    put('Longsword', 'Main hand');
    await saved();
    useGameStore.getState().setCombatState({ active: true, round: 1, currentTokenId: 't2', combatants: [{ tokenId: 't2', mapId: 'm', name: 'Goblin', imageUrl: '', initiative: 8, hp: null, type: 'npc', disposition: 'hostile', characterId: null }] });
    put('Greatsword', 'Main hand');
    await saved(2);
    await act(async () => {});
    expect(equipChange).not.toHaveBeenCalled();
  });

  it('when the save fails', async () => {
    fight();
    show(PACK);
    mocks.updateCharacter.mockRejectedValue(Object.assign(new Error('boom'), { response: { status: 500 } }));
    put('Longsword', 'Main hand');
    await saved();
    await act(async () => {});
    expect(equipChange).not.toHaveBeenCalled();
  });
});

describe('a refused or lost call', () => {
  it('a refusal leaves the sheet saved and says so', async () => {
    fight();
    show(PACK);
    equipChange.mockResolvedValue({ ok: false, error: 'Only a creature in the fight has a turn to spend' });
    put('Longsword', 'Main hand');
    await saved();
    await waitFor(() => expect(mocks.showToast).toHaveBeenCalledWith('The change is saved, but the turn was not updated: Only a creature in the fight has a turn to spend', 'error'));
    expect(stored.inventory![0].equipped).toBe(true);
  });

  it('a lost answer does the same', async () => {
    fight();
    show(PACK);
    equipChange.mockRejectedValue(new Error('timeout'));
    put('Longsword', 'Main hand');
    await saved();
    await waitFor(() => expect(mocks.showToast).toHaveBeenCalledWith('The change is saved, but the turn was not updated: No answer from the server.', 'error'));
    expect(stored.inventory![0].equipped).toBe(true);
  });
});

describe('the menu foot', () => {
  const foot = (item: string) => { openRow(item); fireEvent.click(screen.getByRole('combobox', { name: `Place of ${item}` })); };
  const close = (item: string) => { fireEvent.keyDown(screen.getByRole('combobox', { name: `Place of ${item}` }), { key: 'Escape' }); };

  it('says the first weapon change is free, then what it costs, on the creature\'s own turn', () => {
    fight();
    show(PACK);
    foot('Longsword');
    expect(screen.getByText('In combat, the first weapon change each turn is free, then an action.')).toBeInTheDocument();
  });

  it('says what this change costs once the free one is used', () => {
    fight({ weaponChanges: 1 });
    show(PACK);
    foot('Longsword');
    expect(screen.getByText('This change costs an action.')).toBeInTheDocument();
  });

  it('counts only on the creature\'s own turn', () => {
    fight({ weaponChanges: 1, onTurn: false });
    show(PACK);
    foot('Longsword');
    expect(screen.getByText('In combat, the first weapon change each turn is free, then an action.')).toBeInTheDocument();
  });

  it('follows the campaign\'s settings, and every place that costs something has one', () => {
    fight();
    show(PACK, { rules: { equipCostWeapon: 'bonus', freeWeaponChanges: 2, equipCostWorn: 'bonus', armorInCombat: true } });
    foot('Longsword');
    expect(screen.getByText('In combat, the first two weapon changes each turn are free, then a bonus action.')).toBeInTheDocument();
    close('Longsword');
    foot('Plate Armor');
    expect(screen.getByText('In combat, armor costs an action.')).toBeInTheDocument();
    close('Plate Armor');
    foot('Boots of Elvenkind');
    expect(screen.getByText('In combat, a worn item costs a bonus action.')).toBeInTheDocument();
  });

  it('says what attuning a worn item costs', () => {
    fight();
    show(PACK, { rules: { equipCostWorn: 'bonus' } });
    fireEvent.click(screen.getByRole('combobox', { name: 'Attune an item' }));
    expect(screen.getByText('In combat, a worn item costs a bonus action.')).toBeInTheDocument();
  });

  it('has none where the change costs nothing: armor by default, a weapon set to none', () => {
    fight();
    show(PACK, { rules: { equipCostWeapon: 'none' } });
    foot('Longsword');
    expect(screen.queryByText(/In combat/)).not.toBeInTheDocument();
    close('Longsword');
    foot('Plate Armor');
    expect(screen.queryByText(/In combat/)).not.toBeInTheDocument();
  });

  it('has none out of a fight, with no campaign or no socket', () => {
    show(PACK);
    foot('Longsword');
    expect(screen.queryByText(/In combat/)).not.toBeInTheDocument();
    close('Longsword');
    fight();
    cleanup();
    show(PACK, { socket: null });
    foot('Longsword');
    expect(screen.queryByText(/In combat/)).not.toBeInTheDocument();
  });

  it('a menu of weapons and a shield says both costs, each in its own words', () => {
    fight({ weaponChanges: 1 });
    show(HELD);
    // A carried handaxe could take the longsword's place or the shield's.
    foot('Handaxe');
    expect(screen.getByText(/A weapon change now costs an action\. In combat, a shield costs an action\./)).toBeInTheDocument();
  });
});
