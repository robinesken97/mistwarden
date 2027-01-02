// Added for Mistwarden on 2027-01-02.
import { describe, expect, it } from 'vitest';
import { HAZARDS } from '../rules/hazards';
import type { NewArea } from '@/types/areas';

describe('the hazards', () => {
  it('are areas the page can place, once it adds where', () => {
    const areas: NewArea[] = HAZARDS.map((h) => ({ angle: 0, widthFt: null, exact: false, ...h.area, anchorX: 0, anchorY: 0 }));
    expect(areas).toHaveLength(7);
  });
});
