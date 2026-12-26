import { describe, expect, it } from 'vitest';
import { paperZoom } from '@/utils/printSpells';

describe('paperZoom', () => {
  it('shrinks the preview to the room and never enlarges it', () => {
    expect(paperZoom(326, 210)).toBeCloseTo(0.4107, 3);
    expect(paperZoom(1000, 210)).toBe(1);
    expect(paperZoom(-32, 210)).toBe(1);
  });
});
