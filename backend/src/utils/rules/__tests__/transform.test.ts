// Added for Mistwarden on 2026-12-18.
/**
 * rules/transform.ts: the two layers of hit points, the values in a form,
 * and the limits a feature puts on it, read as parameters by class level.
 */

import { readFileSync } from 'fs';
import path from 'path';
import {
  SRD_TRANSFORM_SPELLS, featureRule, formDamage, formHealing, formRefusal, formView, limitsAtLevel, spellRule, widestLimits,
  type FormCreature,
} from '../transform';
import { SRD_FEATURES, type TransformLimits } from '../effects/srdFeatures';

const wildShape = SRD_FEATURES['class:druid:wild shape'].transform!;

const beast = (over: Partial<FormCreature> & { speed?: string; hpMax?: number } = {}): FormCreature => ({
  name: over.name ?? 'Wolf',
  challengeRating: over.challengeRating ?? '1/4',
  creatureType: over.creatureType ?? 'Medium beast',
  statBlock: {
    ac: 13, hpMax: over.hpMax ?? 11, speed: over.speed ?? '40 ft.',
    abilities: { str: 12, dex: 15, con: 12, int: 3, wis: 12, cha: 6 },
    skills: { perception: 3, stealth: 4 },
    actions: [{ name: 'Bite', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) piercing damage.' }],
    senses: 'passive Perception 13',
  },
});

const sheet = {
  level: 4,
  proficiencyBonus: 2,
  classes: [{ name: 'Druid', level: 4 }],
  stats: {
    strength: { score: 8, modifier: -1 }, dexterity: { score: 14, modifier: 2 }, constitution: { score: 13, modifier: 1 },
    intelligence: { score: 12, modifier: 1 }, wisdom: { score: 16, modifier: 3 }, charisma: { score: 10, modifier: 0 },
  },
  savingThrows: { intelligence: { proficient: true, bonus: 3 }, wisdom: { proficient: true, bonus: 5 }, dexterity: { proficient: false, bonus: 2 } },
  skills: { perception: { proficient: true, expertise: false, bonus: 5 }, stealth: { proficient: true, expertise: true, bonus: 6 } },
};

describe('the two layers of hit points', () => {
  it('damage takes the form first and leaves the own hit points alone', () => {
    expect(formDamage({ current: 11, maximum: 11 }, 4)).toEqual({ form: { current: 7, maximum: 11 }, through: 0, ended: false });
  });

  it('damage past 0 carries over and ends the form', () => {
    expect(formDamage({ current: 5, maximum: 11 }, 9)).toEqual({ form: { current: 0, maximum: 11 }, through: 4, ended: true });
  });

  it('exactly 0 ends the form with nothing carried over', () => {
    expect(formDamage({ current: 5, maximum: 11 }, 5)).toMatchObject({ through: 0, ended: true });
  });

  it('healing heals the form up to its maximum', () => {
    expect(formHealing({ current: 3, maximum: 11 }, 20)).toEqual({ current: 11, maximum: 11 });
  });
});

describe('the limits, as parameters by class level', () => {
  it('Wild Shape at 2nd level: challenge 1/4, no flying or swimming speed', () => {
    expect(limitsAtLevel(wildShape, 2)).toEqual({ maxCr: 0.25, types: ['beast'], noSpeeds: ['fly', 'swim'], hours: 1 });
  });

  it('at 4th level: challenge 1/2, no flying speed', () => {
    expect(limitsAtLevel(wildShape, 4)).toEqual({ maxCr: 0.5, types: ['beast'], noSpeeds: ['fly'], hours: 2 });
  });

  it('at 8th level: challenge 1, any speed', () => {
    expect(limitsAtLevel(wildShape, 8)).toEqual({ maxCr: 1, types: ['beast'], noSpeeds: [], hours: 4 });
  });

  it('a mapped feature of an instance widens them: the higher challenge rating counts; what it does not name stays', () => {
    const widened: TransformLimits = { class: 'druid', maxCr: [{ level: 2, cr: 1 }, { level: 6, cr: 2 }] };
    const both = widestLimits([limitsAtLevel(wildShape, 6), limitsAtLevel(widened, 6)]);
    expect(both).toEqual({ maxCr: 2, types: ['beast'], noSpeeds: ['fly'], hours: 3 });
  });

  it('a speed gate is lifted only where every feature that names gates lifts it', () => {
    const open: TransformLimits = { class: 'druid', noSpeed: [{ speed: 'fly', below: 2 }] };
    expect(widestLimits([limitsAtLevel(wildShape, 4), limitsAtLevel(open, 4)])?.noSpeeds).toEqual([]);
    const gate: TransformLimits = { class: 'druid', noSpeed: [{ speed: 'fly', below: 8 }] };
    expect(widestLimits([limitsAtLevel(wildShape, 4), limitsAtLevel(gate, 4)])?.noSpeeds).toEqual(['fly']);
  });

  it('none at all is no feature', () => {
    expect(widestLimits([])).toBeNull();
  });
});

describe('which creature may be taken', () => {
  const at = (level: number) => featureRule(limitsAtLevel(wildShape, level));

  it('a beast within the challenge rating may', () => {
    expect(formRefusal(beast(), at(2))).toBeNull();
  });

  it('a challenge rating above the limit may not', () => {
    expect(formRefusal(beast({ challengeRating: '1' }), at(4))).toMatch(/above the 1\/2 allowed/);
  });

  it('a creature that is not a beast may not', () => {
    expect(formRefusal(beast({ creatureType: 'Medium humanoid (goblinoid)' }), at(8))).toMatch(/not a beast/);
  });

  it('a swimming speed before 4th level and a flying speed before 8th may not', () => {
    expect(formRefusal(beast({ speed: '20 ft., swim 40 ft.' }), at(2))).toMatch(/swimming speed/);
    expect(formRefusal(beast({ speed: '20 ft., swim 40 ft.' }), at(4))).toBeNull();
    expect(formRefusal(beast({ speed: '10 ft., fly 60 ft.', challengeRating: '0' }), at(4))).toMatch(/flying speed/);
    expect(formRefusal(beast({ speed: '10 ft., fly 60 ft.', challengeRating: '0' }), at(8))).toBeNull();
  });

  it('Polymorph: a beast of challenge rating up to the target level; True Polymorph: any creature', () => {
    expect(formRefusal(beast({ challengeRating: '5' }), spellRule(SRD_TRANSFORM_SPELLS.polymorph, 4))).toMatch(/above the 4 allowed/);
    expect(formRefusal(beast({ challengeRating: '4' }), spellRule(SRD_TRANSFORM_SPELLS.polymorph, 4))).toBeNull();
    expect(formRefusal(beast({ creatureType: 'Large giant', challengeRating: '5' }), spellRule(SRD_TRANSFORM_SPELLS['true polymorph'], 9))).toBeNull();
  });

  it('a creature with no hit points to take may not', () => {
    expect(formRefusal({ ...beast(), statBlock: { abilities: {}, speed: '30 ft.' } }, at(8))).toMatch(/no hit points/);
  });
});

describe('the values in a form', () => {
  it('Wild Shape: Strength, Dexterity, Constitution, AC, speeds and attacks from the form; the mind is the character\'s own', () => {
    const view = formView(sheet, beast(), featureRule(limitsAtLevel(wildShape, 4)), 2);
    expect(Object.fromEntries(Object.entries(view.abilities).map(([k, v]) => [k, [v.score, v.from]]))).toEqual({
      str: [12, 'form'], dex: [15, 'form'], con: [12, 'form'], int: [12, 'own'], wis: [16, 'own'], cha: [10, 'own'],
    });
    expect(view.ac).toBe(13);
    expect(view.speeds.walk).toBe(40);
    expect(view.actions).toEqual([{ kind: 'action', name: 'Bite', description: expect.stringContaining('2d4 + 2') }]);
  });

  it('Wild Shape keeps the character\'s save and skill proficiencies, the creature\'s bonus where higher', () => {
    const view = formView(sheet, beast(), featureRule(limitsAtLevel(wildShape, 4)), 2);
    // Wisdom 16 (+3) + 2: the character's proficiency on its own Wisdom.
    expect(view.saves.wis).toEqual({ bonus: 5, proficient: true });
    // Dexterity 15 (+2), no proficiency.
    expect(view.saves.dex).toEqual({ bonus: 2, proficient: false });
    // Perception: the character's +3 +2 = 5 beats the wolf's +3.
    expect(view.skills.perception).toEqual({ bonus: 5, proficient: true });
    // Stealth: expertise on the form's Dexterity, +2 + 4 = 6, beats the wolf's +4.
    expect(view.skills.stealth).toEqual({ bonus: 6, proficient: true });
  });

  it('Polymorph replaces the mental scores too, and keeps no proficiency of the character\'s', () => {
    const view = formView(sheet, beast(), spellRule(SRD_TRANSFORM_SPELLS.polymorph, 4), 2);
    expect([view.abilities.int.score, view.abilities.wis.score, view.abilities.cha.score]).toEqual([3, 12, 6]);
    expect(view.saves.wis).toEqual({ bonus: 1, proficient: false });
    expect(view.skills.perception).toEqual({ bonus: 3, proficient: true });
  });
});

describe('durations', () => {
  it('Wild Shape lasts half the class level in hours, with no concentration', () => {
    expect(featureRule(limitsAtLevel(wildShape, 5))).toMatchObject({ rounds: 2 * 600, concentration: false, mind: 'own' });
  });

  it('the spells last an hour of concentration; True Polymorph can outlast it', () => {
    expect(spellRule(SRD_TRANSFORM_SPELLS.polymorph, 3)).toMatchObject({ rounds: 600, concentration: true, permanentAfterFull: false, mind: 'form' });
    expect(spellRule(SRD_TRANSFORM_SPELLS['true polymorph'], 3)).toMatchObject({ permanentAfterFull: true });
  });
});

describe('parity with the frontend copy', () => {
  it('is byte-for-byte identical to frontend/src/utils/rules/transform.ts', () => {
    const backendCopy = readFileSync(path.resolve(__dirname, '../transform.ts'), 'utf8');
    const frontendCopy = readFileSync(path.resolve(__dirname, '../../../../../frontend/src/utils/rules/transform.ts'), 'utf8');
    expect(backendCopy).toBe(frontendCopy);
  });
});
