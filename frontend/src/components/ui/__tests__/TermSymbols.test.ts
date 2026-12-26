// What the owner asked for three times (20.12.): every game element in a calculation stands with its symbol. Every term the app builds
// resolves to one, or is on NO_SYMBOL, the one list of words that have none. And the fixed parts shown add up to the number on the row.
import { describe, expect, it } from 'vitest';
import type { ItemSummary } from '@/types/items';
import { NO_SYMBOL, symbolSpec } from '@/components/ui/TermParts';
import { termsText } from '@/utils/breakdownText';
import { rollNoteParts, sheetModifiers } from '@/utils/rules/effects';
import {
  fifthEditionArmorClassBreakdown, fifthEditionSaveBreakdown, fifthEditionSkillBreakdown, fifthEditionSpeedBreakdown,
  fifthEditionSpellAttackBreakdown, fifthEditionSpellSaveDCBreakdown, type BreakdownTerm,
} from '@/utils/rules/fifthEdition';
import { fifthEditionInitiativeBreakdown } from '@/utils/rules/initiative';
import { featureSourceOf, itemKindOf } from '@/utils/termElement';
import { sheetDerivedAttacks } from '@/utils/sheetAttacks';
import { SRD_FEATURES, mappingKeyParts } from '@/utils/rules/effects/srdFeatures';

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const SHEET = {
  level: 11, proficiencyBonus: 4, baseSpeed: 30, class: 'Rogue', classes: [{ name: 'Rogue', level: 11 }], characterName: 'Ilse',
  stats: { strength: stat(16), dexterity: stat(16), constitution: stat(12), intelligence: stat(10), wisdom: stat(12), charisma: stat(8) },
  proficiencies: { armor: 'Light armor, medium armor, shields', weapons: 'Simple weapons, hand crossbows, rapiers, shortswords', tools: '', languages: '' },
  inventory: [
    { name: 'Quarterstaff', quantity: 1, equipped: true },
    { name: 'Longsword +1', quantity: 1, equipped: true },
    { name: 'Scale mail', quantity: 1, equipped: true, armor: { kind: 'medium', base: 14 } },
    { name: 'Shield', quantity: 1, equipped: true, armor: { kind: 'shield', base: 2 } },
    { name: 'Ring of Protection', quantity: 1, equipped: true },
    { name: 'Stone of Good Luck', quantity: 1, equipped: true },
  ],
  featuresAndTraits: [{ name: 'Reliable Talent' }, { name: 'Expertise' }],
  skills: { stealth: { proficient: true, expertise: true } },
  spellcasting: { ability: 'Intelligence', slots: { 1: { total: 4, expended: 0 } }, spells: [], spellSaveDCOtherBonus: 1 },
  attacks: [],
};
// The library's own entry for the +1 sword: martial, so the rogue's list leaves it out (the proficiency check reads the item's subtype).
const SWORD = { kind: 'weapon', subtype: 'Martial weapon', damage: '1d8 slashing', properties: ['Versatile (1d10)'], bonus: 1, name: 'Longsword +1' } as unknown as ItemSummary;
const attacks = () => sheetDerivedAttacks(SHEET as never, [null, SWORD, null, null, null, null]);

const total = (terms: readonly BreakdownTerm[]) => terms.reduce((sum, term) => sum + term.amount, 0);
/** The terms every calculation the pictures and the sheet show is made of. */
function everyTerm(): Array<[string, BreakdownTerm[]]> {
  const sword = attacks().find((a) => a.name.startsWith('Longsword'))!;
  const staff = attacks().find((a) => a.name === 'Quarterstaff')!;
  const mods = sheetModifiers(SHEET);
  return [
    ['armor class', fifthEditionArmorClassBreakdown(SHEET).terms],
    ['speed', fifthEditionSpeedBreakdown(SHEET)!.terms],
    ['stealth', fifthEditionSkillBreakdown(SHEET, 'stealth').terms],
    ['dex save', fifthEditionSaveBreakdown(SHEET, 'dexterity').terms],
    ['initiative', fifthEditionInitiativeBreakdown(SHEET).terms],
    ['spell save dc', fifthEditionSpellSaveDCBreakdown(SHEET).terms],
    ['spell attack', fifthEditionSpellAttackBreakdown(SHEET).terms],
    ['sword to hit', sword.toHit.terms], ['sword damage', sword.damage.terms], ['staff to hit', staff.toHit.terms], ['staff damage', staff.damage.terms],
    // The names a roll's notes and the rolled extras go by.
    ['notes', rollNoteParts(SHEET, { kind: 'check', ability: 'dex', skill: 'stealth' }, mods).map((n) => n.term)],
    ['extras', ['Sneak Attack', 'Reliable Talent'].map((label): BreakdownTerm => ({ label, amount: 0, kind: 'feature', key: featureSourceOf(label) })).concat({ label: "Hunter's Mark", amount: 0, kind: 'spell' }, { label: 'Bless', amount: 0, kind: 'effect' })],
    // A creature's own number, and an effect of the table's own the state list has no pictogram for.
    ['stat block', [{ label: 'Stat block', amount: 5 }, { label: 'Lucky Coin', amount: 1, kind: 'effect' }]],
    ['flat weapon damage', sheetDerivedAttacks({ ...SHEET, inventory: [{ name: 'Blowgun', quantity: 1, equipped: true }] } as never, [null]).flatMap((a) => a.damage.terms)],
  ];
}

describe('every term of a calculation has a symbol', () => {
  it.each(everyTerm())('%s', (_name, terms) => {
    expect(terms.length).toBeGreaterThan(0);
    for (const term of terms) {
      const word = term.label;
      expect(symbolSpec(term) !== null || NO_SYMBOL.includes(word), `"${word}" (${term.kind ?? 'no kind'}) has neither a symbol nor a place on the list`).toBe(true);
    }
  });

  it('gives an item its library kind, a feature its class', () => {
    expect(itemKindOf('Scale mail')).toBe('armor');
    expect(itemKindOf('Shield')).toBe('shield');
    expect(itemKindOf('Longsword +1')).toBe('weapon');
    expect(itemKindOf('Ring of Protection')).toBe('ring');
    expect(itemKindOf('Stone of Good Luck')).toBe('wondrous');
    expect(featureSourceOf('Sneak Attack')).toBe('class:rogue');
    expect(featureSourceOf('Reliable Talent')).toBe('class:rogue');
    expect(featureSourceOf('Disciple of Life')).toBe('class:cleric');
    expect(featureSourceOf('Nothing Of The Kind')).toBeUndefined();
  });

  it('knows the class of every subclass in the SRD tables', () => {
    const owners = new Set(Object.keys(SRD_FEATURES).map((key) => mappingKeyParts(key)).filter((k) => k.kind === 'subclass').map((k) => k.owner));
    const names = Object.keys(SRD_FEATURES).filter((key) => key.startsWith('subclass:')).map((key) => mappingKeyParts(key).name);
    expect(owners.size).toBeGreaterThan(11);
    for (const name of names) expect([name, featureSourceOf(name)]).not.toEqual([name, 'subclass']);
  });

  it('gives a smite its winged sword, not its class picture', () => {
    for (const label of ['Divine Smite', 'Improved Divine Smite']) {
      expect(symbolSpec({ label, amount: 0, kind: 'feature', key: 'class:paladin' })).toHaveProperty('line');
    }
    expect(symbolSpec({ label: 'Exhaustion 2', amount: -2, kind: 'condition' })).toEqual(symbolSpec({ label: 'Exhaustion', amount: 0, kind: 'condition' }));
    expect(symbolSpec({ label: 'Exhaustion 2', amount: -2, kind: 'condition' })).toHaveProperty('state');
    expect(symbolSpec({ label: 'Sneak Attack', amount: 0, kind: 'feature', key: 'class:rogue' })).toHaveProperty('picture');
  });

  it('keeps the words of the list free of any element that has a symbol', () => {
    expect(NO_SYMBOL).toEqual(['Base', 'Other', 'Spellcasting ability', 'Set by hand']);
  });

  it('names the feature behind a roll note, with its die', () => {
    const notes = rollNoteParts(SHEET, { kind: 'check', ability: 'dex', skill: 'stealth' }, sheetModifiers(SHEET));
    expect(notes).toEqual([{ term: { label: 'Reliable Talent', amount: 0, kind: 'feature', key: 'class:rogue' }, text: 'at least 10', die: 20 }]);
  });
});

describe('the parts shown add up to the number on the row', () => {
  it('a +1 weapon the character is not proficient with: to hit and damage', () => {
    const sword = attacks().find((a) => a.name.startsWith('Longsword'))!;
    expect(sword.proficient).toBe(false);
    expect(sword.toHit.terms.map((t) => t.label)).toEqual(['Strength', 'Magic weapon']);
    expect(total(sword.toHit.terms)).toBe(sword.attackBonus);
    // 1d8+4: the die is a part of its own, the flat parts make the 4.
    expect(sword.damageRoll).toBe('1d8+4');
    expect(total(sword.damage.terms)).toBe(4);
  });

  it('armor with a Dexterity cap, a shield and a ring', () => {
    const ac = fifthEditionArmorClassBreakdown(SHEET);
    expect(ac.terms.map((t) => [t.label, t.amount])).toEqual([['Scale mail', 14], ['Dexterity (max 2)', 2], ['Shield', 2], ['Ring of Protection', 1]]);
    expect(total(ac.terms)).toBe(ac.total);
    expect(termsText(ac.terms)).toBe('Scale mail 14 + Dexterity (max 2) +2 + Shield +2 + Ring of Protection +1');
  });

  it('a skill with Expertise and an item', () => {
    const skill = fifthEditionSkillBreakdown(SHEET, 'stealth');
    expect(skill.terms.map((t) => t.label)).toEqual(['Dexterity', 'Expertise', 'Stone of Good Luck']);
    expect(total(skill.terms)).toBe(skill.total);
  });

  it('the spell save DC and the spell attack', () => {
    const dc = fifthEditionSpellSaveDCBreakdown(SHEET);
    expect(dc.terms.map((t) => t.label)).toEqual(['Base', 'Proficiency', 'Intelligence', 'Other']);
    expect(total(dc.terms)).toBe(dc.total);
    const attack = fifthEditionSpellAttackBreakdown(SHEET);
    expect(total(attack.terms)).toBe(attack.total);
  });

  it('the speed and a save', () => {
    const speed = fifthEditionSpeedBreakdown(SHEET)!;
    expect(total(speed.terms)).toBe(speed.total);
    const save = fifthEditionSaveBreakdown(SHEET, 'dexterity');
    expect(total(save.terms)).toBe(save.total);
  });
});
