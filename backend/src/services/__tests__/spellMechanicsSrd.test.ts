// Added for Mistwarden on 2026-12-18.
/**
 * The mechanics added for the combat package, read from the SRD 5.1 text
 * itself (Open5e, document wotc-srd): projectiles per slot level, damage at
 * the end of the target's next turn, a hit point pool, and what a miss or a
 * successful save leaves of the damage. The description is built as the seed
 * builds it (spellSeed.ts transformSpell).
 */

import { missingSpellMechanics, parseSpellMechanics, withSpellMechanics } from '../spellMechanics';

const seeded = (desc: string, higher = '') => [desc, higher ? `**At Higher Levels.** ${higher}` : ''].filter(Boolean).join('\n\n');

const MAGIC_MISSILE = seeded(
  'You create three glowing darts of magical force. Each dart hits a creature of your choice that you can see within range. A dart deals 1d4 + 1 force damage to its target. '
  + 'The darts all strike simultaneously, and you can direct them to hit one creature or several.',
  'When you cast this spell using a spell slot of 2nd level or higher, the spell creates one more dart for each slot level above 1st.',
);
const SCORCHING_RAY = seeded(
  'You create three rays of fire and hurl them at targets within range. You can hurl them at one target or several. Make a ranged spell attack for each ray. '
  + 'On a hit, the target takes 2d6 fire damage.',
  'When you cast this spell using a spell slot of 3rd level or higher, you create one additional ray for each slot level above 2nd.',
);
const ACID_ARROW = seeded(
  'A shimmering green arrow streaks toward a target within range and bursts in a spray of acid. Make a ranged spell attack against the target. '
  + 'On a hit, the target takes 4d4 acid damage immediately and 2d4 acid damage at the end of its next turn. '
  + 'On a miss, the arrow splashes the target with acid for half as much of the initial damage and no damage at the end of its next turn.',
  'When you cast this spell using a spell slot of 3rd level or higher, the damage (both initial and later) increases by 1d4 for each slot level above 2nd.',
);
const SLEEP = seeded(
  'This spell sends creatures into a magical slumber. Roll 5d8; the total is how many hit points of creatures this spell can affect. '
  + 'Creatures within 20 feet of a point you choose within range are affected in ascending order of their current hit points (ignoring unconscious creatures). '
  + 'Starting with the creature that has the lowest current hit points, each creature affected by this spell falls unconscious until the spell ends, the sleeper takes damage, '
  + 'or someone uses an action to shake or slap the sleeper awake. Subtract each creature\'s hit points from the total before moving on to the creature with the next lowest hit points. '
  + 'A creature\'s hit points must be equal to or less than the remaining total for that creature to be affected. Undead and creatures immune to being charmed aren\'t affected by this spell.',
  'When you cast this spell using a spell slot of 2nd level or higher, roll an additional 2d8 for each slot level above 1st.',
);

describe('parseSpellMechanics: projectiles, later damage, hit point pools (SRD 5.1 text)', () => {
  it('Magic Missile: three darts that need no attack roll, one more per slot level, 1d4 + 1 force each', () => {
    expect(parseSpellMechanics(MAGIC_MISSILE)).toEqual({
      damage: '1d4+1 force', saveAbility: null, attackType: null, higherLevel: null, healing: null, projectiles: 3, projectilesPerSlot: 1,
    });
  });

  it('Scorching Ray: three rays, a ranged spell attack each, one more per slot level', () => {
    expect(parseSpellMechanics(SCORCHING_RAY)).toEqual({
      damage: '2d6 fire', saveAbility: null, attackType: 'ranged', higherLevel: null, healing: null, projectiles: 3, projectilesPerSlot: 1,
    });
  });

  it('Acid Arrow: 4d4 acid on a hit and 2d4 acid at the end of the next turn, apart; half the first on a miss', () => {
    expect(parseSpellMechanics(ACID_ARROW)).toEqual({
      damage: '4d4 acid', saveAbility: null, attackType: 'ranged', higherLevel: '1d4', healing: null, delayedDamage: '2d4 acid', missEffect: 'half',
    });
  });

  it('Sleep: a 5d8 hit point pool, grown by 2d8 per slot level, and no damage', () => {
    expect(parseSpellMechanics(SLEEP)).toEqual({ damage: null, saveAbility: null, attackType: null, higherLevel: '2d8', healing: null, hpPool: '5d8' });
  });

  it('counts no projectiles from a single beam or a bolt that leaps on', () => {
    expect(parseSpellMechanics('A beam of crackling energy streaks toward a creature within range. Make a ranged spell attack against the target.').projectiles).toBeUndefined();
    expect(parseSpellMechanics(seeded('You create a bolt of lightning that arcs toward a target.', 'One additional bolt leaps from the first target to another target for each slot level above 6th.')))
      .not.toHaveProperty('projectilesPerSlot');
  });
});

describe('parseSpellMechanics: saveEffect (SRD 5.1 text)', () => {
  const effect = (desc: string) => parseSpellMechanics(desc).saveEffect;

  it('is half where a success takes half as much damage, in each of the SRD\'s wordings', () => {
    expect(effect('Each creature in a 20-foot-radius sphere centered on that point must make a dexterity saving throw. '
      + 'A target takes 8d6 fire damage on a failed save, or half as much damage on a successful one.')).toBe('half');
    expect(effect('The creature must make a dexterity saving throw. On a failed save, the creature takes 6d10 slashing damage. '
      + 'On a successful save, the creature takes half as much damage.')).toBe('half');
    expect(effect('It must make a constitution saving throw. On a failed save, it takes 14d6 necrotic damage, or half as much damage on a successful save.')).toBe('half');
    expect(effect('It must make a strength saving throw. On a failed save, the creature takes 2d8 bludgeoning damage and is caught in the vortex until the spell ends. '
      + 'On a successful save, the creature takes half damage, and isn\'t caught in the vortex.')).toBe('half');
  });

  it('is none where only a failure is damaged', () => {
    expect(effect('The target must succeed on a dexterity saving throw or take 1d8 radiant damage. The target gains no benefit from cover for this saving throw.')).toBe('none');
    expect(effect('A creature targeted by this spell must make a dexterity saving throw. On a failed save, the target takes 10d6 + 40 force damage.')).toBe('none');
  });

  it('is left out with no saving throw, with damage the save does not decide, and with no damage named', () => {
    expect(parseSpellMechanics(MAGIC_MISSILE)).not.toHaveProperty('saveEffect');
    expect(parseSpellMechanics(ACID_ARROW)).not.toHaveProperty('saveEffect');
    expect(effect('The target takes 4d6 psychic damage and must make an intelligence saving throw. On a failed save, the creature\'s Intelligence and Charisma scores become 1.')).toBeUndefined();
    expect(effect('The target must succeed on a wisdom saving throw or be paralyzed for the duration.')).toBeUndefined();
  });
});

describe('the new fields in a stored spell', () => {
  const row = {
    description: ACID_ARROW, castingTime: '1 action', damage: null, saveAbility: null, attackType: null, higherLevel: null, healing: null, castingTimeKind: null,
    projectiles: null, projectilesPerSlot: null, delayedDamage: null, missEffect: null, hpPool: null, saveEffect: null,
  };

  it('withSpellMechanics fills them with null where the text gives none, and keeps a given value', () => {
    expect(withSpellMechanics({ description: SLEEP })).toMatchObject({ hpPool: '5d8', projectiles: null, projectilesPerSlot: null, delayedDamage: null, missEffect: null, saveEffect: null });
    expect(withSpellMechanics({ description: MAGIC_MISSILE, projectiles: 4 })).toMatchObject({ projectiles: 4, projectilesPerSlot: 1 });
  });

  it('the backfill fills the empty columns and reads again a damage that joined the later damage to the first', () => {
    expect(missingSpellMechanics({ ...row, damage: '4d4 acid; 2d4 acid', attackType: 'ranged', higherLevel: '1d4', castingTimeKind: 'action' }))
      .toEqual({ damage: '4d4 acid', delayedDamage: '2d4 acid', missEffect: 'half' });
  });

  it('keeps any other damage, and writes nothing on a second run', () => {
    expect(missingSpellMechanics({ ...row, damage: '5d4 acid' })).toMatchObject({ delayedDamage: '2d4 acid' });
    expect(missingSpellMechanics({ ...row, damage: '5d4 acid' })).not.toHaveProperty('damage');
    const filled = { ...row, ...missingSpellMechanics(row) };
    expect(missingSpellMechanics(filled)).toEqual({});
  });

  it('fills none of them in a row read without them', () => {
    const { projectiles, projectilesPerSlot, delayedDamage, missEffect, hpPool, saveEffect, ...older } = row;
    void [projectiles, projectilesPerSlot, delayedDamage, missEffect, hpPool, saveEffect];
    expect(missingSpellMechanics({ ...older, damage: '4d4 acid; 2d4 acid' })).toEqual({ attackType: 'ranged', higherLevel: '1d4', castingTimeKind: 'action' });
  });
});

describe("the walls' own wording of what a higher slot adds", () => {
  it('reads Wall of Fire', () => {
    expect(parseSpellMechanics(seeded('A creature takes 5d8 fire damage.', 'When you cast this spell using a level spell slot 5 or more, the damage of the spell increases by 1d8 for each level of higher spell slot to 4.')).higherLevel).toBe('1d8');
  });

  it('reads the damage as it appears for Wall of Ice, not the later one', () => {
    expect(parseSpellMechanics(seeded('A creature takes 10d6 cold damage.', 'When you cast this spell using a spell slot of 7th level or higher, the damage the wall deals when it appears increases by 2d6, and the damage from passing through the sheet of frigid air increases by 1d6, for each slot level above 6th.')).higherLevel).toBe('2d6');
  });
});
