// Added for Mistwarden on 2026-12-25.
/** What the token menu's rare actions send, what they say of the answer, and the Affliction window they open. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, renderHook, screen } from '@testing-library/react';
import { GameSystem, TokenLayer, TokenType, type CampaignMap, type Token } from '@/types';
import { NOTHING_BEFORE, useBeforeFight } from '@/stores/beforeFightStore';
import { useGameStore } from '@/stores/gameStore';
import type { EffectView } from '@/types/effects';
import { useCreatureActions, weaknessWords } from '../useCreatureActions';

const updateToken = vi.hoisted(() => vi.fn());
vi.mock('@/services/api', () => ({ api: { updateToken } }));
vi.mock('@/services/socket', () => ({ default: { applyAffliction: vi.fn() } }));

const token = (id: string, name: string) => ({ id, name, type: TokenType.NPC, layer: TokenLayer.TOKEN, characterId: null, position: { x: 0, y: 0 }, size: { width: 1, height: 1 } }) as unknown as Token;
const ogre = token('ogre', 'Ogre');
const imp = token('imp', 'Imp');

const socket = { rollInitiativeGroup: vi.fn(), setInLair: vi.fn(), markOutOfBreath: vi.fn(), setOffWeakness: vi.fn(), rollStealthGroup: vi.fn(), clearStealth: vi.fn(), wake: vi.fn(), emitEffectApply: vi.fn(), emitEffectEnd: vi.fn() };
const say = vi.fn();
const map = { gridSize: 50, width: 1000, height: 1000, feetPerSquare: 5 } as unknown as CampaignMap;
const hook = (isGM = true, selected: Token[] = [], gameSystem: GameSystem | null = null) =>
  renderHook((props: { isGM: boolean }) => useCreatureActions({ campaign: { id: 'c', gameSystem, characters: [] }, mapId: 'm', map, isGM: props.isGM, own: (t) => t.id === 'borin', socket, selected: () => selected, say }), { initialProps: { isGM } });

beforeEach(() => {
  vi.clearAllMocks();
  for (const ask of Object.values(socket)) ask.mockResolvedValue({ ok: true });
  updateToken.mockResolvedValue({});
  useGameStore.getState().clearGameState();
  useBeforeFight.setState(NOTHING_BEFORE);
  useGameStore.getState().setTokens([ogre, imp]);
});

describe('useCreatureActions', () => {
  it('sends each request for the token on its map', async () => {
    const { actions } = hook().result.current;
    socket.markOutOfBreath.mockResolvedValue({ ok: true, rounds: 3 });
    socket.setOffWeakness.mockResolvedValue({ ok: true, damage: { amount: 20, type: 'radiant' } });
    await act(async () => {
      await actions.rollGroup!(['ogre', 'imp']);
      await actions.setInLair!(ogre, true);
      await actions.outOfBreath!(ogre);
      await actions.weakness!(ogre, 'sunlight');
    });
    expect(socket.rollInitiativeGroup).toHaveBeenCalledWith({ mapId: 'm', tokenIds: ['ogre', 'imp'] });
    expect(socket.setInLair).toHaveBeenCalledWith({ tokenId: 'ogre', inLair: true, mapId: 'm' });
    expect(socket.markOutOfBreath).toHaveBeenCalledWith('ogre');
    expect(socket.setOffWeakness).toHaveBeenCalledWith({ mapId: 'm', tokenId: 'ogre', weakness: 'sunlight' });
    expect(say.mock.calls).toEqual([['Ogre is out of breath. Rounds left: 3.', 'success'], ['Ogre takes 20 radiant damage.', 'success']]);
  });

  it('puts Reckless on the creature with its own clock, hidden with it, and ends it', async () => {
    const { actions } = hook().result.current;
    await act(async () => {
      await actions.setReckless!({ ...ogre, visible: false }, { trait: 'Reckless' });
      await actions.setReckless!(ogre, { trait: 'Reckless', effectId: 'e1' });
    });
    expect(socket.emitEffectApply.mock.calls).toEqual([[expect.objectContaining({ targets: [{ tokenId: 'ogre' }], clockTokenId: 'ogre', hidden: true, effect: expect.objectContaining({ name: 'Reckless', duration: { rounds: 1 } }) })]]);
    expect(socket.emitEffectEnd).toHaveBeenCalledWith('e1');
  });

  it('says a refusal of each in the server\'s words', async () => {
    const { actions } = hook().result.current;
    for (const ask of Object.values(socket)) ask.mockResolvedValue({ ok: false, error: 'Token not found' });
    updateToken.mockRejectedValue(new Error('x'));
    await act(async () => {
      await actions.rollGroup!(['ogre', 'imp']);
      await actions.setInLair!(ogre, true);
      await actions.outOfBreath!(ogre);
      await actions.weakness!(ogre, 'stake');
      await actions.setHeight!(ogre, 10);
    });
    expect(say.mock.calls.slice(0, 4)).toEqual(Array(4).fill(['Token not found.', 'error']));
    expect(say.mock.calls[4][1]).toBe('error');
    expect(useGameStore.getState().tokens.ogre.elevation).toBeUndefined();
  });

  it('opens Affliction on the token, or on the whole selection it is one of, and closes with the DM\'s role', () => {
    const { result, rerender } = hook(true, [ogre, imp]);
    act(() => { void result.current.actions.afflict!(ogre); });
    const { unmount } = render(<>{result.current.dialog}</>);
    expect(screen.getByRole('button', { name: /^Apply .* to 2 creatures$/ })).toBeInTheDocument();
    unmount();
    rerender({ isGM: false });
    expect(result.current.dialog).toBeNull();
  });

  it('has no view for anyone but the DM, and the 5E actions only at a 5E table', () => {
    expect(hook(false).result.current.view(ogre)).toBeUndefined();
    expect(hook().result.current.view(ogre)?.mayAfflict).toBe(true);
    expect(hook(true, [], GameSystem.HORROR_D100).result.current.view(ogre)?.mayAfflict).toBeUndefined();
  });

  it('rolls Stealth for creatures and says each total, and each refusal', async () => {
    socket.rollStealthGroup.mockResolvedValue({ ok: true, rolls: [{ tokenId: 'ogre', total: 17, rollId: 'r' }], failed: [{ tokenId: 'imp', error: 'It is too bright here' }] });
    const { actions } = hook().result.current;
    await act(async () => { await actions.hide!(['ogre', 'imp']); await actions.stopHiding!(['ogre']); });
    expect(socket.rollStealthGroup).toHaveBeenCalledWith(['ogre', 'imp']);
    expect(say.mock.calls).toEqual([['Ogre: Stealth 17.', 'success'], ['Imp: It is too bright here.', 'error']]);
    expect(socket.clearStealth).toHaveBeenCalledWith('ogre');
  });

  it('wakes a sleeper: by the DM\'s word, and by a player\'s creature beside them', async () => {
    const [aria, borin] = [{ ...token('aria', 'Aria'), characterId: 'c-aria' }, { ...token('borin', 'Borin'), characterId: 'c-borin', position: { x: 1, y: 0 } }] as Token[];
    useGameStore.getState().setTokens([aria, borin]);
    useBeforeFight.setState({ night: { asleep: [{ characterId: 'c-aria', name: 'Aria' }], awake: [], restMinutes: 480, restedMinutes: 120 } as never });
    const dm = hook().result.current;
    expect([dm.mayWake(aria), dm.mayWake(borin)]).toEqual([true, false]);
    await act(async () => { await dm.actions.wake!(aria); });
    expect(socket.wake).toHaveBeenLastCalledWith({ characterId: 'c-aria' });
    const player = hook(false).result.current;
    expect(player.mayWake(aria)).toBe(false);
    act(() => { useGameStore.setState({ effects: [{ targetCharacterId: 'c-aria', pending: false, effect: { name: 'Asleep', source: { kind: 'condition' } } } as unknown as EffectView] }); });
    expect(player.mayWake(aria)).toBe(true);
    await act(async () => { await player.actions.wake!(aria); });
    expect(socket.wake).toHaveBeenLastCalledWith({ characterId: 'c-aria', tokenId: 'borin' });
    expect(say).toHaveBeenLastCalledWith('Aria is awake.', 'success');
  });

  it('puts what a weakness did in words', () => {
    expect(weaknessWords('Spawn', { ok: true, destroyed: true })).toBe('Spawn is destroyed.');
    expect(weaknessWords('Spawn', { ok: true, damage: { amount: 20, type: 'acid', byHand: true } })).toBe('Spawn keeps no hit points here. Apply 20 acid damage by hand.');
    expect(weaknessWords('Drow', { ok: true, effectId: 'e' })).toBe('The effect is on Drow.');
    expect(weaknessWords('Drow', { ok: true, note: 'Set it by hand' })).toBe('Set it by hand.');
  });
});
