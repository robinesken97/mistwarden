// Added for Mistwarden on 2026-12-26.
import { describe, expect, it } from 'vitest';
import type { EffectView } from '@/types/effects';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { srdSpellEffect } from '../rules/effects/srdSpells';
import type { CombatRequest } from '../rules/effects/combatEvent';
import { requestWithTerms, sheetRollTerms } from '../sheetRollTerms';

const sheet = {
  level: 5, proficiencyBonus: 3,
  stats: { strength: { score: 10 }, dexterity: { score: 18 }, constitution: { score: 14 }, intelligence: { score: 10 }, wisdom: { score: 16 }, charisma: { score: 8 } },
  skills: { perception: { proficient: true, bonus: 6 } }, savingThrows: { wisdom: { proficient: true, bonus: 6 } },
  customSkills: [{ name: "Thieves' Tools", ability: 'dexterity', proficient: true, expertise: true, otherBonus: 1 }],
  inventory: [{ name: 'Longbow', equipped: true }], spellcasting: { ability: 'wisdom', spells: [{ name: 'Guiding Bolt', level: 1 }] },
} as unknown as FifthEditionCharacterData;
const effect = (name: string, extra: Partial<EffectView> = {}): EffectView => ({
  id: name, remainingRounds: 10, pending: false, concentration: true, canEnd: true, canAccept: false, targetCharacterId: 'char-1', effect: srdSpellEffect(name)!, ...extra,
});
const of = (expression: string, purpose: string, extra: Partial<Parameters<typeof sheetRollTerms>[0]> = {}) =>
  sheetRollTerms({ data: sheet, ...extra }, expression, purpose)?.map((t) => `${t.label} ${t.dice ?? t.amount}`);

describe('sheetRollTerms', () => {
  it.each([
    ['1d20+6', 'Perception Check', ['Wisdom 3', 'Proficiency 3']],
    ['2d20kl1+6', 'Perception Check (Disadvantage: Poisoned)', ['Wisdom 3', 'Proficiency 3']],
    ['1d20+3', 'Wisdom Check', ['Wisdom 3']],
    ['1d20+11', "Thieves' Tools Check", ['Dexterity 4', 'Expertise 6', 'Other 1']],
    ['1d20+6', 'Wisdom Save', ['Wisdom 3', 'Proficiency 3']],
    ['1d20+6', 'Wisdom Saving Throw', ['Wisdom 3', 'Proficiency 3']],
    ['1d20+2', 'Constitution Save (Concentration)', ['Constitution 2']],
    ['1d20+4', 'Initiative', ['Dexterity 4']],
    ['1d8+2', 'Spend a Hit Die (Cleric)', ['Constitution 2']],
    ['1d20+7', 'Longbow Attack', ['Dexterity 4', 'Proficiency 3']],
    ['1d8+4', 'Longbow Damage (piercing)', ['Dexterity 4']],
    ['2d8+4+2d6', "Longbow Damage (piercing, Hunter's Mark +2d6, Critical)", ['Dexterity 4']],
    ['1d20+6', 'Guiding Bolt Attack', ['Proficiency 3', 'Wisdom 3']],
    ['1d8+3+3', 'Cure Wounds Healing (1st level, WIS +3, Disciple of Life +3)', ['Wisdom 3', 'Disciple of Life 3']],
  ])('%s for %s', (expression, purpose, terms) => {
    expect(of(expression, purpose)?.sort()).toEqual([...terms].sort());
  });

  it('names the die an effect adds, where it was rolled', () => {
    const effects = [effect('Bless')];
    expect(of('1d20+1d4+6', 'Wisdom Save', { effects })).toEqual(['Wisdom 3', 'Proficiency 3', 'Bless 1d4']);
    expect(of('1d20+6', 'Wisdom Save', { effects })).toEqual(['Wisdom 3', 'Proficiency 3']);
    expect(of('1d20+1d4+7', 'Longbow Attack', { effects })).toEqual(['Dexterity 4', 'Proficiency 3', 'Bless 1d4']);
  });

  it('counts what only the GM knows where the roll counts it', () => {
    const effects = [effect('Bless', { hidden: true })];
    expect(of('1d20+1d4+6', 'Wisdom Save', { effects })).toEqual(['Wisdom 3', 'Proficiency 3', 'Bless 1d4']);
    expect(of('1d20+6', 'Wisdom Save', { effects })).toEqual(['Wisdom 3', 'Proficiency 3']);
  });

  it('counts the 2024 exhaustion a d20 takes', () => {
    expect(of('1d20+6-4', 'Wisdom Save', { data: { ...sheet, exhaustionLevel: 2 } })).toEqual(['Wisdom 3', 'Proficiency 3', 'Exhaustion -4']);
  });

  it.each([
    ['1d20+9', 'Perception Check'], ['17', 'Perception Check (rolled 11)'], ['1d20+2', 'Longbow Attack'], ['1d20+5', 'Bite Attack'], ['2d6', 'Something'], ['1d8', 'Longbow Damage (piercing)'],
  ])('knows nothing of %s for %s', (expression, purpose) => { expect(of(expression, purpose)).toBeUndefined(); });

  it("leaves an attack the player keeps a row of their own for alone", () => {
    expect(of('1d20+7', 'Longbow Attack', { data: { ...sheet, attacks: [{ name: 'Longbow', attackBonus: 7 }] } as FifthEditionCharacterData })).toBeUndefined();
  });
});

describe('requestWithTerms', () => {
  const termsOf: Parameters<typeof requestWithTerms>[1] = (expression, purpose, extra) => {
    const terms = sheetRollTerms({ data: sheet }, expression, purpose, extra);
    return terms ? { terms } : {};
  };
  const option = { label: 'Heavy Swing', amount: -5, kind: 'feature' as const };
  const attack = (roll: object, damage?: object) => ({ kind: 'attack', mapId: 'm', actorTokenId: 'a', targetTokenId: 'b', weapon: { name: 'Longbow' }, roll, ...(damage && { damage }) }) as unknown as CombatRequest;

  it("joins the weapon's own terms with what the request says an option adds", () => {
    const sent = requestWithTerms(attack({ expression: '1d20+2', terms: [option] }, { expression: '1d8+4', parts: [] }), termsOf);
    expect(sent).toMatchObject({ roll: { expression: '1d20+2', terms: [{ label: 'Dexterity', amount: 4 }, { label: 'Proficiency', amount: 3 }, option] }, damage: { terms: [{ label: 'Dexterity', amount: 4 }] } });
  });

  it('sends none where they do not add up, and never the half of them', () => {
    const sent = requestWithTerms(attack({ expression: '1d20+4', terms: [option] }), termsOf) as { roll: object };
    expect(sent.roll).toEqual({ expression: '1d20+4' });
  });

  it("says a healing spell's from the request alone", () => {
    const wis = { label: 'Wisdom', amount: 3, kind: 'ability' as const, key: 'wisdom' };
    const sent = requestWithTerms({ kind: 'heal', mapId: 'm', actorTokenId: 'a', targetTokenIds: ['b'], spell: { name: 'Cure Wounds' }, heal: { expression: '1d8+3', terms: [wis] } } as unknown as CombatRequest, termsOf);
    expect(sent).toMatchObject({ heal: { terms: [wis] } });
  });
});
