import { describe, expect, it } from 'vitest';
import { readFormulaText } from '../formulaText';
import { formulaText, growthDrafts, growthFromDrafts, type CompanionGrowth } from '../growthDrafts';

const stored: CompanionGrowth = { ac: { sum: [11, { proficiency: true }] }, hpMax: { sum: [5, { class: 'ranger', times: 5 }] }, saveDc: { ability: 'wis', min: 1 }, owner: 'c1' };

describe('growth drafts', () => {
  it('shows each number as text', () => {
    expect(growthDrafts(stored)).toEqual({ ac: '11 + PB', hpMax: '5 + 5 x ranger level', attack: '', saveDc: '', damage: '', owner: 'c1' });
  });

  it('writes what the importer reads back as the same formula', () => {
    for (const formula of [13, { proficiency: true, times: 2 }, { totalLevel: true }, { ability: 'wis' }, stored.hpMax!] as const) expect(readFormulaText(formulaText(formula)!)).toEqual(formula);
    expect(formulaText(stored.saveDc!)).toBeNull();
  });

  it('gives the stored object back while nothing is changed, and nothing for a creature without one', () => {
    expect(growthFromDrafts(stored, growthDrafts(stored))).toEqual({ growth: stored });
    expect((growthFromDrafts(stored, growthDrafts(stored)) as { growth: unknown }).growth).toBe(stored);
    expect(growthFromDrafts(undefined, growthDrafts(undefined))).toEqual({ growth: undefined });
  });

  it('reads a typed field, keeps a formula no text can write, and drops an emptied one', () => {
    const drafts = { ...growthDrafts(stored), ac: '', attack: '2 + PB', owner: '' };
    expect(growthFromDrafts(stored, drafts)).toEqual({ growth: { hpMax: stored.hpMax, saveDc: stored.saveDc, attack: { sum: [2, { proficiency: true }] } } });
  });

  it('omits the growth once every field is empty, and names a text it cannot read', () => {
    expect(growthFromDrafts({ ac: 12 }, { ...growthDrafts({ ac: 12 }), ac: '' })).toEqual({ growth: undefined });
    expect(growthFromDrafts(undefined, { ...growthDrafts(undefined), damage: 'much' })).toEqual({ unread: 'Damage bonus' });
  });
});
