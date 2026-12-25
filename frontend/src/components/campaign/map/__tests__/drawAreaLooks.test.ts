import { describe, it, expect } from 'vitest';
import { areaLook, areasAnimate } from '../layers/drawAreas';
import { hidesSight, lookOf, LOOK_RGB } from '../layers/drawAreaLooks';
import { areaPlateY } from '../layers/drawOverlays';
import type { MapArea } from '@/types/areas';
import type { AreaFrame } from '../aoeGeometry';

const area = (over: Partial<MapArea> = {}) => ({
  id: 'a', audience: 'ALL', shape: 'sphere', sizeFt: 10, anchorX: 100, anchorY: 100, angle: 0, widthFt: null, exact: false,
  spellId: null, label: null, element: 'fire', animated: true, ...over,
}) as unknown as MapArea;
const frame = { gridSize: 50, width: 20, height: 20, feetPerSquare: 5, coneRule: 'width-equals-distance' } as unknown as AreaFrame;

describe('spell area looks', () => {
  it('gives the ten spells their own look, by the spell or the label, and every other area its element\'s colour', () => {
    expect(lookOf(' Web ')).toBe('web');
    expect(lookOf('Fireball')).toBeNull();
    expect(areaLook(area({ label: 'Moonbeam' }))).toEqual({ look: 'moonbeam', rgb: LOOK_RGB.moonbeam });
    const spells = new Map([['s1', { name: 'Fog Cloud', instant: false }]]);
    expect(areaLook(area({ spellId: 's1', label: 'the mist' }), spells).look).toBe('fogCloud');
    expect(areaLook(area({ label: 'Fireball' })).rgb).toBe('249 115 22');
    expect(areaLook(area({ element: 'none' })).rgb).toBe('168 162 158');
  });

  it('hides sight under darkness, fog and whatever is heavily obscured, under nothing else', () => {
    expect(hidesSight(area(), 'darkness')).toBe(true);
    expect(hidesSight(area(), 'fogCloud')).toBe(true);
    expect(hidesSight(area({ effect: 'heavilyObscured' } as Partial<MapArea>), null)).toBe(true);
    expect(hidesSight(area(), 'web')).toBe(false);
  });

  it('keeps no timer for an instant spell\'s outline, which only bursts once', () => {
    const spells = new Map([['s1', { name: 'Fireball', instant: true }]]);
    expect(areasAnimate([area()], frame, false, null)).toBe(true);
    expect(areasAnimate([area({ spellId: 's1' })], frame, false, null, spells)).toBe(false);
  });

  it('keeps a name plate on the side it is on until that side is taken', () => {
    const plate = { x: 0, y: 0, w: 100, h: 20 };
    expect(areaPlateY(100, 300, plate, [], 1000, 'bottom')).toBe(300);
    expect(areaPlateY(100, 300, plate, [{ x: 0, y: 290, w: 50, h: 50 }], 1000, 'bottom')).toBe(100);
    expect(areaPlateY(100, 300, plate, [], 1000, 'top')).toBe(100);
    expect(areaPlateY(100, 300, plate, [{ x: 0, y: 90, w: 50, h: 50 }], 1000, 'top')).toBe(300);
  });
});
