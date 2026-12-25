/**
 * A stat block's Spellcasting and Innate Spellcasting read as data
 * (creatureSpells.ts) and what a token keeps of it (creatureState.ts), on SRD
 * 5.1 creatures word for word (__tests__/helpers/srdCreatures.ts). The expected
 * values are written out by hand from that text. Rests: SRD 5.1, Monsters,
 * Limited Usage ("must finish a long rest to regain expended uses").
 */

import { spellcastingOf, type Spellcasting } from '../creatureSpells';
import { applyCreatureUpdate, creatureView, readCreatureState, restState, startTurnState, storedCreatureState, type CreatureUpdate } from '../creatureState';
import { ACOLYTE, ARCHMAGE, COUATL, DEVA, DROW, LICH, MAGE } from '../../__tests__/helpers/srdCreatures';

/** A trait as one row: its numbers, and each list as "name, name". */
const summary = (t: Spellcasting) => {
  const names = (spells: Spellcasting['atWill']) => spells.map((s) => s.name).join(', ');
  return {
    trait: t.trait,
    numbers: [t.ability, t.saveDc, t.attackBonus, t.casterLevel],
    ...(t.atWill.length && { atWill: names(t.atWill) }),
    ...(t.levels.length && { levels: t.levels.map((l) => `${l.level}/${l.slots ?? '-'}: ${names(l.spells)}`) }),
    ...(t.perDay.length && { perDay: t.perDay.map((d) => `${d.uses}: ${names(d.spells)}`) }),
  };
};

const BOTH = { traits: [...MAGE.traits, ...DROW.traits] };

const MAGE_ROW = {
  trait: 'Spellcasting',
  numbers: ['int', 14, 6, 9],
  levels: [
    '0/-: fire bolt, light, mage hand, prestidigitation',
    '1/4: detect magic, mage armor, magic missile, shield',
    '2/3: misty step, suggestion',
    '3/3: counterspell, fireball, fly',
    '4/3: greater invisibility, ice storm',
    '5/1: cone of cold',
  ],
};
const DROW_ROW = { trait: 'Innate Spellcasting', numbers: ['cha', 11, null, null], atWill: 'dancing lights', perDay: ['1: darkness, faerie fire'] };

const TABLE: Array<[string, unknown, object[]]> = [
  ['acolyte', ACOLYTE, [{
    trait: 'Spellcasting',
    numbers: ['wis', 12, 4, 1],
    levels: ['0/-: light, sacred flame, thaumaturgy', '1/3: bless, cure wounds, sanctuary'],
  }]],
  ['mage', MAGE, [MAGE_ROW]],
  ['archmage', ARCHMAGE, [{
    trait: 'Spellcasting',
    numbers: ['int', 17, 9, 18],
    atWill: 'disguise self, invisibility',
    levels: [
      '0/-: fire bolt, light, mage hand, prestidigitation, shocking grasp',
      '1/4: detect magic, identify, mage armor, magic missile',
      '2/3: detect thoughts, mirror image, misty step',
      '3/3: counterspell, fly, lightning bolt',
      '4/3: banishment, fire shield, stoneskin',
      '5/3: cone of cold, scrying, wall of force',
      '6/1: globe of invulnerability',
      '7/1: teleport',
      '8/1: mind blank',
      '9/1: time stop',
    ],
  }]],
  ['lich', LICH, [{
    trait: 'Spellcasting',
    numbers: ['int', 20, 12, 18],
    levels: [
      '0/-: mage hand, prestidigitation, ray of frost',
      '1/4: detect magic, magic missile, shield, thunderwave',
      '2/3: detect thoughts, invisibility, acid arrow, mirror image',
      '3/3: animate dead, counterspell, dispel magic, fireball',
      '4/3: blight, dimension door',
      '5/3: cloudkill, scrying',
      '6/1: disintegrate, globe of invulnerability',
      '7/1: finger of death, plane shift',
      '8/1: dominate monster, power word stun',
      '9/1: power word kill',
    ],
  }]],
  ['drow', DROW, [DROW_ROW]],
  ['couatl', COUATL, [{
    trait: 'Innate Spellcasting',
    numbers: ['cha', 14, null, null],
    atWill: 'detect evil and good, detect magic, detect thoughts',
    perDay: [
      '3: bless, create food and water, cure wounds, lesser restoration, protection from poison, sanctuary, shield',
      '1: dream, greater restoration, scrying',
    ],
  }]],
  ['deva', DEVA, [{ trait: 'Innate Spellcasting', numbers: ['cha', 17, null, null], atWill: 'detect evil and good', perDay: ['1: commune, raise dead'] }]],
  ['both traits (the mage\'s and the drow\'s)', BOTH, [MAGE_ROW, DROW_ROW]],
];

/** The text without its Markdown marks and bullets, on one line. */
const unmarked = (description: string) => description.replace(/(^|\n)\* /g, '$1').replace(/_/g, '').replace(/\n+/g, ' ');
/** As a Markdown import may keep it: headings bold, lists italic, "-" bullets. */
const marked = (description: string) => description.replace(/(^|\n)\*? ?([^\n]*?\((?:at will|\d slots?)\)|At will|\d\/day(?: each)?): ([^\n]*)/g, '$1- **$2:** _$3_');

describe('spellcastingOf', () => {
  it.each(TABLE)('reads the %s', (_name, creature, expected) => {
    const read = spellcastingOf(creature);
    expect(read.unread).toEqual([]);
    expect(read.casting.map(summary)).toEqual(expected);
  });

  it.each(TABLE)('reads the %s the same without marks and line breaks, and with other marks', (_name, creature, expected) => {
    for (const change of [unmarked, marked]) {
      const traits = (creature as { traits: Array<{ name: string; description: string }> }).traits.map((t) => ({ ...t, description: change(t.description) }));
      const read = spellcastingOf({ traits });
      expect(read.unread).toEqual([]);
      expect(read.casting.map(summary)).toEqual(expected);
    }
  });

  it('keeps the archmage\'s footnote as a mark on its spells, not as a spell', () => {
    const before = spellcastingOf(ARCHMAGE).casting[0].levels.flatMap((l) => l.spells).filter((s) => s.beforeCombat).map((s) => s.name);
    expect(before).toEqual(['mage armor', 'stoneskin', 'mind blank']);
  });

  it('counts a trait whose name gives its uses once, with the other X/Day entries', () => {
    // SRD 5.1, Dust Mephit.
    const mephit = { traits: [{ name: 'Innate Spellcasting (1/Day)', description: 'The mephit can innately cast _sleep_, requiring no material components. Its innate spellcasting ability is Charisma.' }] };
    const [trait] = spellcastingOf(mephit).casting;
    expect(summary(trait)).toEqual({ trait: 'Innate Spellcasting (1/Day)', numbers: ['cha', null, null, null], perDay: ['1: sleep'] });
    expect(trait.dailyKey).toBe('Innate Spellcasting');
    for (const update of [{ spell: { key: 'sleep', step: 1 as const } }, { daily: { key: 'Innate Spellcasting', step: 1 as const } }]) {
      const done = applyCreatureUpdate(mephit, undefined, update);
      expect(done).toEqual({ state: { dailyUsed: { 'Innate Spellcasting': 1 } } });
      const view = creatureView(mephit, (done as { state: unknown }).state);
      expect(view.daily).toMatchObject([{ key: 'Innate Spellcasting', used: 1, left: 0 }]);
      expect(view.spellcasting[0].perDay).toEqual([{ name: 'sleep', max: 1, used: 1, left: 0 }]);
    }
  });

  it('leaves a coven\'s shared slots unread and reads the hag\'s own trait', () => {
    // SRD 5.1, Night Hag; the shared trait cut to its first sentence.
    const hag = { traits: [
      { name: 'Innate Spellcasting', description: "The hag's innate spellcasting ability is Charisma (spell save DC 14, +6 to hit with spell attacks). She can innately cast the following spells, requiring no material components:\n\nAt will: detect magic, magic missile\n2/day each: plane shift (self only), ray of enfeeblement, sleep" },
      { name: 'Shared Spellcasting (Coven Only)', description: "While all three members of a hag coven are within 30 feet of one another, they can each cast the following spells from the wizard's spell list but must share the spell slots among themselves:" },
    ] };
    const read = spellcastingOf(hag);
    expect(read.unread).toEqual(['Shared Spellcasting (Coven Only)']);
    expect(read.casting.map((t) => t.trait)).toEqual(['Innate Spellcasting']);
    expect(read.casting[0].perDay).toEqual([{ uses: 2, spells: [{ name: 'plane shift', note: 'self only' }, { name: 'ray of enfeeblement' }, { name: 'sleep' }] }]);
  });

  it.each([
    ['a sentence before the lists', (d: string) => d.replace('The mage has', 'It casts them slowly. The mage has'), 'Spellcasting: It casts them slowly.'],
    ['a sentence after the lists', (d: string) => `${d}. It casts them slowly.`, 'Spellcasting: 5th level (1 slot): cone of cold. It casts them slowly'],
    ['a list with no count', (d: string) => d.replace('(3 slots): misty', ': misty'), undefined],
  ])('shows nothing of a trait with %s, and says which part', (_case, change, said) => {
    const read = spellcastingOf({ traits: [{ name: 'Spellcasting', description: change(MAGE.traits[0].description) }] });
    expect(read.casting).toEqual([]);
    expect(read.unread).toHaveLength(1);
    if (said) expect(read.unread[0]).toBe(said);
    else expect(read.unread[0]).toContain('2nd level');
  });

  it('reads nothing from a stat block with no such trait, or none at all', () => {
    for (const block of [undefined, null, {}, { traits: [{ name: 'Magic Resistance', description: 'The archmage has advantage on saving throws against spells and other magical effects.' }] }]) {
      expect(spellcastingOf(block)).toEqual({ casting: [], unread: [] });
    }
  });
});

describe('spell slots and uses a day in the creature\'s state', () => {
  const apply = (block: unknown, state: unknown, update: CreatureUpdate) => {
    const done = applyCreatureUpdate(block, state, update);
    if ('error' in done) throw new Error(done.error);
    return done.state;
  };
  const slots = (block: unknown, state: unknown, level: number) => creatureView(block, state).spellcasting.flatMap((t) => t.levels).find((l) => l.level === level)?.slots;
  const uses = (block: unknown, state: unknown, name: string) => creatureView(block, state).spellcasting.flatMap((t) => t.perDay).find((s) => s.name === name);

  it('spends, gives back and sets, never below none or above the maximum', () => {
    let state = apply(MAGE, undefined, { slot: { level: 3, step: 1 } });
    expect(slots(MAGE, state, 3)).toEqual({ max: 3, used: 1, left: 2 });
    state = apply(MAGE, state, { slot: { level: 3, used: 3 } });
    expect(slots(MAGE, apply(MAGE, state, { slot: { level: 3, step: 1 } }), 3)).toEqual({ max: 3, used: 3, left: 0 });
    expect(applyCreatureUpdate(MAGE, state, { slot: { level: 3, used: 4 } })).toEqual({ error: 'It has only 3 spell slots of level 3' });
    state = apply(MAGE, state, { slot: { level: 3, used: 0 } });
    expect(storedCreatureState(apply(MAGE, state, { slot: { level: 3, step: -1 } }))).toBeNull();

    state = apply(COUATL, undefined, { spell: { key: 'Bless', step: 1 } });
    expect(uses(COUATL, state, 'bless')).toEqual({ name: 'bless', max: 3, used: 1, left: 2 });
    expect(uses(COUATL, state, 'shield')).toMatchObject({ used: 0, left: 3 });
    expect(applyCreatureUpdate(COUATL, state, { spell: { key: 'dream', used: 2 } })).toEqual({ error: 'dream is used up (1/Day)' });
    expect(uses(COUATL, apply(COUATL, state, { spell: { key: 'bless', step: -1 } }), 'bless')).toMatchObject({ used: 0 });
    expect(uses(COUATL, apply(COUATL, state, { spell: { key: 'bless', step: -1 } }), 'bless')).toMatchObject({ left: 3 });
  });

  it('refuses a level or a spell the stat block does not count', () => {
    expect(applyCreatureUpdate(MAGE, undefined, { slot: { level: 6, step: 1 } })).toEqual({ error: 'The stat block has no spell slots of level 6' });
    expect(applyCreatureUpdate(DROW, undefined, { slot: { level: 1, step: 1 } })).toEqual({ error: 'The stat block has no spell slots of level 1' });
    expect(applyCreatureUpdate(DROW, undefined, { spell: { key: 'dancing lights', step: 1 } })).toEqual({ error: 'The stat block has no spell "dancing lights" with uses a day' });
  });

  it('gives all back on a long rest, and nothing on a short one or at the start of a turn', () => {
    const state = { slotsUsed: { 1: 2, 5: 1 }, spellsUsed: { darkness: 1 } };
    expect(restState(BOTH, state, 'short')).toEqual({ state, restored: [] });
    expect(startTurnState(state, [])).toEqual(state);
    expect(restState(BOTH, state, 'long')).toEqual({ state: {}, restored: ['Spell slots', 'darkness'] });
  });

  it('loads a state stored before spells were counted, and keeps its counts beside the new ones', () => {
    const old = { legendaryUsed: 2, resistanceUsed: 1 };
    expect(readCreatureState(old)).toEqual(old);
    expect(apply(LICH, old, { slot: { level: 9, step: 1 } })).toEqual({ ...old, slotsUsed: { 9: 1 } });
    expect(creatureView(LICH, old).spellcasting[0].levels.map((l) => l.slots?.used ?? null)).toEqual([null, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  });

  it('keeps the spent counts of a level that is still there when the stat block is edited', () => {
    const state = { slotsUsed: { 1: 3, 5: 1 } };
    expect(slots(MAGE, state, 1)).toEqual({ max: 4, used: 3, left: 1 });
    // The acolyte's three levels-1 slots: the count stays, the level that is gone is not shown.
    expect(slots(ACOLYTE, state, 1)).toEqual({ max: 3, used: 3, left: 0 });
    expect(slots(ACOLYTE, state, 5)).toBeUndefined();
    expect(apply(ACOLYTE, state, { slot: { level: 1, step: -1 } })).toEqual({ slotsUsed: { 1: 2, 5: 1 } });
  });

  it('shows the parts not read', () => {
    expect(creatureView({ traits: [{ name: 'Shared Spellcasting (Coven Only)', description: '' }] }, undefined)).toMatchObject({ spellcasting: [], spellsUnread: ['Shared Spellcasting (Coven Only)'] });
  });
});
