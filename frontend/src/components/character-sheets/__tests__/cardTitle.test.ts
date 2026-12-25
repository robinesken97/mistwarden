// Added for Mistwarden on 2026-12-25.
import { describe, expect, it } from 'vitest';
import { cardTitle } from '../RollWorkings';

describe("a roll card's title", () => {
  it.each([['Wisdom Save', 'WIS save'], ['Strength Check', 'STR check'], ['Perception Check', 'Perception'], ['Initiative', 'Initiative'], ['Longsword Attack', 'Longsword Attack'], ['Death Save', 'Death Save']])('%s is %s', (purpose, title) => {
    expect(cardTitle(purpose)).toBe(title);
  });
});
