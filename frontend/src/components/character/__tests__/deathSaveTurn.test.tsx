/**
 * The death save prompt worked out from the order and the sheet, and the
 * outcomes the server says back in each automation mode (useDeathSaves).
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { useGameStore } from '@/stores/gameStore';
import type { CombatState } from '@/types';
import { useDeathSaves } from '../useDeathSaves';
import { DeathSaveHint } from '@/components/character-sheets/fifth-edition/components/LivePanels';

type Handler = (payload: never) => void;
function fakeSocket() {
  const handlers = new Map<string, Handler>();
  return {
    handlers,
    on: (event: string, handler: Handler) => { handlers.set(event, handler); },
    off: (event: string) => { handlers.delete(event); },
    emitDeathSaveRoll: vi.fn(),
    emitDeathSaveAccept: vi.fn(),
    emitDeathSaveProposalsRequest: vi.fn(),
    emitDeathSavePropose: vi.fn(),
    emitDeathSaveDismiss: vi.fn(),
  };
}

const combat = (current: string | null, characterId: string | null): CombatState => ({
  active: true, round: 1, currentTokenId: current,
  combatants: [{ tokenId: 't1', mapId: 'm', name: 'Liora', imageUrl: '', initiative: 12, hp: null, type: 'player', disposition: null, characterId }],
});
const down = { hp: { current: 0, maximum: 20 }, deathSaves: { successes: 0, failures: 1 } };

describe('useDeathSaves', () => {
  beforeEach(() => { useGameStore.getState().setCombatState({ active: false, round: 0, currentTokenId: null, combatants: [] }); });

  it('is due only on the character’s own turn at 0 hit points, neither stable nor dead', () => {
    const socket = fakeSocket();
    useGameStore.getState().setCombatState(combat('t1', 'c1'));
    const due = (data: typeof down) => renderHook(() => useDeathSaves({ socket: socket as never, characterId: 'c1', data, mayRoll: true })).result.current.due;
    expect(due(down)).toBe(true);
    expect(due({ ...down, hp: { current: 3, maximum: 20 } })).toBe(false);
    expect(due({ ...down, deathSaves: { successes: 3, failures: 0 } })).toBe(false);
    expect(due({ ...down, deathSaves: { successes: 0, failures: 3 } })).toBe(false);
    expect(renderHook(() => useDeathSaves({ socket: socket as never, characterId: 'c2', data: down, mayRoll: true })).result.current.due).toBe(false);
    useGameStore.getState().setCombatState(combat(null, 'c1'));
    expect(due(down)).toBe(false);
    useGameStore.getState().setCombatState({ ...combat('t1', 'c1'), deathSaveRolled: true });
    expect(due(down)).toBe(false);
  });

  it('is due off the character’s turn where the order says its save is owed from a turn Next Round passed over', () => {
    const socket = fakeSocket();
    const due = (characterId: string, data: typeof down = down) => renderHook(() => useDeathSaves({ socket: socket as never, characterId, data, mayRoll: true })).result.current.due;
    useGameStore.getState().setCombatState({ ...combat('t9', 'c1'), deathSavesOwed: ['c1', 'c2'] });
    expect(due('c1')).toBe(true);
    expect(due('c2')).toBe(true);
    expect(due('c3')).toBe(false);
    expect(due('c1', { ...down, hp: { current: 3, maximum: 20 } })).toBe(false);
    useGameStore.getState().setCombatState({ ...combat('t9', 'c1'), active: false, deathSavesOwed: ['c1'] });
    expect(due('c1')).toBe(false);
  });

  it('rolls on the server or by hand, and accepts a proposal through deathSave.accept', () => {
    const socket = fakeSocket();
    useGameStore.getState().setCombatState(combat('t1', 'c1'));
    const { result } = renderHook(() => useDeathSaves({ socket: socket as never, characterId: 'c1', data: down, mayRoll: true }));
    // What is stored is asked for as it mounts (and on every join), so a proposal shows again after a reload.
    expect(socket.emitDeathSaveProposalsRequest).toHaveBeenCalledWith({ characterId: 'c1' });
    result.current.roll!();
    result.current.rollByHand!(14);
    expect(socket.emitDeathSaveRoll.mock.calls).toEqual([[{ characterId: 'c1' }], [{ characterId: 'c1', result: 14 }]]);

    const proposal = { proposed: { successes: 0, failures: 2 }, reason: 'failure', applied: false, dead: false, stable: false };
    act(() => socket.handlers.get('deathSave.result')!({ characterId: 'c1', d20: 6, byHand: false, mode: 'suggest', ...proposal } as never));
    act(() => socket.handlers.get('deathSave.proposals')!({ characterId: 'c1', proposals: [{ id: 'p1', characterId: 'c1', d20: 6, change: proposal, expiresAt: '' }] } as never));
    expect(result.current.pending?.text).toBe('Rolled 6: 1 failure. Apply it?');
    act(() => result.current.pending!.accept!());
    expect(socket.emitDeathSaveAccept).toHaveBeenCalledWith({ characterId: 'c1', proposalId: 'p1' });
    act(() => socket.handlers.get('deathSave.proposals')!({ characterId: 'c1', proposals: [] } as never));
    expect(result.current.pending).toBeNull();

    act(() => socket.handlers.get('deathSave.result')!({ characterId: 'c1', d20: 1, byHand: true, mode: 'manual', ...proposal, reason: 'nat1' } as never));
    expect(result.current.pending).toEqual({ text: 'Rolled 1 by hand: mark 2 failures by hand', down: true });
    act(() => socket.handlers.get('deathSave.result')!({ characterId: 'c1', d20: 20, byHand: false, mode: 'auto', ...proposal, reason: 'nat20', applied: true } as never));
    expect(result.current.pending).toEqual({ text: 'Rolled 20: back up with 1 hit point' });
    act(() => socket.handlers.get('character.hp.updated')!({ characterId: 'c1', deathSave: { ...proposal, reason: 'critical', mode: 'manual' } } as never));
    expect(result.current.pending?.text).toBe('Critical hit at 0 hit points: mark 2 failures by hand');
    act(() => socket.handlers.get('deathSave.proposals')!({ characterId: 'c1', proposals: [{ id: 'p2', characterId: 'c1', change: { ...proposal, reason: 'damage' }, expiresAt: '' }] } as never));
    expect(result.current.pending?.text).toBe('Hit at 0 hit points: 1 failure. Apply it?');
    // Declined: hidden here, and dropped on the server.
    act(() => result.current.dismiss());
    expect(socket.emitDeathSaveDismiss).toHaveBeenCalledWith({ characterId: 'c1', proposalId: 'p2' });
    expect(result.current.pending?.text).toBe('Critical hit at 0 hit points: mark 2 failures by hand');
  });

  it('keeps the sheet\'s own proposal on the server at a joined table', () => {
    const socket = fakeSocket();
    const { result } = renderHook(() => useDeathSaves({ socket: socket as never, characterId: 'c1', data: down, mayRoll: true }));
    const change = { proposed: { successes: 0, failures: 3 }, reason: 'critical', applied: false, dead: true, stable: false } as const;
    act(() => result.current.proposeLocal(change, vi.fn()));
    expect(socket.emitDeathSavePropose).toHaveBeenCalledWith({ characterId: 'c1', reason: 'critical' });
    const alone = renderHook(() => useDeathSaves({ socket: null, characterId: 'c1', data: down, mayRoll: true }));
    act(() => alone.result.current.proposeLocal(change, vi.fn()));
    expect(alone.result.current.pending?.text).toBe('Critical hit at 0 hit points: 2 failures, dead. Apply it?');
  });

  it('drops the card that said dead once the character is back', () => {
    const socket = fakeSocket();
    const { result, rerender } = renderHook((data: typeof down) => useDeathSaves({ socket: socket as never, characterId: 'c1', data, mayRoll: true }), { initialProps: down });
    act(() => socket.handlers.get('deathSave.result')!({ characterId: 'c1', d20: 4, byHand: true, mode: 'auto', proposed: { successes: 0, failures: 3 }, reason: 'failure', applied: true, dead: true, stable: false } as never));
    expect(result.current.pending?.text).toContain('dead');
    rerender({ hp: { current: 1, maximum: 20 }, deathSaves: { successes: 0, failures: 0 } });
    expect(result.current.pending).toBeNull();
  });

  it('drops what a save while down came to once the character is back, but not what brought them back', () => {
    const socket = fakeSocket();
    const { result, rerender } = renderHook((data: typeof down) => useDeathSaves({ socket: socket as never, characterId: 'c1', data, mayRoll: true }), { initialProps: down });
    const up = { hp: { current: 10, maximum: 20 }, deathSaves: { successes: 0, failures: 0 } };
    const said = { characterId: 'c1', d20: 7, byHand: true, proposed: { successes: 0, failures: 1 }, reason: 'failure', applied: true, dead: false, stable: false } as const;
    for (const mode of ['auto', 'manual'] as const) {
      act(() => socket.handlers.get('deathSave.result')!({ ...said, mode } as never));
      expect(result.current.pending?.text).toContain('Rolled 7 by hand');
      rerender(up);
      expect(result.current.pending).toBeNull();
      rerender(down);
    }
    act(() => socket.handlers.get('deathSave.result')!({ ...said, d20: 20, reason: 'nat20', mode: 'auto' } as never));
    rerender(up);
    expect(result.current.pending?.text).toContain('back up with 1 hit point');
  });

  it('offers no roll to someone who may not', () => {
    useGameStore.getState().setCombatState(combat('t1', 'c1'));
    const { result } = renderHook(() => useDeathSaves({ socket: fakeSocket() as never, characterId: 'c1', data: down, mayRoll: false }));
    expect(result.current.roll).toBeUndefined();
    expect(result.current.rollByHand).toBeUndefined();
  });
});

describe('DeathSaveHint', () => {
  it('takes a d20 from 1 to 20 by hand', () => {
    const rollByHand = vi.fn();
    render(<DeathSaveHint name="Liora" deathSave={{ due: true, roll: vi.fn(), rollByHand, pending: null, dismiss: vi.fn() }} />);
    expect(screen.getByRole('status')).toHaveTextContent('Liora is at 0 hit points. Roll a death save.');
    const field = screen.getByRole('textbox', { name: 'd20 rolled by hand' });
    const button = screen.getByRole('button', { name: 'I rolled it' });
    fireEvent.change(field, { target: { value: '21' } });
    expect(button).toBeDisabled();
    fireEvent.change(field, { target: { value: '7' } });
    fireEvent.click(button);
    expect(rollByHand).toHaveBeenCalledWith(7);
  });
});
