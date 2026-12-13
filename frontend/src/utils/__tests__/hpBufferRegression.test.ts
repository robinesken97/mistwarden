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
