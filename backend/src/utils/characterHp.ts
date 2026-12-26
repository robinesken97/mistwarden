/**
 * Character HP extraction utility
 * Extracts { current, max, temp } from character sheet data, and a form's
 * { current, max } beside them while the character is in one (Wild Shape, Polymorph),
 * in a game-system-aware way, since each system stores HP differently.
 *
 * Duplicated verbatim in `frontend/src/utils/` and `backend/src/utils/`, and
 * pinned byte-for-byte by a parity test. Both ends have to agree: the server
 * computes the campaign roster's HP and the live `character.hp.updated`
 * broadcast, while the client renders the roster cards and the HP bars drawn on
 * map tokens. A difference between the two would show one number on the sheet
 * and a different one on the map.
 */

import { sheetIsDead } from './rules/hitPoints';

export interface CharacterHpInfo {
  current: number;
  max: number;
  temp: number;
  /** In a form (Wild Shape, Polymorph): the form's hit points, the ones in play; `current` and `max` are then the character's own, kept. */
  form?: { current: number; max: number };
  /** Set where the sheet says it is dead (rules/hitPoints.ts sheetIsDead): told with the hit points, to whoever is sent those. */
  dead?: boolean;
}

export function extractCharacterHp(
  gameSystem: string | null,
  data: Record<string, unknown> | null | undefined
): CharacterHpInfo | null {
  if (!data || !gameSystem) return null;

  switch (gameSystem) {
    case 'FIFTH_EDITION':
    case 'FANTASY_D20': {
      const hp = record(data.hp);
      const own = readHp(hp, false);
      // Only beside hit points of the character's own: a form sits on top of them.
      const form = hp && readFormHp(hp.form);
      if (!own) return null;
      const dead = gameSystem === 'FIFTH_EDITION' && sheetIsDead(data);
      return { ...own, ...(form && { form }), ...(dead && { dead }) };
    }
    case 'HORROR_D100':
      // Horror d100 keeps hit points in a block of their own, and has no
      // temporary hit points.
      return readHp(record(data.hitPoints), true);
    default:
      return null;
  }
}

/**
 * Whether two readings describe the same hit points.
 *
 * Used to decide whether a sheet save is worth broadcasting: the roster and
 * every token HP bar re-render on that event, and most saves do not touch HP.
 */
export function sameCharacterHp(
  a: CharacterHpInfo | null,
  b: CharacterHpInfo | null
): boolean {
  if (a === null || b === null) return a === b;
  return a.current === b.current && a.max === b.max && a.temp === b.temp
    && a.form?.current === b.form?.current && a.form?.max === b.form?.max && a.dead === b.dead;
}

/**
 * The hit points in play: a form's while the character is in one (the
 * character's own are kept under it), else its own. Temporary hit points are
 * the character's either way: damage takes them before the form's
 * (backend websocket/handlers/characters.ts applyHpDelta). What a bar, its
 * numbers and the party overview show.
 */
export function hpInPlay(hp: CharacterHpInfo): { current: number; max: number; temp: number } {
  return hp.form ? { current: hp.form.current, max: hp.form.max, temp: hp.temp } : { current: hp.current, max: hp.max, temp: hp.temp };
}

/**
 * A form's hit points as a 5E sheet keeps them in `hp.form` (`{ current,
 * maximum }` among its other fields), or null. Only the numbers: what the form
 * is (its creature, name, source) is not hit points and goes nowhere from here.
 * A form with no current or no positive maximum is none, here and for damage
 * (backend services/transform.ts formOf): the sheet's schema allows neither.
 */
export function readFormHp(value: unknown): { current: number; max: number } | null {
  const form = record(value);
  const max = form?.maximum;
  if (!form || typeof form.current !== 'number' || typeof max !== 'number' || !(max > 0)) return null;
  return { current: form.current, max };
}

/**
 * The current hit points in play of a sheet's hit point block (`hp`): a
 * form's while the character is in one, else its own; null where it keeps no
 * current. What 0 hit points is read from: a death save, an aura's holder, a
 * hook that runs at 0 (SRD 5.1 Polymorph: the target "assumes the hit points
 * of its new form").
 */
export function currentHpInPlay(hp: unknown): number | null {
  const block = record(hp);
  if (!block) return null;
  const form = readFormHp(block.form);
  if (form) return form.current;
  return typeof block.current === 'number' ? block.current : null;
}

/** Narrow an unknown value to an indexable record, or null. */
function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

/**
 * Read `{ maximum, current, temporary }` off an HP block.
 *
 * Returns null unless `maximum` is a positive number, which is what tells a
 * sheet that has HP from one that simply has the field present — an unfilled
 * sheet stores zero, and a bar drawn against a maximum of zero is meaningless.
 * `current` falls back to full, and temporary hit points to none.
 */
function readHp(hp: Record<string, unknown> | null, ignoreTemporary: boolean): CharacterHpInfo | null {
  if (!hp) return null;
  const max = hp.maximum;
  // `!(max > 0)` rather than `max <= 0`: the two differ on NaN, which fails
  // every comparison. Inverting the guard to `<= 0` would let NaN through and
  // return a bar with a NaN maximum.
  if (typeof max !== 'number' || !(max > 0)) return null;
  return {
    current: typeof hp.current === 'number' ? hp.current : max,
    max,
    temp: !ignoreTemporary && typeof hp.temporary === 'number' ? hp.temporary : 0,
  };
}
