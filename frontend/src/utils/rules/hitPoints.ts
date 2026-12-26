// This file holds material under the ORC License, beside CozyVTT's own code under the AGPL-3.0.
// See GAME_CONTENT_NOTICES.md for the notice and credits.

/**
 * rules/hitPoints.ts
 * Damage and healing on hit points that may carry temporary hit points.
 *
 * ---------------------------------------------------------------------------
 * DUPLICATED FILE — these two copies must stay byte-for-byte identical:
 *   frontend/src/utils/rules/hitPoints.ts
 *   backend/src/utils/rules/hitPoints.ts
 * ---------------------------------------------------------------------------
 * Same arrangement as rules/fifthEdition.ts beside it: a parity test in the backend
 * suite compares the two files and fails on any difference. Edit one, copy it
 * to the other.
 *
 * The server applies it to a character's sheet (the roster's damage buttons),
 * the token editor to a creature's hit points, so a character and a creature
 * take damage the same way.
 *
 * Rules: in 5E and Fantasy d20 damage takes temporary hit points first,
 * and only what is left comes off current hit points; healing restores current
 * hit points only, never temporary ones. Temporary hit points never add
 * together: a creature that already has some and is granted more keeps the
 * ones it has or takes the new ones. A Horror d100 sheet has no temporary
 * hit points: the open d100 rules give a character none of their own, so
 * its sheet keeps no pool a grant could add to.
 *
 * A buffer pool (Arcane Ward: effects/buffers.ts) meets damage before both:
 * it takes what it can, and only the rest reaches temporary hit points and
 * then current hit points. Healing never refills it.
 */

import { currentHpInPlay } from '../characterHp';

export interface HitPoints {
  current: number;
  max: number;
  temp: number;
}

/**
 * `hp` after a change of `delta`: negative is damage, positive healing.
 * Current hit points stay between 0 and the maximum; temporary hit points
 * fall to 0 once spent. What else `hp` holds stays (a companion's `owed`, companionGrowth.ts).
 */
export function applyHitPointChange(hp: HitPoints, delta: number): HitPoints {
  const temp = Math.max(0, hp.temp);
  const absorbed = delta < 0 ? Math.min(temp, -delta) : 0;
  return {
    ...hp,
    current: Math.max(0, Math.min(hp.max, hp.current + delta + absorbed)),
    temp: temp - absorbed,
  };
}

/**
 * A token's hit points after `change` (validators/tokens.ts TokenHpChange),
 * worked on the hit points stored now, so two changes made at once both count.
 */
export function applyTokenHpChange(hp: HitPoints, change: { delta: number } | { temp: number } | { current: number }): HitPoints {
  if ('delta' in change) return applyHitPointChange(hp, change.delta);
  if ('temp' in change) return { ...hp, temp: Math.max(0, change.temp) };
  return { ...hp, current: Math.max(0, Math.min(hp.max, change.current)) };
}

/**
 * The hit point maximum with the effects in force: the stored one plus
 * `bonus`, the sum of their `hpMax` bonuses (effects/evaluate.ts hpMaxBonus;
 * Aid: +5). Never below 0. The stored maximum itself never changes.
 */
export function effectiveMaxHitPoints(storedMax: number, bonus: number): number {
  return Math.max(0, storedMax + (Number.isFinite(bonus) ? bonus : 0));
}

/**
 * `hp` as the effects in force read it: the maximum raised by `bonus`
 * (effectiveMaxHitPoints), and current hit points no higher than that. With
 * the bonus an effect gave gone (Aid ended), the same call caps current hit
 * points at the stored maximum again. Temporary hit points are untouched.
 */
export function hitPointsWithMaxBonus(hp: HitPoints, bonus: number): HitPoints {
  const max = effectiveMaxHitPoints(hp.max, bonus);
  return { current: Math.min(hp.current, max), max, temp: hp.temp };
}

/**
 * `damage` (1 or more) meeting a buffer pool that has `left`: the pool takes
 * what it can, `through` is what goes on to temporary and current hit points.
 */
export function absorbIntoBuffer(left: number, damage: number): { absorbed: number; through: number } {
  const absorbed = Math.max(0, Math.min(Math.floor(left), damage));
  return { absorbed, through: damage - absorbed };
}

/** The most temporary hit points a grant may give, as a token's hit points are bounded. */
export const MAX_TEMPORARY_HIT_POINTS = 99_999;

/** The game systems whose sheets keep a pool of temporary hit points a grant can add to. */
const SYSTEMS_WITH_TEMPORARY_HIT_POINTS: readonly string[] = ['FIFTH_EDITION', 'FANTASY_D20'];

/** What a creature may end with when granted temporary hit points. */
export interface TemporaryHitPointGrant {
  /** The ones it has, when it has some and keeping them differs from taking the new ones; else null. */
  keep: number | null;
  /** The new ones, which replace any it has. */
  take: number;
}

/**
 * Temporary hit points `granted` to a creature that has `current`, by the
 * rules of `system`: never added together, so the creature ends with either
 * amount, whichever is chosen, and with the new one when it has none. Null in
 * a system whose sheet keeps no temporary hit points.
 */
export function grantTemporaryHitPoints(current: number, granted: number, system: string | null | undefined): TemporaryHitPointGrant | null {
  if (!system || !SYSTEMS_WITH_TEMPORARY_HIT_POINTS.includes(system)) return null;
  const held = Math.max(0, current);
  return { keep: held > 0 && held !== granted ? held : null, take: granted };
}

// ---------------------------------------------------------------------------
// Death saving throws (5E)
// ---------------------------------------------------------------------------
//
// SRD 5.1, "Death Saving Throws". The sheet stores only the two counters;
// dead and stable are read from them (deathSaveStatus), never stored.

/** A 5E sheet's death save counters, 0 to 3 each. */
export interface DeathSaves {
  successes: number;
  failures: number;
}

/** How far the table automates a rule (Campaign.automation). */
export type AutomationMode = 'auto' | 'suggest' | 'manual';

/** Campaign.automation.deathSaves; `auto` where the campaign never set it (the Rules tab's default). */
export function deathSavesMode(automation: unknown): AutomationMode {
  const mode = (automation as { deathSaves?: unknown } | null | undefined)?.deathSaves;
  return mode === 'suggest' || mode === 'manual' ? mode : 'auto';
}

/** The exhaustion level that kills (SRD 5.1, Exhaustion: level 6, "Death"; the 2024 levels end there too). */
export const EXHAUSTION_DEATH_LEVEL = 6;

/** Whether a sheet's exhaustion level is death's (6 or more). */
export function diedOfExhaustion(exhaustion: unknown): boolean {
  return typeof exhaustion === 'number' && Number.isFinite(exhaustion) && Math.trunc(exhaustion) >= EXHAUSTION_DEATH_LEVEL;
}

/** Three failures, or exhaustion 6 (`exhaustion`, the sheet's level): dead. Three successes (and not dead): stable. */
export function deathSaveStatus(saves: DeathSaves | null | undefined, exhaustion?: unknown): { dead: boolean; stable: boolean } {
  const dead = (saves?.failures ?? 0) >= 3 || diedOfExhaustion(exhaustion);
  return { dead, stable: !dead && (saves?.successes ?? 0) >= 3 };
}

/**
 * Whether healing cannot help this 5E sheet: exhaustion 6, or three failures at 0 hit points (deathSaveStatus). Counters
 * left at three above 0 hit points (a table that marks them by hand) kill nobody. SRD 5.1, "Damage and Healing": "A creature
 * that has died can't regain hit points until magic such as the revivify spell has restored it to life."
 */
export function sheetIsDead(sheet: unknown): boolean {
  const s = sheet as { hp?: { current?: unknown; maximum?: unknown } | null; deathSaves?: DeathSaves; exhaustionLevel?: unknown } | null | undefined;
  if (diedOfExhaustion(s?.exhaustionLevel)) return true;
  return (currentHpInPlay(s?.hp) ?? 1) <= 0 && deathSaveStatus(s?.deathSaves).dead;
}

/** What healing by a spell or an effect says of a dead creature, after its own name. */
export const DEAD_HEALS_NOTHING = 'heals nothing: a dead creature regains no hit points';

/** What a player who heals a dead character is told. */
export const DEAD_NOT_HEALED = 'This character is dead: healing does not bring it back. The DM can revive it.';

/** Whether a sheet with these hit points and counters makes death saves: at 0, neither dead (exhaustion 6 included) nor stable. */
export function makesDeathSave(hp: { current?: unknown; maximum?: unknown; form?: unknown } | null | undefined, saves: DeathSaves | null | undefined, exhaustion?: unknown): boolean {
  // In a form (Wild Shape, Polymorph) its hit points are the ones in play: none is made while it stands (characterHp.ts).
  if (typeof hp?.maximum !== 'number' || currentHpInPlay(hp) !== 0) return false;
  const { dead, stable } = deathSaveStatus(saves, exhaustion);
  return !dead && !stable;
}

/**
 * Whether a creature is bloodied: above 0 hit points and at half its maximum or fewer (the campaign's
 * `rules.bloodied` marker; bloodiedShown). Temporary hit points do not count.
 */
export function isBloodied(hp: { current?: unknown; max?: unknown; maximum?: unknown } | null | undefined): boolean {
  const max = typeof hp?.max === 'number' ? hp.max : hp?.maximum;
  if (typeof hp?.current !== 'number' || typeof max !== 'number' || max <= 0) return false;
  return hp.current > 0 && hp.current * 2 <= max;
}

/** Whether the campaign shows the Bloodied marker (Campaign.rules.bloodied, off in the 2014 preset) and the creature is bloodied. */
export function bloodiedShown(rules: unknown, hp: Parameters<typeof isBloodied>[0]): boolean {
  return (rules as { bloodied?: unknown } | null | undefined)?.bloodied === true && isBloodied(hp);
}

/** Why the counters change. */
export type DeathSaveReason = 'damage' | 'critical' | 'healed' | 'nat1' | 'failure' | 'success' | 'nat20' | 'stabilized';

/** What a hit point change or a death save does to the counters. */
export interface DeathSaveChange {
  /** The counters the rules give. */
  proposed: DeathSaves;
  reason: DeathSaveReason;
  /** Stored (`auto`, and every roll), or only proposed (`suggest`). */
  applied: boolean;
  /** Read from `proposed`. */
  dead: boolean;
  stable: boolean;
  /** A natural 20: the creature regains 1 hit point. */
  regainsHitPoint?: boolean;
}

const counters = (saves: DeathSaves | null | undefined): DeathSaves => ({
  successes: Math.min(3, Math.max(0, saves?.successes ?? 0)),
  failures: Math.min(3, Math.max(0, saves?.failures ?? 0)),
});

const change = (proposed: DeathSaves, reason: DeathSaveReason, applied: boolean, regainsHitPoint = false): DeathSaveChange => ({
  proposed, reason, applied, ...deathSaveStatus(proposed), ...(regainsHitPoint && { regainsHitPoint }),
});

/**
 * What a change of current hit points from `before` to `after` does to the
 * counters, or null when it does nothing (or the mode is `manual`).
 * `damageThrough` is the damage that got past temporary hit points: damage
 * they absorb whole is no failure.
 *
 * - Damage at 0 hit points is one failure, two for a critical hit (only when
 *   the caller says it was one). A stable creature that takes damage stops
 *   being stable, so its successes start over. A dead one changes no more.
 * - Healing from 0 to above it resets both counters.
 * - Dropping to 0 from above it is no failure.
 */
export function deathSavesAfterHitPoints(
  hp: { before: number; after: number; damageThrough: number },
  saves: DeathSaves | null | undefined,
  mode: AutomationMode,
  critical = false,
): DeathSaveChange | null {
  if (mode === 'manual') return null;
  const now = counters(saves);
  if (hp.before <= 0 && hp.after > 0) {
    if (now.successes === 0 && now.failures === 0) return null;
    return change({ successes: 0, failures: 0 }, 'healed', mode === 'auto');
  }
  if (hp.before <= 0 && hp.after <= 0 && hp.damageThrough > 0) {
    const { dead, stable } = deathSaveStatus(now);
    if (dead) return null;
    const proposed = { successes: stable ? 0 : now.successes, failures: Math.min(3, now.failures + (critical ? 2 : 1)) };
    return change(proposed, critical ? 'critical' : 'damage', mode === 'auto');
  }
  return null;
}

/**
 * A death saving throw of `d20` (the die alone, 1 to 20): a natural 1 is two
 * failures, 2 to 9 one, 10 to 19 one success, a natural 20 regains 1 hit
 * point and resets both counters. The same for a roll the app made and one
 * rolled by hand. A roll is always applied: rolling it is the choice.
 * `bonus` is what features add to a saving throw (Stone of Good Luck): it counts
 * towards the 10 that makes a success, and never changes a natural 1 or 20.
 */
export function deathSaveRoll(saves: DeathSaves | null | undefined, d20: number, bonus = 0): DeathSaveChange {
  if (!Number.isInteger(d20) || d20 < 1 || d20 > 20) throw new RangeError('A death save is a d20: a whole number from 1 to 20.');
  const now = counters(saves);
  if (d20 === 20) return change({ successes: 0, failures: 0 }, 'nat20', true, true);
  if (d20 + bonus >= 10 && d20 > 1) return change({ ...now, successes: Math.min(3, now.successes + 1) }, 'success', true);
  return change({ ...now, failures: Math.min(3, now.failures + (d20 === 1 ? 2 : 1)) }, d20 === 1 ? 'nat1' : 'failure', true);
}

/**
 * A dying creature made stable by something other than three successes: a
 * successful DC 10 Wisdom (Medicine) check, Spare the Dying, a Healer's Kit.
 * Both counters start over, as they do when a creature becomes stable. Null
 * for a creature that is dead or already stable. Applied by the caller:
 * the helper only says what the counters become.
 */
export function stabilize(saves: DeathSaves | null | undefined): DeathSaveChange | null {
  const { dead, stable } = deathSaveStatus(saves);
  return dead || stable ? null : change({ successes: 3, failures: 0 }, 'stabilized', true);
}
