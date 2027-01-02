// Added for Mistwarden on 2027-01-02.
import { afterEach, describe, expect, it } from 'vitest';
import { scrollToRow } from '../scrollToRow';

/** A list 100 px tall with 8 px kept free at each end, and a row in it `from` to `to` px under the list's top edge. */
function rowAt(from: number, to: number) {
  const list = document.createElement('div');
  list.style.cssText = 'overflow-y: auto; scroll-padding-top: 8px; scroll-padding-bottom: 8px';
  Object.defineProperties(list, { scrollHeight: { value: 1000 }, clientHeight: { value: 100 } });
  list.getBoundingClientRect = () => new DOMRect(0, 50, 200, 100);
  const row = list.appendChild(document.createElement('div')).appendChild(document.createElement('div'));
  row.getBoundingClientRect = () => new DOMRect(0, 50 + from, 200, to - from);
  document.body.append(list);
  list.scrollTop = 300;
  return { row, list };
}

describe('scrollToRow', () => {
  afterEach(() => document.body.replaceChildren());

  it.each([
    ['leaves the list where the row is in sight', 20, 60, 300],
    ['goes down just far enough', 120, 160, 368],
    ['goes up just far enough', -40, 0, 252],
    ['shows a row taller than the list from its top', 40, 400, 332],
  ])('%s', (_, from, to, place) => {
    const { row, list } = rowAt(from, to);
    scrollToRow(row);
    expect(list.scrollTop).toBe(place);
  });

  it('does nothing without a row, or without a list that scrolls', () => {
    scrollToRow(null);
    const row = document.body.appendChild(document.createElement('div'));
    expect(() => scrollToRow(row)).not.toThrow();
  });
});
