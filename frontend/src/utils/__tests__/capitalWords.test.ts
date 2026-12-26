// Added for Mistwarden on 2026-12-26.
import { describe, it, expect } from 'vitest';
import { capitalWords } from '../capitalWords';

describe('capitalWords', () => {
  it.each([['chaotic good', 'Chaotic Good'], ['böse', 'Böse'], ["hunter's mark", "Hunter's Mark"], ["it's", "It's"], ['ölig (älter)/über-ich', 'Ölig (Älter)/Über-Ich']])('%s', (from, to) => {
    expect(capitalWords(from)).toBe(to);
  });
});
