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
    expect(parseSpellMechanics(text)).toEqual({ damage: '2d8 cold; 1d6 necrotic', saveAbility: null, attackType: 'ranged', higherLevel: '1d8/2', healing: null });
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
