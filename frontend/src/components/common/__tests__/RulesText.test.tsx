// Added for Mistwarden on 2026-12-16 (descriptions pilot).
/**
 * RulesText: the hand-made marks of the pilot's samples (pages/dev/descriptions) each find their words, change no word of the text, and look B
 * keeps the symbol only on the first mention of an element in a paragraph.
 */

import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import RulesText from '../RulesText';
import { MARKS } from '@/pages/dev/descriptions/marks';
import { UNITS } from '@/pages/dev/descriptions/units';

describe('RulesText marks', () => {
  it('every unit has a text, and every mark names words in it', () => {
    expect(Object.keys(MARKS).filter((id) => !(id in UNITS))).toEqual([]);
  });

  it.each(Object.keys(MARKS))('%s: each mark is found and no word of the text changes', (id) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const marked = render(<RulesText text={UNITS[id]} marks={MARKS[id]} look="A" />);
    const plain = render(<RulesText text={UNITS[id]} />);
    expect(error).not.toHaveBeenCalled();
    expect(marked.container.querySelectorAll('[data-el]')).toHaveLength(MARKS[id].length);
    expect(marked.container.textContent).toBe(plain.container.textContent);
    error.mockRestore();
  });

  it('look B draws a symbol on the first mention of an element in a paragraph only', () => {
    const symbols = (look: 'A' | 'B') => {
      const { container } = render(<RulesText text={UNITS['spider:action:Bite']} marks={MARKS['spider:action:Bite']} look={look} />);
      return [...container.querySelectorAll('[data-el]')].map((el) => el.querySelector('svg') !== null);
    };
    // Lead-ins and numbers have no symbol in either look: of the 13 marks of the Bite, 9 have one in A
    expect(symbols('A').filter(Boolean)).toHaveLength(9);
    // and the second d8, the second "poison" damage and the second "poisoned" lose theirs in B
    expect(symbols('B').filter(Boolean)).toHaveLength(6);
  });
});
