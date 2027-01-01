/**
 * Inspiration as a count (Mistwarden, 2026-12-07): legacy booleans read as
 * 1/0, without the campaign's points the sheet shows one with no number, and
 * the roll popup offers it as advantage.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import WideSheet from '@/test/wideSheet';
import { fifthEditionCharacter } from './fifthEditionFixture';
import { adjustInspiration, inspirationCount, rulesPreset } from '@/utils/inspiration';
import type { Character } from '@/types';

vi.mock('@/hooks/queries', async (actual) => ({ ...(await actual<object>()), useServerConfigQuery: () => ({ data: undefined }) }));

const withInspiration = (inspiration: unknown): Character => {
  const character = fifthEditionCharacter();
  return { ...character, data: { ...(character.data as object), inspiration } as Character['data'] };
};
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

// Use, Give, Take and the points are proved by sheet/__tests__/tabEffects and SheetMenu.
describe('inspiration on the sheet', () => {
  it('without points: a kept count reads as one, with no number', () => {
    render(<WideSheet character={withInspiration(3)} onUseInspiration={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Heroic Inspiration' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Use Inspiration' })).toBeTruthy();
    expect(screen.queryByText(/points/)).toBeNull();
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
  const openMenu = () => fireEvent.contextMenu(screen.getByText('Stealth', { selector: '[data-skill-row] span' }), { clientX: 40, clientY: 40 });

  it.each([
    ['advantage', 1, true, true],
    ['both', 1, true, true],
    ['reroll', 1, true, false],
    ['advantage', 0, true, false],
    ['advantage', 1, false, false],
  ] as const)('effect %s, inspiration %i, may use %s: offered %s', (effect, count, mayUse, offered) => {
    render(<WideSheet character={withInspiration(count)} onRoll={vi.fn()} inspirationEffect={effect} onUseInspiration={mayUse ? vi.fn() : undefined} />);
    openMenu();
    expect(!!screen.queryByRole('switch', { name: OPTION })).toBe(offered);
  });

  it('rolls with advantage, then spends one; nothing spent when the roll is refused', async () => {
    const order: string[] = [];
    const onRoll = vi.fn(async (expression: string) => { order.push(`roll ${expression}`); return order.length === 1; });
    const onUse = vi.fn(() => order.push('use'));
    render(<WideSheet character={withInspiration(2)} onRoll={onRoll} inspirationEffect="advantage" onUseInspiration={onUse} />);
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
