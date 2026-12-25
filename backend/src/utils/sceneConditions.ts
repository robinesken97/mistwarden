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
