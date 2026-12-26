import { describe, expect, it } from 'vitest';
import type { LightSource } from '@/types/walls';
import { drawLightIcons } from '../drawLights';

const light = (id: string) => ({ id, x: 10, y: 10, brightRadius: 4, dimRadius: 8, color: '#ffaa00', enabled: true }) as LightSource;

describe('drawLightIcons', () => {
  it('restores only what it saved, with more than one light ringed', () => {
    let depth = 0;
    let lowest = 0;
    const ctx = new Proxy({}, {
      get: (_, key) => () => {
        if (key === 'save') depth++;
        if (key === 'restore') lowest = Math.min(lowest, --depth);
      },
      set: () => true,
    }) as unknown as CanvasRenderingContext2D;
    drawLightIcons(ctx, { lights: [light('a'), light('b')], selectedLightId: 'a', lightMode: 'light-select', isGM: true }, { zoom: 1, gridSize: 50 } as never);
    expect([depth, lowest]).toEqual([0, 0]);
  });
});
