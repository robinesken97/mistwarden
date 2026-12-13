// Added for Mistwarden on 2026-12-13.
/**
 * The SRD table's UNI rows pass the checks an instance mapping passes, and a
 * rider may add an ability modifier (Foe Slayer). Formulas for `uses.max`
 * (ability, proficiency, sums) are accepted as the table's own use them.
 */
import { featureMappingSchema } from '../featureMappings';
import { SRD_FEATURES } from '../../utils/rules/effects/srdFeatures';
import { inferOrigin } from '../../utils/rules/effects';

describe('feature mappings: UNI data', () => {
  it('accepts every SRD table row as a mapping', () => {
    const refused = Object.entries(SRD_FEATURES).filter(([, mapping]) => !featureMappingSchema.safeParse(mapping).success).map(([key]) => key);
    expect(refused).toEqual([]);
  });
  it.each([
    ['an ability sum', { sum: [1, { ability: 'cha' }] }],
    ['an ability with a floor', { ability: 'cha', min: 1 }],
    ['the proficiency bonus', { proficiency: true }],
  ])('accepts uses counted from %s', (_name, max) => {
    expect(featureMappingSchema.safeParse({ uses: { max, recharge: 'long' } }).success).toBe(true);
  });
  it('accepts a rider that adds an ability modifier, and refuses any other key', () => {
    expect(featureMappingSchema.safeParse({ rider: { bonus: { ability: 'wis' }, oncePer: 'turn' } }).success).toBe(true);
    expect(featureMappingSchema.safeParse({ rider: { bonus: { ability: 'luck' } } }).success).toBe(false);
    expect(featureMappingSchema.safeParse({ rider: { bonus: { ability: 'wis', extra: 1 } } }).success).toBe(false);
  });
});

describe('inferOrigin: a domain feature named after the class feature', () => {
  const library = {
    classes: [{ name: 'Cleric', features: [{ name: 'Channel Divinity', level: 2 }] }],
    subclasses: [{ name: 'Life Domain', features: [{ name: 'Channel Divinity: Preserve Life', level: 2 }] }],
  };
  const sheet = { level: 6, classes: [{ name: 'Cleric', level: 6, subclass: 'Life Domain' }] };
  it('is the domain\'s, not ambiguous with the class', () => {
    expect(inferOrigin(sheet, 'Channel Divinity: Preserve Life', library)).toEqual({ origin: { kind: 'subclass', owner: 'Life Domain', level: 2 } });
  });
  it('leaves the class feature itself to the class', () => {
    expect(inferOrigin(sheet, 'Channel Divinity', library)).toEqual({ origin: { kind: 'class', owner: 'Cleric', level: 2 } });
  });
  it('still reads a Fighting Style option under its group', () => {
    const styles = { classes: [{ name: 'Fighter', features: [{ name: 'Fighting Style', level: 1 }] }] };
    expect(inferOrigin({ level: 1, classes: [{ name: 'Fighter', level: 1 }] }, 'Fighting Style: Archery', styles)).toEqual({ origin: { kind: 'class', owner: 'Fighter', level: 1 } });
  });
});
