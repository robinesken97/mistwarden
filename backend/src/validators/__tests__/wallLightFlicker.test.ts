/**
 * A light's flicker setting has to pass the boundary: a schema that does not
 * name it drops it without a word, and the switch would never stay off.
 */

import { CarriedLightSchema, LightSourceSchema, LightSourceUpdateSchema } from '../walls';

const light = { brightRadius: 4, dimRadius: 8, color: '#ff9933', enabled: true, flicker: false };

it('keeps flicker on a map light, a carried light and a patch', () => {
  expect(LightSourceSchema.parse({ id: '11111111-1111-4111-8111-111111111111', x: 1, y: 1, ...light }).flicker).toBe(false);
  expect(CarriedLightSchema.parse(light).flicker).toBe(false);
  expect(LightSourceUpdateSchema.parse({ flicker: true })).toEqual({ flicker: true });
});
