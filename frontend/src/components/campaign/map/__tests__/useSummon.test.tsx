// Added for Mistwarden on 2026-12-25.
/** Placing summoned creatures: the squares stay here until Done, one request takes all, no square and no answer counts twice. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { TokenLayer, type CreatureTemplate, type Token } from '@/types';
import type { WallSegment } from '@/types/walls';
import { useGameStore } from '@/stores/gameStore';
import { usePlacedSummons } from '@/stores/summonStore';
import type { PointerAt } from '../tools/types';
import { spotProblem, useSummon } from '../useSummon';

const api = vi.hoisted(() => ({ placeSummons: vi.fn(), getMap: vi.fn() }));
vi.mock('@/services/api', () => ({ api }));

const map = { id: 'm', width: 20, height: 20, gridSize: 50, feetPerSquare: 5 };
const caster = { id: 'maren', name: 'Maren', characterId: 'char', controlledBy: 'player', disposition: 'friendly', layer: TokenLayer.TOKEN, visible: true, position: { x: 5, y: 5 }, size: { width: 1, height: 1 } } as unknown as Token;
const wolf = { id: 'wolf', name: 'Wolf', imageUrl: null, displayMode: 'pog', statBlock: { hpMax: 11 }, size: { width: 1, height: 1 } } as unknown as CreatureTemplate;
const campaign = { id: 'c', currentMapId: 'm', useCreatureSize: true, memberships: [{ userId: 'player', role: 'PLAYER' }] } as never;
const cast = { casterCharacterId: 'char', spell: 'Conjure Animals', slotLevel: 3, logKey: 'line' };
const pick = { spell: 'Conjure Animals', slotLevel: 3, option: 2, count: 4, creature: wolf };
const say = vi.fn();
const walls: WallSegment[] = [];

const hook = (props: Partial<Parameters<typeof useSummon>[0]> = {}) => renderHook((p) => useSummon(p), { initialProps: { campaign, map, isGM: true, shown: true, walls, say, ...props } });
type Hook = ReturnType<typeof hook>;
const press = ({ result }: Hook, x: number, y: number, via: PointerAt['via'] = 'mouse') => { let took: boolean | undefined; act(() => { took = result.current.tool.down!({ via, gridCoords: { x, y } } as PointerAt); }); return took; };
const start = (props = {}) => {
  const h = hook(props);
  act(() => h.result.current.open(cast));
  act(() => h.result.current.choose(pick));
  return h;
};
const refusal = (status: number, message: string) => ({ isAxiosError: true, response: { status, data: { message } } });
const summoned = (id: string, extra: object = {}) => ({ ...caster, id, characterId: null, creatureTemplateId: 'wolf', summon: { casterCharacterId: 'char', spell: 'Conjure Animals', slotLevel: 3, concentration: true }, ...extra });

beforeEach(() => {
  vi.clearAllMocks();
  usePlacedSummons.setState({ placed: [] });
  useGameStore.getState().clearGameState();
  useGameStore.getState().setTokens([caster], 'm');
  api.placeSummons.mockResolvedValue({ message: '', tokenIds: ['a', 'b'] });
  api.getMap.mockResolvedValue({ map: { tokens: [caster] } });
});

describe('placing summoned creatures', () => {
  it('sends every square in one request, as creatures of the caster\'s side, and asks nothing before', async () => {
    const h = start();
    expect(press(h, 6, 5)).toBe(true);
    press(h, 7, 5);
    expect(api.placeSummons).not.toHaveBeenCalled();
    await act(() => h.result.current.send());
    expect(api.placeSummons).toHaveBeenCalledTimes(1);
    const [campaignId, mapId, body] = api.placeSummons.mock.calls[0];
    expect([campaignId, mapId]).toEqual(['c', 'm']);
    expect(body).toMatchObject({ casterCharacterId: 'char', casterTokenId: 'maren', spell: 'Conjure Animals', slotLevel: 3, option: 2 });
    expect(body.tokens.map((t: Token) => t.position)).toEqual([{ x: 6, y: 5 }, { x: 7, y: 5 }]);
    expect(body.tokens[0]).toMatchObject({ name: 'Wolf', creatureTemplateId: 'wolf', hp: { current: 11, max: 11, temp: 0 }, disposition: 'friendly', controlledBy: 'player', visible: true, type: 'npc' });
    expect(h.result.current.cast).toBeNull();
    expect(usePlacedSummons.getState().placed).toEqual(['line']);
  });

  it('gives a creature without a hit point number 10, never 0', async () => {
    const h = hook();
    act(() => h.result.current.open(cast));
    act(() => h.result.current.choose({ ...pick, creature: { ...wolf, statBlock: {} } as never }));
    press(h, 6, 5);
    await act(() => h.result.current.send());
    expect(api.placeSummons.mock.calls[0][2].tokens[0]).toMatchObject({ hp: { current: 10, max: 10, temp: 0 } });
  });

  it('keeps the secrecy of a hidden caster', async () => {
    useGameStore.getState().setTokens([{ ...caster, controlledBy: null, visible: false, disposition: 'hostile' } as Token], 'm');
    const h = start();
    press(h, 6, 5);
    await act(() => h.result.current.send());
    expect(api.placeSummons.mock.calls[0][2].tokens[0]).toMatchObject({ visible: false, disposition: 'hostile', showHpBar: false });
  });

  it.each([[true, 'hostile', false], [false, 'friendly', true]])('of a caster with no disposition go by its sheet: an NPC\'s %s, %s', async (npc, disposition, showHpBar) => {
    useGameStore.getState().setTokens([{ ...caster, controlledBy: null, disposition: null } as Token], 'm');
    const h = start({ campaign: { ...(campaign as object), characters: [{ id: caster.characterId, npc }] } as never });
    press(h, 6, 5);
    await act(() => h.result.current.send());
    expect(api.placeSummons.mock.calls[0][2].tokens[0]).toMatchObject({ disposition, showHpBar });
  });

  it('never takes a square twice, one off the map, or more than the spell brings', () => {
    const h = start();
    act(() => { for (let i = 0; i < 2; i++) h.result.current.tool.down!({ via: 'mouse', gridCoords: { x: 6, y: 5 } } as PointerAt); });
    press(h, 6, 5);
    press(h, 20, 5);
    expect(h.result.current.spots).toEqual([{ x: 6, y: 5 }]);
    for (let x = 0; x < 9; x++) press(h, x, 9);
    expect(h.result.current.spots).toHaveLength(4);
  });

  it('keeps large creatures off each other\'s ground', () => {
    const h = start();
    act(() => h.result.current.choose({ ...pick, creature: { ...wolf, size: { width: 2, height: 2 } } as CreatureTemplate }));
    press(h, 6, 5);
    press(h, 7, 6);
    press(h, 8, 5);
    expect(h.result.current.spots).toEqual([{ x: 6, y: 5 }, { x: 8, y: 5 }]);
  });

  it('Undo last and Escape ask the server nothing, and a drag pans', () => {
    const h = start();
    expect(press(h, 6, 5, 'drag')).toBe(false);
    press(h, 6, 5);
    press(h, 7, 5);
    act(() => h.result.current.undo());
    expect(h.result.current.spots).toEqual([{ x: 6, y: 5 }]);
    act(() => { expect(h.result.current.tool.escape!()).toBe(true); });
    expect(h.result.current).toMatchObject({ cast: null, pick: null, spots: [], overlay: null, active: false });
    expect(h.result.current.tool.escape!()).toBe(false);
    expect(press(h, 6, 5)).toBe(false);
    expect(api.placeSummons).not.toHaveBeenCalled();
    expect(usePlacedSummons.getState().placed).toEqual([]);
  });

  it('works by keys: the arrows move a square, Enter takes it', () => {
    const h = start();
    const key = (k: string, mine = true) => { let took; act(() => { took = h.result.current.key(new KeyboardEvent('keydown', { key: k }), mine); }); return took; };
    expect(key('ArrowRight', false)).toBe(false);
    for (const k of ['ArrowRight', 'ArrowUp', 'Enter', 'ArrowUp', ' ']) expect(key(k)).toBe(true);
    expect(key('x')).toBe(false);
    expect(h.result.current.spots).toEqual([{ x: 6, y: 6 }, { x: 6, y: 7 }]);
  });

  it('says a refusal in the server\'s words and keeps the choice', async () => {
    api.placeSummons.mockRejectedValue(refusal(400, 'The caster is not concentrating on Conjure Animals'));
    const h = start();
    press(h, 6, 5);
    await act(() => h.result.current.send());
    expect(say).toHaveBeenCalledWith('The caster is not concentrating on Conjure Animals.', 'error');
    expect(h.result.current).toMatchObject({ spots: [{ x: 6, y: 5 }], busy: false });
    await act(() => h.result.current.send());
    expect(api.getMap).not.toHaveBeenCalled();
    expect(api.placeSummons).toHaveBeenCalledTimes(2);
  });

  it.each([['no answer', new Error('timeout')], ['a gateway\'s answer', refusal(502, 'Bad Gateway')]])('after %s it looks before it sends again: creatures that came are not doubled', async (_what, lost) => {
    api.placeSummons.mockRejectedValueOnce(lost);
    const h = start();
    press(h, 6, 5);
    await act(() => h.result.current.send());
    expect(say).toHaveBeenCalledWith(expect.stringMatching(/^No answer from the server/), 'error');
    api.getMap.mockResolvedValue({ map: { tokens: [caster, summoned('new')] } });
    await act(() => h.result.current.send());
    expect(api.placeSummons).toHaveBeenCalledTimes(1);
    expect(h.result.current.cast).toBeNull();
    expect(useGameStore.getState().tokens.new).toBeDefined();
  });

  it('after no answer it sends again only where nothing came, and not while it cannot look', async () => {
    const old = summoned('old') as unknown as Token;
    useGameStore.getState().setTokens([caster, old], 'm');
    api.placeSummons.mockRejectedValueOnce(new Error('timeout'));
    const h = start();
    press(h, 6, 5);
    await act(() => h.result.current.send());
    api.getMap.mockRejectedValueOnce(refusal(403, 'Forbidden'));
    await act(() => h.result.current.send());
    expect(api.placeSummons).toHaveBeenCalledTimes(1);
    api.getMap.mockResolvedValue({ map: { tokens: [caster, old] } });
    await act(() => h.result.current.send());
    expect(api.getMap).toHaveBeenCalledTimes(2);
    expect(api.placeSummons).toHaveBeenCalledTimes(2);
    expect(h.result.current.cast).toBeNull();
  });

  const raise = { casterCharacterId: 'char', spell: 'Animate Dead', slotLevel: 3 };
  const skeleton = { ...pick, spell: 'Animate Dead', option: 0, count: 1, creature: { ...wolf, id: 'skeleton', name: 'Skeleton' } as CreatureTemplate };
  const zombie = { ...skeleton, creature: { ...wolf, id: 'zombie', name: 'Zombie' } as CreatureTemplate };
  const raised = summoned('new', { creatureTemplateId: 'skeleton', summon: { casterCharacterId: 'char', spell: 'Animate Dead', slotLevel: 3, concentration: false } });
  const reopen = (h: Hook, from: object, what: typeof pick) => {
    act(() => h.result.current.open({ ...raise, ...from }));
    act(() => h.result.current.choose(what));
    press(h, 7, 5);
  };
  const lose = async () => {
    api.placeSummons.mockRejectedValueOnce(new Error('timeout'));
    const h = hook();
    reopen(h, { logKey: 'line' }, skeleton);
    await act(() => h.result.current.send());
    act(() => { h.result.current.tool.escape!(); });
    api.getMap.mockResolvedValue({ map: { tokens: [caster, raised] } });
    say.mockClear();
    return h;
  };

  it.each([['the same line', { logKey: 'line' }], ['the token menu', {}]])('a lost answer outlives Escape: opened again from %s, creatures that came are not doubled', async (_what, from) => {
    const h = await lose();
    // Another form picked the second time is the same cast all the same.
    reopen(h, from, zombie);
    await act(() => h.result.current.send());
    expect(api.placeSummons).toHaveBeenCalledTimes(1);
    expect(say).toHaveBeenCalledWith(expect.stringMatching(/already\. Nothing new was placed\.$/), 'success');
    expect(h.result.current.cast).toBeNull();
    // The log's line offers the creatures no more, wherever this was opened from.
    expect(usePlacedSummons.getState().placed).toContain('line');
    // Settled: a cast after it is one of its own.
    reopen(h, {}, zombie);
    await act(() => h.result.current.send());
    expect(api.placeSummons).toHaveBeenCalledTimes(2);
  });

  it('a lost answer holds up no other cast: another line of the log is sent', async () => {
    const h = await lose();
    reopen(h, { logKey: 'later' }, skeleton);
    await act(() => h.result.current.send());
    expect(api.placeSummons).toHaveBeenCalledTimes(2);
  });

  it('one press of Done at a time, and no square or Escape while it runs', async () => {
    let answer: (v: unknown) => void = () => undefined;
    api.placeSummons.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const h = start();
    press(h, 6, 5);
    act(() => { void h.result.current.send(); });
    act(() => { void h.result.current.send(); });
    press(h, 7, 5);
    act(() => { h.result.current.tool.escape!(); });
    expect(h.result.current.spots).toHaveLength(1);
    await act(async () => answer({ message: '', tokenIds: [] }));
    expect(api.placeSummons).toHaveBeenCalledTimes(1);
    expect(h.result.current.cast).toBeNull();
  });

  it('reads the map again where the table is on another one', async () => {
    api.getMap.mockResolvedValue({ map: { tokens: [caster, summoned('new')] } });
    const h = start({ campaign: { ...(campaign as object), currentMapId: 'other' } as never });
    press(h, 6, 5);
    await act(() => h.result.current.send());
    expect(useGameStore.getState().tokens.new).toBeDefined();
  });

  it('is nothing for a player, waits in a player preview, and goes with the map and the caster\'s token', () => {
    const player = hook({ isGM: false });
    act(() => player.result.current.open(cast));
    expect(player.result.current.cast).toBeNull();

    const h = start();
    press(h, 6, 5);
    const props = { campaign, map, isGM: true, shown: true, walls, say };
    h.rerender({ ...props, shown: false });
    expect(h.result.current).toMatchObject({ active: false, overlay: null });
    h.rerender(props);
    expect(h.result.current.spots).toHaveLength(1);
    h.rerender({ ...props, map: { ...map, id: 'n' } });
    expect(h.result.current.cast).toBeNull();

    const other = start();
    act(() => useGameStore.getState().removeToken('maren', 'm'));
    expect(other.result.current.cast).toBeNull();
  });
});

describe('what speaks against a square', () => {
  const around = { caster, rangeFt: 60, tokens: [caster], walls, map };
  const one = { width: 1, height: 1 };
  it('range, a wall in the line of sight, a token on it', () => {
    expect(spotProblem({ x: 8, y: 5 }, one, around)).toBeNull();
    expect(spotProblem({ x: 18, y: 5 }, one, around)).toBe('Out of range');
    expect(spotProblem({ x: 5, y: 5 }, one, around)).toBe('Occupied');
    // A wall across the whole map between columns 6 and 7.
    const wall = [{ id: 'w', type: 'wall', x1: 350, y1: 0, x2: 350, y2: 1000 }] as unknown as WallSegment[];
    expect(spotProblem({ x: 8, y: 5 }, one, { ...around, walls: wall })).toBe('No line of sight');
    expect(spotProblem({ x: 18, y: 5 }, one, { ...around, caster: null })).toBeNull();
  });
});
