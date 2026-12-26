import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { api } from '@/services/api';
import type { Token } from '@/types';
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

  it('slows a character without it, and one whose sheet may not be read', async () => {
    vi.mocked(api.getCharacter).mockRejectedValue(new Error('no'));
    const { result } = renderHook(() => useMovePath(map, tokens, origin, null));
    await waitFor(() => expect(api.getCharacter).toHaveBeenCalled());
    expect(result.current?.rules.difficult?.size).toBe(1);
  });
});
