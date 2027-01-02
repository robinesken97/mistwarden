// Added for Mistwarden on 2026-12-25.
/** "First the action, then the target" for the rest: a feature that asks for a save, a thrown flask, and healing by hand. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { turnSheetKey } from '@/hooks/useSheetOf';
import { settle } from '@/components/character-sheets/fifth-edition/components/justShown';
import { useGameStore } from '@/stores/gameStore';
import { placeTargetArea, pressTarget, sendTargets, useTargets } from '@/stores/targetStore';
import type { Token } from '@/types';
import { aldric, character } from '../../__tests__/fixtures';
import Sheet from '../../Sheet';

const table = vi.hoisted(() => ({ map: { id: 'm', gridSize: 50, width: 1000, height: 1000 } as object | null }));
const socket = vi.hoisted(() => ({
  healByFeature: vi.fn(), requestCombat: vi.fn(), answerDamage: vi.fn(), applyItem: vi.fn(), burningLeft: vi.fn(async () => ({ ok: true, left: {} })), setEconomy: vi.fn(), turnUndead: vi.fn(), takeStandardAction: vi.fn(),
  rollStealth: vi.fn(), clearStealth: vi.fn(), isConnected: () => true, on: vi.fn(), off: vi.fn(), emitEffectEnd: vi.fn(),
}));
vi.mock('@/contexts/WebSocketContext', async (real) => ({ ...(await real<object>()), useOptionalWebSocket: () => ({ socket, status: 'connected' }) }));
vi.mock('@/contexts/CampaignContext', async (real) => ({ ...(await real<object>()), useOptionalCampaign: () => ({ campaign: { id: 'k1', automation: { attackDamage: 'auto' } }, userRole: 'PLAYER', viewedMap: table.map }) }));
const showToast = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/ToastContext', async (real) => ({ ...(await real<object>()), useToast: () => ({ showToast }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u' } }) }));
const api = vi.hoisted(() => ({ syncFeatures: vi.fn(), getCampaignCharacters: vi.fn(), getCharacter: vi.fn(), updateCharacter: vi.fn() }));
vi.mock('@/services/api', async (real) => ({ ...(await real<object>()), default: api, api }));
vi.mock('@/hooks/useCharacterChoices', () => ({ useCharacterChoices: () => undefined }));
vi.mock('@/hooks/useFeatureMappings', async (real) => ({ ...(await real<object>()), useFeatureOriginsQuery: () => ({ data: {} }) }));

const token = (id: string, x: number, more: object = {}) => ({ id, name: id === 'orc' ? 'Orc' : 'Aldric', position: { x, y: 2 }, size: { width: 1, height: 1 }, layer: 'token', visible: true, conditions: [], ...more }) as unknown as Token;
const of = (name: string, subclass: string, features: object[], more: object = {}) => ({ ...aldric, class: name, level: 10, classes: [{ name, level: 10, subclass }], spellcasting: undefined, concentration: null, attacks: [], inventory: [], featuresAndTraits: features, ...more });
const berserker = of('Barbarian', 'Path of the Berserker', [{ name: 'Intimidating Presence' }]);
const dragonborn = of('Fighter', 'Champion', [{ name: 'Breath Weapon', uses: { max: 1, used: 0, recharge: 'short' } }], { race: 'Dragonborn (Red)' });
const paladin = of('Paladin', 'Oath of Devotion', [{ name: 'Lay on Hands', pool: { max: 50, used: 0, recharge: 'long' } }]);
const thrower = of('Fighter', 'Champion', [], { inventory: [{ name: "Alchemist's Fire", quantity: 2 }] });

const setUses = vi.fn();
const rolled = vi.fn();
const show = (data: object) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(turnSheetKey('c1'), data);
  return render(
    <QueryClientProvider client={client}>
      <Sheet character={character(data, { campaignId: 'k1' })} onRoll={rolled} onSetFeatureUses={setUses} onChoicesChanged={vi.fn()} live={{ slotsOnCast: 'auto' } as never} />
    </QueryClientProvider>,
  );
};
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = (id: string) => act(async () => pressTarget(id));

beforeEach(() => {
  settle.ms = 0;
  table.map = { id: 'm', gridSize: 50, width: 1000, height: 1000 };
  vi.clearAllMocks();
  useGameStore.getState().clearGameState();
  useGameStore.setState({ tokens: { pc: token('pc', 2, { characterId: 'c1' }), orc: token('orc', 3, { disposition: 'hostile' }), far: token('far', 15, { disposition: 'hostile' }) }, tokenOrder: ['pc', 'orc', 'far'] });
  useTargets.setState({ choice: null, marks: [], area: null, picked: null, sending: false, refusal: null, result: null, last: null, lost: null, drawn: null, sent: {}, aside: [] });
  socket.requestCombat.mockResolvedValue({ ok: true, eventId: 'e1' });
  socket.healByFeature.mockResolvedValue({ ok: true, total: 5, healed: [] });
  api.getCampaignCharacters.mockResolvedValue({ roster: [] });
});
afterEach(cleanup);

/** What a press sent, without its sheet-independent parts. */
const sentAt = (i = 0) => socket.requestCombat.mock.calls[i]![0] as Record<string, unknown>;

describe('a feature that asks for a save', () => {
  it('takes the creature on the map, and leaves the use to the server', async () => {
    show(berserker);
    await userEvent.click(button('Use Intimidating Presence'));
    expect(screen.getByText('Choose an enemy within 30 feet.')).toBeInTheDocument();
    expect(socket.requestCombat).not.toHaveBeenCalled();
    await press('orc');
    expect(sentAt()).toMatchObject({ kind: 'save', feature: { index: 0, name: 'Intimidating Presence' }, targetTokenIds: ['orc'] });
    expect(setUses).not.toHaveBeenCalled();
  });

  it('places the breath as a spell places its area', async () => {
    show(dragonborn);
    await userEvent.click(button('Use Breath Weapon'));
    expect(useTargets.getState().choice?.need).toMatchObject({ kind: 'area' });
    act(() => placeTargetArea({ x: 100, y: 100, shape: 'cone', size: 15, direction: 0 } as never));
    await act(async () => sendTargets());
    expect(sentAt()).toMatchObject({ feature: { index: 0, name: 'Breath Weapon' } });
    expect(setUses).not.toHaveBeenCalled();
  });

  it('says the server\'s refusal and spends nothing', async () => {
    socket.requestCombat.mockResolvedValueOnce({ ok: false, error: 'No action left.' });
    show(dragonborn);
    await userEvent.click(button('Use Breath Weapon'));
    act(() => placeTargetArea({ x: 100, y: 100, shape: 'cone', size: 15, direction: 0 } as never));
    await act(async () => sendTargets());
    expect(await screen.findByText('No action left.')).toBeInTheDocument();
    expect(setUses).not.toHaveBeenCalled();
  });

  it('a lost answer is sent again as the same request', async () => {
    socket.requestCombat.mockResolvedValueOnce({ ok: false, error: 'No answer from the server.', local: true });
    show(berserker);
    await userEvent.click(button('Use Intimidating Presence'));
    await press('orc');
    await press('orc');
    expect(socket.requestCombat).toHaveBeenCalledTimes(2);
    expect(sentAt(1).requestId).toBe(sentAt(0).requestId);
    expect(sentAt(0).requestId).toBeTruthy();
  });

  it('is used by hand without a map', async () => {
    table.map = null;
    show(dragonborn);
    await userEvent.click(button('Use Breath Weapon'));
    expect(useTargets.getState().choice).toBeNull();
    expect(setUses).toHaveBeenCalledWith(0, 'Breath Weapon', 1);
  });
});

describe('a thrown flask', () => {
  const throwFire = async () => {
    show(thrower);
    await userEvent.click(button(/^Roll Alchemist's Fire: to hit/));
  };

  it('past its throw says so and sends nothing', async () => {
    await throwFire();
    await press('far');
    expect(screen.getByText('Out of reach.')).toBeInTheDocument();
    expect(socket.requestCombat).not.toHaveBeenCalled();
  });

  it('in reach goes to the server', async () => {
    await throwFire();
    await press('orc');
    expect(sentAt()).toMatchObject({ targetTokenId: 'orc' });
  });

  it('is thrown from its inventory row too, the net as well', async () => {
    show(of('Fighter', 'Champion', [], { inventory: [{ name: 'Net', equipped: true }] }));
    await userEvent.click(screen.getByRole('tab', { name: /Inventory/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Net' }));
    await userEvent.click(button('Throw Net'));
    expect(screen.getByText('Choose a target on the map.')).toBeInTheDocument();
    await press('orc');
    expect(sentAt()).toMatchObject({ targetTokenId: 'orc', weapon: { name: 'Net' } });
  });

  it('is thrown from its inventory row with real dice too, the d20 typed', async () => {
    localStorage.setItem('sheet-view:c1', JSON.stringify({ realDice: true }));
    try {
      show(of('Fighter', 'Champion', [], { inventory: [{ name: 'Net', equipped: true }] }));
      await userEvent.click(screen.getByRole('tab', { name: /Inventory/ }));
      await userEvent.click(screen.getByRole('button', { name: 'Net' }));
      await userEvent.click(button('Throw Net'));
      expect(screen.queryByRole('button', { name: 'Without target' })).toBeNull();
      await press('orc');
      await userEvent.type(screen.getByRole('textbox', { name: /d20/ }), '11{Enter}');
      expect(sentAt()).toMatchObject({ weapon: { name: 'Net' }, typed: [11] });
    } finally { localStorage.removeItem('sheet-view:c1'); }
  });
});

describe('healing by hand', () => {
  const lay = async () => {
    show(paladin);
    await userEvent.click(button('Use Lay on Hands'));
    await waitFor(() => expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement));
    expect(screen.queryByRole('combobox', { name: 'Target' })).toBeNull();
    await userEvent.type(screen.getByRole('textbox', { name: 'Points' }), '7');
    await userEvent.click(button('Choose target'));
  };
  const healed = (i = 0) => socket.healByFeature.mock.calls[i]![0] as Record<string, unknown>;

  it('asks the points, then the creature on the map, and waits for nothing', async () => {
    await lay();
    expect(socket.healByFeature).not.toHaveBeenCalled();
    await press('orc');
    expect(healed()).toMatchObject({ featureName: 'Lay on Hands', targets: [{ tokenId: 'orc', points: 7 }] });
    expect(useTargets.getState()).toMatchObject({ choice: null, result: null });
  });

  it('says a refusal in the server\'s words and uses it anyway when pressed again', async () => {
    socket.healByFeature.mockResolvedValueOnce({ ok: false, error: 'No action left', ask: true });
    await lay();
    await press('orc');
    expect(screen.getByText('No action left.')).toBeInTheDocument();
    await userEvent.click(button('Use anyway'));
    expect(healed(1)).toMatchObject({ anyway: true, targets: [{ tokenId: 'orc', points: 7 }] });
  });

  it('a lost answer is sent again as the same request', async () => {
    socket.healByFeature.mockResolvedValueOnce({ ok: false, error: 'No answer from the server.', local: true });
    await lay();
    await press('orc');
    await press('orc');
    expect(healed(1).requestId).toBe(healed(0).requestId);
  });

  it('other points for the open choice start it anew', async () => {
    await lay();
    await userEvent.click(button('Use Lay on Hands'));
    await userEvent.type(screen.getByRole('textbox', { name: 'Points' }), '{Control>}a{/Control}10');
    await userEvent.click(button('Choose target'));
    await press('orc');
    expect(healed()).toMatchObject({ targets: [{ tokenId: 'orc', points: 10 }] });
  });

  it('Without target opens the window with its list', async () => {
    await lay();
    await userEvent.click(button('Without target'));
    expect(screen.getByRole('combobox', { name: 'Target' })).toBeInTheDocument();
    expect(button('Heal')).toBeInTheDocument();
  });
});
