import { CarriedLightSchema, LightSourceSchema } from '../../validators/walls';
import { MAP_LIMITS } from '../../validators/mapLimits';
import { lightAtScale } from '../rules/gearRules';
import { litFromGear, rescaleSenses, withGearLight } from '../tokenSenses';

const torch = { id: '11111111-1111-4111-8111-111111111111', x: 0, y: 0, brightRadius: 4, dimRadius: 8, color: '#ffcc88', enabled: true };

describe('a light on maps of other scales', () => {
  it('is the same torch after the way there and back, and still its gear\'s', () => {
    const lit = withGearLight({ id: 't', light: torch, metadata: null as Record<string, unknown> | null }, torch, 'torch');
    const away = rescaleSenses(lit, 5, 50);
    expect(litFromGear(away)).toBe(true);
    const back = rescaleSenses(away, 50, 5);
    expect(back.light).toMatchObject({ brightRadius: 4, dimRadius: 8 });
    expect(litFromGear(back)).toBe(true);
  });

  it('keeps a reach the map takes, from the coarsest scale too', () => {
    const wide = lightAtScale({ ...torch, brightRadius: 50, dimRadius: 100 }, MAP_LIMITS.maxFeetPerSquare, 5);
    expect(LightSourceSchema.safeParse(wide).success).toBe(true);
    expect(CarriedLightSchema.safeParse(wide).success).toBe(true);
  });
});
