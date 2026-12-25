// Added for Mistwarden on 2026-12-25.
/** A creature's slots and "x/day" spells in its block (the DM): dots, pips and what a cast spends. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TokenLayer, TokenType, type NpcStatBlock, type Token } from '@/types';
import { ToastProvider } from '@/contexts/ToastContext';
import { useGameStore } from '@/stores/gameStore';
import { cancelTargets, pressTarget, useTargets } from '@/stores/targetStore';
import type { CreatureCasting, CreatureParts } from '../../creatureParts';
import SpellGroups from '../SpellGroups';

const socket = vi.hoisted(() => ({ requestCombat: vi.fn(async () => ({ ok: true, eventId: 'e1' })), on: vi.fn(), off: vi.fn(), emit: vi.fn() }));
const campaign = vi.hoisted(() => ({
  campaign: { id: 'c', gameSystem: 'FIFTH_EDITION', automation: {} as Record<string, string> },
  userRole: 'GM', isPreparing: false, viewedMap: { id: 'm', gridSize: 50, width: 1000, height: 1000 },
}));
const library = vi.hoisted(() => [
  { id: 'gb', name: 'Guiding Bolt', level: 1, school: 'Evocation', castingTime: '1 action', range: '120 feet', attackType: 'ranged', damage: '4d6 radiant' },
  { id: 'sh', name: 'Shield', level: 1, school: 'Abjuration', castingTime: '1 reaction', range: 'Self' },
  { id: 'fi', name: 'Fireball', level: 3, school: 'Evocation', castingTime: '1 action', range: '150 feet', saveAbility: 'dexterity', damage: '8d6 fire', higherLevel: '1d6 per slot level above 3rd' },
  { id: 'fo', name: 'Fog Cloud', level: 1, school: 'Conjuration', castingTime: '1 action', range: 'Self', concentration: true },
]);
vi.mock('@/contexts/WebSocketContext', () => ({ useOptionalWebSocket: () => ({ socket, status: 'connected' }) }));
vi.mock('@/contexts/CampaignContext', () => ({ useOptionalCampaign: () => campaign }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u' } }) }));
vi.mock('@/hooks/useFeatureMappings', () => ({ useFeatureMappingsQuery: () => ({ data: [] }) }));
vi.mock('@/components/character-sheets/fifth-edition/components/LibraryLink', () => ({
  useLinkedSpells: (_: unknown, rows: Array<{ byName: string }>) => ({ linked: rows.map((r) => library.find((s) => s.name.toLowerCase() === r.byName) ?? null), loading: false }),
}));
vi.mock('@/services/api', () => ({ default: { getCampaignSpell: vi.fn(async () => ({ description: 'You make a ranged spell attack against one creature.' })) } }));

const casting: CreatureCasting = {
  trait: 'Spellcasting', innate: false, ability: 'int', saveDc: 14, attackBonus: 6, casterLevel: 9, atWill: [],
  levels: [
    { level: 1, spells: [{ name: 'guiding bolt' }, { name: 'shield' }], slots: { max: 4, used: 0, left: 4 } },
    { level: 3, spells: [{ name: 'fireball' }], slots: { max: 2, used: 1, left: 1 } },
  ],
  perDay: [{ name: 'fog cloud', max: 3, used: 0, left: 3 }],
};
const block = { creatureType: 'Medium humanoid', challengeRating: '6', ac: 12, speed: '30 ft.', hpMax: 40, abilities: { str: 9, dex: 14, con: 11, int: 17, wis: 12, cha: 11 } } as NpcStatBlock;
const token = (id: string, x: number): Token => ({
  id, name: id === 'orc' ? 'Orc' : 'Mage', characterId: null, imageUrl: '', position: { x, y: 2 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN,
  visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {}, type: TokenType.NPC, disposition: null,
  hp: null, showHpBar: false, initiative: null,
} as Token);

/** 1st level alone: with a higher slot left, Cast asks which. */
const first: Partial<CreatureCasting> = { levels: [casting.levels[0]!], perDay: [] };
const stepSlot = vi.fn(async () => true);
const setSpellUses = vi.fn(async () => true);
const onRoll = vi.fn();
function show(over: Partial<CreatureCasting> = {}) {
  const creature = { casting: [{ ...casting, ...over }], stepSlot, setSpellUses } as unknown as CreatureParts;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastProvider><SpellGroups tokenId="mage" statBlock={block} creature={creature} onRoll={onRoll} /></ToastProvider>
    </QueryClientProvider>,
  );
}
const press = async (name: string | RegExp) => { await act(async () => { fireEvent.click(screen.getByRole('button', { name })); }); };

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  cancelTargets();
  useGameStore.getState().clearGameState();
  useGameStore.getState().setTokens([token('mage', 1), token('orc', 2)]);
  useTargets.setState({ choice: null, refusal: null, sent: {} });
  campaign.campaign.automation = {};
});

describe('a creature\'s spells in its block', () => {
  it('has a group per level with the slot dots, and a press on a dot spends or gives back', async () => {
    show();
    expect(screen.getByText('1st level')).toBeTruthy();
    expect(screen.getByText('3 per day')).toBeTruthy();
    await press(/1st level.*slot 1/i);
    expect(stepSlot).toHaveBeenCalledWith(1, 1);
  });

  it('counts "3/day" on the spell itself', async () => {
    show();
    await press(/Fog Cloud: use 3 of 3/);
    expect(setSpellUses).toHaveBeenCalledWith('fog cloud', 1);
    await press('Cast Fog Cloud');
    await waitFor(() => expect(setSpellUses).toHaveBeenCalledTimes(2));
    expect(setSpellUses).toHaveBeenLastCalledWith('fog cloud', 1);
  });

  it('spends the slot of a cast that needs no target', async () => {
    show(first);
    await press('Cast Shield');
    await waitFor(() => expect(stepSlot).toHaveBeenCalledWith(1, 1));
  });

  it('asks for the target first and spends once the server took the cast', async () => {
    show(first);
    await press('Cast Guiding Bolt');
    await waitFor(() => expect(useTargets.getState().choice).toBeTruthy());
    expect(useTargets.getState().choice?.source.key).toBe('spell:guiding bolt');
    expect(stepSlot).not.toHaveBeenCalled();
    await act(async () => pressTarget('orc'));
    await waitFor(() => expect(stepSlot).toHaveBeenCalledWith(1, 1));
    expect(socket.requestCombat).toHaveBeenCalled();
  });

  it('refuses without a slot left, and the DM casts anyway without spending', async () => {
    show({ levels: [{ level: 1, spells: [{ name: 'shield' }], slots: { max: 2, used: 2, left: 0 } }], perDay: [] });
    await press('Cast Shield');
    expect(screen.getByText('No spell slot left.')).toBeTruthy();
    await press('Cast anyway');
    expect(stepSlot).not.toHaveBeenCalled();
  });

  it('asks before spending where the campaign only suggests', async () => {
    campaign.campaign.automation = { slotsOnCast: 'suggest' };
    show(first);
    await press('Cast Shield');
    expect(await screen.findByText('Spend a 1st-level slot?')).toBeTruthy();
    await press('Keep slot');
    await waitFor(() => expect(screen.queryByText('Spend a 1st-level slot?')).toBeNull());
    expect(stepSlot).not.toHaveBeenCalled();
  });

  it('spends nothing where the campaign counts by hand', async () => {
    campaign.campaign.automation = { slotsOnCast: 'manual' };
    show({ levels: [{ level: 1, spells: [{ name: 'shield' }], slots: { max: 2, used: 0, left: 2 } }], perDay: [] });
    await press('Cast Shield');
    expect(stepSlot).not.toHaveBeenCalled();
  });

  it('offers the higher slot that is left', async () => {
    show();
    await press('Cast Shield');
    await act(async () => { fireEvent.click(screen.getByRole('menuitem', { name: /3rd level/ })); });
    await waitFor(() => expect(stepSlot).toHaveBeenCalledWith(3, 1));
  });
});
