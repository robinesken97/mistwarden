// Added for Mistwarden on 2026-12-26.
/** Breaking free on the own turn (tab-sheet/Actions.tsx TurnActions): a button over the actions for each effect that holds the creature. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/contexts/ToastContext';
import ToastContainer from '@/components/common/ToastContainer';
import { useGameStore } from '@/stores/gameStore';
import type { CombatantEntry } from '@/types';
import type { EffectView } from '@/types/effects';
import { TurnActions } from '../tab-sheet/Actions';
import { useHiding } from '../tab-sheet/hiding';

const socket = { on: vi.fn(), off: vi.fn(), getSocket: () => null, escapeEffect: vi.fn(async (_data: unknown): Promise<unknown> => ({ ok: true, free: true, total: 16, dc: 10 })),
  askThrow: vi.fn(async (_event: string, _data: unknown): Promise<unknown> => ({ ok: true, expression: '1d20+10', purpose: 'Escape (Strength)' })),
  rollStealth: vi.fn(async (_data: unknown): Promise<unknown> => ({ ok: true, tokenId: 'ogre', total: 15 })), clearStealth: vi.fn(), setEconomy: vi.fn() };
vi.mock('@/contexts/WebSocketContext', () => ({ useOptionalWebSocket: () => ({ socket }), useWebSocket: () => ({ socket }) }));

const effect = (id: string, effectOf: object, target = 'ogre') => ({ id, targetTokenId: target, remainingRounds: null, pending: false, concentration: false, canEnd: true, canAccept: false, effect: { modifiers: [], tone: 'harmful', ...effectOf } }) as unknown as EffectView;
const NET = effect('net', { name: 'Net', source: { kind: 'item', name: 'Net' }, modifiers: [{ kind: 'condition', condition: 'restrained' }], escape: { dc: 10, ability: 'str' } });
const HOLD = effect('hold', { name: 'Grappled', source: { kind: 'condition', name: 'Grapple' }, modifiers: [{ kind: 'condition', condition: 'grappled' }] });
const show = (effects: EffectView[], action = false) => {
  useGameStore.setState({ effects });
  const combatant = { tokenId: 'ogre', name: 'Ogre', mapId: 'm', economy: { action, bonus: false, reaction: false, movementFt: 0 } } as unknown as CombatantEntry;
  render(<QueryClientProvider client={new QueryClient()}><ToastProvider><ToastContainer /><TurnActions characterId="" combatant={combatant} socket={socket as never} /></ToastProvider></QueryClientProvider>);
};

beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); useGameStore.setState({ tokens: {} }); });

/** This browser's choice for the token's character (useSheetView). */
const realDice = () => {
  localStorage.setItem('sheet-view:c1', '{"realDice":true}');
  useGameStore.setState({ tokens: { ogre: { id: 'ogre', characterId: 'c1' } } as never });
};
const typeAndDone = async (shown: string) => {
  await userEvent.type(await screen.findByLabelText('Total rolled'), shown);
  await userEvent.click(screen.getByRole('button', { name: 'Done' }));
};

describe('Escape on the turn', () => {
  it('stands over the actions, one for each hold, and says what came of it', async () => {
    show([NET, HOLD, effect('bless', { name: 'Bless', source: { kind: 'spell', name: 'Bless' } }), { ...NET, id: 'theirs', targetTokenId: 'other' }]);
    expect(screen.getAllByRole('button').slice(0, 3).map((b) => b.textContent)).toEqual(['Escape the net', 'Escape the grapple', 'Dash']);
    await userEvent.click(screen.getByRole('button', { name: 'Escape the net' }));
    expect(socket.escapeEffect).toHaveBeenCalledWith({ effectId: 'net', tokenId: 'ogre', requestId: expect.any(String) });
    expect(await screen.findByText('Free: 16 against DC 10.')).toBeTruthy();
  });

  it("shows the holding spell's own symbol, not its school's glyph", () => {
    show([effect('web', { name: 'Web', source: { kind: 'spell', name: 'Web' }, modifiers: [{ kind: 'condition', condition: 'restrained' }], escape: { dc: 12, ability: 'str' } })]);
    // Web's mark is a drawn icon (spellMarks.ts); the school's glyph, which is only the fallback, is a masked file.
    expect(screen.getByRole('button', { name: /^Escape/ }).querySelector('svg, [data-symbol]')!.tagName).toBe('svg');
  });

  it('stands for a hold whose DC the server keeps (a spell\'s save DC), each named for its area', () => {
    const held = (name: string) => ({ ...effect(name, { name, source: { kind: 'area', name }, modifiers: [{ kind: 'condition', condition: 'restrained' }] }), canEscape: true as const });
    show([held('Web'), held('Entangle'), held('The Pit'), held('Unknown')]);
    for (const name of ['Escape the web', 'Escape the entangle', 'Escape the pit', 'Escape']) expect(screen.getByRole('button', { name })).toBeTruthy();
  });

  it('is off once the action is used', () => {
    show([NET], true);
    expect(screen.getByRole('button', { name: 'Escape the net' })).toBeDisabled();
  });

  it('is not there for a creature nothing holds', () => {
    show([]);
    expect(screen.queryByRole('button', { name: /^Escape/ })).toBeNull();
  });
});

describe('taking Dodge back', () => {
  it('goes through the turn, so the action comes back', async () => {
    socket.setEconomy.mockResolvedValue({ ok: true });
    useGameStore.setState({ effects: [effect('dodging', { name: 'Dodging', source: { kind: 'feature', name: 'Dodge' } })] });
    const combatant = { tokenId: 'ogre', name: 'Ogre', mapId: 'm', economy: { action: true, bonus: false, reaction: false, movementFt: 0, taken: [{ action: 'dodge', spent: true }] } } as unknown as CombatantEntry;
    render(<QueryClientProvider client={new QueryClient()}><ToastProvider><TurnActions characterId="" combatant={combatant} socket={socket as never} /></ToastProvider></QueryClientProvider>);
    await userEvent.click(screen.getByRole('button', { name: 'Dodge is active. Take it back' }));
    expect(socket.setEconomy).toHaveBeenCalledWith({ tokenId: 'ogre', patch: { undo: { action: 'dodge', of: 1 } } });
  });
});

describe('with real dice', () => {
  it('asks for the number of an escape, then sends it with the same try; cancelled, sends nothing', async () => {
    realDice();
    show([NET]);
    await userEvent.click(screen.getByRole('button', { name: 'Escape the net' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(socket.escapeEffect).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Escape the net' }));
    // The window says the ability short.
    expect(await screen.findByRole('dialog', { name: 'Escape (STR)' })).toBeTruthy();
    await typeAndDone('5');
    expect(socket.askThrow).toHaveBeenLastCalledWith('effect.escape', { effectId: 'net', tokenId: 'ogre', requestId: expect.any(String) });
    expect(socket.escapeEffect).toHaveBeenCalledWith({ effectId: 'net', tokenId: 'ogre', requestId: expect.any(String), typed: { total: 15 } });
  });

  it('sends a number whose answer never came again with the same try, without asking for it again', async () => {
    realDice();
    socket.escapeEffect.mockResolvedValueOnce({ ok: false, error: 'No answer from the server.', local: true });
    show([NET]);
    await userEvent.click(screen.getByRole('button', { name: 'Escape the net' }));
    await typeAndDone('5');
    await userEvent.click(screen.getByRole('button', { name: 'Escape the net' }));
    expect(screen.queryByLabelText('Total rolled')).toBeNull();
    expect(socket.askThrow).toHaveBeenCalledTimes(1);
    expect(socket.escapeEffect).toHaveBeenCalledTimes(2);
    expect(socket.escapeEffect.mock.calls[1]).toEqual(socket.escapeEffect.mock.calls[0]);
  });

  it('asks again once the server has forgotten that try', async () => {
    realDice();
    socket.escapeEffect.mockResolvedValueOnce({ ok: false, error: 'No answer from the server.', local: true });
    show([NET]);
    await userEvent.click(screen.getByRole('button', { name: 'Escape the net' }));
    await typeAndDone('5');
    const later = Date.now() + 11 * 60_000;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => later);
    await userEvent.click(screen.getByRole('button', { name: 'Escape the net' }));
    expect(await screen.findByRole('dialog', { name: 'Escape (STR)' })).toBeTruthy();
    clock.mockRestore();
    expect(socket.askThrow).toHaveBeenCalledTimes(2);
  });

  it('gives the action of Hide back where the question itself was lost', async () => {
    realDice();
    socket.askThrow.mockResolvedValueOnce({ ok: false, error: 'No answer from the server.', local: true });
    const say = vi.fn(), done = vi.fn();
    function Probe() {
      const hiding = useHiding({ tokenId: 'ogre', mapId: 'm', socket: socket as never, say });
      return <button type="button" onClick={() => void hiding.roll().then(done)}>Hide</button>;
    }
    render(<Probe />);
    await userEvent.click(screen.getByRole('button', { name: 'Hide' }));
    expect(done).toHaveBeenLastCalledWith(false);
    expect(say).toHaveBeenCalledWith('No answer from the server.');
    expect(socket.rollStealth).not.toHaveBeenCalled();
  });

  it('asks for the number of Hide; cancelled, it rolls nothing and counts as refused without a word', async () => {
    realDice();
    const say = vi.fn(), done = vi.fn();
    function Probe() {
      const hiding = useHiding({ tokenId: 'ogre', mapId: 'm', socket: socket as never, say });
      return <><button type="button" onClick={() => void hiding.roll().then(done)}>Hide</button>{hiding.dialog}</>;
    }
    render(<Probe />);
    await userEvent.click(screen.getByRole('button', { name: 'Hide' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(done).toHaveBeenLastCalledWith(false);
    expect(say).not.toHaveBeenCalled();
    expect(socket.rollStealth).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Hide' }));
    await typeAndDone('20');
    expect(socket.rollStealth).toHaveBeenCalledWith({ tokenId: 'ogre', typed: { total: 30, natural: 20 } });
  });
});
