// Added for Mistwarden on 2026-12-11.
/** A spell's mechanics read from its words. Every sentence here is invented, in the SRD's phrasing. */

import { missingSpellMechanics, parseSpellMechanics, withSpellMechanics } from '../spellMechanics';

describe('parseSpellMechanics', () => {
  it('reads a burst: its damage, its saving throw, and the dice per slot level from the higher-level paragraph', () => {
    const text = 'A bead of ember bursts. Each creature within 20 feet must make a Dexterity saving throw. '
      + 'A target takes 8d6 fire damage on a failed save, or half as much damage on a successful one.\n\n'
      + '**At Higher Levels.** When you cast this spell using a spell slot of 4th level or higher, the damage increases by 1d6 for each slot level above 3rd.';
    expect(parseSpellMechanics(text)).toEqual({ damage: '8d6 fire', saveAbility: 'dexterity', attackType: null, higherLevel: '1d6', healing: null, saveEffect: 'half' });
  });

  it('takes the higher-level text given apart', () => {
    expect(parseSpellMechanics('A dart deals 1d4 + 1 force damage.', 'The damage increases by 1d4 for each slot level above 1st.'))
      .toEqual({ damage: '1d4+1 force', saveAbility: null, attackType: null, higherLevel: '1d4', healing: null });
  });

  it('reads a spell attack, several damage types in order, and a scaling every two levels', () => {
    const text = 'Make a ranged spell attack against the target. On a hit, it takes 2d8 cold damage and 1d6 necrotic damage, and 2d8 cold damage again next turn.\n\n'
      + 'At Higher Levels. The cold damage increases by 1d8 for every two slot levels above 2nd.';
    expect(parseSpellMechanics(text)).toEqual({ damage: '2d8 cold; 1d6 necrotic', saveAbility: null, attackType: 'ranged', higherLevel: '1d8/2', healing: null, damageAddsUp: true, scaledDamage: 'cold' });
  });

  it('reads a melee spell attack and the first saving throw named', () => {
    const text = 'Make a melee spell attack. On a hit the target takes 3d10 lightning damage and must succeed on a Constitution saving throw or be stunned; a Wisdom saving throw ends it.';
    expect(parseSpellMechanics(text)).toMatchObject({ damage: '3d10 lightning', saveAbility: 'constitution', attackType: 'melee' });
  });

  it('marks a cantrip that grows with the caster, in either edition\'s words', () => {
    expect(parseSpellMechanics("A mote of frost takes 1d8 cold damage. This spell's damage increases by 1d8 when you reach 5th level (2d8), 11th level (3d8), and 17th level (4d8).").higherLevel)
      .toBe('cantrip:1d8');
    expect(parseSpellMechanics('A spark deals 1d10 fire damage.\n\n**Cantrip Upgrade.** The damage increases by 1d10 when you reach levels 5 (2d10), 11 (3d10), and 17 (4d10).').higherLevel)
      .toBe('cantrip:1d10');
  });

  it('leaves out dice that are no damage, and a damage type named without dice', () => {
    const text = 'The target regains hit points equal to 1d8 + your spellcasting modifier. It has resistance to fire damage for the duration. You can move 2d6 feet.';
    expect(parseSpellMechanics(text)).toEqual({ damage: null, saveAbility: null, attackType: null, higherLevel: null, healing: '1d8+mod' });
  });

  it('does not cut the description at "at higher levels" in passing', () => {
    expect(parseSpellMechanics('The flare works the same at higher levels, dealing 2d6 radiant damage.').damage).toBe('2d6 radiant');
  });

  it('reads the rarer phrasings: points of damage, a saving throw of an ability, an additional roll per slot', () => {
    const text = 'The target must make a saving throw of Charisma. A creature that fails suffers 2d8 points of thunder damage.\n\n'
      + 'At Higher Levels. Roll an additional 1d8 for each slot level above 2nd.';
    expect(parseSpellMechanics(text)).toEqual({ damage: '2d8 thunder', saveAbility: 'charisma', attackType: null, higherLevel: '1d8', healing: null });
  });

  it('reads nothing from nothing', () => {
    expect(parseSpellMechanics('')).toEqual({ damage: null, saveAbility: null, attackType: null, higherLevel: null, healing: null });
  });
});

describe('parseSpellMechanics: healing', () => {
  const healing = (text: string, higher?: string) => parseSpellMechanics(text, higher);

  it('reads dice plus the spellcasting ability modifier, with the dice per slot level', () => {
    const text = 'A creature you touch regains a number of hit points equal to 1d8 + your spellcasting ability modifier.\n\n'
      + '**At Higher Levels.** When you cast this spell using a spell slot of 2nd level or higher, the healing increases by 1d8 for each slot level above 1st.';
    expect(parseSpellMechanics(text)).toMatchObject({ healing: '1d8+mod', higherLevel: '1d8', damage: null });
  });

  it('reads the shapes the SRD words a heal in', () => {
    expect(healing('Up to six creatures within range regain 2d8 + your spellcasting ability modifier hit points.').healing).toBe('2d8+mod');
    expect(healing('Each target regains hit points equal to 3d8 + your Wisdom modifier.').healing).toBe('3d8+mod');
    expect(healing('A wave restores 3d8 + your spellcasting ability modifier hit points to each creature.').healing).toBe('3d8+mod');
    expect(healing('The target regains 4d8 + 15 hit points.').healing).toBe('4d8+15');
    expect(healing('You can cause one creature in the aura to regain 2d6 hit points.').healing).toBe('2d6');
  });

  it('reads a flat heal and its flat step per slot level', () => {
    expect(healing('The creature regains 70 hit points.', 'The amount of healing increases by 10 for each slot level above 6th.')).toMatchObject({ healing: '70', higherLevel: '10' });
  });

  it('reads no healing from a hit point, a share, a maximum, or temporary hit points', () => {
    for (const text of [
      'Eating a berry restores 1 hit point.',
      'You regain hit points equal to half the damage dealt.',
      'The creature gains 1d6 temporary hit points.',
      'The target regains all its hit points.',
      'You restore up to 700 hit points, divided as you choose.',
      'The target takes 3d6 necrotic damage.',
    ]) expect(healing(text).healing).toBeNull();
  });

  it('keeps the damage dice step when the spell also reads a flat step', () => {
    expect(healing('It regains 70 hit points.', 'The damage increases by 1d6 for each slot level above 6th.').higherLevel).toBe('1d6');
  });

  it('is filled by withSpellMechanics unless given, and by the backfill only where null', () => {
    const text = 'The target regains 4d8 + 15 hit points.';
    expect(withSpellMechanics({ description: text }).healing).toBe('4d8+15');
    expect(withSpellMechanics({ description: text, healing: null }).healing).toBeNull();
    const row = { description: text, castingTime: null, damage: null, saveAbility: null, attackType: null, higherLevel: null, healing: null, castingTimeKind: null };
    expect(missingSpellMechanics(row)).toEqual({ healing: '4d8+15' });
    expect(missingSpellMechanics({ ...row, healing: '1d4' })).toEqual({});
  });
});

describe('withSpellMechanics', () => {
  it('fills what was left out, keeps what was given (null too), and derives the casting cost', () => {
    const spell = { name: 'Ember Bead', castingTime: '1 bonus action', description: 'Make a Wisdom saving throw or take 2d6 fire damage.', damage: null };
    expect(withSpellMechanics(spell)).toMatchObject({ damage: null, saveAbility: 'wisdom', castingTimeKind: 'bonus' });
    expect(withSpellMechanics({ castingTime: null, description: '', saveAbility: 'charisma' })).toMatchObject({ saveAbility: 'charisma', castingTimeKind: null });
  });
});

describe('missingSpellMechanics', () => {
  const row = { description: 'Make a Strength saving throw. A target takes 4d6 bludgeoning damage.', castingTime: '1 reaction, which you take when hit', damage: null, saveAbility: null, attackType: null, higherLevel: null, healing: null, castingTimeKind: null };

  it('fills only the empty columns the text gives', () => {
    expect(missingSpellMechanics(row)).toEqual({ damage: '4d6 bludgeoning', saveAbility: 'strength', castingTimeKind: 'reaction' });
    expect(missingSpellMechanics({ ...row, damage: '1d4 acid', castingTimeKind: 'other' })).toEqual({ saveAbility: 'strength' });
  });

  it('has nothing to fill on a second run', () => {
    expect(missingSpellMechanics({ ...row, ...missingSpellMechanics(row) })).toEqual({});
  });
});

// 7-B (2026-12-25): wordings beyond the SRD's, in invented sentences.
describe('cantrip growth and uneven slot steps', () => {
  const read = (text: string) => parseSpellMechanics(text);
  it.each([
    ['A pebble deals 1d4 force damage. The damage increases by 1d4 when you reach certain levels: 5th level (2d4).', 'cantrip:1d4'],
    ['A chime: the target takes 1d4 cold damage, or 1d6 cold damage if it is prone. The damage increases by one die when you reach 5th level.', 'cantrip:die'],
    ['A creature that stands up takes 1d4 lightning damage. At 5th level, the damage for standing increases to 2d4.', 'cantrip:1d4'],
    ['A nearby ally takes 1d4 acid damage. At 5th level, that damage increases to 1d4 + your spellcasting ability modifier.', null],
    ['It deals 3d4 force damage. With a 4th- or 5th-level spell slot, the damage increases to 4d4. Using a spell slot of 8th level or higher, the damage increases to 7d4.', 'steps:4=1d4,8=4d4'],
    ['It deals 5d4 force damage, and the damage increases by 1d4, for each slot level above 2nd.', '1d4'],
  ])('%s', (text, higherLevel) => expect(read(text).higherLevel).toBe(higherLevel));
});

describe('damage with no type of its own', () => {
  it.each([
    'A creature takes 5d4 damage of the type you chose.',
    'Each creature takes 5d4 damage on a failed save, or half as much damage on a successful one.',
    'On a hit, the target takes an extra 5d4 damage of the triggering type.',
  ])('%s', (text) => expect(parseSpellMechanics(text).damage).toBe('5d4'));
  it('is not read beside a typed one, nor from a weapon\'s bonus', () => {
    expect(parseSpellMechanics('It takes 3d4 cold damage, and takes 1d4 damage of the chosen type later.').damage).toBe('3d4 cold');
    expect(parseSpellMechanics('Blows with the club deal 1d6 extra damage.').damage).toBeNull();
  });
});

describe('what casting does not roll', () => {
  const flag = (text: string) => parseSpellMechanics(text).noCastDamage;
  it.each([
    'The next time you hit with a weapon attack, it takes 2d4 cold damage.',
    'Your next weapon attack is charged: the next time it lands, it takes 2d4 cold damage.',
    'Until it ends, you deal an extra 1d4 psychic damage to the target.',
    'Holding it, make a melee attack with a weapon. A creature that stands up takes 1d4 lightning damage.',
    'A hook of bone deals 3d4 piercing damage. It has the finesse and light properties.',
    'Whenever a creature hits you with a melee attack, it takes 3d4 acid damage.',
    'You can use a bonus action to send a moth, which deals 5d6 force damage.',
    'You can cause the lantern to restore 2d4 hit points.',
    'It must succeed on a Wisdom saving throw or be marked. A creature marked in this way takes 3d4 cold damage.',
  ])('%s', (text) => expect(flag(text)).toBe(true));
  // An amount named before those words is dealt by the cast itself: in doubt the damage rolls with it.
  it.each([
    'A beam: each creature in it takes 2d6 force damage. You can use your action to make another.',
    'A globe appears. You can use your action to move it. A creature takes 3d4 cold damage.',
    'A creature restrained by it can use an action to break free. A creature takes 5d4 piercing damage.',
    'A creature takes 7d4 cold damage.',
    'A sphere sheds dim light and has the property of floating. Each creature takes 4d6 radiant damage.',
    'You can use an action to dismiss it. Each creature takes 4d6 radiant damage.',
    'A creature takes 3d6 fire damage. Until the spell ends, you gain the following benefits.',
    'On a hit, the target takes 3d10 necrotic damage. If it is undead, that attack deals an extra 1d10.',
    'Each creature in the area takes 6d6 fire damage and must succeed on a Constitution saving throw or be poisoned. While poisoned, a creature takes 1d4 poison damage.',
    'Each creature in the area takes 6d6 fire damage on a failed save, or half as much damage on a successful one, and must succeed on a Constitution saving throw or be poisoned. While poisoned, a creature takes 1d4 poison damage.',
  ])('not: %s', (text) => expect(flag(text)).toBeUndefined());
});

describe('several entries: one sum, and which grow', () => {
  const higher = ' **At Higher Levels.** ';
  it('adds up what one sentence adds up', () => {
    expect(parseSpellMechanics(`It takes 2d8 bludgeoning damage and 4d6 cold damage.${higher}The bludgeoning damage increases by 1d8 for each slot level above 4th.`))
      .toMatchObject({ damageAddsUp: true, scaledDamage: 'bludgeoning', higherLevel: '1d8' });
  });
  it.each([
    ['the fire damage or the radiant damage (your choice) increases by 1d6', 'fire, radiant'],
    ['the damage increases by 1d6', 'all'],
    ['the damage for each of its effects increases by 1d4', 'all'],
    ['the damage it deals when it appears increases by 1d6', undefined],
  ])('%s', (words, scaled) => {
    const read = parseSpellMechanics(`It takes 2d8 fire damage, or 2d8 radiant damage.${higher}When cast higher, ${words} for each slot level above 1st.`);
    expect(read.scaledDamage).toBe(scaled);
    expect(read.damageAddsUp).toBeUndefined();
  });
});

describe('a save that decides the damage', () => {
  const effect = (text: string) => parseSpellMechanics(text).saveEffect;
  it.each([
    'Make an Intelligence saving throw. On a failure, you take 6d6 psychic damage.',
    'The target must succeed on a Wisdom saving throw, or it takes 1d4 cold damage.',
    'It must succeed on a Dexterity saving throw or be pushed away from you and then take 2d4 force damage.',
    'It must make a Constitution saving throw. On a failed save, the icicle strikes the target. It takes 2d4 piercing damage.',
    'It must succeed on a Wisdom saving throw or be cursed. While cursed, it takes 1d4 necrotic damage.',
    // A summary in front of the full text hangs its damage on the failed save too.
    'The target must succeed on a Wisdom saving throw or take 1d4 cold damage.\n\nYou point at it. It must succeed on a Wisdom saving throw or take 1d4 cold damage.',
  ])('%s', (text) => expect(effect(text)).toBe('none'));
  it.each([
    'It takes 4d6 psychic damage and must make an Intelligence saving throw. On a failed save, it takes 2d4 psychic damage each turn.',
    'The attack deals 2d4 force damage. The target must succeed on a Wisdom saving throw or be dazed and take 1d4 psychic damage.',
    'The target takes 4d6 cold damage. It must then succeed on a Constitution saving throw, or it takes 2d6 necrotic damage.',
    'On a hit, the target takes 4d6 piercing damage. It must succeed on a Constitution saving throw or be poisoned and take 2d6 poison damage.',
    'Each creature in the area takes 6d6 fire damage and must succeed on a Constitution saving throw or be poisoned. While poisoned, a creature takes 1d4 poison damage.',
  ])('says nothing where damage is dealt regardless: %s', (text) => expect(effect(text)).toBeUndefined());
  it('keeps a half on a success beside a later damage over time', () => {
    expect(effect('Each creature takes 6d6 fire damage on a failed save, or half as much damage on a successful one, and must succeed on a Constitution saving throw or be poisoned. While poisoned, a creature takes 1d4 poison damage.')).toBe('half');
  });
  it('asks for no save where you make your saves with advantage', () => {
    expect(parseSpellMechanics('Each swing deals an extra 1d4 cold damage. You make Wisdom saving throws with advantage.').saveAbility).toBeNull();
  });
  it('keeps damage at the end of the target\'s next turn apart', () => {
    expect(parseSpellMechanics('It takes 4d4 acid damage and 2d4 acid damage at the end of the target\'s next turn.')).toMatchObject({ damage: '4d4 acid', delayedDamage: '2d4 acid' });
  });
});

// Invented texts: a success that halves and spares, a second term of a chosen type, damage of later turns only.
describe('a spared condition, a chosen second type, damage of later turns', () => {
  const BURST = 'Each creature you choose must succeed on a Constitution saving throw or take 3d6 thunder damage, as well as 2d6 cold or fire damage (your choice), and fall over. One who succeeds on the save suffers only half damage and keeps its feet.';

  it('halves on a success that also spares the condition, and keeps the second term', () => {
    expect(parseSpellMechanics(BURST)).toMatchObject({ saveEffect: 'half', damage: '3d6 thunder; 2d6 cold or fire', damageAddsUp: true });
  });

  it.each([
    'A test shade appears beside you. At the start of each of your turns, it swipes at one creature next to it. On a hit, it deals 2d6 slashing damage.',
    'A test flame burns in a mind you choose. On each of your turns, the target takes 1d4 fire damage.',
    'A test shape haunts the target. Each round on your turn, the shape can deal 1d4 psychic damage to it.',
    'A test mote follows the target. At the start of its next turn, it takes 2d8 radiant damage.',
  ])('rolls nothing with the cast: %s', (text) => expect(parseSpellMechanics(text).noCastDamage).toBe(true));

  it.each([
    'The target takes 3d6 fire damage. On each of your turns, you can use your action to deal the damage again.',
    'The target regains 4d8 + 2 hit points, and 1 hit point at the start of each of its turns.',
    'A creature that starts its turn in the cloud takes 3d8 poison damage.',
    'When you cast it, and as a bonus action on each of your turns thereafter, you throw a test pebble that deals 2d6 fire damage.',
  ])('still rolls with the cast: %s', (text) => expect(parseSpellMechanics(text).noCastDamage).toBeUndefined());
});
