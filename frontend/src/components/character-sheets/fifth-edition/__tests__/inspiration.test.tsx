/**
 * Inspiration as a count (Mistwarden, 2026-12-07): legacy booleans read as
 * 1/0, the sheet shows Yes/No without the campaign's points and the count
 * with them, the owner spends one with Use and the GM gives and takes.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { FifthEditionCharacterView } from '../FifthEditionCharacterView';
import { fifthEditionCharacter } from './fifthEditionFixture';
import { adjustInspiration, inspirationCount } from '@/utils/inspiration';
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

  it('lets the GM give and take one', () => {
    const onAdjust = vi.fn();
    render(<FifthEditionCharacterView character={withInspiration(true)} inspirationAsPoints onAdjustInspiration={onAdjust} />);
    expect(shown()).toBe('Inspiration 1');
    fireEvent.click(screen.getByRole('button', { name: 'Give one inspiration' }));
    fireEvent.click(screen.getByRole('button', { name: 'Take one inspiration' }));
    expect(onAdjust.mock.calls).toEqual([[1], [-1]]);
  });
});
