// Added for Mistwarden on 2026-12-16.
import type { Character } from '@prisma/client';
import { speedsOf, turnSpeed } from '../creatureSpeeds';
import type { Effect } from '../../utils/rules/effects';

const sheet = (data: Record<string, unknown>, gameSystem = 'FIFTH_EDITION') => ({ gameSystem, data }) as unknown as Pick<Character, 'gameSystem' | 'data'>;
const effect = (name: string, modifiers: unknown[]) => ({ name, source: { kind: 'spell', name }, modifiers, duration: { until: 'manual' } }) as unknown as Effect;
const HASTE = effect('Haste', [{ kind: 'speedScale', factor: 2 }]);
const creature = (speed?: string, conditions: string[] = []) => ({ conditions, statBlock: speed === undefined ? null : { speed } });

describe('speedsOf', () => {
  it('reads a stat block, with the effects and the conditions on it', () => {
    expect(speedsOf(creature('10 ft., fly 60 ft., swim 30 ft.'), null, [], {})).toEqual({ walk: 10, fly: 60, burrow: null, climb: null, swim: 30 });
    expect(speedsOf(creature('0 ft., fly 50 ft.'), null, [HASTE], {})).toMatchObject({ walk: 0, fly: 100 });
    expect(speedsOf(creature('30 ft., climb 30 ft.', ['Restrained']), null, [HASTE], {})).toMatchObject({ walk: 0, climb: 0 });
    expect(speedsOf(creature(), null, [HASTE], {})).toEqual({ walk: null, fly: null, burrow: null, climb: null, swim: null });
  });

  it('reads a 5E sheet, worked out or typed, the effects on both, a speed nobody filled in as none', () => {
    const none = creature('90 ft.');
    expect(speedsOf(none, sheet({ baseSpeed: 30, speedMode: 'computed' }), [HASTE], {}).walk).toBe(60);
    expect(speedsOf(none, sheet({ speed: 25, speedMode: 'manual' }), [], {}).walk).toBe(25);
    expect(speedsOf(none, sheet({ speed: 25, speedMode: 'manual' }), [HASTE], {}).walk).toBe(50);
    expect(speedsOf(none, sheet({ speed: 0 }), [], {}).walk).toBeNull();
    expect(speedsOf(none, sheet({ baseSpeed: 30, speedMode: 'computed', exhaustionLevel: 5 }), [], {}).walk).toBe(0);
    expect(speedsOf(none, sheet({ baseSpeed: 30, speedMode: 'computed' }), [effect('Wings', [{ kind: 'set', target: 'speed.fly', value: 60 }])], {}).fly).toBe(60);
  });

  it('reads a Fantasy d20 sheet', () => {
    expect(speedsOf(creature(), sheet({ speed: { land: 25, other: ['fly 40 feet'] } }, 'FANTASY_D20'), [], {})).toMatchObject({ walk: 25, fly: 40 });
  });
});

describe('turnSpeed', () => {
  const speeds = { walk: 10, fly: 60, burrow: 20, climb: null, swim: 40 };
  it('is the best of walking, flying and burrowing, or the speed it climbs or swims at', () => {
    expect([turnSpeed(speeds, undefined), turnSpeed(speeds, 'swim'), turnSpeed(speeds, 'climb')]).toEqual([60, 40, 10]);
    expect(turnSpeed({ walk: null, fly: null, burrow: null, climb: null, swim: null }, undefined)).toBeNull();
  });
});
