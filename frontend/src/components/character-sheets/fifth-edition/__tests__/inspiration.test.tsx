/**
 * Inspiration as a count (Mistwarden, 2026-12-07): legacy booleans read as
 * 1/0, the sheet shows Yes/No without the campaign's points and the count
 * with them, the owner spends one with Use and the GM gives and takes.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { FifthEditionCharacterView } from '../FifthEditionCharacterView';
import { fifthEditionCharacter } from './fifthEditionFixture';
import { adjustInspiration, inspirationCount, rulesPreset } from '@/utils/inspiration';
import type { Character } from '@/types';

vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));

const withInspiration = (inspiration: unknown): Character => {
  const character = fifthEditionCharacter();
  return { ...character, data: { ...(character.data as object), inspiration } as Character['data'] };
};
const shown = () => screen.getByText('Inspiration').parentElement!.textContent;

describe('inspirationCount and adjustInspiration', () => {
  it('read legacy booleans and clamp', () => {
    expect([true, false, undefined, null, 2, 150, -3, 2.7, '3'].map(inspirationCount)).toEqual([1, 0, 0, 0, 2, 99, 0, 2, 0]);
  });
  it('cap at one without points, at 99 with', () => {
    expect(adjustInspiration(1, 1, false)).toBe(1);
    expect(adjustInspiration(3, -1, false)).toBe(0); // a count kept from points-on reads as one
    expect(adjustInspiration(true, 1, true)).toBe(2);
    expect(adjustInspiration(99, 1, true)).toBe(99);
    expect(adjustInspiration(0, -1, true)).toBe(0);
  });
});

describe('inspiration on the sheet', () => {
  it('with points: shows the count and Use spends one', () => {
    const onUse = vi.fn();
    render(<FifthEditionCharacterView character={withInspiration(2)} inspirationAsPoints onUseInspiration={onUse} />);
    expect(shown()).toBe('Inspiration 2');
    fireEvent.click(screen.getByRole('button', { name: 'Use' }));
    expect(onUse).toHaveBeenCalledTimes(1);
  });

  it('without points: a kept count reads Yes; none offers no Use', () => {
    const { unmount } = render(<FifthEditionCharacterView character={withInspiration(3)} onUseInspiration={vi.fn()} />);
    expect(shown()).toBe('Inspiration Yes');
    unmount();
    render(<FifthEditionCharacterView character={withInspiration(false)} onUseInspiration={vi.fn()} />);
    expect(shown()).toBe('Inspiration No');
    expect(screen.queryByRole('button', { name: 'Use' })).toBeNull();
  });

  it('lets the DM give and take one', () => {
    const onAdjust = vi.fn();
    render(<FifthEditionCharacterView character={withInspiration(true)} inspirationAsPoints onAdjustInspiration={onAdjust} />);
    expect(shown()).toBe('Inspiration 1');
    fireEvent.click(screen.getByRole('button', { name: 'Give one inspiration' }));
    fireEvent.click(screen.getByRole('button', { name: 'Take one inspiration' }));
    expect(onAdjust.mock.calls).toEqual([[1], [-1]]);
  });
});

describe('the DM\'s control in the header, as in the DM overview', () => {
  it('without points: a pill that gives and takes one, never "No" beside minus and plus', () => {
    const onAdjust = vi.fn();
    const { unmount } = render(<FifthEditionCharacterView character={withInspiration(false)} onAdjustInspiration={onAdjust} />);
    const pill = screen.getByRole('button', { name: 'Give inspiration' });
    expect(pill).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('button', { name: 'Take one inspiration' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Give one inspiration' })).toBeNull();
    expect(screen.queryByText('No')).toBeNull();
    fireEvent.click(pill);
    expect(onAdjust).toHaveBeenLastCalledWith(1);
    unmount();
    render(<FifthEditionCharacterView character={withInspiration(true)} onAdjustInspiration={onAdjust} />);
    fireEvent.click(screen.getByRole('button', { name: 'Take the inspiration' }));
    expect(screen.getByRole('button', { name: 'Take the inspiration' })).toHaveAttribute('aria-pressed', 'true');
    expect(onAdjust).toHaveBeenLastCalledWith(-1);
  });

  it('with points: the number between minus and plus, and no pill', () => {
    render(<FifthEditionCharacterView character={withInspiration(0)} inspirationAsPoints onAdjustInspiration={vi.fn()} />);
    expect(shown()).toBe('Inspiration 0');
    expect(screen.getByRole('button', { name: 'Take one inspiration' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Give one inspiration' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Give inspiration' })).toBeNull();
  });
});

describe('rulesPreset', () => {
  it('names the preset the parameters match, else custom', () => {
    expect(rulesPreset('advantage', false)).toBe('2014');
    expect(rulesPreset('reroll', false)).toBe('2024');
    expect(rulesPreset('both', false)).toBe('custom');
    expect(rulesPreset('reroll', true)).toBe('custom');
  });
});

describe('Inspiration in the roll popup: a Situation switch, advantage, spent with the roll', () => {
  const OPTION = 'Inspiration';
  const openMenu = () => fireEvent.contextMenu(screen.getByText('Stealth'), { clientX: 40, clientY: 40 });

  it.each([
    ['advantage', 1, true, true],
    ['both', 1, true, true],
    ['reroll', 1, true, false],
    ['advantage', 0, true, false],
    ['advantage', 1, false, false],
  ] as const)('effect %s, inspiration %i, may use %s: offered %s', (effect, count, mayUse, offered) => {
    render(<FifthEditionCharacterView character={withInspiration(count)} onRoll={vi.fn()} inspirationEffect={effect} onUseInspiration={mayUse ? vi.fn() : undefined} />);
    openMenu();
    expect(!!screen.queryByRole('switch', { name: OPTION })).toBe(offered);
  });

  it('rolls with advantage, then spends one; nothing spent when the roll is refused', async () => {
    const order: string[] = [];
    const onRoll = vi.fn(async (expression: string) => { order.push(`roll ${expression}`); return order.length === 1; });
    const onUse = vi.fn(() => order.push('use'));
    render(<FifthEditionCharacterView character={withInspiration(2)} onRoll={onRoll} inspirationEffect="advantage" onUseInspiration={onUse} />);
    const useIt = () => {
      openMenu();
      fireEvent.click(screen.getByRole('switch', { name: OPTION }));
      expect(screen.getByRole('radio', { name: 'Advantage' })).toBeChecked();
      fireEvent.click(screen.getByRole('button', { name: /^Roll 1d20/ }));
    };
    useIt();
    await waitFor(() => expect(order).toEqual(['roll 2d20kh1+0', 'use']));
    useIt();
    await waitFor(() => expect(onRoll).toHaveBeenCalledTimes(2));
    await Promise.resolve();
    expect(onUse).toHaveBeenCalledTimes(1);
  });
});
