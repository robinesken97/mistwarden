import { readFileSync } from 'fs';
import path from 'path';
import {
  baseWeaponName, chokingRounds, chokingState, forcedMarchSaves, highJump, holdBreathSeconds, immersionResistances, longJump, objectArmorClass,
  objectDamage, objectFailsSave, objectHit, objectHitPoints, objectOf, suggestedObject, OBJECT_ARMOR_CLASS, travelDistance, travelPace, underwaterAttack, type ObjectSubstance,
} from '../worldRules';

// Values worked out by hand from SRD 5.1.

describe('worldRules parity with the frontend copy', () => {
  it('is the same file on both sides', () => {
    const read = (p: string) => readFileSync(path.resolve(__dirname, p), 'utf8');
    expect(read('../../../../../frontend/src/utils/rules/worldRules.ts')).toBe(read('../worldRules.ts'));
  });
});

describe('suffocating', () => {
  it.each([[-5, 30, 1], [-1, 30, 1], [0, 60, 1], [1, 120, 1], [2, 180, 2], [10, 660, 10]])(
    'Constitution modifier %i: %i seconds of breath, %i rounds', (mod, seconds, rounds) => {
      expect(holdBreathSeconds(mod)).toBe(seconds);
      expect(chokingRounds(mod)).toBe(rounds);
    });

  it('drops the creature at the start of the turn after its last round', () => {
    expect(chokingState(2, 0)).toEqual({ suffocated: false, roundsLeft: 2 });
    expect(chokingState(2, 2)).toEqual({ suffocated: false, roundsLeft: 0 });
    expect(chokingState(2, 3)).toEqual({ suffocated: true, hitPoints: 0, dying: true, canRegainHitPoints: false, canBeStabilized: false });
    expect(chokingState(-1, 2).suffocated).toBe(true);
  });
});

describe('underwater melee attacks', () => {
  const melee = (weapon: string, swimSpeedFt?: number) => underwaterAttack({ weapon, attack: 'melee', swimSpeedFt }).disadvantage;

  it.each(['Dagger', 'javelin', 'Shortsword', 'a spear', 'Trident', '+1 Trident', 'Daggers', 'Spear +2'])('%s needs no swimming speed', (weapon) => {
    expect(melee(weapon)).toBe(false);
  });

  it.each(['Longsword', 'Rapier', 'Scimitar', 'Handaxe', 'Greataxe', 'Unarmed Strike', 'Moon Blade', ''])('%s has disadvantage without one', (weapon) => {
    expect(melee(weapon)).toBe(true);
    expect(melee(weapon, 0)).toBe(true);
    expect(melee(weapon, 30)).toBe(false);
  });
});

describe('the weapon a name holds', () => {
  it.each([
    ['Trident of Fish Command', 'Trident'], ['Dagger of Venom', 'Dagger'], ['Javelin of Lightning', 'Javelin'], ['Shortsword (Off-hand)', 'Shortsword'],
    ['Flame Tongue (greatsword)', 'greatsword'], ['Light Crossbow of Warning', 'Light Crossbow'], ['+1 Net', '+1 Net'],
  ])('%s is a %s', (name, base) => expect(baseWeaponName(name)).toBe(base));

  it.each(['Moon Blade', 'Unarmed Strike', 'Oathbow', 'Bite', ''])('%s holds none and stays as it is', (name) => expect(baseWeaponName(name)).toBe(name));
});

describe('underwater ranged attacks', () => {
  const ranged = (weapon: string, distanceFt?: number, normalRangeFt?: number) =>
    underwaterAttack({ weapon, attack: 'ranged', distanceFt, normalRangeFt, swimSpeedFt: 30 });
  const clear = { autoMiss: false, disadvantage: false, reason: null };
  const worse = { autoMiss: false, disadvantage: true, reason: 'Ranged weapon underwater' };
  const miss = { autoMiss: true, disadvantage: false, reason: 'Beyond normal range underwater' };

  it.each([
    ['Crossbow, light', 80], ['Hand Crossbow', 30], ['Heavy Crossbow', 100], ['Javelin', 30], ['Spear', 20], ['Trident', 20], ['Dart', 20], ['Net', 5], ['+1 Net', 5],
  ])('%s attacks normally up to %i ft and misses beyond', (weapon, normal) => {
    expect(ranged(weapon, normal)).toEqual(clear);
    expect(ranged(weapon, normal + 5)).toEqual(miss);
  });

  it.each([['Longbow', 150], ['Shortbow', 80], ['Sling', 30], ['Blowgun', 25], ['Dagger', 20], ['Handaxe', 20], ['Light Hammer', 20]])(
    '%s has disadvantage up to %i ft', (weapon, normal) => {
      expect(ranged(weapon, normal)).toEqual(worse);
      expect(ranged(weapon, normal + 5)).toEqual(miss);
    });

  it('takes an unknown weapon at its given range, and never calls a miss without one', () => {
    expect(ranged('Star Bow', 500)).toEqual(worse);
    expect(ranged('Star Bow', 65, 60)).toEqual(miss);
    expect(ranged('Longbow')).toEqual(worse);
  });

  it('gives resistance to fire only when fully immersed', () => {
    expect(immersionResistances(true)).toEqual(['fire']);
    expect(immersionResistances(false)).toEqual([]);
  });
});

describe('long jump', () => {
  it.each([
    // Strength, run-up, movement left, running, allowed, jumped
    [15, 10, 30, true, 15, 15], [15, 9, 30, false, 7, 7], [1, 10, 30, true, 1, 1], [1, 0, 30, false, 0, 0],
    [30, 10, 60, true, 30, 30], [30, 10, 20, true, 30, 20], [15, 10, 0, true, 15, 0], [15, 10, -5, true, 15, 0],
  ])('Strength %i after %i ft with %i ft left', (strengthScore, runUpFt, movementLeftFt, running, maxFt, jumpFt) => {
    expect(longJump({ strengthScore, runUpFt, movementLeftFt })).toMatchObject({ running, maxFt, jumpFt, checks: [] });
  });

  it('names the DC 10 checks', () => {
    const jump = { strengthScore: 16, runUpFt: 10, movementLeftFt: 30 };
    expect(longJump({ ...jump, obstacleHeightFt: 4, landsInDifficultTerrain: true })).toMatchObject({
      maxLowObstacleFt: 4,
      checks: [
        { ability: 'str', skill: 'athletics', dc: 10, reason: 'Low obstacle', optional: true },
        { ability: 'dex', skill: 'acrobatics', dc: 10, reason: 'Landing in difficult terrain' },
      ],
    });
    // Taller than a quarter of the jump: the rule names no check.
    expect(longJump({ ...jump, obstacleHeightFt: 5 }).checks).toEqual([]);
    expect(longJump({ ...jump, movementLeftFt: 0, landsInDifficultTerrain: true }).checks).toEqual([]);
  });
});

describe('high jump', () => {
  it.each([
    // Strength, run-up, movement left, allowed, jumped
    [16, 10, 30, 6, 6], [16, 0, 30, 3, 3], [14, 0, 30, 2, 2], [1, 10, 30, 0, 0], [1, 0, 30, 0, 0],
    [30, 10, 30, 13, 13], [30, 10, 5, 13, 5], [16, 10, 0, 6, 0],
  ])('Strength %i after %i ft with %i ft left', (strengthScore, runUpFt, movementLeftFt, maxFt, jumpFt) => {
    expect(highJump({ strengthScore, runUpFt, movementLeftFt })).toMatchObject({ maxFt, jumpFt, reachFt: null });
  });

  it('reaches the jump plus one and a half times the height', () => {
    expect(highJump({ strengthScore: 16, runUpFt: 10, movementLeftFt: 30, heightFt: 6 }).reachFt).toBe(15);
    expect(highJump({ strengthScore: 16, runUpFt: 10, movementLeftFt: 0, heightFt: 5 }).reachFt).toBe(7.5);
  });
});

describe('travel', () => {
  it.each([
    ['fast', 400, 4, 30, -5, false], ['normal', 300, 3, 24, 0, false], ['slow', 200, 2, 18, 0, true],
  ] as const)('%s pace', (pace, feetPerMinute, milesPerHour, milesPerDay, passivePerceptionModifier, canUseStealth) => {
    expect(travelPace(pace)).toEqual({ feetPerMinute, milesPerHour, milesPerDay, passivePerceptionModifier, canUseStealth });
    expect(travelPace(pace, true)).toEqual({
      feetPerMinute: feetPerMinute / 2, milesPerHour: milesPerHour / 2, milesPerDay: milesPerDay / 2, passivePerceptionModifier, canUseStealth,
    });
  });

  it.each([
    ['fast', 0, false, 0], ['fast', -2, false, 0], ['fast', 1, false, 4], ['fast', 7.75, false, 30], ['fast', 8, false, 30], ['fast', 10, false, 38],
    ['normal', 8, false, 24], ['normal', 9, true, 13.5], ['slow', 7, false, 14], ['slow', 8, false, 18], ['slow', 8, true, 9],
  ] as const)('%s for %d hours (difficult: %s) covers %d miles', (pace, hours, difficult, miles) => {
    expect(travelDistance(pace, hours, difficult).miles).toBe(miles);
  });

  it('asks a forced march save at the end of each full hour past 8', () => {
    expect(forcedMarchSaves(8)).toEqual([]);
    expect(forcedMarchSaves(8.5)).toEqual([]);
    expect(forcedMarchSaves(11)).toEqual([
      { hour: 9, ability: 'con', dc: 11, exhaustionLevels: 1 },
      { hour: 10, ability: 'con', dc: 12, exhaustionLevels: 1 },
      { hour: 11, ability: 'con', dc: 13, exhaustionLevels: 1 },
    ]);
    expect(travelDistance('normal', 9).saves).toHaveLength(1);
  });
});

describe('objects', () => {
  it.each(Object.entries({ cloth: 11, paper: 11, rope: 11, crystal: 13, glass: 13, ice: 13, wood: 15, bone: 15, stone: 17, iron: 19, steel: 19, mithral: 21, adamantine: 23 }))(
    '%s has AC %i', (substance, ac) => {
      expect(objectArmorClass(substance as ObjectSubstance)).toBe(ac);
    });

  it('lists no other substance', () => {
    expect(Object.keys(OBJECT_ARMOR_CLASS)).toHaveLength(13);
  });

  it.each([
    ['Tiny', 2, '1d4', 5, '2d4'], ['Small', 3, '1d6', 10, '3d6'], ['Medium', 4, '1d8', 18, '4d8'], ['Large', 5, '1d10', 27, '5d10'],
  ] as const)('%s hit points', (size, fragile, fragileDice, resilient, resilientDice) => {
    expect(objectHitPoints(size, 'fragile')).toEqual({ average: fragile, dice: fragileDice });
    expect(objectHitPoints(size, 'resilient')).toEqual({ average: resilient, dice: resilientDice });
  });

  it('gives none above Large', () => {
    expect(objectHitPoints('Huge', 'fragile')).toBeNull();
    expect(objectHitPoints('Gargantuan', 'resilient')).toBeNull();
  });

  it('ignores poison and psychic, and all damage under the threshold', () => {
    expect(objectDamage([{ amount: 12, type: 'poison' }, { amount: 3, type: 'psychic' }])).toEqual({ amount: 0, reason: 'Objects are immune' });
    expect(objectDamage([{ amount: 9, type: 'slashing' }], 10)).toEqual({ amount: 0, reason: 'Below damage threshold' });
    expect(objectDamage([{ amount: 10, type: 'slashing' }], 10)).toEqual({ amount: 10, reason: null });
    // One attack's parts are counted together, the immune one left out.
    expect(objectDamage([{ amount: 6, type: 'piercing' }, { amount: 4, type: 'fire' }, { amount: 20, type: 'poison' }], 10)).toEqual({ amount: 10, reason: null });
    expect(objectDamage([{ amount: 7 }])).toEqual({ amount: 7, reason: null });
    expect(objectDamage([])).toEqual({ amount: 0, reason: null });
  });

  it('suggests AC and hit points, none above Large', () => {
    expect(suggestedObject('Medium', 'wood', 'resilient')).toEqual({ ac: 15, hitPoints: { average: 18, dice: '4d8' } });
    expect(suggestedObject('Tiny', 'glass', 'fragile')).toEqual({ ac: 13, hitPoints: { average: 2, dice: '1d4' } });
    for (const size of ['Huge', 'Gargantuan'] as const) expect(suggestedObject(size, 'stone', 'resilient')).toEqual({ ac: 17, hitPoints: null });
  });

  it('marks each part of a hit that does nothing, with why', () => {
    const part = (amount: number, type: 'slashing' | 'fire' | 'poison') => ({ amount, type });
    expect(objectHit([part(9, 'slashing')], 10)).toEqual({ amount: 0, reason: 'Below damage threshold', parts: [{ amount: 0, type: 'slashing', level: 'immunity', sources: ['Below damage threshold'] }] });
    expect(objectHit([part(6, 'slashing'), part(4, 'fire')], 10)).toEqual({ amount: 10, reason: null, parts: [part(6, 'slashing'), part(4, 'fire')] });
    expect(objectHit([part(8, 'slashing'), part(5, 'poison')])).toEqual({ amount: 8, reason: null, parts: [part(8, 'slashing'), { amount: 0, type: 'poison', level: 'immunity', sources: ['Objects are immune'] }] });
    // SRD 5.1: only what the object takes counts towards the threshold.
    expect(objectHit([part(8, 'slashing'), part(5, 'poison')], 10).amount).toBe(0);
  });

  it('holds only for an object token with a substance', () => {
    const object = { substance: 'wood', sturdiness: 'fragile' } as const;
    expect(objectOf({ type: 'object', object })).toBe(object);
    for (const token of [{ type: 'npc', object }, { type: 'object' }, { type: 'object', object: null }, { type: 'object', object, characterId: 'c' }, undefined]) expect(objectOf(token)).toBeNull();
    expect(['str', 'dex', 'con', 'int', 'wis', 'cha'].filter(objectFailsSave)).toEqual(['str', 'dex']);
  });
});
