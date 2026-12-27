import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { api } from '@/services/api';
import type { Token } from '@/types';
import { useGameStore } from '@/stores/gameStore';
import { useMovePath } from '../movementBudget';

vi.mock('@/services/api', () => ({ api: { getCharacter: vi.fn() } }));

const map = { gridType: 'square' as const, feetPerSquare: 5, diagonalRule: 'flat' as const, difficultCells: [{ x: 1, y: 0 }] };
const token = { id: 't1', characterId: 'c1', position: { x: 0, y: 0 }, size: { width: 1, height: 1 } } as unknown as Token;
const tokens = [token];
const origin = { x: 0, y: 0 };
const ranger = (level: number) => ({ classes: [{ name: 'Ranger', level }], features: [{ name: "Land's Stride", source: 'class' }] });

/** Outside a fight no turn economy says who strides: the sheet does. */
describe("the ruler's difficult terrain outside a fight", () => {
  beforeEach(() => { vi.mocked(api.getCharacter).mockReset(); });

  it("does not slow a ranger with Land's Stride", async () => {
    vi.mocked(api.getCharacter).mockResolvedValue({ character: { id: 'c1', gameSystem: 'FIFTH_EDITION', data: ranger(8) } } as never);
    const { result } = renderHook(() => useMovePath(map, tokens, origin, null));
    await waitFor(() => expect(result.current?.rules.difficult?.size).toBe(0));
  });

  it('slows a character without it whose sheet is read, until a level-up gives it', async () => {
    const sheet = (data: object) => ({ id: 'c1', gameSystem: 'FIFTH_EDITION', data });
    vi.mocked(api.getCharacter).mockResolvedValue({ character: sheet({ classes: [{ name: 'Ranger', level: 7 }], features: [] }) } as never);
    const heard: Array<(data: object) => void> = [];
    const socket = { on: (_: string, f: (data: object) => void) => heard.push(f), off: vi.fn() } as never;
    const { result } = renderHook(() => useMovePath(map, tokens, origin, null, undefined, true, undefined, undefined, undefined, socket));
    await act(async () => {});
    expect(api.getCharacter).toHaveBeenCalled();
    expect(result.current?.rules.difficult?.size).toBe(1);
    act(() => heard.forEach((f) => f({ characterId: 'c1', character: sheet(ranger(8)) })));
    expect(result.current?.rules.difficult?.size).toBe(0);
  });

  it('doubles the cost of a Prone everybody sees, not of one only the DM sees, as the server counts it', () => {
    const cost = (hiddenConditions: string[]) => renderHook(() => useMovePath(map, [{ ...token, characterId: null, conditions: ['Prone'], hiddenConditions } as unknown as Token], origin, null)).result.current?.rules.slowed;
    expect([cost([]), cost(['prone'])]).toEqual([true, false]);
  });

  it('slows a character without it, and one whose sheet may not be read', async () => {
    vi.mocked(api.getCharacter).mockRejectedValue(new Error('no'));
    const { result } = renderHook(() => useMovePath(map, tokens, origin, null));
    await waitFor(() => expect(api.getCharacter).toHaveBeenCalled());
    expect(result.current?.rules.difficult?.size).toBe(1);
  });
});

describe("the ruler's difficult terrain on a turn the server says none slows it", () => {
  it('counts neither painted ground nor a spell\'s', () => {
    const before = useGameStore.getState().combat;
    const economy = { action: true, bonus: false, reaction: false, movementFt: 0, budgetFt: 60, dashed: true, strides: 'all' };
    useGameStore.setState({ combat: { ...before, active: true, currentTokenId: 't1', combatants: [{ tokenId: 't1', economy }] } as never });
    const web = new Set(['2,0']);
    const { result } = renderHook(() => useMovePath(map, tokens, origin, null, web, true, new Map([['2,0', 4]]), undefined, { cells: web, costs: new Map([['2,0', 4]]) }));
    expect(result.current?.rules.difficult?.size).toBe(0);
    expect(result.current?.rules.costly?.size).toBe(0);
    act(() => useGameStore.setState({ combat: before }));
  });
});
