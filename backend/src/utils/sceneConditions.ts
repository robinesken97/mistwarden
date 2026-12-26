// Added for Mistwarden on 2026-12-26.
/**
 * The conditions of a scene (`Map.sceneConditions`): a short list of the DM's own words, each with what it does to rolls.
 * There is no table of weather behind it: the DM names it and picks the effects.
 *
 * An entry with `shown: false` is the DM's alone: no player is sent it, no public roll counts it.
 */

import { SceneConditionsSchema, type SceneCondition, type SceneEffect } from '../validators/maps';

/** The stored list; none for a value that cannot be read. */
export function readSceneConditions(stored: unknown): SceneCondition[] {
  const parsed = SceneConditionsSchema.safeParse(stored);
  return parsed.success ? parsed.data : [];
}

/** An entry as a player is sent it. */
export type SceneConditionShown = Omit<SceneCondition, 'shown'>;

/** The list as one member is sent it: the GM's as stored, anyone else's the entries shown and not that others are not. */
export function sceneConditionsSentTo(role: string | undefined, stored: unknown): SceneCondition[] | SceneConditionShown[] {
  const all = readSceneConditions(stored);
  return role === 'GM' ? all : all.filter((c) => c.shown).map(({ id, label, effects }) => ({ id, label, effects }));
}

/** Whether players are sent another list after a change than before it. */
export const sceneChangeReachesPlayers = (before: unknown, after: unknown): boolean =>
  JSON.stringify(sceneConditionsSentTo('PLAYER', before)) !== JSON.stringify(sceneConditionsSentTo('PLAYER', after));

/** The entries with this effect. */
export const sceneWith = (stored: unknown, effect: SceneEffect): SceneCondition[] => readSceneConditions(stored).filter((c) => c.effects.includes(effect));

// ── Saves every so many minutes ──

const sameSave = (a: SceneCondition['save'], b: SceneCondition['save']): boolean =>
  a?.ability === b?.ability && a?.dc === b?.dc && a?.everyMinutes === b?.everyMinutes;

/** A list with every count of minutes at its start: 0 with a save, none without. For a copy and an import. */
export const fromZero = (list: readonly SceneCondition[]): SceneCondition[] =>
  list.map(({ passedMinutes: _count, ...c }) => (c.save ? { ...c, passedMinutes: 0 } : c));

/** A list the DM sends, with the minutes stored for the entry of the same id and save: never those sent. A changed save starts at 0. */
export function keptMinutes(stored: unknown, sent: readonly SceneCondition[]): SceneCondition[] {
  const before = new Map(readSceneConditions(stored).map((c) => [c.id, c]));
  return fromZero(sent).map((c) => (c.save && sameSave(before.get(c.id)?.save, c.save) ? { ...c, passedMinutes: before.get(c.id)!.passedMinutes ?? 0 } : c));
}

/** An entry with saves due, and how many. */
export interface SavesDue { label: string; save: NonNullable<SceneCondition['save']>; saves: number }

/** The list after these minutes, each entry's rest kept for the next time, and the saves that came due. */
export function passSceneMinutes(list: readonly SceneCondition[], minutes: number): { list: SceneCondition[]; due: SavesDue[] } {
  const due: SavesDue[] = [];
  const after = list.map((c) => {
    if (!c.save) return c;
    const passed = (c.passedMinutes ?? 0) + minutes;
    const saves = Math.floor(passed / c.save.everyMinutes);
    if (saves > 0) due.push({ label: c.label, save: c.save, saves });
    return { ...c, passedMinutes: passed % c.save.everyMinutes };
  });
  return { list: after, due };
}
