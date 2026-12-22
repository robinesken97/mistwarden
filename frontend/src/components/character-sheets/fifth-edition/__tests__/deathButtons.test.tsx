// Added for Mistwarden on 2026-12-22.
/** Stabilize and Revive under Death Saves: shown only when there is something to do, checked again inside the save. */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, renderHook, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DeathButtons from '../components/DeathButtons';
import { revived, stabilized, useDeathActions } from '@/components/character/useDeathActions';
import { lineText, logParts } from '@/utils/logLine';
import type { FifthEditionCharacterData as Sheet } from '@/types/game-systems/fifthEdition';

const sheet = (current: number, failures: number, successes = 0, over: object = {}) => ({ hp: { current, maximum: 30, temporary: 0 }, deathSaves: { successes, failures }, ...over }) as unknown as Sheet;
const actions = { stabilize: vi.fn(), revive: vi.fn() };
afterEach(() => { cleanup(); actions.stabilize.mockClear(); actions.revive.mockClear(); });

describe('the buttons', () => {
  it.each([['up', sheet(5, 0)], ['stable', sheet(0, 0, 3)]])('show nothing for a creature that is %s', (_, data) => {
    const { container } = render(<DeathButtons sheet={data} actions={actions} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('offer Stabilize while dying', async () => {
    render(<DeathButtons sheet={sheet(0, 2)} actions={actions} />);
    expect(screen.queryByRole('button', { name: 'Revive' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Stabilize' }));
    expect(actions.stabilize).toHaveBeenCalled();
  });

  it('offer Revive when dead, and say what each spell gives back and takes before it is used', async () => {
    render(<DeathButtons sheet={sheet(0, 3)} actions={actions} />);
    expect(screen.queryByRole('button', { name: 'Stabilize' })).toBeNull();
    expect(screen.queryByText('Raise Dead')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Revive' }));
    expect(screen.getByRole('list', { name: 'Revival spells' })).toHaveTextContent(/Revivify1 hit pointNo penalty.*Raise Dead1 hit point−4 to attacks, saves, checks.*ResurrectionAll hit points−4 to attacks, saves, checks.*True ResurrectionAll hit pointsNo penalty/);
    await userEvent.click(screen.getByRole('button', { name: 'Revive with Raise Dead' }));
    expect(actions.revive).toHaveBeenCalledWith('Raise Dead');
  });
});

describe('the save', () => {
  it('writes once: a sheet that has nothing to do is refused inside the save', () => {
    const up = stabilized(sheet(0, 2));
    expect(up.deathSaves).toEqual({ successes: 3, failures: 0 });
    expect(() => stabilized(up)).toThrow('not dying');
    const back = revived(sheet(0, 3), 'Raise Dead', 'a');
    expect(back.hp?.current).toBe(1);
    expect(() => revived(back, 'Raise Dead', 'b')).toThrow('not dead');
    expect(() => revived(sheet(0, 0, 3), 'Revivify', 'c')).toThrow('not dead');
    expect(() => stabilized(sheet(0, 3))).toThrow('not dying');
  });

  it('brings back a creature exhaustion killed at exhaustion 5', () => {
    const back = revived(sheet(0, 0, 0, { exhaustionLevel: 6 }), 'True Resurrection', 'a');
    // Exhaustion 5 halves the hit point maximum (4 and up, 2014).
    expect(back).toMatchObject({ exhaustionLevel: 5, hp: { current: 15 } });
  });

  it('brings back with at least 1 hit point where exhaustion halves a maximum of 1', () => {
    const back = revived(sheet(0, 3, 0, { exhaustionLevel: 4, hp: { current: 0, maximum: 1, temporary: 0 } }), 'True Resurrection', 'a');
    expect(back.hp?.current).toBe(1);
  });

  it('says in the log what was saved, and nothing where the save was refused', async () => {
    const say = vi.fn(async () => {});
    let saved = true;
    const { result } = renderHook(() => useDeathActions(async () => saved, say));
    await act(async () => result.current.stabilize());
    await act(async () => result.current.revive('Raise Dead'));
    expect(say.mock.calls).toEqual([[lineText('is now', 'stable')], [lineText('is revived with', 'Raise Dead')]]);
    expect(logParts(`Brann ${lineText('is revived with', 'Raise Dead')}`, 'Brann')).toMatchObject([{ kind: 'who' }, { text: ' is revived with ' }, { kind: 'what', text: 'Raise Dead' }]);
    saved = false;
    await act(async () => result.current.stabilize());
    expect(say).toHaveBeenCalledTimes(2);
  });

  it('runs one save at a time', async () => {
    let done: () => void = () => {};
    const move = vi.fn(() => new Promise<boolean>((resolve) => { done = () => resolve(true); }));
    const { result } = renderHook(() => useDeathActions(move));
    result.current.stabilize();
    result.current.stabilize();
    result.current.revive('Revivify');
    expect(move).toHaveBeenCalledTimes(1);
    done();
    await Promise.resolve(); await Promise.resolve();
    result.current.revive('Revivify');
    expect(move).toHaveBeenCalledTimes(2);
  });
});
