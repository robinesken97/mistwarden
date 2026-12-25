import { describe, expect, it } from 'vitest';
import { SRD_TRAPS } from '../rules/srdTraps';
import type { NewArea } from '@/types/areas';

describe('the sample traps', () => {
  it('are areas the page can place, once it adds where', () => {
    const areas: NewArea[] = SRD_TRAPS.map((t) => ({ ...t.area, anchorX: 0, anchorY: 0 }));
    expect(areas).toHaveLength(10);
  });
});
