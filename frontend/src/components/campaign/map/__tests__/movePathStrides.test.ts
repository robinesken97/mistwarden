import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { api } from '@/services/api';
import type { Token } from '@/types';
import { useGameStore } from '@/stores/gameStore';
import { useMovePath } from '../movementBudget';
import { pastBudget, planMovePath, planTips } from '../layers/drawMovePath';

vi.mock('@/services/api', () => ({ api: { getCharacter: vi.fn() } }));

const map = { width: 20, height: 20, gridType: 'square' as const, feetPerSquare: 5, diagonalRule: 'flat' as const, difficultCells: [{ x: 1, y: 0 }] };
const token = { id: 't1', characterId: 'c1', position: { x: 0, y: 0 }, size: { width: 1, height: 1 } } as unknown as Token;
const tokens = [token];
const origin = { x: 0, y: 0 };
const ranger = (level: number) => ({ classes: [{ name: 'Ranger', level }], features: [{ name: "Land's Stride", source: 'class' }] });

/** In a fight the path is the way the server takes, by the creatures this page knows. */
describe('the ruler round other creatures', () => {
  const at = (id: string, x: number, y: number, more: object = {}) => ({ id, type: 'npc', layer: 'token', visible: true, position: { x, y }, size: { width: 1, height: 1 }, ...more }) as unknown as Token;
  const open = { ...map, difficultCells: [] };
  const plan = (others: Token[], economy: object = {}) => {
    const before = useGameStore.getState().combat;
    useGameStore.setState({ combat: { ...before, active: true, currentTokenId: 't1', combatants: [{ tokenId: 't1', economy: { movementFt: 0, budgetFt: 30, ...economy } }] } as never });
    const all = [at('t1', 1, 1), ...others];
    const creatures = { sides: new Map(all.map((t) => [t.id, t.id === 't1' ? 'party' : t.id.startsWith('friend') ? 'party' : 'hostile'] as const)), isDown: (t: Token) => t.id === 'down' };
    const { from, rules, movedFt, budgetFt, map: size } = renderHook(() => useMovePath(open, all, { x: 1, y: 1 }, null, undefined, true, undefined, undefined, undefined, undefined, creatures)).result.current!;
    act(() => useGameStore.setState({ combat: before }));
    return planMovePath(from, { x: 5, y: 1 }, rules, movedFt, budgetFt, size);
  };
  const column = (id: string, more: object = {}, rows = 20) => Array.from({ length: rows }, (_, y) => at(`${id}${y}`, 3, y, more));

  it('goes round a foe, through a friend, a hidden or a dead one, and says where no way leads', () => {
    expect(plan([at('foe', 3, 1)]).steps.map((s) => s.cell)).not.toContainEqual({ x: 3, y: 1 });
    expect(plan(column('foe', {}, 4))).toMatchObject({ costFt: 30, noWay: false });
    expect(plan(column('friend'))).toMatchObject({ costFt: 25, noWay: false });
    expect(plan([...column('foe').slice(2), at('hidden', 3, 1, { visible: false }), at('down', 3, 0)])).toMatchObject({ costFt: 20, noWay: false });
    const none = plan(column('foe'));
    expect([none.noWay, pastBudget(none), planTips(none).end]).toEqual([true, true, { text: 'No way there', tone: 'danger' }]);
  });

  it('goes through a foe that an overrun opened this turn', () => {
    expect(plan(column('foe'), { passes: ['foe1'] }).noWay).toBe(false);
  });

  it('takes a nimble one through a larger foe', () => {
    const large = Array.from({ length: 10 }, (_, i) => at(`foe${i}`, 3, i * 2, { size: { width: 2, height: 2 } }));
    expect(plan(large, { nimble: true }).noWay).toBe(false);
    expect(plan(large).noWay).toBe(true);
    // Its own token fills a square as a Medium creature's does.
    expect(plan(column('foe'), { nimble: true })).toMatchObject({ costFt: 25, noWay: false });
  });

  it('shows where the feet end on a move too long for them, whoever stands there', () => {
    const far = plan(column('foe'), { movementFt: 20 });
    expect([far.noWay, pastBudget(far), planTips(far)]).toEqual([false, true, { reach: { index: 1, text: '30 of 30 ft' }, end: { text: '40 of 30 ft', tone: 'danger' } }]);
  });

  it('plans anew where the same square is left for a place between two', () => {
    const rules = { feetPerSquare: 5, difficult: new Set<string>(), blocked: new Set(['4,1']) };
    const size = { width: 9, height: 9 };
    const from = { x: 1, y: 1 };
    expect(planMovePath(from, { x: 4, y: 1 }, rules, 0, 30, size).noWay).toBe(true);
    expect(planMovePath(from, { x: 3.5, y: 1 }, rules, 0, 30, size).noWay).toBe(false);
  });
});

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

describe("the ruler's difficult terrain of one kind", () => {
  it('is free to a creature the server says it is, and painted ground is not', () => {
    const before = useGameStore.getState().combat;
    const costOf = (free?: object) => {
      useGameStore.setState({ combat: { ...before, active: true, currentTokenId: 't1', combatants: [{ tokenId: 't1', economy: { movementFt: 0, budgetFt: 30, ...(free && { free }) } }] } as never });
      const groundWithout = vi.fn(() => ({ cells: new Set<string>(), costs: new Map<string, number>() }));
      const { result } = renderHook(() => useMovePath(map, tokens, origin, null, new Set(['9,9']), true, undefined, undefined, undefined, undefined, undefined, undefined, groundWithout));
      return [result.current!.rules.difficult.has('9,9'), result.current!.rules.difficult.size, groundWithout.mock.calls.length > 0];
    };
    expect(costOf({ named: ['ice'] })).toEqual([false, 1, true]);
    expect(costOf()).toEqual([true, 2, false]);
    act(() => useGameStore.setState({ combat: before }));
  });
});

describe("the ruler's wall corners", () => {
  const walls = { crosses: () => false, cuts: () => true };
  const rulesFor = (statBlock: object, elevation = 0) => {
    const before = useGameStore.getState().combat;
    useGameStore.setState({ combat: { ...before, active: true, currentTokenId: 't1', combatants: [{ tokenId: 't1', economy: { movementFt: 0, budgetFt: 30 } }] } as never });
    const all = [{ ...token, characterId: null, statBlock, elevation } as unknown as Token];
    const { rules } = renderHook(() => useMovePath(map, all, origin, null, undefined, true, undefined, undefined, undefined, undefined, undefined, walls)).result.current!;
    act(() => useGameStore.setState({ combat: before }));
    return rules;
  };

  it('count on foot, and not for who flies or moves through walls', () => {
    expect(rulesFor({ speed: '30 ft., fly 60 ft.' }).walls).toBe(walls);
    expect(rulesFor({ speed: '30 ft., fly 60 ft.' }, 10).walls).toBeUndefined();
    expect(rulesFor({ speed: '0 ft., fly 30 ft.' }).walls).toBeUndefined();
    expect(rulesFor({ speed: '40 ft.', traits: [{ name: 'Incorporeal Movement' }] }).walls).toBeUndefined();
  });
});
