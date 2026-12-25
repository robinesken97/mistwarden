// Added for Mistwarden on 2026-12-25.
/** "First the attack, then the target" on the sheet's Longsword: the press, the choice in the bar, and Divine Smite asked at the hit. */
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { turnSheetKey } from '@/hooks/useSheetOf';
import { ToastProvider } from '@/contexts/ToastContext';
import { useCombatEvents } from '@/stores/combatEventsStore';
import { useEffectsOfCharacter, useGameStore } from '@/stores/gameStore';
import { pressTarget, useTargets } from '@/stores/targetStore';
import type { Token } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import { srdFeatureBlocks } from '@/utils/rules/fifthEdition';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
import type { RiderSpend } from '@/utils/sheetMechanics';
import { character } from '../../__tests__/fixtures';
import { sheetCore } from '../../model/core';
import Attacks from '../../tab-sheet/Attacks';
import type { TabProps } from '../../types';
import TargetBar from '../TargetBar';

const socket = vi.hoisted(() => ({
  requestCombat: vi.fn(async () => ({ ok: true, eventId: 'e1' })), answerDamage: vi.fn(async () => ({ ok: true })), emitEffectEnd: vi.fn(), on: vi.fn(), off: vi.fn(),
}));
const campaign = vi.hoisted(() => ({ campaign: { automation: { attackDamage: 'auto' } }, userRole: 'PLAYER', viewedMap: { id: 'm', gridSize: 50, width: 1000, height: 1000 } }));
vi.mock('@/contexts/WebSocketContext', () => ({ useOptionalWebSocket: () => ({ socket, status: 'connected' }) }));
vi.mock('@/contexts/CampaignContext', () => ({ useOptionalCampaign: () => campaign }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u' } }) }));

const paladin = {
  level: 5, proficiencyBonus: 3, speed: 30, stats: { strength: { score: 16 }, dexterity: { score: 12 } }, attacks: [],
  classes: [{ name: 'Paladin', level: 5 }], inventory: [{ name: 'Longsword', equipped: true }], featuresAndTraits: [{ name: 'Divine Smite', description: '', ...srdFeatureBlocks('Divine Smite') }],
  spellcasting: { ability: 'charisma', slots: { '1': { total: 4, expended: 0 } }, spells: [] },
} as unknown as FifthEditionCharacterData;
const token = (id: string, x: number, more: object = {}) => ({ id, name: id === 'orc' ? 'Orc' : 'Aldric', position: { x, y: 2 }, size: { width: 1, height: 1 }, layer: 'token', visible: true, conditions: [], ...more }) as unknown as Token;
const roll = { attack: vi.fn(), damage: vi.fn() };
const spent: RiderSpend[] = [];

function Sheet() {
  const [openRow, setOpenRow] = useState<string | null>(null);
  const riderPicks = useState({});
  const props = { character: character(paladin, { campaignId: 'k1' }), onRoll: roll.damage };
  const core = sheetCore(props, useEffectsOfCharacter('c1'));
  const live = { recordRiders: async (uses: RiderSpend[]) => { spent.push(...uses); return true; } } as unknown as SheetLive;
  const sheetRoll = { rollAttack: roll.attack, roll: roll.damage, riderPicks, hitFor: null, critFor: null, killFor: null } as unknown as TabProps['roll'];
  return <>
    <Attacks data={core.data} mods={core.mods} core={core} roll={sheetRoll} live={live} props={props} openRow={{ key: openRow, toggle: (key) => setOpenRow((now) => (now === key ? null : key)) }} />
    <TargetBar props={{ ...props, live }} core={core} />
  </>;
}
const draw = () => {
  const client = new QueryClient();
  client.setQueryData(turnSheetKey('c1'), paladin);
  return render(<Sheet />, { wrapper: ({ children }) => <QueryClientProvider client={client}><ToastProvider>{children}</ToastProvider></QueryClientProvider> });
};
const button = (name: string | RegExp) => screen.getByRole('button', { name });

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  spent.length = 0;
  useGameStore.getState().clearGameState();
  useGameStore.setState({ tokens: { pc: token('pc', 2, { characterId: 'c1' }), orc: token('orc', 3, { disposition: 'hostile' }) }, tokenOrder: ['pc', 'orc'] });
  useTargets.setState({ choice: null, marks: [], area: null, picked: null, sending: false, refusal: null, result: null, last: null });
  useCombatEvents.setState({ events: {} });
});

describe('the bar at the sheet\'s foot', () => {
  it('takes the attack first, sends it at the pressed target, and asks for Divine Smite at the hit', async () => {
    draw();
    await userEvent.click(button(/^Roll Longsword: to hit/));
    expect(roll.attack).not.toHaveBeenCalled();
    expect(screen.getByText('Choose a target on the map.')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Normal' })).toBeChecked();

    await act(async () => pressTarget('orc'));
    expect(socket.requestCombat).toHaveBeenCalledWith(expect.objectContaining({ kind: 'attack', targetTokenId: 'orc', stopAfterHit: true }), true);
    expect(spent).toEqual([]);

    const hit: CombatEventSent = {
      id: 'e1', kind: 'attack', stage: 'rolled', groupId: null, actor: { tokenId: 'pc', mapId: 'm', name: 'Aldric' }, against: { kind: 'ac' }, round: 1, turn: null, secret: false,
      createdAt: '2026-12-25T10:00:00.000Z', weapon: { name: 'Longsword' }, roll: { rollId: 'r', total: 24, face: 14, mode: 'normal' },
      targets: [{ creature: { tokenId: 'orc', mapId: 'm', name: 'Orc' }, outcome: 'hit' }], awaitsDamage: true, damageQuestion: {},
    } as unknown as CombatEventSent;
    act(() => useCombatEvents.setState({ events: { e1: hit } }));
    await userEvent.click(button(/^Yes, \+2d8/));
    expect(socket.answerDamage).not.toHaveBeenCalled();
    expect(screen.getByText('Is Orc undead or a fiend?')).toBeInTheDocument();
    await userEvent.click(button(/^Yes, \+1d8/));
    expect(socket.answerDamage).toHaveBeenCalledWith({
      eventId: 'e1', additions: [expect.objectContaining({ name: 'Divine Smite', expression: '3d8', type: 'radiant', versus: { types: ['undead', 'fiend'], answer: true } })],
    });
    expect(spent).toEqual([expect.objectContaining({ name: 'Divine Smite', spend: 1 })]);
  });

  it('says a refusal in the server\'s words and casts anyway only when pressed again', async () => {
    socket.requestCombat.mockResolvedValueOnce({ ok: false, error: 'No action left', anyway: true } as never);
    draw();
    await userEvent.click(button(/^Roll Longsword: to hit/));
    await act(async () => pressTarget('orc'));
    expect(screen.getByText('No action left')).toBeInTheDocument();
    await userEvent.click(button('Cast anyway'));
    expect(socket.requestCombat).toHaveBeenLastCalledWith(expect.objectContaining({ anyway: true }), true);
  });

  it('Without target rolls as before and takes the bar away', async () => {
    draw();
    await userEvent.click(button(/^Roll Longsword: to hit/));
    await userEvent.click(button('Without target'));
    expect(roll.attack).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Choose a target on the map.')).toBeNull();
  });
});
