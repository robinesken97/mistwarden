import { describe, it, expect } from 'vitest';
import { rollKindLabel, rollMode, displayExpression, critText, splitReason, autoFailed, rollParts } from '../rollKinds';
import type { DiceRollBreakdown } from '@/types';

const d = (notation: string, sides: number, results: number[], kept?: number[]): DiceRollBreakdown => ({
  expression: notation, total: 0, formula: '',
  rolls: [{ type: 'dice', notation, sides, count: results.length, results, ...(kept ? { kept } : {}) }, { type: 'modifier', value: 5 }],
});

describe('rollMode', () => {
  it('is advantage or disadvantage only for 2d20 keeping one, or 3d20 with a third die', () => {
    expect(rollMode(d('2d20kh1', 20, [17, 6], [17]))).toBe('advantage');
    expect(rollMode(d('2d20kl1', 20, [15, 4], [4]))).toBe('disadvantage');
    expect(rollMode(d('4d6kh3', 6, [6, 5, 4, 1], [6, 5, 4]))).toBeNull();
    expect(rollMode(d('3d20kh1', 20, [3, 9, 12], [12]))).toBe('advantage');
    expect(rollMode(d('1d20', 20, [12]))).toBeNull();
  });
  it('reads the d20 term among others (Bless) and 2d20dl1 / dh1 as the same modes', () => {
    const bless = (notation: string): DiceRollBreakdown => ({
      expression: `${notation}+1d4`, total: 0, formula: '',
      rolls: [{ type: 'dice', notation, sides: 20, count: 2, results: [17, 6] }, { type: 'dice', notation: '1d4', sides: 4, count: 1, results: [3] }],
    });
    expect(rollMode(bless('2d20kh1'))).toBe('advantage');
    expect(rollMode(bless('2d20kl1'))).toBe('disadvantage');
    expect(rollMode(bless('2d20dl1'))).toBe('advantage');
    expect(rollMode(bless('2d20dh1'))).toBe('disadvantage');
    expect(displayExpression('2d20dl1+1d4', bless('2d20dl1'))).toBe('1d20 + 1d4');
  });
  it('prints an advantage roll as 1d20', () => {
    expect(displayExpression('2d20kh1+5', d('2d20kh1', 20, [17, 6], [17]))).toBe('1d20 + 5');
    expect(displayExpression('4d6kh3', d('4d6kh3', 6, [6, 5, 4, 1], [6, 5, 4]))).toBe('4d6kh3');
  });
  it('writes the dice terms first and adds the flat parts into one number', () => {
    expect(displayExpression('2d8+4+1d6')).toBe('2d8 + 1d6 + 4');
    expect(displayExpression('4+2d6+3')).toBe('2d6 + 7');
    expect(displayExpression('1d20+3-1')).toBe('1d20 + 2');
    expect(displayExpression(' 2d6 + 1d4 ')).toBe('2d6 + 1d4');
  });
  it('keeps a minus, a leading minus and a negative flat sum', () => {
    expect(displayExpression('1d20-1')).toBe('1d20 - 1');
    expect(displayExpression('2d6-1d4+2')).toBe('2d6 - 1d4 + 2');
    expect(displayExpression('-1d4+1d8')).toBe('-1d4 + 1d8');
    expect(displayExpression('1d8+2-5')).toBe('1d8 - 3');
  });
  it('never turns a minus into a plus', () => {
    expect(displayExpression('1d20+5-1d4')).toBe('1d20 - 1d4 + 5');
    expect(displayExpression('2d6-3')).toBe('2d6 - 3');
    expect(displayExpression('1d8-1d4-2')).toBe('1d8 - 1d4 - 2');
    expect(displayExpression('1d20+2-2')).toBe('1d20');
    expect(displayExpression('-3+1d6')).toBe('1d6 - 3');
    expect(displayExpression('-1d4-1d6')).toBe('-1d4 - 1d6');
    expect(displayExpression('-2')).toBe('-2');
  });
  it('shows no bonus for a flat part of 0, and a number alone as that number', () => {
    expect(displayExpression('1d20+0')).toBe('1d20');
    expect(displayExpression('1d20+3-3')).toBe('1d20');
    expect(displayExpression('16+3+4')).toBe('23');
    expect(displayExpression('7')).toBe('7');
  });
  it('keeps the keep and drop suffixes of a term', () => {
    expect(displayExpression('4d6kh3+2')).toBe('4d6kh3 + 2');
    expect(displayExpression('4d6dl1')).toBe('4d6dl1');
    expect(displayExpression('d20+2')).toBe('d20 + 2');
  });
  it('shows an expression it cannot read as a sum as written', () => {
    expect(displayExpression('2d6*2+1')).toBe('2d6*2+1');
    expect(displayExpression('(1d6+2)*2')).toBe('(1d6+2)*2');
    expect(displayExpression('adv')).toBe('adv');
    expect(displayExpression('1d20+x')).toBe('1d20+x');
  });
});

describe('critText', () => {
  it('names a natural 20 by kind and a natural 1 a miss', () => {
    expect(critText('attack', d('1d20', 20, [20]))?.text).toBe('Critical\nHit!');
    expect(critText('check', d('1d20', 20, [20]))?.text).toBe('Critical\nSuccess!');
    expect(critText(null, d('1d20', 20, [20]))?.text).toBe('Critical\nSuccess!');
    expect(critText('initiative', d('1d20', 20, [20]))?.text).toBe('Critical\nSuccess!');
    expect(critText('save', d('1d20', 20, [1]))).toMatchObject({ text: 'Critical\nMiss!', tone: 'danger' });
    expect(critText('attack', d('2d20kh1', 20, [20, 3], [20]))?.text).toBe('Critical\nHit!');
  });
  it('reads the d20 beside the dice added to it (Bless, Bane)', () => {
    const blessed = { expression: '1d20+1d4', total: 23, rolls: [{ type: 'dice', sides: 20, count: 1, results: [20] }, { type: 'dice', sides: 4, count: 1, results: [3] }] } as unknown as DiceRollBreakdown;
    expect(critText('attack', blessed)?.face).toBe(20);
  });
  it('is none for damage, a dropped 20 or many dice', () => {
    expect(critText('damage', d('1d20', 20, [20]))).toBeNull();
    expect(critText('attack', d('2d20kl1', 20, [20, 3], [3]))).toBeNull();
    expect(critText('check', d('2d20', 20, [20, 3]))).toBeNull();
  });
});

describe('rollKindLabel', () => {
  it('uses the roll\'s own kind and label', () => {
    expect(rollKindLabel({ kind: 'attack', label: 'Longsword (Two-handed)', purpose: 'Longsword Attack (Advantage)' }))
      .toEqual({ kind: 'attack', label: 'Longsword (Two-handed)' });
  });
  it('reads old rows off their purpose', () => {
    expect(rollKindLabel({ purpose: 'Longsword Attack (Advantage)' })).toEqual({ kind: 'attack', label: 'Longsword' });
    expect(rollKindLabel({ purpose: 'Longsword Strike' })).toEqual({ kind: 'attack', label: 'Longsword' });
    expect(rollKindLabel({ purpose: 'Power Strike (Greatsword) Damage (slashing)' }).kind).toBe('damage');
    expect(rollKindLabel({ purpose: 'Unarmed Strike Damage (bludgeoning)' }).kind).toBe('damage');
    expect(rollKindLabel({ purpose: 'Power Strike (Greatsword) Attack' }).kind).toBe('attack');
    expect(rollKindLabel({ purpose: 'Dexterity Saving Throw' })).toEqual({ kind: 'save', label: 'Dexterity' });
    expect(rollKindLabel({ purpose: 'Wisdom Save (Disadvantage)' })).toEqual({ kind: 'save', label: 'Wisdom' });
    expect(rollKindLabel({ purpose: 'Perception Check' })).toEqual({ kind: 'check', label: 'Perception' });
    expect(rollKindLabel({ purpose: 'Longsword Damage (Two-handed)' })).toEqual({ kind: 'damage', label: 'Longsword (Two-handed)' });
    expect(rollKindLabel({ purpose: 'Bite Damage 2' })).toEqual({ kind: 'damage', label: 'Bite 2' });
    expect(rollKindLabel({ purpose: 'Goblin Initiative' })).toEqual({ kind: 'initiative', label: 'Goblin' });
    expect(rollKindLabel({ purpose: 'Spend a Hit Die (Fighter)' })).toEqual({ kind: 'hitdie', label: 'Fighter' });
  });
  it('reads percentile skill and weapon rolls', () => {
    expect(rollKindLabel({ purpose: 'Climb — target: 45%' })).toEqual({ kind: 'check', label: 'Climb · target 45 %' });
    expect(rollKindLabel({ purpose: 'Luck (POW×5) — target: 60%' })).toEqual({ kind: 'check', label: 'Luck (POW×5) · target 60 %' });
    expect(rollKindLabel({ purpose: 'Rifle Attack — Firearms target: 50%' })).toEqual({ kind: 'attack', label: 'Rifle · target 50 %' });
  });
  it('leaves anything else a plain roll', () => {
    expect(rollKindLabel({ purpose: 'Free roll' })).toEqual({ kind: null, label: 'Free roll' });
    expect(rollKindLabel({ purpose: null })).toEqual({ kind: null, label: '' });
  });
});

describe('rollKindLabel with the rules\' reason', () => {
  it('keeps the reason in the label and leaves the mode to the pill', () => {
    expect(rollKindLabel({ purpose: 'Longsword Attack (Disadvantage: Poisoned)' })).toEqual({ kind: 'attack', label: 'Longsword · Poisoned' });
    expect(rollKindLabel({ purpose: 'Longsword Attack (Normal: Invisible, Poisoned cancel)' })).toEqual({ kind: 'attack', label: 'Longsword · Invisible, Poisoned cancel' });
    expect(rollKindLabel({ purpose: 'Longsword Attack (Disadvantage)' })).toEqual({ kind: 'attack', label: 'Longsword' });
  });
});

describe('splitReason', () => {
  it('parts what was rolled from the rules\' reason, only where the purpose names one', () => {
    expect(splitReason('Quarterstaff · Poisoned', 'Quarterstaff Attack (Disadvantage: Poisoned)')).toEqual({ what: 'Quarterstaff', reason: 'Poisoned' });
    expect(splitReason('Climb · target 45 %', 'Climb — target: 45%')).toEqual({ what: 'Climb · target 45 %' });
  });
});

describe('an automatic failure in the log (Mistwarden, 2026-12-12)', () => {
  it('reads the save and its reason, and is marked as failed', () => {
    const purpose = 'Dexterity Saving Throw (Automatic failure: Stunned)';
    expect(rollKindLabel({ purpose })).toEqual({ kind: 'save', label: 'Dexterity · Stunned' });
    expect(autoFailed(purpose)).toBe(true);
    expect(autoFailed('Dexterity Saving Throw (Normal, the rules say fails: Stunned)')).toBe(false);
  });
});

describe('a heal or damage roll in its parts (Mistwarden, 2026-12-14)', () => {
  it('reads a heal off its purpose: the level muted, the terms as chips, maximised dice in green', () => {
    const { kind, label } = rollKindLabel({ purpose: 'Cure Wounds Healing (2nd level, Disciple of Life +4, Supreme Healing: highest)' });
    expect(kind).toBe('heal');
    expect(rollParts(kind, label)).toEqual({
      what: 'Cure Wounds', at: 'at 2nd level',
      terms: [{ text: 'Disciple of Life +4', tone: 'brand' }, { text: 'Supreme Healing, maximised', tone: 'ok' }],
    });
    expect(rollParts('heal', 'Cure Wounds')).toEqual({ what: 'Cure Wounds', terms: [] });
    expect(rollParts('heal', 'Cure Wounds (2nd level, WIS +3, Disciple of Life +4)').terms).toEqual([{ text: 'WIS +3', tone: 'muted' }, { text: 'Disciple of Life +4', tone: 'brand' }]);
  });
  it('names a damage type for the header and keeps any other note in the label', () => {
    expect(rollParts('damage', 'Longbow (piercing)')).toEqual({ what: 'Longbow', terms: [], damageTypes: ['piercing'] });
    expect(rollParts('damage', 'Longsword (Two-handed, Slashing)')).toEqual({ what: 'Longsword (Two-handed)', terms: [], damageTypes: ['slashing'] });
    expect(rollParts('damage', 'Longsword (Two-handed)')).toEqual({ what: 'Longsword (Two-handed)', terms: [] });
  });
  it('reads only a cast as heal: an item named Potion of Healing stays a plain roll', () => {
    expect(rollKindLabel({ purpose: 'Potion of Healing' })).toEqual({ kind: null, label: 'Potion of Healing' });
    expect(rollKindLabel({ purpose: 'Potion of Healing (healing)' })).toEqual({ kind: null, label: 'Potion of Healing (healing)' });
    expect(rollKindLabel({ purpose: 'Potion of Greater Healing, 2 charges' }).kind).toBeNull();
    expect(rollKindLabel({ purpose: 'Healing Word Healing (1st level)' })).toEqual({ kind: 'heal', label: 'Healing Word (1st level)' });
  });
  it('makes a rider die a chip', () => {
    expect(rollParts('damage', 'Longbow (piercing, Hunter\'s Mark +1d6)')).toEqual({ what: 'Longbow', terms: [{ text: 'Hunter\'s Mark +1d6', tone: 'brand' }], damageTypes: ['piercing'] });
  });
  it('names every damage type of a hit with riders, each once', () => {
    expect(rollParts('damage', "Longbow (piercing, radiant, Hunter's Mark +1d6, Divine Favor +1d4, radiant)")).toEqual({
      what: 'Longbow', terms: [{ text: "Hunter's Mark +1d6", tone: 'brand' }, { text: 'Divine Favor +1d4', tone: 'brand' }], damageTypes: ['piercing', 'radiant'],
    });
  });
  it('leaves other kinds whole', () => {
    expect(rollParts('attack', 'Longsword (Two-handed)')).toEqual({ what: 'Longsword (Two-handed)', terms: [] });
  });
});

describe("the sheet's own initiative roll", () => {
  it('is an initiative roll with no word beside its kind, which the server reads the Lucky trait by', () => {
    for (const purpose of ['Initiative', 'Initiative (Advantage)']) expect(rollKindLabel({ purpose })).toEqual({ kind: 'initiative', label: '' });
    expect(rollKindLabel({ kind: 'initiative', label: null, purpose: 'Initiative (Advantage)' })).toEqual({ kind: 'initiative', label: '' });
    expect(rollKindLabel({ purpose: 'Initiative Banner' }).kind).toBeNull();
  });
});
