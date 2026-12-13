// Added for Mistwarden on 2026-12-13.
/**
 * Regression guard for the buffer pool in the sheet's own damage move: a
 * sheet WITHOUT a buffer pool comes out of `changeHitPoints` and
 * `changeHitPointsWithDeathSaves` exactly as before, whatever the campaign's
 * `effects` setting says (`manual` is the old behaviour, anything else lets
 * pools act). A stored sheet is run through the server's damage path in
 * backend websocket/__tests__/hpBufferRegression.integration.test.ts.
 */

import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { Effect } from '../rules/effects';
import { changeHitPoints, changeHitPointsWithDeathSaves } from '../sheetMechanics';

type Sheet = FifthEditionCharacterData;
const score = { score: 10, modifier: 0 };
const base = (hp: { maximum: number; current: number; temporary: number }, extra: Partial<Sheet> = {}): Sheet => ({
  characterName: 'Plain', class: 'Fighter', level: 3, race: 'Human', proficiencyBonus: 2,
  stats: { strength: score, dexterity: score, constitution: score, intelligence: score, wisdom: score, charisma: score },
  hp, ...extra,
});

const settings: Array<[string, unknown]> = [['no setting', null], ['auto', { effects: 'auto', deathSaves: 'auto' }], ['manual', { effects: 'manual', deathSaves: 'auto' }]];

/** The same change under every setting must give one sheet. */
function sameUnderEverySetting(sheet: Sheet, kind: 'damage' | 'heal', amount: number, critical = false) {
  const results = settings.map(([, automation]) => changeHitPointsWithDeathSaves(sheet, kind, amount, automation ?? { deathSaves: 'auto' }, critical));
  for (const r of results) expect(r).toEqual(results[results.length - 1]);
  expect(changeHitPoints(sheet, kind, amount, true)).toEqual(changeHitPoints(sheet, kind, amount, false));
  return results[0];
}

describe('a sheet without a buffer pool', () => {
  it.each([
    ['damage inside the temporary hit points', { maximum: 20, current: 10, temporary: 5 }, 'damage', 3, { current: 10, temporary: 2 }],
    ['damage past the temporary hit points', { maximum: 20, current: 10, temporary: 5 }, 'damage', 8, { current: 7, temporary: 0 }],
    ['damage past everything', { maximum: 20, current: 10, temporary: 5 }, 'damage', 30, { current: 0, temporary: 0 }],
    ['healing leaves temporary hit points', { maximum: 20, current: 10, temporary: 5 }, 'heal', 4, { current: 14, temporary: 5 }],
    ['healing stops at the maximum', { maximum: 20, current: 10, temporary: 5 }, 'heal', 99, { current: 20, temporary: 5 }],
  ] as const)('%s', (_name, hp, kind, amount, expected) => {
    const { sheet, deathSave } = sameUnderEverySetting(base({ ...hp }), kind, amount);
    expect(sheet.hp).toMatchObject(expected);
    expect(deathSave).toBeNull();
  });

  it('death saves: a failure at 0, two for a critical hit, a reset on healing', () => {
    const down = base({ maximum: 20, current: 0, temporary: 0 }, { deathSaves: { successes: 1, failures: 0 } });
    expect(sameUnderEverySetting(down, 'damage', 4).sheet.deathSaves).toEqual({ successes: 1, failures: 1 });
    expect(sameUnderEverySetting(down, 'damage', 4, true).sheet.deathSaves).toEqual({ successes: 1, failures: 2 });
    expect(sameUnderEverySetting(down, 'heal', 3).sheet.deathSaves).toEqual({ successes: 0, failures: 0 });
  });

  it('damage the temporary hit points take whole owes no death save', () => {
    const down = base({ maximum: 20, current: 0, temporary: 6 }, { deathSaves: { successes: 0, failures: 1 } });
    expect(sameUnderEverySetting(down, 'damage', 4).sheet.deathSaves).toEqual({ successes: 0, failures: 1 });
  });
});

// RES (effects/res.ts): the defenses act on a typed hit before the buffer pools, temporary hit points and hit points.
describe('resistance, immunity and vulnerability in the damage path', () => {
  const tiefling = (hp: { maximum: number; current: number; temporary: number }, extra: Partial<Sheet> = {}) => base(hp, { race: 'Tiefling', featuresAndTraits: [{ name: 'Hellish Resistance' }], ...extra });
  const ward = (used = 0) => ({ name: 'Arcane Ward', pool: { max: 10, used, recharge: 'long' as const }, effects: [{ name: 'Arcane Ward', source: { kind: 'feature' as const, name: 'Arcane Ward' }, modifiers: [{ kind: 'absorb' as const }] }] });
  const curse = { id: 'c', name: 'Curse', modifiers: [{ kind: 'resist', damage: ['fire'], level: 'vulnerability' }] } as never;
  const hit = (sheet: Sheet, amount: number, type: string | undefined, automation: unknown = { deathSaves: 'auto' }, magical?: boolean) =>
    changeHitPointsWithDeathSaves(sheet, 'damage', amount, automation, false, { type: type as 'fire' | undefined, magical });
  const hp = { maximum: 30, current: 20, temporary: 5 };

  it('resistance halves the damage before temporary hit points: 9 fire is 4, and temporary hit points take it', () => {
    const out = hit(tiefling(hp), 9, 'fire');
    expect(out.sheet.hp).toMatchObject({ current: 20, temporary: 1 });
    expect(out.defense).toMatchObject({ level: 'resistance', amount: 4, sources: ['Hellish Resistance'] });
  });

  it('resistance halves the damage before a buffer pool: 12 fire is 6, and the ward takes all of it', () => {
    const sheet = tiefling(hp, { featuresAndTraits: [{ name: 'Hellish Resistance' }, ward()] });
    const out = hit(sheet, 12, 'fire');
    expect(out.sheet.hp).toMatchObject({ current: 20, temporary: 5 });
    expect((out.sheet.featuresAndTraits as Array<{ pool?: { used: number } }>)[1].pool?.used).toBe(6);
  });

  it('immunity takes everything: no hit points lost, nothing spent, no death save at 0 hit points', () => {
    const immune = base({ maximum: 30, current: 0, temporary: 0 }, { classes: [{ name: 'Monk', level: 10 }] as never, deathSaves: { successes: 0, failures: 1 }, featuresAndTraits: [ward()] });
    const out = hit(immune, 12, 'poison');
    expect(out.defense).toMatchObject({ level: 'immunity', amount: 0 });
    expect(out.sheet).toBe(immune);
    expect(out.deathSave).toBeNull();
  });

  it('vulnerability doubles the damage', () => {
    const out = hit(base(hp, { activeEffects: [curse] as never }), 4, 'fire');
    expect(out.defense).toMatchObject({ level: 'vulnerability', amount: 8 });
    expect(out.sheet.hp).toMatchObject({ current: 17, temporary: 0 });
  });

  it('a resistance and a vulnerability together halve the damage (rounded down) and double it: 7 is 3, then 6', () => {
    const out = hit(tiefling(hp, { activeEffects: [curse] as never }), 7, 'fire');
    expect(out.defense).toMatchObject({ level: 'both', amount: 6 });
    expect(out.sheet.hp).toMatchObject({ current: 19, temporary: 0 });
  });

  it('damage that names no type is never changed, and neither is damage of a type the sheet does not resist', () => {
    const sheet = tiefling(hp);
    const plain = changeHitPointsWithDeathSaves(sheet, 'damage', 9, { deathSaves: 'auto' });
    expect(hit(sheet, 9, undefined)).toEqual(plain);
    expect(plain.defense).toBeNull();
    expect(hit(sheet, 9, 'cold').sheet).toEqual(plain.sheet);
    expect(hit(sheet, 9, 'cold').defense).toBeNull();
  });

  it('a nonmagical resistance holds against a nonmagical hit only', () => {
    const skin = base(hp, { activeEffects: [{ id: 's', name: 'Stoneskin' }] as never });
    expect(hit(skin, 8, 'slashing').sheet.hp).toMatchObject({ current: 20, temporary: 1 });
    expect(hit(skin, 8, 'slashing', undefined, true).sheet.hp).toMatchObject({ current: 17, temporary: 0 });
  });

  it("with the campaign's effects manual the damage goes in as typed and the defense is only said", () => {
    const out = hit(tiefling(hp), 9, 'fire', { effects: 'manual', deathSaves: 'auto' });
    expect(out.sheet.hp).toMatchObject({ current: 16, temporary: 0 });
    expect(out.defense).toMatchObject({ level: 'resistance', amount: 4 });
  });

  it("the table's effects on the creature count", () => {
    const energy: Effect = { name: 'Protection from Energy (fire)', source: { kind: 'spell', name: 'Protection from Energy' }, modifiers: [{ kind: 'resist', damage: ['fire'], level: 'resistance' }] };
    const out = changeHitPointsWithDeathSaves(base(hp), 'damage', 9, { deathSaves: 'auto' }, false, { type: 'fire', applied: [energy] });
    expect(out.sheet.hp).toMatchObject({ current: 20, temporary: 1 });
  });

  it('healing and temporary hit points ignore the type', () => {
    expect(changeHitPointsWithDeathSaves(tiefling(hp), 'heal', 4, { deathSaves: 'auto' }, false, { type: 'fire' }).sheet.hp).toMatchObject({ current: 24 });
    expect(changeHitPointsWithDeathSaves(tiefling(hp), 'temp', 9, { deathSaves: 'auto' }, false, { type: 'fire' }).sheet.hp).toMatchObject({ temporary: 9 });
  });
});
