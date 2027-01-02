/**
 * useEffectsSync: `effects.state` is mirrored into the game store as it
 * arrives, asked for on joining and again (once, after a pause) when the
 * set of tokens the page is sent changes, and what a turn hook says is shown
 * as a toast. Listeners are put on and taken off through the socket client.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import type { EffectHookEvent, EffectsStateEvent } from '@/types/effects';
import { useTableCards } from '@/stores/tableCardsStore';
import { useGameStore } from '@/stores/gameStore';

const handlers = new Map<string, (data: never) => void>();
const client = {
  requests: 0,
  onEffectsState: vi.fn((cb: (e: EffectsStateEvent) => void) => handlers.set('effects.state', cb)),
  onEffectHook: vi.fn((cb: (e: EffectHookEvent) => void) => handlers.set('effect.hook', cb)),
  ...Object.fromEntries(Object.entries({
    onCharacterDied: 'character.died', onCurseNotice: 'item.curse.notice', onCurseRevealed: 'item.curse.revealed', onIdentifyAsked: 'item.identify.asked', onItemSecretsChanged: 'item.secrets.changed',
  }).map(([method, event]) => [method, (cb: (data: never) => void) => handlers.set(event, cb)])),
  emitEffectEnd: vi.fn(async (_id: string): Promise<{ ok: boolean; error?: string }> => ({ ok: true })),
  endSheetRage: vi.fn(async (_id: string) => ({ ok: true })),
  updateCreature: vi.fn(async () => ({ ok: true })),
  fall: vi.fn(async (_: unknown): Promise<{ ok: boolean; error?: string }> => ({ ok: true })),
  off: vi.fn((event: string) => handlers.delete(event)),
  unseat: vi.fn(async (_: unknown) => ({ ok: true })),
  emitEffectsRequestState: vi.fn(() => { client.requests += 1; }),
};
let joinedEpoch = 1;
const showToast = vi.fn();
const dismissToast = vi.fn();
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket: client, joinedEpoch }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast, dismissToast }) }));
const table = vi.hoisted(() => ({ userRole: 'GM' as string, automation: {} as Record<string, string> }));
vi.mock('@/contexts/CampaignContext', () => ({ useOptionalCampaign: () => ({ userRole: table.userRole, campaign: { automation: table.automation } }) }));
const mocks = vi.hoisted(() => ({ getCharacter: vi.fn(), updateCharacter: vi.fn(async (..._: unknown[]) => ({})) }));
vi.mock('@/services/api', () => ({ api: { getCharacter: mocks.getCharacter, updateCharacter: mocks.updateCharacter } }));

import { useEffectsSync } from '../useEffectsSync';

const view = {
  id: 'e1', targetTokenId: 'gob', remainingRounds: 10, pending: false, concentration: false, canEnd: true, canAccept: false,
  effect: { name: 'Bane', source: { kind: 'spell', name: 'Bane' }, modifiers: [] },
};

beforeEach(() => {
  vi.useFakeTimers();
  handlers.clear();
  client.requests = 0;
  client.off.mockClear();
  showToast.mockClear();
  dismissToast.mockClear();
  joinedEpoch = 1;
  table.userRole = 'GM';
  table.automation = {};
  client.emitEffectEnd.mockClear();
  for (const mock of Object.values(mocks)) mock.mockClear();
  useGameStore.getState().clearGameState();
});
afterEach(() => vi.useRealTimers());

describe('useEffectsSync', () => {
  it('writes what arrives into the store, whole each time', () => {
    renderHook(() => useEffectsSync());
    act(() => handlers.get('effects.state')!({ effects: [view] } as never));
    expect(useGameStore.getState().effects).toEqual([view]);
    act(() => handlers.get('effects.state')!({ effects: [] } as never));
    expect(useGameStore.getState().effects).toEqual([]);
  });

  it('asks for the state at once on joining, and again on each rejoin', () => {
    const { rerender } = renderHook(() => useEffectsSync());
    expect(client.requests).toBe(1);
    joinedEpoch = 2;
    rerender();
    expect(client.requests).toBe(2);
  });

  it('asks again, once, a moment after the tokens it is sent change, and not for a token that only moves', () => {
    renderHook(() => useEffectsSync());
    act(() => { vi.advanceTimersByTime(1000); });
    expect(client.requests).toBe(1);
    act(() => useGameStore.getState().setTokens([{ id: 'a' }, { id: 'b' }] as never, 'm1'));
    act(() => useGameStore.getState().setTokens([{ id: 'a' }, { id: 'b' }, { id: 'c' }] as never, 'm1'));
    expect(client.requests).toBe(1);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(client.requests).toBe(2);
    act(() => useGameStore.getState().setTokens([{ id: 'a', position: { x: 2, y: 2 } }, { id: 'b' }, { id: 'c' }] as never, 'm1'));
    act(() => { vi.advanceTimersByTime(1000); });
    expect(client.requests).toBe(2);
  });

  it('puts a light about to go out and the saves a creature owes on a card, not in a toast', () => {
    renderHook(() => useEffectsSync());
    showToast.mockClear();
    act(() => handlers.get('effect.hook')!({ effect: 'Burn time', text: 'x', characterId: 'c1', burning: { characterId: 'c1', gear: 'torch', minutesLeft: 10 } } as never));
    act(() => handlers.get('effect.hook')!({ effect: 'Save due', text: 'x', characterId: 'c1', saves: [] } as never));
    expect(showToast).not.toHaveBeenCalled();
    expect(Object.keys(useTableCards.getState().told)).toEqual(['Burn time:c1:torch', 'Save due:c1']);
  });

  it('shows what a hook says as a toast, and lets go of its listeners when it unmounts', () => {
    const { unmount } = renderHook(() => useEffectsSync());
    act(() => handlers.get('effect.hook')!({ effectId: 'e1', effect: 'Regeneration', text: 'Regeneration: heals 3' } as never));
    expect(showToast).toHaveBeenCalledWith('Regeneration: heals 3', 'info', 8000);
    unmount();
    expect(client.off).toHaveBeenCalledWith('effects.state', expect.any(Function));
    expect(client.off).toHaveBeenCalledWith('effect.hook', expect.any(Function));
  });
});

describe('the notices nobody heard', () => {
  const hear = (event: string, data: unknown) => { act(() => handlers.get(event)!(data as never)); return showToast.mock.lastCall![0] as string; };

  it('says a death, a curse, a question about an item and a changed note, one line each', () => {
    useGameStore.setState({ tokens: { t1: { id: 't1', name: 'Aldra', characterId: 'ch1' } } as never });
    renderHook(() => useEffectsSync());
    expect(hear('character.died', { characterId: 'ch1', attuned: 2 })).toBe('Aldra died, attuned to 2 items. The attunement ends with death: end it on the sheet.');
    expect(hear('character.died', { characterId: 'other', attuned: 1 })).toMatch(/^A character died, attuned to 1 item\./);
    const of = { characterId: 'ch1', characterName: 'Aldra', name: 'Odd Ring' };
    expect(hear('item.curse.notice', { ...of, why: 'unclear' })).toBe('Odd Ring of Aldra may have shown its curse. Decide on the sheet.');
    expect(hear('item.curse.notice', { ...of, why: 'gone' })).toBe('Odd Ring of Aldra carries a curse and has another name now. Look at the sheet.');
    expect(hear('item.curse.notice', { ...of, why: 'laidDown' })).toBe('Aldra laid down Odd Ring, which carries a curse.');
    expect(hear('item.curse.revealed', { ...of, inventoryIndex: 0 })).toBe('Odd Ring of Aldra is cursed.');
    expect(hear('item.identify.asked', { ...of, userId: 'u1', inventoryIndex: 0, secretIds: ['s1'] })).toBe('Identify asked on the sheet of Aldra: Odd Ring.');
    expect(hear('item.identify.asked', { ...of, userId: 'u1', inventoryIndex: 0, secretIds: [] })).toMatch(/It is an ordinary item\.$/);
    expect(hear('item.secrets.changed', { characterId: 'ch1' })).toBe('The hidden item notes of Aldra changed.');
  });
});

describe('the button on a notice', () => {
  const FALL = { effect: 'Falling', text: 'Harpy falls 30 ft: it is prone.', tokenId: 'harpy', fall: { id: 'f1', expression: '3d6' } };
  const action = (event: unknown): { label: string; toastId?: string; onClick: () => void } | undefined => { act(() => handlers.get('effect.hook')!(event as never)); return showToast.mock.lastCall![3]; };
  beforeEach(() => client.fall.mockClear());

  it('lands the fall the server told of, says why where it did not work, and takes it back in the same notice', async () => {
    renderHook(() => useEffectsSync());
    const button = action(FALL)!;
    expect(button.label).toBe('Apply fall damage');
    await act(async () => button.onClick());
    expect(client.fall).toHaveBeenCalledExactlyOnceWith({ fallId: 'f1' });
    client.fall.mockResolvedValueOnce({ ok: false, error: 'That fall is over' });
    await act(async () => button.onClick());
    expect(showToast).toHaveBeenLastCalledWith('That fall is over', 'error');
    const back = action({ ...FALL, fall: { undo: 'f1' } })!;
    expect([back.label, back.toastId]).toEqual(['Take back', button.toastId]);
    await act(async () => back.onClick());
    expect(client.fall).toHaveBeenLastCalledWith({ undo: 'f1' });
  });

  it('asks for the total of real dice first, and sends nothing where that is cancelled', async () => {
    const { result } = renderHook(() => useEffectsSync());
    const button = action({ ...FALL, fall: { id: 'f1', expression: '3d6', types: true } })!;
    act(() => button.onClick());
    const drawn = render(<>{result.current}</>);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '11' } });
    drawn.rerender(<>{result.current}</>);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Done' })); });
    expect(client.fall).toHaveBeenCalledExactlyOnceWith({ fallId: 'f1', typed: { total: 11 } });
    act(() => button.onClick());
    drawn.rerender(<>{result.current}</>);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Cancel' })); });
    expect(client.fall).toHaveBeenCalledTimes(1);
  });

  it('brings a rider down, and puts it back', async () => {
    renderHook(() => useEffectsSync());
    const ride = (more: object) => action({ effect: 'Mount', text: 'Aldra comes off', tokenId: 'hero', ride: more })!;
    const down = ride({ id: 'r1' });
    await act(async () => down.onClick());
    const back = ride({ undo: 'r1' });
    await act(async () => back.onClick());
    expect([down.label, back.label, client.unseat.mock.calls]).toEqual(['Bring it down', 'Take back', [[{ id: 'r1' }], [{ undo: 'r1' }]]]);
  });

  it('is not there for a player, nor where the server only says the fall', () => {
    renderHook(() => useEffectsSync()).unmount();
    const said = renderHook(() => useEffectsSync());
    expect(action({ ...FALL, fall: undefined })).toBeUndefined();
    said.unmount();
    table.userRole = 'PLAYER';
    renderHook(() => useEffectsSync());
    expect(action(FALL)).toBeUndefined();
  });

  it.each(['GM', 'PLAYER'])('ends a rage that may be over, by its id (%s)', (role) => {
    table.userRole = role;
    renderHook(() => useEffectsSync());
    const button = action({ effect: 'Rage', text: 'Rage: ends now unless you attacked', characterId: 'c1', ends: 'row1' })!;
    expect(button.label).toBe('End rage');
    button.onClick();
    expect(client.emitEffectEnd).toHaveBeenCalledExactlyOnceWith('row1', undefined, true);
    // One the sheet keeps by hand.
    action({ effect: 'Rage', text: 'Rage: ends now unless you attacked', characterId: 'c1', ends: 'sheet:rage' })!.onClick();
    expect(client.endSheetRage).toHaveBeenLastCalledWith('c1');
    const kept = (characterId: string) => action({ effect: 'Rage', text: 'Rage: ends now unless you attacked', characterId, ends: 'sheet:rage' })!.toastId;
    expect(kept('c1')).not.toBe(kept('c2'));
    expect(client.emitEffectEnd).toHaveBeenCalledTimes(1);
    expect(action({ effect: 'Rage', text: 'Rage: is over', characterId: 'c1' })).toBeUndefined();
  });

  it('takes the notice away once its effect is over, whoever ended it, and leaves it while it holds', () => {
    renderHook(() => useEffectsSync());
    action({ effect: 'Rage', text: 'Rage: ends now unless you attacked', characterId: 'c1', ends: 'e1' });
    act(() => handlers.get('effects.state')!({ effects: [view] } as never));
    expect(dismissToast).not.toHaveBeenCalled();
    act(() => handlers.get('effects.state')!({ effects: [] } as never));
    act(() => handlers.get('effects.state')!({ effects: [] } as never));
    expect(dismissToast).toHaveBeenCalledExactlyOnceWith('ends:e1');
  });

  it('says nothing where the effect was over when it was pressed, and any other refusal', async () => {
    renderHook(() => useEffectsSync());
    const button = action({ effect: 'Rage', text: 'Rage: ends now unless you attacked', characterId: 'c1', ends: 'row1' })!;
    showToast.mockClear();
    client.emitEffectEnd.mockResolvedValueOnce({ ok: false, error: 'Effect not found' });
    await act(async () => button.onClick());
    expect(showToast).not.toHaveBeenCalled();
    client.emitEffectEnd.mockResolvedValueOnce({ ok: false, error: 'No answer from the server.' });
    await act(async () => button.onClick());
    expect(showToast).toHaveBeenCalledExactlyOnceWith('No answer from the server.', 'error');
  });

  it('ends a character\'s concentration on its sheet, and a creature\'s by the effects it holds', async () => {
    renderHook(() => useEffectsSync());
    mocks.getCharacter.mockResolvedValue({ character: { updatedAt: '7', data: { characterName: 'Aldra', concentration: { spell: 'Bless' } } } });
    const line = { effectId: 'incapacitated:ch1', effect: 'Concentration', text: 'x', characterId: 'ch1' };
    await act(async () => action(line)!.onClick());
    expect(mocks.updateCharacter).toHaveBeenCalledExactlyOnceWith('ch1', { data: { characterName: 'Aldra', concentration: null }, updatedAt: '7' });

    act(() => useGameStore.getState().setEffects([{ ...view, concentrationOf: 'harpy' }, { ...view, id: 'e2' }] as never));
    await act(async () => action({ ...line, effectId: 'incapacitated:harpy', characterId: undefined, tokenId: 'harpy' })!.onClick());
    expect(client.emitEffectEnd).toHaveBeenCalledExactlyOnceWith('e1');
    // One the server keeps on the token ends there, with all it holds up.
    act(() => useGameStore.setState({ tokensMapId: 'm1', tokens: { mage: { id: 'mage', creatureState: { concentration: { spell: 'Bless' } } } } as never }));
    await act(async () => action({ ...line, effectId: 'incapacitated:mage', characterId: undefined, tokenId: 'mage' })!.onClick());
    expect(client.updateCreature).toHaveBeenCalledExactlyOnceWith({ mapId: 'm1', tokenId: 'mage', concentration: { end: true } });
    expect(client.emitEffectEnd).toHaveBeenCalledTimes(1);
    // An effect of that name on somebody is another matter.
    expect(action({ ...line, effectId: 'e9' })).toBeUndefined();
  });
});
