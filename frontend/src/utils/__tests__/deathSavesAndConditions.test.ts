/**
 * The rules core of slice R1: death saves on the sheet's hit point change,
 * conditions and exhaustion on d20 rolls, and the automation modes that
 * gate both, read with the defaults the Rules tab shows.
 */
import { settleDerivedStats } from '../sheetMechanics';
import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { changeHitPoints, changeHitPointsWithDeathSaves } from '../sheetMechanics';
import { deathSavesMode } from '../rules/hitPoints';
import {
  conditionsOnRollsMode,
  exhaustionHitPointMaximum,
  exhaustionRuleOf,
  exhaustionSpeed,
  fifthEditionSpeed,
  fifthEditionSpeedBreakdown,
  rollModeFor,
} from '../rules/fifthEdition';
import { applyRollMode, autoFailRoll } from '../rollModes';
import { getCharacterRolls, rollConditionsOf } from '../characterRolls';
import { AUTOMATION_DEFAULTS } from '@/components/campaign/RulesSettings';

const score = { score: 10, modifier: 0 };
function sheet(over: Partial<FifthEditionCharacterData> = {}): FifthEditionCharacterData {
  return {
    characterName: 'Test', class: 'Fighter', level: 3, race: 'Human', proficiencyBonus: 2,
    stats: { strength: score, dexterity: score, constitution: score, intelligence: score, wisdom: score, charisma: score },
    ...over,
  };
}

describe('the automation modes', () => {
  it('default as the Rules tab says', () => {
    expect(deathSavesMode({})).toBe(AUTOMATION_DEFAULTS.deathSaves);
    expect(conditionsOnRollsMode({})).toBe(AUTOMATION_DEFAULTS.conditionsOnRolls);
  });
});

describe('changeHitPointsWithDeathSaves', () => {
  const down = sheet({ hp: { current: 0, maximum: 20, temporary: 0 }, deathSaves: { successes: 1, failures: 1 } });

  it('in auto mode stores a failure for damage at 0, two for a critical hit', () => {
    expect(changeHitPointsWithDeathSaves(down, 'damage', 4, { deathSaves: 'auto' }).sheet.deathSaves).toEqual({ successes: 1, failures: 2 });
    const crit = changeHitPointsWithDeathSaves(down, 'damage', 4, {}, true);
    expect(crit.sheet.deathSaves).toEqual({ successes: 1, failures: 3 });
    expect(crit.deathSave?.dead).toBe(true);
  });

  it('resets both on healing, and the hit points change as changeHitPoints changes them', () => {
    const healed = changeHitPointsWithDeathSaves(down, 'heal', 5, {});
    expect(healed.sheet.deathSaves).toEqual({ successes: 0, failures: 0 });
    expect(healed.sheet.hp).toEqual(changeHitPoints(down, 'heal', 5).hp);
  });

  it('in suggest mode leaves the counters and returns the proposal', () => {
    const out = changeHitPointsWithDeathSaves(down, 'damage', 4, { deathSaves: 'suggest' });
    expect(out.sheet.deathSaves).toEqual({ successes: 1, failures: 1 });
    expect(out.deathSave).toMatchObject({ proposed: { successes: 1, failures: 2 }, applied: false });
  });

  it('in manual mode never touches them', () => {
    const out = changeHitPointsWithDeathSaves(down, 'damage', 4, { deathSaves: 'manual' });
    expect(out.sheet.deathSaves).toEqual({ successes: 1, failures: 1 });
    expect(out.deathSave).toBeNull();
  });

  it('counts no failure when temporary hit points take the whole hit', () => {
    const shielded = sheet({ hp: { current: 0, maximum: 20, temporary: 5 }, deathSaves: { successes: 0, failures: 0 } });
    expect(changeHitPointsWithDeathSaves(shielded, 'damage', 5, {}).deathSave).toBeNull();
    expect(changeHitPointsWithDeathSaves(shielded, 'damage', 6, {}).sheet.deathSaves).toEqual({ successes: 0, failures: 1 });
  });
});

describe('rollModeFor', () => {
  it('gives the conditions their 2014 modes', () => {
    expect(rollModeFor({ kind: 'attack', conditions: ['poisoned'] }).mode).toBe('disadvantage');
    expect(rollModeFor({ kind: 'check', conditions: ['Poisoned'] }).mode).toBe('disadvantage');
    expect(rollModeFor({ kind: 'attack', conditions: ['invisible'] }).mode).toBe('advantage');
    expect(rollModeFor({ kind: 'attackAgainst', conditions: ['restrained'] }).mode).toBe('advantage');
    expect(rollModeFor({ kind: 'save', ability: 'dexterity', conditions: ['restrained'] }).mode).toBe('disadvantage');
    expect(rollModeFor({ kind: 'save', ability: 'wisdom', conditions: ['restrained'] }).mode).toBe('normal');
  });

  it('fails Strength and Dexterity saves outright for Paralyzed, Stunned, Unconscious and Petrified', () => {
    for (const condition of ['paralyzed', 'stunned', 'unconscious', 'petrified']) {
      expect(rollModeFor({ kind: 'save', ability: 'strength', conditions: [condition] }).autoFail).toBe(true);
      expect(rollModeFor({ kind: 'save', ability: 'constitution', conditions: [condition] }).autoFail).toBe(false);
      expect(rollModeFor({ kind: 'attackAgainst', conditions: [condition] }).mode).toBe('advantage');
    }
  });

  it('cancels advantage and disadvantage to a normal roll, however many of each', () => {
    const out = rollModeFor({ kind: 'attack', conditions: ['invisible', 'poisoned', 'restrained'] });
    expect(out.mode).toBe('normal');
    expect(out.reasons.map((r) => r.label)).toEqual(['Invisible', 'Poisoned', 'Restrained']);
    expect(rollModeFor({ kind: 'attack', chosenMode: 'advantage', conditions: ['poisoned'] }).mode).toBe('normal');
  });

  it('reports conditional rules without applying them: Frightened, and Prone at an unknown distance', () => {
    const scared = rollModeFor({ kind: 'attack', conditions: ['frightened'] });
    expect(scared.mode).toBe('normal');
    expect(scared.reasons[0]).toMatchObject({ label: 'Frightened', effect: 'dis', conditional: expect.stringContaining('in sight') });
    expect(rollModeFor({ kind: 'attackAgainst', conditions: ['prone'] }).mode).toBe('normal');
    expect(rollModeFor({ kind: 'attackAgainst', conditions: ['prone'], within5ft: true }).mode).toBe('advantage');
    expect(rollModeFor({ kind: 'attackAgainst', conditions: ['prone'], within5ft: false }).mode).toBe('disadvantage');
  });

  it('applies 2014 exhaustion by level: checks from 1, attacks and saves from 3', () => {
    expect(rollModeFor({ kind: 'check', exhaustion: 1 }).mode).toBe('disadvantage');
    expect(rollModeFor({ kind: 'attack', exhaustion: 2 }).mode).toBe('normal');
    expect(rollModeFor({ kind: 'attack', exhaustion: 3 }).mode).toBe('disadvantage');
    expect(rollModeFor({ kind: 'save', exhaustion: 3 }).reasons).toEqual([{ label: 'Exhaustion 3', effect: 'dis' }]);
    expect(rollModeFor({ kind: 'check', conditions: ['exhausted'] }).mode).toBe('disadvantage');
  });

  it('applies 2024 exhaustion as 2 off every d20 test per level, with no disadvantage', () => {
    const out = rollModeFor({ kind: 'attack', exhaustion: 3, exhaustionRule: '2024-stacking' });
    expect(out).toMatchObject({ mode: 'normal', modifier: -6 });
    expect(rollModeFor({ kind: 'attackAgainst', exhaustion: 3, exhaustionRule: '2024-stacking' }).modifier).toBe(0);
  });

  it('computes speed and hit point maximum under exhaustion', () => {
    expect([0, 1, 2, 4, 5].map((l) => exhaustionSpeed(30, l))).toEqual([30, 30, 15, 15, 0]);
    expect(exhaustionSpeed(30, 2, '2024-stacking')).toBe(20);
    expect(exhaustionHitPointMaximum(31, 3)).toBe(31);
    expect(exhaustionHitPointMaximum(31, 4)).toBe(15);
    expect(exhaustionHitPointMaximum(31, 4, '2024-stacking')).toBe(31);
    expect(exhaustionRuleOf({ exhaustion: '2024-stacking' })).toBe('2024-stacking');
    expect(exhaustionRuleOf(undefined)).toBe('2014-levels');
  });
});

describe('exhaustion in the computed speed', () => {
  it('adds a term to the breakdown: 2014 halves at level 2 and stops at 5, 2024 takes 5 feet a level', () => {
    expect(fifthEditionSpeedBreakdown(sheet({ baseSpeed: 30, exhaustionLevel: 1 }), '2014-levels')).toEqual({ total: 30, terms: [{ label: 'Base', amount: 30 }] });
    expect(fifthEditionSpeedBreakdown(sheet({ baseSpeed: 30, exhaustionLevel: 2 }), '2014-levels')).toEqual({ total: 15, terms: [{ label: 'Base', amount: 30 }, { label: 'Exhaustion 2', amount: -15 }] });
    expect(fifthEditionSpeedBreakdown(sheet({ baseSpeed: 30, exhaustionLevel: 5 }), '2014-levels')?.total).toBe(0);
    expect(fifthEditionSpeedBreakdown(sheet({ baseSpeed: 30, exhaustionLevel: 5 }))?.total).toBe(30);
    expect(fifthEditionSpeedBreakdown(sheet({ baseSpeed: 30, exhaustionLevel: 2 }), '2024-stacking')?.total).toBe(20);
  });

  it('reaches the speed the sheet shows when it is computed, never a typed one', () => {
    expect(fifthEditionSpeed(sheet({ baseSpeed: 30, speedMode: 'computed', exhaustionLevel: 2 }), '2014-levels')?.value).toBe(15);
    expect(fifthEditionSpeed(sheet({ baseSpeed: 30, speed: 30, exhaustionLevel: 2 }), '2014-levels')?.value).toBe(30);
  });

  it('is never written: the speed a change saves leaves exhaustion out', () => {
    expect(settleDerivedStats(sheet({ baseSpeed: 30, speed: 30, speedMode: 'computed', exhaustionLevel: 2 })).speed).toBe(30);
  });
});

describe('applyRollMode with the character\'s conditions', () => {
  const poisoned = { kind: 'attack' as const, conditions: ['poisoned'] };

  it('is unchanged without them, as every caller rolls today', () => {
    expect(applyRollMode('1d20+5', 'Sword Attack', 'normal', 'FIFTH_EDITION')).toEqual({ expression: '1d20+5', purpose: 'Sword Attack' });
  });

  it('auto: rolls in the mode the rules give', () => {
    expect(applyRollMode('1d20+5', 'Sword Attack', 'normal', 'FIFTH_EDITION', poisoned)).toMatchObject({
      expression: '2d20kl1+5', purpose: 'Sword Attack (Disadvantage: Poisoned)', ruledMode: 'disadvantage',
    });
  });

  it('auto: names a cancel, an automatic failure and the 2024 penalty in the log line', () => {
    expect(applyRollMode('1d20+5', 'Sword Attack', 'normal', 'FIFTH_EDITION', { kind: 'attack', conditions: ['invisible', 'poisoned'] }).purpose)
      .toBe('Sword Attack (Normal: Invisible, Poisoned cancel)');
    // An automatic failure is no roll: logged with no dice and the reason.
    expect(applyRollMode('1d20+1', 'Dexterity Save', 'normal', 'FIFTH_EDITION', { kind: 'save', ability: 'dexterity', conditions: ['stunned'] }))
      .toMatchObject({ expression: '0', purpose: 'Dexterity Save (Automatic failure: Stunned)', autoFail: true });
    expect(applyRollMode('1d20+5', 'Stealth Check', 'normal', 'FIFTH_EDITION', { kind: 'check', exhaustion: 2, rules: { exhaustion: '2024-stacking' } }).purpose)
      .toBe('Stealth Check (Exhaustion 2 -4)');
  });

  it('keeps the mode the player chose when nothing applies, as without them', () => {
    expect(applyRollMode('1d20+5', 'Sword Attack', 'advantage', 'FIFTH_EDITION', { kind: 'attack' }))
      .toMatchObject({ expression: '2d20kh1+5', purpose: 'Sword Attack (Advantage)' });
  });

  it('auto: adds the 2024 exhaustion penalty', () => {
    const out = applyRollMode('1d20+5', 'Stealth Check', 'normal', 'FIFTH_EDITION', { kind: 'check', exhaustion: 2, rules: { exhaustion: '2024-stacking' } });
    expect(out.expression).toBe('1d20+5-4');
  });

  it('suggest: shows an automatic failure and still rolls, the player choosing', () => {
    const out = applyRollMode('1d20+1', 'Dexterity Save', 'normal', 'FIFTH_EDITION', { kind: 'save', ability: 'dexterity', conditions: ['stunned'], automation: { conditionsOnRolls: 'suggest' } });
    expect(out).toMatchObject({ expression: '1d20+1', autoFail: true, purpose: 'Dexterity Save (Normal, the rules say fails: Stunned)' });
    expect(autoFailRoll('Dexterity Save', out.reasons!)).toEqual({ expression: '0', purpose: 'Dexterity Save (Automatic failure: Stunned)' });
  });

  it('auto: applies what the table told: the fear source in sight, a prone target near or far', () => {
    const scared = { kind: 'attack' as const, conditions: ['frightened'] };
    expect(applyRollMode('1d20+5', 'Sword Attack', 'normal', 'FIFTH_EDITION', scared).expression).toBe('1d20+5');
    expect(applyRollMode('1d20+5', 'Sword Attack', 'normal', 'FIFTH_EDITION', { ...scared, situation: { fearSourceInSight: true } }))
      .toMatchObject({ expression: '2d20kl1+5', purpose: 'Sword Attack (Disadvantage: Frightened)' });
    expect(applyRollMode('1d20+5', 'Sword Attack', 'normal', 'FIFTH_EDITION', { kind: 'attack', situation: { targetProne: 'within5ft' } }))
      .toMatchObject({ expression: '2d20kh1+5', purpose: 'Sword Attack (Advantage: Target prone)' });
    expect(applyRollMode('1d20+5', 'Bow Attack', 'normal', 'FIFTH_EDITION', { kind: 'attack', situation: { targetProne: 'farther' } }))
      .toMatchObject({ expression: '2d20kl1+5', purpose: 'Bow Attack (Disadvantage: Target prone)' });
    // A prone roller attacks at disadvantage with no distance needed; a prone target near it cancels that.
    expect(applyRollMode('1d20+5', 'Sword Attack', 'normal', 'FIFTH_EDITION', { kind: 'attack', conditions: ['prone'] }).purpose).toBe('Sword Attack (Disadvantage: Prone)');
    expect(applyRollMode('1d20+5', 'Sword Attack', 'normal', 'FIFTH_EDITION', { kind: 'attack', conditions: ['prone'], situation: { targetProne: 'within5ft' } }).purpose)
      .toBe('Sword Attack (Normal: Prone, Target prone cancel)');
    // A prone target means nothing to a check, and fear in sight nothing to a save.
    expect(applyRollMode('1d20+5', 'Athletics Check', 'normal', 'FIFTH_EDITION', { kind: 'check', situation: { targetProne: 'within5ft' } }).expression).toBe('1d20+5');
    expect(applyRollMode('1d20+5', 'Wisdom Save', 'normal', 'FIFTH_EDITION', { kind: 'save', ability: 'wisdom', conditions: ['frightened'], situation: { fearSourceInSight: true } }).expression).toBe('1d20+5');
  });

  it('suggest: rolls in the mode a one-tap told, as a mode the player picked', () => {
    const suggest = { automation: { conditionsOnRolls: 'suggest' } };
    expect(applyRollMode('1d20+5', 'Sword Attack', 'normal', 'FIFTH_EDITION', { kind: 'attack', conditions: ['frightened'], situation: { fearSourceInSight: true }, ...suggest }))
      .toMatchObject({ expression: '2d20kl1+5', purpose: 'Sword Attack (Disadvantage)' });
    expect(applyRollMode('1d20+5', 'Sword Attack', 'normal', 'FIFTH_EDITION', { kind: 'attack', conditions: ['poisoned'], situation: { targetProne: 'within5ft' }, ...suggest }))
      .toMatchObject({ expression: '2d20kh1+5', purpose: 'Sword Attack (Advantage, the rules say Normal: Poisoned, Target prone cancel)' });
  });

  it('suggest: rolls as chosen and returns the reasons', () => {
    const out = applyRollMode('1d20+5', 'Sword Attack', 'normal', 'FIFTH_EDITION', { ...poisoned, automation: { conditionsOnRolls: 'suggest' } });
    expect(out).toMatchObject({ expression: '1d20+5', ruledMode: 'disadvantage', reasons: [{ label: 'Poisoned', effect: 'dis' }] });
    expect(out.purpose).toBe('Sword Attack (Normal, the rules say Disadvantage: Poisoned)');
  });

  it('manual: as without them', () => {
    expect(applyRollMode('1d20+5', 'Sword Attack', 'normal', 'FIFTH_EDITION', { ...poisoned, automation: { conditionsOnRolls: 'manual' } }))
      .toEqual({ expression: '1d20+5', purpose: 'Sword Attack' });
  });

  it('builds the conditions from a roll option, the sheet and the campaign', () => {
    const data = sheet({
      conditions: ['restrained'],
      savingThrows: { strength: { proficient: false, bonus: 0 }, dexterity: { proficient: false, bonus: 0 }, constitution: { proficient: false, bonus: 0 }, intelligence: { proficient: false, bonus: 0 }, wisdom: { proficient: false, bonus: 0 }, charisma: { proficient: false, bonus: 0 } },
      attacks: [{ name: 'Sword', attackBonus: 5 }],
    });
    const rolls = getCharacterRolls('FIFTH_EDITION', data);
    const dexSave = rolls.savingThrows.find((r) => r.ability === 'dexterity')!;
    expect(dexSave.kind).toBe('save');
    const ctx = rollConditionsOf(dexSave, data, { automation: {} });
    expect(applyRollMode(dexSave.expression, dexSave.purpose, 'normal', 'FIFTH_EDITION', ctx).ruledMode).toBe('disadvantage');
    expect(rolls.combat[0].kind).toBe('attack');
    expect(rollConditionsOf({}, data, null)).toBeUndefined();
  });
});
