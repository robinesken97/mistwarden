// Modified for Mistwarden on 2026-12-26: comments and test wording name the app Mistwarden.
/**
 * Damage and healing with temporary hit points (rules/hitPoints.ts), which the
 * server applies to characters and the token editor to creatures.
 */

import { readFileSync } from 'fs';
import path from 'path';
import {
  applyHitPointChange,
  grantTemporaryHitPoints,
  deathSavesAfterHitPoints,
  deathSaveRoll,
  deathSaveStatus,
  deathSavesMode,
} from '../hitPoints';
import { RETIRED_GAME_SYSTEM } from '../../../__tests__/helpers/retiredGameSystem';

describe('applyHitPointChange', () => {
  it('takes damage off temporary hit points first', () => {
    expect(applyHitPointChange({ current: 20, max: 30, temp: 8 }, -5)).toEqual({ current: 20, max: 30, temp: 3 });
  });

  it('takes what the temporary hit points cannot absorb off current hit points, and drops them', () => {
    expect(applyHitPointChange({ current: 20, max: 30, temp: 3 }, -5)).toEqual({ current: 18, max: 30, temp: 0 });
  });

  it('heals current hit points only, up to the maximum', () => {
    expect(applyHitPointChange({ current: 28, max: 30, temp: 8 }, 5)).toEqual({ current: 30, max: 30, temp: 8 });
  });

  it('stops current hit points at 0', () => {
    expect(applyHitPointChange({ current: 4, max: 30, temp: 0 }, -10)).toEqual({ current: 0, max: 30, temp: 0 });
  });

  it('reads negative temporary hit points as none', () => {
    expect(applyHitPointChange({ current: 10, max: 30, temp: -2 }, -1)).toEqual({ current: 9, max: 30, temp: 0 });
  });

});

describe('grantTemporaryHitPoints', () => {
  // Checked against the SRD 5.1 and the Fantasy d20 rules: temporary hit
  // points never add together, and a creature that already has some keeps
  // them or takes the new ones.
  it.each(['FIFTH_EDITION', 'FANTASY_D20'])('in %s offers keeping what a creature has or taking the new ones, never both added', (system) => {
    expect(grantTemporaryHitPoints(10, 12, system)).toEqual({ keep: 10, take: 12 });
    expect(grantTemporaryHitPoints(10, 4, system)).toEqual({ keep: 10, take: 4 });
  });

  it('offers no choice to a creature with none, or with as many as it is granted', () => {
    expect(grantTemporaryHitPoints(0, 12, 'FIFTH_EDITION')).toEqual({ keep: null, take: 12 });
    expect(grantTemporaryHitPoints(12, 12, 'FANTASY_D20')).toEqual({ keep: null, take: 12 });
  });

  it('reads negative temporary hit points as none', () => {
    expect(grantTemporaryHitPoints(-3, 5, 'FIFTH_EDITION')).toEqual({ keep: null, take: 5 });
  });

  // A Horror d100 sheet keeps no temporary hit points a grant could add
  // to, and a campaign with no game system, or one the app no longer
  // supports, has no rule to follow.
  it.each(['HORROR_D100', RETIRED_GAME_SYSTEM, null, undefined])('is null in %s, whose sheet keeps none', (system) => {
    expect(grantTemporaryHitPoints(0, 5, system)).toBeNull();
  });
});

describe('death saves after a hit point change', () => {
  const at0 = (damageThrough: number) => ({ before: 0, after: 0, damageThrough });

  it('adds one failure for damage at 0 hit points, two for a critical hit', () => {
    expect(deathSavesAfterHitPoints(at0(3), { successes: 1, failures: 0 }, 'auto')).toMatchObject({ proposed: { successes: 1, failures: 1 }, reason: 'damage', applied: true });
    expect(deathSavesAfterHitPoints(at0(3), { successes: 1, failures: 0 }, 'auto', true)).toMatchObject({ proposed: { successes: 1, failures: 2 }, reason: 'critical' });
  });

  it('marks the third failure dead, and a dead creature changes no more', () => {
    expect(deathSavesAfterHitPoints(at0(1), { successes: 0, failures: 2 }, 'auto')).toMatchObject({ proposed: { failures: 3 }, dead: true, stable: false });
    expect(deathSavesAfterHitPoints(at0(9), { successes: 0, failures: 3 }, 'auto')).toBeNull();
    expect(deathSavesAfterHitPoints(at0(1), { successes: 0, failures: 2 }, 'auto', true)?.proposed.failures).toBe(3);
  });

  it('ends stability: a stable creature that takes damage starts its successes over', () => {
    expect(deathSavesAfterHitPoints(at0(2), { successes: 3, failures: 1 }, 'auto')).toMatchObject({ proposed: { successes: 0, failures: 2 }, stable: false });
  });

  it('counts no failure for damage temporary hit points absorb whole, nor for dropping to 0 from above', () => {
    expect(deathSavesAfterHitPoints(at0(0), { successes: 0, failures: 0 }, 'auto')).toBeNull();
    expect(deathSavesAfterHitPoints({ before: 5, after: 0, damageThrough: 9 }, { successes: 0, failures: 0 }, 'auto')).toBeNull();
  });

  it('resets both counters on healing above 0, and nothing when they are already 0', () => {
    expect(deathSavesAfterHitPoints({ before: 0, after: 4, damageThrough: 0 }, { successes: 2, failures: 2 }, 'auto')).toMatchObject({ proposed: { successes: 0, failures: 0 }, reason: 'healed', applied: true });
    expect(deathSavesAfterHitPoints({ before: 0, after: 4, damageThrough: 0 }, { successes: 0, failures: 0 }, 'auto')).toBeNull();
    expect(deathSavesAfterHitPoints({ before: 3, after: 8, damageThrough: 0 }, { successes: 1, failures: 1 }, 'auto')).toBeNull();
  });

  it('only proposes in suggest mode, and does nothing in manual mode', () => {
    expect(deathSavesAfterHitPoints(at0(3), { successes: 0, failures: 0 }, 'suggest')).toMatchObject({ proposed: { failures: 1 }, applied: false });
    expect(deathSavesAfterHitPoints(at0(3), { successes: 0, failures: 0 }, 'manual')).toBeNull();
    expect(deathSavesAfterHitPoints({ before: 0, after: 4, damageThrough: 0 }, { successes: 2, failures: 2 }, 'manual')).toBeNull();
  });

  it('reads the mode as the Rules tab defaults it: auto where never set', () => {
    expect(deathSavesMode({})).toBe('auto');
    expect(deathSavesMode(null)).toBe('auto');
    expect(deathSavesMode({ deathSaves: 'suggest' })).toBe('suggest');
    expect(deathSavesMode({ deathSaves: 'manual' })).toBe('manual');
    expect(deathSavesMode({ deathSaves: 'nonsense' })).toBe('auto');
  });
});

describe('a death saving throw', () => {
  const none = { successes: 0, failures: 0 };
  it.each([
    [1, { successes: 0, failures: 2 }, 'nat1'],
    [2, { successes: 0, failures: 1 }, 'failure'],
    [9, { successes: 0, failures: 1 }, 'failure'],
    [10, { successes: 1, failures: 0 }, 'success'],
    [19, { successes: 1, failures: 0 }, 'success'],
  ])('a d20 of %i gives %o', (d20, proposed, reason) => {
    expect(deathSaveRoll(none, d20)).toMatchObject({ proposed, reason, applied: true });
  });

  it('on a natural 20 regains 1 hit point and resets both counters', () => {
    expect(deathSaveRoll({ successes: 2, failures: 2 }, 20)).toEqual({ proposed: { successes: 0, failures: 0 }, reason: 'nat20', applied: true, dead: false, stable: false, regainsHitPoint: true });
  });

  it('is stable at the third success and dead at the third failure, a natural 1 included', () => {
    expect(deathSaveRoll({ successes: 2, failures: 1 }, 12)).toMatchObject({ stable: true, dead: false });
    expect(deathSaveRoll({ successes: 1, failures: 2 }, 1)).toMatchObject({ proposed: { successes: 1, failures: 3 }, dead: true });
  });

  it('refuses anything but a d20', () => {
    for (const d20 of [0, 21, 2.5, Number.NaN]) expect(() => deathSaveRoll(none, d20)).toThrow(RangeError);
  });

  it('reads dead and stable off the counters', () => {
    expect(deathSaveStatus(undefined)).toEqual({ dead: false, stable: false });
    expect(deathSaveStatus({ successes: 3, failures: 3 })).toEqual({ dead: true, stable: false });
  });
});

describe('the rules file', () => {
  // The roster's buttons and the token editor must not disagree on a hit.
  it('is byte-for-byte identical to frontend/src/utils/rules/hitPoints.ts', () => {
    const backendCopy = readFileSync(path.resolve(__dirname, '../hitPoints.ts'), 'utf8');
    const frontendCopy = readFileSync(path.resolve(__dirname, '../../../../../frontend/src/utils/rules/hitPoints.ts'), 'utf8');
    expect(backendCopy).toBe(frontendCopy);
  });
});
