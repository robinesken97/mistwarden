// Added for Mistwarden on 2026-12-18.
/**
 * rules/transform.ts: the two layers of hit points, the values in a form,
 * and the limits a feature puts on it, read as parameters by class level.
 */

import { readFileSync } from 'fs';
import path from 'path';
import {
  SRD_TRANSFORM_SPELLS, featureRule, formCreatureCopy, formDamage, formHealing, formRefusal, formView, limitsAtLevel, spellRule, transformSpell, widestLimits,
  type FormCreature,
} from '../transform';
import { SRD_FEATURES, type TransformLimits } from '../effects/srdFeatures';
import { collectModifiers } from '../effects/evaluate';
import type { Effect } from '../effects/model';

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

describe('the form\'s page: the printed stat block and its attacks as sheet rows', () => {
  const wild = featureRule(limitsAtLevel(wildShape, 8));
  const poly = spellRule(SRD_TRANSFORM_SPELLS.polymorph, 8);
  const creature = (name: string, statBlock: Record<string, unknown>, over: Partial<FormCreature> = {}): FormCreature => ({ name, challengeRating: '1', creatureType: 'beast', statBlock, ...over });

  const wolf = creature('Wolf', {
    ac: 13, armorDescription: 'natural armor', hpMax: 11, hitDice: '2d8+2', speed: '40 ft.', abilities: { str: 12, dex: 15, con: 12, int: 3, wis: 12, cha: 6 },
    skills: { perception: 3, stealth: 4 }, senses: 'passive Perception 13', creatureType: 'Medium beast', alignment: 'unaligned', challengeRating: '1/4',
    traits: [{ name: 'Keen Hearing and Smell', description: 'The wolf has advantage on Wisdom (Perception) checks that rely on hearing or smell.' }],
    actions: [{ name: 'Bite', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) piercing damage. If the target is a creature, it must succeed on a DC 11 Strength saving throw or be knocked prone.' }],
    notes: 'The DM\'s own note',
  }, { challengeRating: '1/4' });

  it('a wolf: its printed block (armor note, speed, senses, traits, size, type, CR) and its bite as a row with the rider in its notes', () => {
    const view = formView(sheet, wolf, wild, 3);
    expect(view.printed).toMatchObject({
      ac: 13, armorDescription: 'natural armor', speed: '40 ft.', senses: 'passive Perception 13', creatureType: 'Medium beast', size: 'Medium',
      challengeRating: '1/4', alignment: 'unaligned', traits: [{ name: 'Keen Hearing and Smell' }], actions: [{ name: 'Bite' }],
    });
    // A note on the creature is the DM's, never the form page's.
    expect(view.printed).not.toHaveProperty('notes');
    expect(view.attacks).toEqual([{
      name: 'Bite', attackBonus: 4, damageRoll: '2d4 + 2', damageType: 'piercing', range: 5,
      damageParts: [{ expression: '2d4+2', type: 'piercing' }],
      notes: 'If the target is a creature, it must succeed on a DC 11 Strength saving throw or be knocked prone.',
    }]);
  });

  it('a brown bear: two attacks as two rows; its Multiattack rolls nothing and stays text', () => {
    const bear = creature('Brown Bear', {
      ac: 11, hpMax: 34, speed: '40 ft., climb 30 ft.', abilities: { str: 19, dex: 10, con: 16, int: 2, wis: 13, cha: 7 }, creatureType: 'Large beast',
      actions: [
        { name: 'Multiattack', description: 'The bear makes two attacks: one with its bite and one with its claws.' },
        { name: 'Bite', description: 'Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 8 (1d8 + 4) piercing damage.' },
        { name: 'Claws', description: 'Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 11 (2d6 + 4) slashing damage.' },
      ],
    });
    const view = formView(sheet, bear, wild, 3);
    expect(view.attacks.map((a) => [a.name, a.attackBonus, a.damageRoll, a.damageType, a.range])).toEqual([
      ['Bite', 6, '1d8 + 4', 'piercing', 5], ['Claws', 6, '2d6 + 4', 'slashing', 5],
    ]);
    expect(view.attacks.every((a) => a.notes === undefined)).toBe(true);
    expect(view.printed.actions?.map((a) => a.name)).toEqual(['Multiattack', 'Bite', 'Claws']);
    expect(view.printed.size).toBe('Large');
  });

  it('a giant constrictor snake: the grapple after the hit stays text in the row\'s notes; the reach is the row\'s range', () => {
    const snake = creature('Giant Constrictor Snake', {
      ac: 12, hpMax: 60, speed: '30 ft., swim 30 ft.', abilities: { str: 19, dex: 14, con: 12, int: 1, wis: 10, cha: 3 }, creatureType: 'Huge beast',
      actions: [
        { name: 'Bite', description: 'Melee Weapon Attack: +6 to hit, reach 10 ft., one creature. Hit: 11 (2d6 + 4) piercing damage.' },
        { name: 'Constrict', description: 'Melee Weapon Attack: +6 to hit, reach 5 ft., one creature. Hit: 13 (2d8 + 4) bludgeoning damage, and the target is grappled (escape DC 16). Until this grapple ends, the creature is restrained, and the snake can\'t constrict another target.' },
      ],
    });
    const [bite, constrict] = formView(sheet, snake, poly, 3).attacks;
    expect(bite).toMatchObject({ name: 'Bite', range: 10, damageRoll: '2d6 + 4' });
    expect(constrict).toEqual({
      name: 'Constrict', attackBonus: 6, damageRoll: '2d8 + 4', damageType: 'bludgeoning', range: 5,
      damageParts: [{ expression: '2d8+4', type: 'bludgeoning' }],
      notes: 'The target is grappled (escape DC 16). Until this grapple ends, the creature is restrained, and the snake can\'t constrict another target.',
    });
  });

  it('a ranged attack keeps its range, a thrown versatile one its reach, range and two-handed line, a "plus" its second part', () => {
    const scout = creature('Scout', {
      ac: 13, hpMax: 16, speed: '30 ft.', abilities: { str: 11, dex: 14, con: 12, int: 11, wis: 13, cha: 11 }, creatureType: 'Medium humanoid (any race)',
      actions: [
        { name: 'Longbow', description: 'Ranged Weapon Attack: +4 to hit, range 150/600 ft., one target. Hit: 6 (1d8 + 2) piercing damage.' },
        { name: 'Spear', description: 'Melee or Ranged Weapon Attack: +3 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 4 (1d6 + 1) piercing damage, or 5 (1d8 + 1) piercing damage if used with two hands to make a melee attack.' },
        { name: 'Sting', description: 'Melee Weapon Attack: +5 to hit, reach 5 ft., one creature. Hit: 5 (1d6 + 2) piercing damage plus 7 (2d6) poison damage.' },
      ],
      bonusActions: [{ name: 'Dash', description: 'The scout moves.' }],
    }, { creatureType: 'humanoid' });
    const [bow, spear, sting] = formView(sheet, scout, poly, 3).attacks;
    expect(bow).toEqual({ name: 'Longbow', attackBonus: 4, damageRoll: '1d8 + 2', damageType: 'piercing', range: 150, properties: ['Range 150/600'], damageParts: [{ expression: '1d8+2', type: 'piercing' }] });
    expect(spear).toEqual({
      name: 'Spear', attackBonus: 3, damageRoll: '1d6 + 1', damageType: 'piercing', range: 5, properties: ['Thrown (range 20/60)', 'Versatile'],
      damageParts: [{ expression: '1d6+1', type: 'piercing' }], additionalDamage: [{ label: 'Two-handed', damageRoll: '1d8 + 1', damageType: 'piercing' }],
    });
    expect(sting).toMatchObject({ damageRoll: '1d6 + 2', damageType: 'piercing', damageParts: [{ expression: '1d6+2', type: 'piercing' }, { expression: '2d6', type: 'poison' }] });
  });

  it('a ranged action with a single range ("range 120 ft.") gets its range, with no long range to name', () => {
    const caster = creature('Gnoll Archer', { ac: 15, hpMax: 22, speed: '30 ft.', abilities: { str: 14, dex: 12, con: 11, int: 6, wis: 10, cha: 7 },
      actions: [{ name: 'Ray of Frost', description: 'Ranged Spell Attack: +4 to hit, range 120 ft., one target. Hit: 4 (1d8) cold damage.' }] }, { creatureType: 'humanoid' });
    expect(formView(sheet, caster, poly, 3).attacks).toEqual([{ name: 'Ray of Frost', attackBonus: 4, damageRoll: '1d8', damageType: 'cold', range: 120, damageParts: [{ expression: '1d8', type: 'cold' }] }]);
  });

  it('the copy a form keeps of its creature: the picked stat block alone, read back as the same page', () => {
    const block = { ...(wolf.statBlock as Record<string, unknown>), imageUrl: '/api/assets/tokens/x', lairActions: [{ name: 'Mud', description: 'x' }], secret: 1 };
    const copy = formCreatureCopy({ challengeRating: '1/4', creatureType: 'beast', statBlock: block })!;
    expect(Object.keys(copy).sort()).toEqual(['challengeRating', 'creatureType', 'statBlock']);
    expect(copy.statBlock).not.toHaveProperty('notes');
    expect(copy.statBlock).not.toHaveProperty('imageUrl');
    expect(copy.statBlock).not.toHaveProperty('lairActions');
    expect(copy.statBlock).not.toHaveProperty('secret');
    expect(copy.statBlock).not.toHaveProperty('size');
    const fromCopy = formView(sheet, { name: 'Wolf', ...copy }, wild, 3);
    const fromRow = formView(sheet, wolf, wild, 3);
    expect(fromCopy).toEqual(fromRow);
    // Read again through the pick-list, it is the same: what a restored backup is cut to.
    expect(formCreatureCopy(copy)).toEqual(copy);
    const described = formCreatureCopy({ statBlock: { ...block, description: 'SECRET prose' } })!;
    expect(JSON.stringify([described, formView(sheet, { name: 'Wolf', ...described }, wild, 3)])).not.toContain('SECRET');
    expect(JSON.stringify(formView(sheet, { ...wolf, statBlock: { ...(wolf.statBlock as object), description: 'SECRET prose' } }, wild, 3))).not.toContain('SECRET');
    expect(formCreatureCopy(null)).toBeNull();
    expect(formCreatureCopy({ statBlock: 'x' })).toBeNull();
  });

  it('an attack of a bonus action or a reaction says which', () => {
    const fox = creature('Fox', { ac: 12, hpMax: 3, speed: '40 ft.', abilities: { str: 5, dex: 15, con: 10, int: 3, wis: 12, cha: 6 },
      bonusActions: [{ name: 'Nip', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 1 piercing damage.' }] });
    expect(formView(sheet, fox, wild, 3).attacks).toEqual([{ name: 'Nip', kind: 'bonus', attackBonus: 4, damageRoll: '1', damageType: 'piercing', range: 5, damageParts: [{ expression: '1', type: 'piercing' }] }]);
  });

  it('an imported block with missing fields: no Armor Class, no scores, an action without a description, a to-hit without a hit', () => {
    const sparse = creature('Odd Thing', { hpMax: 9, actions: [{ name: 'Slam' }, { name: 'Lash', description: '+3 to hit.' }, { description: 'nameless' }], traits: 'not a list' }, { challengeRating: null, creatureType: null });
    const view = formView(sheet, sparse, poly, 3);
    expect(view.ac).toBeNull();
    expect(view.acTerms).toEqual([]);
    expect(view.abilities.str).toEqual({ score: 10, modifier: 0, from: 'form' });
    expect(view.attacks).toEqual([{ name: 'Lash', attackBonus: 3 }]);
    expect(view.printed).toEqual({ hpMax: 9, actions: [{ name: 'Slam', description: '' }, { name: 'Lash', description: '+3 to hit.' }] });
  });

  it('the type and challenge rating come from the library row where the block lacks them', () => {
    const view = formView(sheet, creature('Hawk', { ac: 13, hpMax: 1, speed: '10 ft., fly 60 ft.' }, { challengeRating: '0', creatureType: 'Small beast' }), wild, 3);
    expect(view.printed).toMatchObject({ challengeRating: '0', creatureType: 'Small beast', size: 'Small' });
  });

  it('Wild Shape keeps the proficiencies, Polymorph does not: the flag and the scores say so', () => {
    const w = formView(sheet, wolf, wild, 3);
    const p = formView(sheet, wolf, poly, 3);
    expect([w.keepsProficiencies, p.keepsProficiencies]).toEqual([true, false]);
    // Wisdom: the druid's own 16 and proficiency (+3 +3) in Wild Shape; the wolf's 12 and no proficiency in Polymorph.
    expect([w.abilities.wis.score, w.saves.wis.bonus]).toEqual([16, 6]);
    expect([p.abilities.wis.score, p.saves.wis.bonus]).toEqual([12, 1]);
    // Stealth: expertise on the wolf's Dexterity (+2 + 6) in Wild Shape; the wolf's printed +4 in Polymorph.
    expect([w.skills.stealth.bonus, p.skills.stealth.bonus]).toEqual([8, 4]);
  });

  it('the Armor Class counts the effects on the character, each as a term, as a creature\'s does (Shield of Faith)', () => {
    const shieldOfFaith: Effect = { name: 'Shield of Faith', source: { kind: 'spell', name: 'Shield of Faith' }, modifiers: [{ kind: 'bonus', target: 'ac', amount: 2 }] };
    const view = formView(sheet, wolf, wild, 3, collectModifiers({ applied: [shieldOfFaith] }));
    expect(view.ac).toBe(15);
    expect(view.acTerms).toEqual([{ label: 'Stat block', amount: 13 }, expect.objectContaining({ amount: 2 })]);
    expect(formView(sheet, wolf, wild, 3).ac).toBe(13);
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

  it('Shapechange: any kind but a construct or an undead up to the level, the mind and proficiencies their own', () => {
    const rule = spellRule(transformSpell('Shapechange')!, 17);
    expect(rule).toMatchObject({ rounds: 600, concentration: true, mind: 'own', maxCr: 17 });
    const of = (creatureType: string, challengeRating: string) => formRefusal(beast({ creatureType, challengeRating }), rule);
    expect(of('Large dragon', '17')).toBeNull();
    expect(of('Large dragon', '18')).toMatch(/challenge/i);
    expect(of('Medium undead', '1')).toBeTruthy();
    expect(of('Medium Construct', '1')).toBeTruthy();
  });

  it('Animal Shapes: a beast of rating 4 and Large at most whatever the target\'s level, the scores of the mind their own', () => {
    const rule = spellRule(transformSpell(' animal shapes ')!, 1);
    expect(rule).toMatchObject({ rounds: 14400, concentration: true, mind: 'form', ownScores: true, maxCr: 4 });
    const of = (creatureType: string, challengeRating: string) => formRefusal(beast({ creatureType, challengeRating }), rule);
    expect(of('Large beast', '4')).toBeNull();
    expect(of('Large beast', '5')).toBeTruthy();
    expect(of('Huge beast', '4')).toMatch(/Huge|Large/);
    expect(formView({ stats: { intelligence: { score: 15, modifier: 2 } } }, beast(), rule, 3).abilities.int).toMatchObject({ from: 'own' });
  });

  it('knows no other spell', () => { for (const name of ['Fireball', '', null, 'constructor']) expect(transformSpell(name)).toBeNull(); });
});

describe('parity with the frontend copy', () => {
  it('is byte-for-byte identical to frontend/src/utils/rules/transform.ts', () => {
    const backendCopy = readFileSync(path.resolve(__dirname, '../transform.ts'), 'utf8');
    const frontendCopy = readFileSync(path.resolve(__dirname, '../../../../../frontend/src/utils/rules/transform.ts'), 'utf8');
    expect(backendCopy).toBe(frontendCopy);
  });
});
