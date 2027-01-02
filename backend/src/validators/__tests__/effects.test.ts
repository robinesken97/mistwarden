// Added for Mistwarden on 2026-12-12.
/** The effect schemas: every SRD mapping passes them as it is, and what they refuse. */
import { effectSchema, formulaSchema, modifierSchema } from '../effects';
import { fifthEditionFeatureEntrySchema } from '../game-systems/featureEntry.schema';
import { fifthEditionCharacterDataSchema } from '../game-systems/fifthEdition.schema';
import { SRD_FEATURES } from '../../utils/rules/effects/srdFeatures';
import { readFileSync } from 'fs';
import path from 'path';

/** The blank sheet the frontend's stored-sheet tests use. */
const blank = JSON.parse(readFileSync(path.resolve(__dirname, '../../../../frontend/src/components/character-sheets/__tests__/storedSheets/minimal/5e.json'), 'utf8'));

describe('effect schemas', () => {
  it.each(Object.entries(SRD_FEATURES).filter(([, m]) => m.effects))('%s: its effects round-trip unchanged', (_key, mapping) => {
    for (const effect of mapping.effects!) expect(effectSchema.parse(effect)).toEqual(effect);
  });

  it.each(Object.entries(SRD_FEATURES).filter(([, m]) => m.uses))('%s: its uses maximum is a formula', (_key, mapping) => {
    expect(formulaSchema.parse(mapping.uses!.max)).toEqual(mapping.uses!.max);
  });

  it.each([
    ['a number', 3],
    ['an ability with a floor', { ability: 'cha', min: 1 }],
    ['the highest of two abilities', { best: ['str', 'dex'] }],
    ['the proficiency bonus twice', { proficiency: true, times: 2 }],
    ['half the total level', { totalLevel: true, divideUp: 2 }],
    ['a class formula', { class: 'monk', steps: [{ level: 2, value: 10 }] }],
    ['a sum', { sum: [10, { ability: 'con' }] }],
    ['sums nested four deep', { sum: [1, { sum: [1, { sum: [1, { sum: [1, 1] }] }] }] }],
  ])('takes a formula: %s', (_name, formula) => {
    expect(formulaSchema.parse(formula)).toEqual(formula);
  });

  it.each([
    ['a fraction', 1.5],
    ['nothing', null],
    ['an unknown ability', { ability: 'luck' }],
    ['an ability mixed with a class', { ability: 'con', class: 'monk' }],
    ['a sum of one', { sum: [1] }],
    ['a sum of five', { sum: [1, 1, 1, 1, 1] }],
    ['sums nested five deep', { sum: [1, { sum: [1, { sum: [1, { sum: [1, { sum: [1, 1] }] }] }] }] }],
    ['steps out of order', { class: 'monk', steps: [{ level: 5, value: 1 }, { level: 2, value: 2 }] }],
  ])('refuses a formula: %s', (_name, formula) => {
    expect(formulaSchema.safeParse(formula).success).toBe(false);
  });

  it('takes an attack with properties, monk weapons and a condition', () => {
    const attack = { kind: 'attack', attack: { name: 'Bite', abilities: ['str', 'dex'], die: { count: 1, sides: 6 }, damageType: 'piercing', range: 10, properties: ['reach'], monkWeapons: true, when: ['noBodyArmor', 'noShield'] } };
    expect(modifierSchema.parse(attack)).toEqual(attack);
  });

  it.each([
    ['a save on the damage taken', { kind: 'zeroHpSave', ability: 'cha', dc: 5, dcDamage: true, notFrom: ['radiant'], notCritical: true, spends: true, outright: true }],
    ['a use of its own', { kind: 'zeroHpStay', when: ['state:vigil'] }],
    ['a cost', { kind: 'zeroHpStay', cost: { from: 'Ki', amount: 1 }, outright: true }],
  ])('takes what keeps a creature at 1 hit point: %s', (_name, modifier) => {
    expect(modifierSchema.parse(modifier)).toEqual(modifier);
  });

  it.each([
    ['of a number', { kind: 'reflect', on: 'hit', melee: true, feet: 5, able: true, amount: 3, type: 'piercing', when: ['state:rage'] }],
    ['of an ability modifier', { kind: 'reflect', on: 'hit', amount: { ability: 'cha' }, min: 1, type: 'psychic' }],
    ['of what was taken', { kind: 'reflect', on: 'damage', types: ['psychic'], amount: 'same', type: 'psychic' }],
  ])('takes damage back %s', (_name, modifier) => {
    expect(modifierSchema.parse(modifier)).toEqual(modifier);
  });

  it.each([
    ['damage back without a type', { kind: 'reflect', on: 'hit', amount: 3 }],
    ['damage back of a share it does not know', { kind: 'reflect', on: 'hit', amount: 'double', type: 'fire' }],
    ['a cost of nothing', { kind: 'zeroHpStay', cost: {} }],
    ['a save not from no type', { kind: 'zeroHpSave', ability: 'cha', dc: 5, notFrom: [] }],
    ['a stat no effect can change', { kind: 'bonus', target: 'luck', amount: 1 }],
    ['a bonus of nothing', { kind: 'bonus', target: 'ac' }],
    ['an unknown condition tag', { kind: 'set', target: 'ac', value: 13, when: ['indoors'] }],
    ['an unknown kind', { kind: 'teleport' }],
    ['a rider without dice or bonus', { kind: 'rider', rider: {} }],
    ['an unknown damage type', { kind: 'resist', damage: ['sonic'], level: 'resistance' }],
    ['an attack without a die', { kind: 'attack', attack: { name: 'Bite', abilities: ['str'], damageType: 'piercing' } }],
    ['temporary hit points of nothing', { kind: 'tempHp' }],
    ['temporary hit points of a trigger that outlast an effect', { kind: 'tempHp', amount: 3, on: 'reckless', stays: true }],
    ['temporary hit points with a fraction', { kind: 'tempHp', amount: 2.5 }],
    ['an absorb that names something', { kind: 'absorb', damage: ['fire'] }],
    ['a floor with both a die value and a score', { kind: 'minRoll', on: { kind: 'check' }, value: 10, ofScore: 'str' }],
    ['a floor with neither', { kind: 'minRoll', on: { kind: 'check' } }],
    ['a level of proficiency that is not one', { kind: 'proficiency', what: 'skill', key: '*', level: 'third' }],
    ['a roll mode that is not one', { kind: 'roll', on: { kind: 'save' }, mode: 'always' }],
    ['an attack with an unknown condition', { kind: 'attack', attack: { name: 'Bite', abilities: ['str'], die: { count: 1, sides: 6 }, damageType: 'piercing', when: ['indoors'] } }],
    ['an attack gated on a roll context a stat never knows', { kind: 'attack', attack: { name: 'Bite', abilities: ['str'], die: { count: 1, sides: 6 }, damageType: 'piercing', when: ['vsMagic'] } }],
    ['an attack with no ability', { kind: 'attack', attack: { name: 'Bite', abilities: [], die: { count: 1, sides: 6 }, damageType: 'piercing' } }],
    ['a rest hook of an unknown kind', { kind: 'rest', hook: { do: 'sing' } }],
    ['slots back without a maximum level', { kind: 'rest', hook: { do: 'slots', budget: 3 } }],
    ['a Hit Die minimum of zero', { kind: 'rest', hook: { do: 'hitDie', minCon: 0 } }],
    ['a rest hook with a stray field', { kind: 'rest', hook: { do: 'regain', pool: 'Ki', amount: 2, extra: true } }],
  ])('refuses a modifier: %s', (_name, modifier) => {
    expect(modifierSchema.safeParse(modifier).success).toBe(false);
  });

  it.each([
    ['advantage that waits for a context', { kind: 'roll', on: { kind: 'save', ability: 'wis' }, mode: 'adv', when: ['vsFrightened'] }],
    ['no advantage on attacks against', { kind: 'roll', on: { kind: 'attackAgainst' }, mode: 'noAdv' }],
    ['a d20 floor for a proficient check', { kind: 'minRoll', on: { kind: 'check' }, value: 10, when: ['withProficiency'] }],
    ['a total floor of an ability score', { kind: 'minRoll', on: { kind: 'check', ability: 'str' }, ofScore: 'str' }],
    ['half proficiency rounded up', { kind: 'proficiency', what: 'skill', key: 'str', level: 'halfUp' }],
    ['a bonus per level taken', { kind: 'bonus', target: 'hpMaxPerLevel', amount: 1 }],
  ])('takes a modifier: %s', (_name, modifier) => {
    expect(modifierSchema.parse(modifier)).toEqual(modifier);
  });

  it.each([
    ['extra healing', { do: 'heal', die: { count: 1, sides: { class: 'bard', steps: [{ level: 2, value: 6 }] } } }],
    ['points back', { do: 'regain', pool: 'Font of Magic', amount: 4 }],
    ['slots back by a budget', { do: 'slots', budget: { class: 'wizard', divideUp: 2 }, maxLevel: 5 }],
    ['every pact slot back', { do: 'slots', budget: 'all', maxLevel: 9, only: 'pact' }],
    ['a Hit Die minimum', { do: 'hitDie', minCon: 2 }],
  ])('takes a rest hook: %s', (_name, hook) => {
    expect(modifierSchema.parse({ kind: 'rest', hook })).toEqual({ kind: 'rest', hook });
  });

  it.each([
    ['a huge number', 1e9],
    ['a string', '1+1'],
    ['code in a string', 'process.exit(1)'],
    ['an unknown identifier', { luck: 3 }],
    ['an empty object', {}],
    ['a class factor past its limit', { class: 'monk', times: 1e9 }],
  ])('refuses a hostile formula: %s', (_name, formula) => {
    expect(formulaSchema.safeParse(formula).success).toBe(false);
  });

  it.each([
    ['temporary hit points that outlast their effect', { kind: 'tempHp', amount: 5, stays: true }],
    ['temporary hit points on a Reckless Attack', { kind: 'tempHp', amount: { ability: 'con', min: 1 }, on: 'reckless', when: ['state:rage'] }],
    ['temporary hit points as dice and an amount', { kind: 'tempHp', amount: 4, dice: { count: 1, sides: 4 } }],
    ['temporary hit points from a formula', { kind: 'tempHp', amount: { sum: [{ totalLevel: true }, { ability: 'cha' }] } }],
    ['a buffer pool marker', { kind: 'absorb' }],
  ])('takes a modifier: %s', (_name, modifier) => {
    expect(modifierSchema.parse(modifier)).toEqual(modifier);
  });

  it('takes an innate spell that is named or picked, and refuses one that is both or neither', () => {
    const named = { kind: 'spell', spell: 'Darkness', noSlot: true, level: 2, minLevel: 5, concentration: true, uses: { max: 1, recharge: 'long' }, ability: 'cha' };
    const picked = { kind: 'spell', pick: { id: 'a', level: 3, list: 'wizard' }, noSlot: true, uses: { max: 1, recharge: 'short' }, ability: 'int' };
    expect(modifierSchema.parse(named)).toEqual(named);
    expect(modifierSchema.parse(picked)).toEqual(picked);
    expect(modifierSchema.safeParse({ ...named, pick: picked.pick }).success).toBe(false);
    expect(modifierSchema.safeParse({ kind: 'spell', noSlot: true }).success).toBe(false);
    expect(modifierSchema.safeParse({ ...named, minLevel: 21 }).success).toBe(false);
    const costly = { kind: 'spell', spell: 'Burning Hands', noSlot: true, level: 1, cost: { from: 'Ki', amount: 2 } };
    expect(modifierSchema.parse(costly)).toEqual(costly);
    expect(modifierSchema.parse({ ...named, pactSlot: true })).toEqual({ ...named, pactSlot: true });
    expect(modifierSchema.safeParse({ ...costly, uses: { max: 1, recharge: 'long' } }).success).toBe(false);
  });

  it('keeps the uses and picks of innate spells on a sheet, and refuses a bad count', () => {
    const sheet = (innate: unknown) => ({ ...blank, spellcasting: { ...blank.spellcasting, innate } });
    const good = [{ key: 'infernal legacy|hellish rebuke', used: 1 }, { key: 'signature spell|a', used: 0, spell: 'Fireball' }];
    expect(fifthEditionCharacterDataSchema.parse(sheet(good)).spellcasting?.innate).toEqual(good);
    expect(fifthEditionCharacterDataSchema.safeParse(sheet([{ key: 'x', used: -1 }])).success).toBe(false);
  });

  it('takes a turn hook that gives temporary hit points, and refuses one that gives none', () => {
    const effect = (hooks: unknown) => ({ name: 'Heroism', source: { kind: 'spell', name: 'Heroism' }, modifiers: [], hooks });
    expect(effectSchema.safeParse(effect([{ at: 'turnStart', of: 'target', action: { tempHp: { ability: 'cha' } } }])).success).toBe(true);
    expect(effectSchema.safeParse(effect([{ at: 'turnStart', of: 'target', action: { tempHp: { count: 1, sides: 4 } } }])).success).toBe(true);
    expect(effectSchema.safeParse(effect([{ at: 'turnStart', of: 'target', action: { tempHp: 'lots' } }])).success).toBe(false);
  });

  it('keeps a buffer pool feature on a sheet: the pool and its absorb marker', () => {
    const entry = {
      name: 'Arcane Ward', description: '', pool: { max: { class: 'wizard', times: 2 }, used: 0, recharge: 'long' },
      effects: [{ name: 'Arcane Ward', source: { kind: 'feature', name: 'Arcane Ward' }, modifiers: [{ kind: 'absorb' }] }],
    };
    expect(fifthEditionFeatureEntrySchema.parse(entry)).toEqual(entry);
  });

  it('caps effects per feature, modifiers per effect and per active effect', () => {
    const mod = { kind: 'bonus', target: 'ac', amount: 1 };
    const effect = (n: number) => ({ name: 'E', source: { kind: 'manual', name: 'E' }, modifiers: Array.from({ length: n }, () => mod) });
    expect(effectSchema.safeParse(effect(20)).success).toBe(true);
    expect(effectSchema.safeParse(effect(21)).success).toBe(false);
    const entry = (n: number) => ({ name: 'F', effects: Array.from({ length: n }, () => effect(1)) });
    expect(fifthEditionFeatureEntrySchema.safeParse(entry(10)).success).toBe(true);
    expect(fifthEditionFeatureEntrySchema.safeParse(entry(11)).success).toBe(false);
    const active = (n: number) => ({ ...blank, activeEffects: [{ id: 'a', name: 'A', modifiers: Array.from({ length: n }, () => mod) }] });
    expect(fifthEditionCharacterDataSchema.safeParse(active(20)).success).toBe(true);
    expect(fifthEditionCharacterDataSchema.safeParse(active(21)).success).toBe(false);
  });

  it('keeps what a mark does to others, and refuses what it does not read', () => {
    const next = { kind: 'nextHitTaken', damage: { count: 2, sides: 8 }, type: 'psychic' };
    expect(modifierSchema.parse(next)).toEqual(next);
    for (const mark of [{ kind: 'halfToOthers' }, { kind: 'nextHitDoubled' }]) expect(modifierSchema.parse(mark)).toEqual(mark);
    for (const bad of [{ kind: 'nextHitTaken' }, { ...next, when: ['state:rage'] }, { ...next, damage: { count: 2, sides: 7 } }, { kind: 'halfToOthers', when: ['state:rage'] }]) expect(modifierSchema.safeParse(bad).success).toBe(false);
  });

  it('keeps a trigger of the own turn or the first round, but not for damage of the attack itself', () => {
    const on = (trigger: object) => effectSchema.safeParse({ name: 'Test', source: { kind: 'feature', name: 'Test' }, modifiers: [], trigger: { on: 'hit', ownTurn: true, firstRound: true, ...trigger } });
    expect(on({ action: { push: 5 } }).data?.trigger).toMatchObject({ ownTurn: true, firstRound: true });
    expect(on({ action: { damage: { count: 1, sides: 6 }, type: 'fire' } }).success).toBe(false);
  });

  describe('a bonus action attack, shove or grapple as data', () => {
    const ok = (modifier: unknown) => modifierSchema.safeParse(modifier).success;
    const hook = (value: unknown) => ok({ kind: 'bonusAttack', hook: value });
    it('takes each event with what it opens, and keeps it as it is', () => {
      const whole = { kind: 'bonusAttack', hook: { on: 'attackAction', with: [{ names: ['glaive', 'halberd'], properties: ['heavy'] }, { kind: 'unarmed' }], unlock: { do: 'attack', with: [{ hands: 1, melee: true }], dice: { count: 1, sides: 4 } } } };
      expect(modifierSchema.parse(whole)).toEqual(whole);
      expect(hook({ on: 'meleeCritOrZero', unlock: { do: 'attack' } })).toBe(true);
      expect(hook({ on: 'hit', with: [{ kind: 'improvised' }], unlock: { do: 'grapple' } })).toBe(true);
      expect(hook({ on: 'dash', unlock: { do: 'attack', straight: { damage: 5 } } })).toBe(true);
      expect(hook({ on: 'dash', unlock: { do: 'shove', straight: { push: 10 } } })).toBe(true);
      expect(hook({ on: 'cantrip', unlock: { do: 'attack' } })).toBe(true);
      expect(hook({ on: 'cast', list: 'Bard', unlock: { do: 'attack' } })).toBe(true);
      expect(hook({ on: 'spend', from: 'Ki', unlock: { do: 'attack', with: [{ kind: 'unarmed' }] } })).toBe(true);
      expect(ok({ kind: 'bonusAction', does: ['dash', 'disengage', 'hide'] })).toBe(true);
    });
    it.each<[string, unknown]>([
      ['an unknown event', { on: 'jump', unlock: { do: 'attack' } }],
      ['a weapon named by nothing', { on: 'hit', with: [{}], unlock: { do: 'attack' } }],
      ['no weapon in the list', { on: 'hit', with: [], unlock: { do: 'attack' } }],
      ['five weapons', { on: 'hit', with: Array(5).fill({ melee: true }), unlock: { do: 'attack' } }],
      ['a property that is none', { on: 'hit', with: [{ properties: ['shiny'] }], unlock: { do: 'attack' } }],
      ['dice past the limit', { on: 'hit', unlock: { do: 'attack', dice: { count: 5, sides: 4 } } }],
      ['dice for the straight walk', { on: 'dash', unlock: { do: 'attack', straight: { damage: '1d6' } } }],
      ['21 damage for the straight walk', { on: 'dash', unlock: { do: 'attack', straight: { damage: 21 } } }],
      ['another push', { on: 'dash', unlock: { do: 'shove', straight: { push: 30 } } }],
      ['a straight walk without Dash', { on: 'hit', unlock: { do: 'attack', straight: { damage: 5 } } }],
      ['a weapon for a cast', { on: 'cast', with: [{ melee: true }], unlock: { do: 'attack' } }],
      ['a list for an attack', { on: 'hit', list: 'Bard', unlock: { do: 'attack' } }],
      ['points of nothing', { on: 'spend', unlock: { do: 'attack' } }],
      ['points for a cast', { on: 'cast', from: 'Ki', unlock: { do: 'attack' } }],
      ['a weapon for Dash', { on: 'dash', with: [{ melee: true }], unlock: { do: 'attack' } }],
      ['a field it does not know', { on: 'hit', unlock: { do: 'attack' }, twice: true }],
    ])('refuses %s', (_name, value) => { expect(hook(value)).toBe(false); });
    it('refuses another action as a bonus action', () => {
      expect(ok({ kind: 'bonusAction', does: ['dodge'] })).toBe(false);
      expect(ok({ kind: 'bonusAction', does: [] })).toBe(false);
    });
  });

  it('refuses an effect past its size', () => {
    const modifiers = Array.from({ length: 20 }, () => ({ kind: 'conditionImmunity', conditions: Array.from({ length: 15 }, () => 'x'.repeat(30)) }));
    expect(effectSchema.safeParse({ name: 'Big', source: { kind: 'manual', name: 'Big' }, modifiers }).success).toBe(false);
  });

  it('keeps a feature entry\'s effects, origin and block modes', () => {
    const entry = {
      name: 'Unarmored Defense', description: '',
      effects: SRD_FEATURES['class:monk:unarmored defense'].effects,
      origin: { kind: 'class', owner: 'Monk', level: 1 },
      blocksMode: { effects: 'manual' },
    };
    expect(fifthEditionFeatureEntrySchema.parse(entry)).toEqual(entry);
    expect(fifthEditionFeatureEntrySchema.safeParse({ ...entry, blocksMode: { effects: 'typed' } }).success).toBe(false);
    expect(fifthEditionFeatureEntrySchema.safeParse({ ...entry, origin: { kind: 'deity', owner: 'X' } }).success).toBe(false);
  });

  it("keeps an active effect's modifiers and an item's effectsOff", () => {
    const sheet = {
      ...blank,
      activeEffects: [{ id: 'a', name: 'Bless', modifiers: [{ kind: 'bonus', target: 'save.all', dice: { count: 1, sides: 4 } }] }],
      inventory: [{ name: 'Ring of Protection', effectsOff: true }],
    };
    const parsed = fifthEditionCharacterDataSchema.parse(sheet) as typeof sheet;
    expect(parsed.activeEffects).toEqual(sheet.activeEffects);
    expect(parsed.inventory[0]).toMatchObject({ effectsOff: true });
    expect(fifthEditionCharacterDataSchema.safeParse({ ...blank, activeEffects: [{ id: 'a', name: 'X', modifiers: [{ kind: 'bonus', target: 'nope', amount: 1 }] }] }).success).toBe(false);
  });

  it('damage of the hit\'s own type follows a hit alone, behind a save or a cost', () => {
    const fits = (more: object) => effectSchema.safeParse({ name: 'X', source: { kind: 'feature', name: 'X' }, modifiers: [], trigger: { on: 'hit', action: { damage: { count: 1, sides: 6 } }, ...more } }).success;
    expect([fits({ cost: { from: 'Test Dice', amount: 1 } }), fits({ save: { ability: 'str', dc: 12 } }), fits({}), fits({ on: 'natural1', cost: { from: 'Test Dice', amount: 1 } })]).toEqual([true, true, false, false]);
  });
});

describe('the last blocks for class and subclass features', () => {
  const effect = (more: object) => ({ name: 'Test', source: { kind: 'feature', name: 'Test' }, modifiers: [], ...more });
  const state = (more: object) => effect({ state: { key: 'bow', duration: { rounds: 100 }, ...more } });
  const table = (rows: object[], more: object = {}) => effect({ trigger: { on: 'used', used: 'Rage', action: { table: { sides: 4, rows } }, ...more } });
  const slot = { kind: 'chosenCost', slot: true, inForm: true, most: 9, does: { heal: { count: 1, sides: 8 } }, each: { dice: 1 }, action: 'bonus' };
  const aura = { kind: 'placesArea', feet: 30, range: 60, lasts: { rounds: 10 }, grants: { saveAdvantage: 'all' }, tempHp: { sum: [5, { class: 'druid' }] } };

  it.each([
    ['a form of a group, changed for another, with a light', state({ group: 'form', change: { action: 'bonus', level: 10, class: 'druid' }, light: 10 })],
    ['a state that goes with another', state({ group: 'maw', with: 'rage' })],
    ['a table', table([{ upTo: 2, text: 'Mist', does: { modifiers: [{ kind: 'bonus', target: 'ac', amount: 1 }] } }, { upTo: 3, text: 'Nothing' }, { upTo: 4, text: 'Fire', foesWithin: 10, save: { ability: 'dex', dc: 13, half: true }, does: { damage: { count: 1, sides: 6 }, type: 'fire' } }])],
  ])('takes %s as written', (_name, written) => { expect(effectSchema.parse(written)).toEqual(written); });

  it.each([[slot], [aura], [{ kind: 'grantMore', of: 'Test Verse', ac: true }]])('takes %j', (written) => { expect(modifierSchema.parse(written)).toEqual(written); });

  it.each([
    ['a change without a group', state({ change: {} })],
    ['a state that goes with itself', state({ with: 'bow' })],
    ['a class without a level', state({ group: 'form', change: { class: 'druid' } })],
    ['rows that do not go up', table([{ upTo: 3, text: 'A' }, { upTo: 2, text: 'B' }, { upTo: 4, text: 'C' }])],
    ['a die that can show more than the last row', table([{ upTo: 1, text: 'A' }, { upTo: 3, text: 'B' }])],
    ['a table after a hit', effect({ trigger: { on: 'hit', action: { table: { sides: 4, rows: [{ upTo: 2, text: 'A' }, { upTo: 4, text: 'B' }] } } } })],
    ['an effect on foes without a time', table([{ upTo: 2, text: 'A', foesWithin: 10, does: { modifiers: [{ kind: 'condition', condition: 'prone' }] } }, { upTo: 4, text: 'B' }])],
    ['a save of nobody', table([{ upTo: 2, text: 'A', save: { ability: 'dex', dc: 12 }, does: { damage: 2, type: 'fire' } }, { upTo: 4, text: 'B' }])],
  ])('refuses %s', (_name, written) => { expect(effectSchema.safeParse(written).success).toBe(false); });

  it.each([[{ ...slot, from: 'Ki' }], [{ ...aura, grants: undefined, zone: { effect: 'difficult' } }], [{ kind: 'nextHitDoubled', when: ['state:rage'] }]])('refuses %j', (written) => { expect(modifierSchema.safeParse(written).success).toBe(false); });
});
