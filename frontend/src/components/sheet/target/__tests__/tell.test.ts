// Added for Mistwarden on 2026-12-26.
/** A cast told to the server (tell.ts): Remove Curse and Greater Restoration ask at whom first, the DM then chooses what ends. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useGameStore } from '@/stores/gameStore';
import { cancelTargets, pressTarget, useTargets } from '@/stores/targetStore';
import type { Token } from '@/types';
import { tellCast, type ToldCast } from '../tell';

const token = (id: string, x: number) => ({ id, name: id, position: { x, y: 2 }, size: { width: 1, height: 1 }, layer: 'token', visible: true, conditions: [] }) as unknown as Token;
const ask = vi.fn(async (_request: unknown) => ({ ok: true as const, eventId: 'e1' }));
const run = vi.fn(async () => true);
const dropped = vi.fn();
const tell = (name: string) => tellCast({
  dropped,
  ctx: { mapId: 'm', actorTokenId: 'pc', secret: false }, source: { key: name, name, symbol: null, sheet: 'c1' }, spell: { name, level: 5 },
  ask: ask as unknown as ToldCast['ask'], turn: {},
  cast: { spell: () => ({ name, spellLevel: 5, slotLevel: 5, ritual: false, spend: true }), run, problem: () => null },
});

beforeEach(() => {
  vi.clearAllMocks();
  useGameStore.getState().clearGameState();
  useGameStore.setState({ tokens: { pc: token('pc', 2), ally: token('ally', 3) }, tokenOrder: ['pc', 'ally'] });
  useTargets.setState({ choice: null, marks: [], area: null, picked: null, sending: false, refusal: null, result: null, offer: null, last: null, lost: null, drawn: null, sent: {}, aside: [] });
});

describe.each(['Remove Curse', 'Greater Restoration'])('%s', (name) => {
  it('asks for one creature in reach, and spends once the server took it', async () => {
    expect(await tell(name)).toBe(false);
    expect(useTargets.getState().choice).toMatchObject({ need: { kind: 'one' }, reachFt: { near: 5 } });
    expect([ask.mock.calls.length, run.mock.calls.length]).toEqual([0, 0]);
    pressTarget('ally');
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ kind: 'cast', targetTokenIds: ['ally'] }));
  });

  it('is cast without a target too', async () => {
    await tell(name);
    useTargets.getState().choice!.without!();
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ targetTokenIds: [] }));
    expect(dropped).not.toHaveBeenCalled();
  });

  it('says once that nothing of it was cast, where the pick is put away', async () => {
    await tell(name);
    cancelTargets();
    cancelTargets();
    expect([dropped.mock.calls.length, ask.mock.calls.length]).toEqual([1, 0]);
  });
});

it('any other spell is told at once, at nobody', async () => {
  expect(await tell('Misty Step')).toBe(true);
  expect(ask).toHaveBeenCalledWith(expect.objectContaining({ kind: 'cast', targetTokenIds: [] }));
  expect(run).toHaveBeenCalledTimes(1);
});
