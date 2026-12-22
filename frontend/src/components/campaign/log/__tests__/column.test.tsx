/**
 * The log's right column is as wide as the widest word of this list, at least the number's box.
 */

import { afterEach, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import RollLogList from '../RollLogList';
import type { LogSource } from '../model';
import type { DiceRolledEvent } from '@/types';

/** jsdom lays nothing out: a word is 8 px a letter. */
function layOut() {
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get() { return 8 * (this as HTMLElement).textContent!.length; } });
}
afterEach(() => { delete (HTMLElement.prototype as { offsetWidth?: number }).offsetWidth; });

const damage = (type: string): LogSource => ({
  kind: 'roll',
  key: 'r1',
  roll: {
    id: 'r1', userId: 'u1', userName: 'Robin', characterName: 'Maren', expression: '1d8', result: 6, purpose: `Attack: Longsword Damage (${type})`, timestamp: new Date(0).toISOString(),
    breakdown: { formula: '1d8', total: 6, rolls: [{ type: 'dice', notation: '1d8', results: [6], total: 6 }] },
  } as unknown as DiceRolledEvent,
});

const columnOf = (items: LogSource[]) => {
  const { container, unmount } = render(<RollLogList items={items} userId="u1" isGmRoller={() => false} events={{ columns: { totals: [], digits: 1 } as never }} />);
  const width = container.querySelector<HTMLElement>('[data-roll-log]')!.style.getPropertyValue('--log-column');
  unmount();
  return width;
};

it('is as wide as the widest word of this list, at least the number\'s box', () => {
  layOut();
  expect(columnOf([damage('cold')])).toBe('2rem'); // "cold" 32 px
  expect(columnOf([damage('bludgeoning')])).toBe('5.5rem');
  expect(columnOf([])).toBe('5.0625rem'); // no text to lay out: as before
});

it('keeps the longest word\'s width where nothing is laid out', () => {
  expect(columnOf([damage('cold')])).toBe('5.0625rem');
});
