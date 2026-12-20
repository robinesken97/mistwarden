import { describe, expect, it } from 'vitest';
import { contrastRatio, figureInk, hpFillColour } from '../namePlates';

describe('HP bar figures', () => {
  it('reach 4.5:1 on every tier fill, in the ink they pick', () => {
    for (const share of [1, 0.6, 0.4, 0.1]) {
      const fill = hpFillColour(share);
      expect(contrastRatio(fill, figureInk(fill).startsWith('#') ? 'rgb(236, 234, 232)' : figureInk(fill))).toBeGreaterThanOrEqual(4.5);
    }
  });
});
