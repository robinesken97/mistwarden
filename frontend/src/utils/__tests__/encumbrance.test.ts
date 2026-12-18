// Added for Mistwarden on 2026-12-14.
import { describe, it, expect } from 'vitest';
import { showsItemWeight } from '@/utils/encumbrance';

describe('showsItemWeight', () => {
  it('follows the campaign setting, and shows weight where none is given', () => {
    expect(showsItemWeight({ trackEncumbrance: false })).toBe(false);
    expect(showsItemWeight({ trackEncumbrance: true })).toBe(true);
    expect(showsItemWeight({})).toBe(true);
    expect(showsItemWeight(null)).toBe(true);
  });
});
