import { describe, expect, it } from 'vitest';
import { readFormulaText } from '../formulaText';
import { formulaText, growthDrafts, growthFromDrafts, type CompanionGrowth } from '../growthDrafts';
import type { Formula } from '../rules/effects/model';

const stored: CompanionGrowth = { ac: { sum: [11, { proficiency: true }] }, hpMax: { sum: [5, { class: 'ranger', times: 5 }] }, saveDc: { ability: 'wis', min: 1 }, owner: 'c1' };

describe('growth drafts', () => {
  it('shows each number as text', () => {
    expect(growthDrafts(stored)).toEqual({ ac: '11 + PB', hpMax: '5 + 5 x Ranger level', attack: '', saveDc: 'Set by an import.', damage: '', saves: '', owner: 'c1', turn: false, command: false, returns: false });
  });

  it('writes a class name with capitals at its words only', () => {
    expect(formulaText({ class: "hunter's guild", times: 2 })).toBe("2 x Hunter's Guild level");
  });

  it('writes what the importer reads back as the same formula', () => {
    for (const formula of [13, { proficiency: true, times: 2 }, { totalLevel: true }, { ability: 'wis' }, stored.hpMax as Formula] as const) expect(readFormulaText(formulaText(formula)!)).toEqual(formula);
    expect(formulaText(stored.saveDc as Formula)).toBeNull();
  });

  it('gives the stored object back while nothing is changed, and nothing for a creature without one', () => {
    expect(growthFromDrafts(stored, growthDrafts(stored))).toEqual({ growth: stored });
    expect((growthFromDrafts(stored, growthDrafts(stored)) as { growth: unknown }).growth).toBe(stored);
    expect(growthFromDrafts(undefined, growthDrafts(undefined))).toEqual({ growth: undefined });
    // What binds it to its owner stays beside a changed number, and is taken off alone.
    const bound = { ac: 12, bond: { turn: 'owner' as const, command: 'bonus' as const } };
    expect(growthFromDrafts(bound, { ...growthDrafts(bound), ac: '13', returns: true })).toEqual({ growth: { ac: 13, bond: { turn: 'owner', command: 'bonus', returns: 'long' } } });
    expect(growthFromDrafts(bound, { ...growthDrafts(bound), turn: false, command: false })).toEqual({ growth: { ac: 12 } });
  });

  it('reads a typed field, keeps a formula no text can write, and drops an emptied one', () => {
    const drafts = { ...growthDrafts(stored), ac: '', attack: '2 + PB', owner: '' };
    expect(growthFromDrafts(stored, drafts)).toEqual({ growth: { hpMax: stored.hpMax, saveDc: stored.saveDc, attack: { sum: [2, { proficiency: true }] } } });
  });

  it('omits the growth once every field is empty, and names a text it cannot read', () => {
    expect(growthFromDrafts({ ac: 12 }, { ...growthDrafts({ ac: 12 }), ac: '' })).toEqual({ growth: undefined });
    expect(growthFromDrafts(undefined, { ...growthDrafts(undefined), damage: 'much' })).toEqual({ unread: 'Damage bonus' });
  });

  it('writes and reads the two words, "+" and "at least"', () => {
    const grows: CompanionGrowth = { ac: { add: { proficiency: true } }, hpMax: { atLeast: { class: 'ranger', times: 4 } }, attack: { add: { sum: [{ proficiency: true }, 1] } } };
    const drafts = growthDrafts(grows);
    expect([drafts.ac, drafts.hpMax, drafts.attack]).toEqual(['+ PB', 'at least 4 x Ranger level', '+ PB + 1']);
    expect(growthFromDrafts(undefined, drafts)).toEqual({ growth: grows });
  });

  it('marks what no field can write, drops it once removed, and keeps the printed numbers', () => {
    const imported: CompanionGrowth = { ac: { add: { totalLevel: true, divideUp: 2 } }, hpMax: { class: 'ranger', steps: [{ level: 1, value: 4 }] }, printed: { ac: [[15, 13]] } };
    expect([growthDrafts(imported).ac, growthDrafts(imported).hpMax, growthDrafts({ ac: -2 }).ac]).toEqual(['Set by an import.', 'Set by an import.', 'Set by an import.']);
    expect(growthFromDrafts(imported, { ...growthDrafts(imported), hpMax: '' })).toEqual({ growth: { ac: imported.ac, printed: imported.printed } });
    expect(growthFromDrafts(imported, { ...growthDrafts(imported), ac: '', hpMax: '' })).toEqual({ growth: undefined });
  });
});
