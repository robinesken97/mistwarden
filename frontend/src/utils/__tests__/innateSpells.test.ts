import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { innateSpells } from '../rules/effects';
import { restInnate, setInnatePick, setInnateUsed, spendInnate } from '../innateSpells';
import { fifthEditionSpellAttackBonus, fifthEditionSpellSaveDC } from '../rules/fifthEdition';
import { withSpellAbility } from '../rules/spellAbility';
import { takeRest } from '../featureUses';
import { castText, sheetAfterSpend } from '../sheetMechanics';

const stats = (cha: number, int = 10) => ({ charisma: { score: cha }, intelligence: { score: int } });
const tiefling = (level: number, over: Record<string, unknown> = {}): FifthEditionCharacterData => ({
  level, race: 'Tiefling', class: 'Fighter', classes: [{ name: 'Fighter', level }], stats: stats(16),
  featuresAndTraits: [{ name: 'Infernal Legacy' }], spellcasting: { ability: 'Intelligence' }, ...over,
} as unknown as FifthEditionCharacterData);
const wizard = (level: number, innate?: unknown[]): FifthEditionCharacterData => ({
  level, class: 'Wizard', classes: [{ name: 'Wizard', level }], stats: stats(8, 18), spellcasting: { ability: 'Intelligence', ...(innate && { innate }) },
} as unknown as FifthEditionCharacterData);

const names = (sheet: FifthEditionCharacterData) => innateSpells(sheet).map((s) => s.spell);

describe('innate spells: Infernal Legacy (Tiefling)', () => {
  it('gives Thaumaturgy at once, Hellish Rebuke from level 3 and Darkness from level 5', () => {
    expect(names(tiefling(1))).toEqual(['Thaumaturgy']);
    expect(names(tiefling(2))).toEqual(['Thaumaturgy']);
    expect(names(tiefling(3))).toEqual(['Thaumaturgy', 'Hellish Rebuke']);
    expect(names(tiefling(5))).toEqual(['Thaumaturgy', 'Hellish Rebuke', 'Darkness']);
  });
  it('reads each spell: its cast level, own uses, ability and concentration', () => {
    const [thaum, rebuke, darkness] = innateSpells(tiefling(5));
    expect(thaum).toMatchObject({ level: 0, ability: 'cha' });
    expect(thaum.uses).toBeUndefined();
    expect(rebuke).toMatchObject({ level: 2, ability: 'cha', uses: { max: 1, used: 0, recharge: 'long' }, concentration: false });
    expect(darkness).toMatchObject({ level: 2, concentration: true, uses: { max: 1, used: 0, recharge: 'long' } });
  });
  it('needs the feature on the sheet', () => {
    expect(names(tiefling(5, { featuresAndTraits: [] }))).toEqual([]);
  });
  it('spends a use on a cast, refuses a second, and leaves Thaumaturgy at will', () => {
    const sheet = tiefling(5);
    const key = innateSpells(sheet)[1].key;
    const spent = spendInnate(sheet, key);
    expect(spent.spellcasting?.innate).toEqual([{ key, used: 1 }]);
    expect(innateSpells(spent)[1].uses?.used).toBe(1);
    expect(() => spendInnate(spent, key)).toThrow(/no use left until a long rest/);
    expect(spendInnate(sheet, innateSpells(sheet)[0].key)).toBe(sheet);
    expect(sheet.spellcasting?.innate).toBeUndefined();
  });
  it('sets the uses by hand within the count, and drops the stored row at none', () => {
    const sheet = tiefling(5);
    const key = innateSpells(sheet)[2].key;
    expect(setInnateUsed(sheet, key, 9).spellcasting?.innate).toEqual([{ key, used: 1 }]);
    expect(setInnateUsed(setInnateUsed(sheet, key, 1), key, 0).spellcasting).toEqual({ ability: 'Intelligence' });
    expect(() => setInnateUsed(sheet, innateSpells(sheet)[0].key, 1)).toThrow(/no uses/);
  });
  it('brings the uses back on a long rest but not on a short one, and says which', () => {
    const sheet = spendInnate(tiefling(5), innateSpells(tiefling(5))[1].key);
    expect(takeRest(sheet, 'short').changes).toEqual([]);
    const rested = takeRest(sheet, 'long');
    expect(rested.changes).toContain('Uses back: Hellish Rebuke (1)');
    expect(innateSpells(rested.sheet)[1].uses?.used).toBe(0);
    expect(rested.sheet.spellcasting?.innate).toBeUndefined();
  });
  it('works the save DC and attack with Charisma, not the sheet ability', () => {
    const sheet = tiefling(5); // Charisma 16 (+3), proficiency +3, the sheet's own ability Intelligence 10 (+0)
    const rebuke = innateSpells(sheet)[1];
    expect(fifthEditionSpellSaveDC(withSpellAbility(sheet, rebuke))).toBe(8 + 3 + 3);
    expect(fifthEditionSpellAttackBonus(withSpellAbility(sheet, rebuke))).toBe(3 + 3);
  });
  it('says the feature in the log', () => {
    expect(castText('Hellish Rebuke', { source: 'Infernal Legacy', level: 2 })).toBe('casts Hellish Rebuke (2nd level, Infernal Legacy)');
    expect(castText('Thaumaturgy', { source: 'Infernal Legacy' })).toBe('casts Thaumaturgy (Infernal Legacy)');
    expect(castText('Fireball', { level: 3 })).toBe('casts Fireball (3rd level)');
  });
});

describe('innate spells: Spell Mastery and Signature Spell (Wizard)', () => {
  it('offer picks at 18th and 20th level, with no spell until the player picks', () => {
    expect(innateSpells(wizard(17))).toEqual([]);
    const mastery = innateSpells(wizard(18));
    expect(mastery.map((s) => [s.level, s.spell, s.pick?.list, !!s.uses])).toEqual([[1, null, 'wizard', false], [2, null, 'wizard', false]]);
    const signature = innateSpells(wizard(20)).filter((s) => s.source === 'Signature Spell');
    expect(signature).toHaveLength(2);
    expect(signature[0]).toMatchObject({ level: 3, ability: 'int', uses: { max: 1, used: 0, recharge: 'short' } });
  });
  it('writes a pick, then casts it at its lowest level, once, back on a short rest', () => {
    const base = wizard(20);
    const [a, b] = innateSpells(base).filter((s) => s.source === 'Signature Spell');
    const picked = setInnatePick(setInnatePick(base, a.key, 'Fireball'), b.key, 'Counterspell');
    expect(names(picked).filter(Boolean)).toEqual(['Fireball', 'Counterspell']);
    const cast = spendInnate(picked, a.key);
    expect(innateSpells(cast).find((s) => s.key === a.key)?.uses?.used).toBe(1);
    expect(innateSpells(cast).find((s) => s.key === b.key)?.uses?.used).toBe(0);
    expect(() => spendInnate(cast, a.key)).toThrow(/no use left until a short rest/);
    expect(restInnate(cast, 'short').restored).toEqual(['Fireball (1)']);
    expect(innateSpells(takeRest(cast, 'short').sheet).find((s) => s.key === a.key)?.uses?.used).toBe(0);
    expect(setInnatePick(picked, a.key, null).spellcasting?.innate?.find((r) => r.key === a.key)).toBeUndefined();
  });
  it('refuses a pick on a spell the feature names', () => {
    const sheet = tiefling(5);
    expect(() => setInnatePick(sheet, innateSpells(sheet)[1].key, 'Fireball')).toThrow(/not one the player picks/);
  });
  it('refuses a key the features no longer give', () => {
    expect(() => spendInnate(tiefling(1), 'infernal legacy|hellish rebuke')).toThrow(/no longer given/);
  });
});

describe('a feature\'s spell and the option that says its ability', () => {
  const effect = (name: string, spell: object) => ({ name, effects: [{ name, source: { kind: 'feature', name }, modifiers: [{ kind: 'spell', spell: 'Misty Step', noSlot: true, level: 2, uses: { max: 1, recharge: 'long' }, slotsToo: true, ...spell }] }] });
  it('is there before the pick, and the option takes its place with the uses already spent', () => {
    const before = wizard(5, [{ key: 'test gift|misty step', used: 1 }]);
    const with_ = (...rows: unknown[]) => innateSpells({ ...before, featuresAndTraits: rows } as unknown as FifthEditionCharacterData);
    expect(with_(effect('Test Gift', {}))).toMatchObject([{ key: 'test gift|misty step', spell: 'Misty Step', uses: { used: 1 }, slotsToo: true }]);
    const picked = with_(effect('Test Gift', {}), effect('Test Gift Charisma', { ability: 'cha', inPlaceOf: 'Test Gift' }));
    expect(picked).toHaveLength(1);
    expect(picked[0]).toMatchObject({ key: 'test gift|misty step', source: 'Test Gift', ability: 'cha', uses: { used: 1 } });
  });
});

describe('a spell from a later level', () => {
  const at = (origin: object | undefined, classes: object[]) => innateSpells({
    classes, level: 3,
    featuresAndTraits: [{ name: 'Test Gift', description: '', ...(origin && { origin }), effects: [{ name: 'Test Gift', source: { kind: 'feature', name: 'Test Gift' }, modifiers: [{ kind: 'spell', spell: 'Darkness', noSlot: true, minLevel: 3 }] }] }],
  }).length;
  const both = [{ name: 'Sorcerer', level: 1, subclass: 'Test Bloodline' }, { name: 'Fighter', level: 2 }];
  it('counts the levels of the class whose feature it is, and the character level for any other', () => {
    expect(at({ kind: 'class', owner: 'Sorcerer' }, both)).toBe(0);
    expect(at({ kind: 'subclass', owner: 'Test Bloodline' }, both)).toBe(0);
    expect(at({ kind: 'subclass', owner: 'Test Bloodline' }, [{ ...both[0], level: 3 }])).toBe(1);
    expect(at({ kind: 'species', owner: 'Tiefling' }, both)).toBe(1);
    expect(at({ kind: 'feat', owner: 'Test Feat' }, both)).toBe(1);
    // Nothing says whose it is.
    expect(at(undefined, both)).toBe(1);
  });
});

describe('a spell a feature gives at a cost', () => {
  const NAME = 'Ember Drill';
  const monk = (modifier: Record<string, unknown>, over: Record<string, unknown> = {}) => ({
    level: 6, class: 'Monk', classes: [{ name: 'Monk', level: 6 }], stats: stats(10), featuresAndTraits: [
      { name: 'Ki', pool: { max: 6, used: 1, recharge: 'short' } },
      { name: NAME, effects: [{ name: NAME, source: { kind: 'feature', name: NAME }, modifiers: [{ kind: 'spell', noSlot: true, ...modifier }] }] },
    ], ...over,
  } as unknown as FifthEditionCharacterData);
  const cast = (sheet: FifthEditionCharacterData, spellLevel = 1) => {
    const spell = innateSpells(sheet).find((s) => s.source === NAME)!;
    return sheetAfterSpend(sheet, { spend: true, innate: { key: spell.key, source: spell.source, level: spell.level }, slotLevel: null, spellLevel });
  };
  const ki = (sheet: FifthEditionCharacterData) => (sheet.featuresAndTraits![0] as unknown as { pool: { used: number } }).pool.used;

  it('counts the casts what is left pays for, and takes them from the other feature', () => {
    const sheet = monk({ spell: 'Burning Hands', cost: { from: 'Ki', amount: 2 } });
    expect(innateSpells(sheet)[0]).toMatchObject({ cost: { names: ['Ki'], amount: 2, left: 5 }, uses: { max: 2, used: 0 } });
    const twice = cast(cast(sheet));
    expect(ki(twice)).toBe(5);
    expect(innateSpells(twice)[0].uses).toMatchObject({ max: 0, used: 0 });
    expect(() => cast(twice)).toThrow(/Ki/);
    expect(twice.spellcasting?.innate).toBeUndefined();
    expect(takeRest(twice, 'short').changes.join()).not.toMatch(/Burning Hands/);
    expect(() => setInnateUsed(sheet, innateSpells(sheet)[0].key, 1)).toThrow(/no uses/);
  });

  it('stays listed with nothing to pay from, and says so', () => {
    const sheet = monk({ spell: 'Burning Hands', cost: { from: 'Focus' } });
    expect(innateSpells(sheet)[0].uses?.max).toBe(0);
    expect(() => cast(sheet)).toThrow(/Focus is not on the sheet/);
  });

  it('takes a pact slot beside its use, and is cast at the slot\'s level', () => {
    const sheet = monk({ spell: 'Slow', pactSlot: true, uses: { max: 1, recharge: 'long' } }, { spellcasting: { pactSlots: { total: 2, expended: 1, level: 4 } } });
    expect(innateSpells(sheet)[0].level).toBe(4);
    const once = cast(sheet, 3);
    expect(once.spellcasting).toMatchObject({ pactSlots: { expended: 2 }, innate: [{ used: 1 }] });
    expect(() => cast({ ...once, spellcasting: { ...once.spellcasting, innate: [] } } as typeof once, 3)).toThrow(/slot/);
    // A sheet from before the pact slots were kept apart.
    const old = monk({ spell: 'Slow', pactSlot: true, uses: { max: 1, recharge: 'long' } }, { spellcasting: { slots: { 3: { total: 2, expended: 0 } } } });
    expect(cast(old, 3).spellcasting).toMatchObject({ slots: { 3: { total: 2, expended: 1 } }, innate: [{ used: 1 }] });
  });
});
