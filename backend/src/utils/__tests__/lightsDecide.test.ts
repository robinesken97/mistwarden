import { effectiveGlobalIllumination, lightsDecidingPeriod } from '../lightsDecide';

const period = (name: string, extra: Record<string, unknown> = {}) => ({ name, hue: '#FFFFFF', filter: '', audio: null, ...extra });
const settings = { enabled: true, periods: [period('day'), period('night', { picture: 'night' }), period('Dark', { lightsDecide: true })] };

describe('lightsDecidingPeriod', () => {
  it('names the period in force when it says lights decide', () => {
    expect(lightsDecidingPeriod({ vibeSettings: settings, currentVibe: 'Dark' })).toBe('Dark');
  });

  it('reads a period without the flag as off, whatever its name', () => {
    expect(lightsDecidingPeriod({ vibeSettings: settings, currentVibe: 'night' })).toBeNull();
    expect(lightsDecidingPeriod({ vibeSettings: { periods: [period('x', { lightsDecide: 'true' })] }, currentVibe: 'x' })).toBeNull();
  });

  it('matches the period in force by its exact name, as its tint is', () => {
    expect(lightsDecidingPeriod({ vibeSettings: settings, currentVibe: 'dark' })).toBeNull();
  });

  it('reads no period, none in force, and settings of another shape as off', () => {
    for (const timeOfDay of [null, undefined, { vibeSettings: settings, currentVibe: null }, { vibeSettings: {}, currentVibe: 'Dark' },
      { vibeSettings: null, currentVibe: 'Dark' }, { vibeSettings: { periods: ['Dark'] }, currentVibe: 'Dark' }, { vibeSettings: { periods: [null] }, currentVibe: 'Dark' }]) {
      expect(lightsDecidingPeriod(timeOfDay)).toBeNull();
    }
  });
});

describe('effectiveGlobalIllumination', () => {
  it('is the map\'s own setting, off while a period has lights decide', () => {
    expect(effectiveGlobalIllumination(true, { vibeSettings: settings, currentVibe: 'day' })).toBe(true);
    expect(effectiveGlobalIllumination(true, { vibeSettings: settings, currentVibe: 'Dark' })).toBe(false);
    expect(effectiveGlobalIllumination(false, { vibeSettings: settings, currentVibe: 'day' })).toBe(false);
  });
});
