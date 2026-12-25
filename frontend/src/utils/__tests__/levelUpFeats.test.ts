// Mistwarden, 2026-12-25: what a feat gives at level-up (hit points for the levels held, its lesson's ability). Made-up feats.
import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import minimal from '@/components/character-sheets/__tests__/storedSheets/minimal/5e.json';
import { learnOffers, levelUp, pickedLesson, undoLastLevelUp, type LibraryClass } from '../levelUp';

const FIGHTER: LibraryClass = {
  name: 'Fighter', source: 'srd',
  progression: { hitDie: 10, savingThrows: ['strength', 'constitution'], casterKind: 'none', subclassLevel: 3, levels: Array.from({ length: 20 }, () => ({ features: [] })) },
};
const sheet = { ...(minimal as unknown as FifthEditionCharacterData), level: 3, classes: [{ name: 'Fighter', level: 3 }], hp: { maximum: 30, current: 30, temporary: 0 } };
const featMapping = (name: string, mapping: object) => [{ kind: 'feat', owner: name.toLowerCase(), name: name.toLowerCase(), mapping }];

describe('a feat taken at level-up', () => {
  it('raises the maximum for every level held, and undo gives it back', () => {
    const mappings = featMapping('Test Grit', { effects: [{ name: 'Test Grit', source: { kind: 'feature', name: 'Test Grit' }, modifiers: [{ kind: 'bonus', target: 'hpMaxPerLevel', amount: 2 }] }] });
    const plain = levelUp(sheet, { cls: FIGHTER, hp: 'average' });
    const taken = levelUp(sheet, { cls: FIGHTER, hp: 'average', feat: { name: 'Test Grit' }, mappings });
    expect(taken.entry.hpGain - plain.entry.hpGain).toBe(8);
    expect(taken.sheet.hp).toMatchObject({ maximum: plain.sheet.hp!.maximum + 8, current: plain.sheet.hp!.current + 8 });
    // The next level adds 2 once.
    expect(levelUp(taken.sheet, { cls: FIGHTER, hp: 'average', mappings }).entry.hpGain - plain.entry.hpGain).toBe(2);
    expect(undoLastLevelUp(taken.sheet)!.sheet.hp).toEqual(sheet.hp);
  });

  it('casts the cantrips it gives beside several lists with the chosen list\'s ability', () => {
    const mappings = featMapping('Test Spark', { learn: { cantrips: ['Light'], pick: { count: 1, level: 0, lists: ['cleric', 'wizard'] } } });
    const row = levelUp(sheet, { cls: FIGHTER, hp: 'average', feat: { name: 'Test Spark' }, mappings, lists: { 'Test Spark': 'wizard' } }).sheet.spellcasting?.spells?.[0];
    expect(row).toMatchObject({ name: 'Light', ability: 'int' });
    expect(row).not.toHaveProperty('class');
  });

  it('gives a named ability to a spell of the class\'s own list too, and only to as many as it counts', () => {
    const offers = learnOffers(sheet, { cls: FIGHTER, hp: 'average', feat: { name: 'Test Spark' }, mappings: featMapping('Test Spark', { learn: { ability: 'cha', pick: { count: 1, level: 0, list: 'wizard' } } }) });
    const cantrip = { level: 0, classes: ['Wizard'] };
    expect(pickedLesson(offers, cantrip, 'Wizard')).toEqual({ feature: 'Test Spark', room: true, ability: 'cha' });
    expect(pickedLesson(offers, cantrip, 'Wizard', [{ lesson: 'Test Spark' }])).toEqual({ feature: 'Test Spark', room: false });
  });
});
