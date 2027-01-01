// Added for Mistwarden on 2026-12-26.
/**
 * The conditions of a scene (`Map.sceneConditions`): a short list of the DM's own words, each with what it does to rolls.
 * There is no table of weather behind it: the DM names it and picks the effects.
 *
 * An entry with `shown: false` is the DM's alone: no player is sent it, no public roll counts it.
 */

import { SceneConditionsSchema, SCENE_HAZARDS, type SceneCondition, type SceneEffect, type SceneHazard } from '../validators/maps';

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

/** What an effect does besides its own name: a strong wind hinders shots and hearing, extreme heat is hot weather. */
const ALSO: Partial<Record<SceneEffect, readonly SceneEffect[]>> = {
  rangedDisadvantage: ['strongWind'], hearingPerceptionDisadvantage: ['strongWind'], hotWeather: ['extremeHeat'],
};

/** The entries with this effect. */
export const sceneWith = (stored: unknown, effect: SceneEffect): SceneCondition[] =>
  readSceneConditions(stored).filter((c) => [effect, ...(ALSO[effect] ?? [])].some((e) => c.effects.includes(e)));

/** The extreme heat or cold of an entry, if any. */
export const hazardOf = (c: Pick<SceneCondition, 'effects'>): SceneHazard | undefined => SCENE_HAZARDS.find((h) => c.effects.includes(h));

// ── Saves every so many minutes ──

const sameSave = (a: SceneCondition['save'], b: SceneCondition['save']): boolean =>
  a?.ability === b?.ability && a?.dc === b?.dc && a?.everyMinutes === b?.everyMinutes;

/** A list with every count of minutes at its start: 0 with a save, none without. For a copy and an import. */
export const fromZero = (list: readonly SceneCondition[]): SceneCondition[] =>
  list.map(({ passedMinutes: _count, ...c }) => (c.save || hazardOf(c) ? { ...c, passedMinutes: 0 } : c));

/** A list the DM sends, with the minutes stored for the entry of the same id and save: never those sent. A changed save starts at 0. */
export function keptMinutes(stored: unknown, sent: readonly SceneCondition[]): SceneCondition[] {
  const before = new Map(readSceneConditions(stored).map((c) => [c.id, c]));
  return fromZero(sent).map((c) => {
    const was = before.get(c.id);
    const same = was && (c.save ? sameSave(was.save, c.save) : !!hazardOf(c) && hazardOf(c) === hazardOf(was));
    return same ? { ...c, passedMinutes: was.passedMinutes ?? 0 } : c;
  });
}

/** An entry with saves due, and how many. */
export interface SavesDue { label: string; save: NonNullable<SceneCondition['save']>; saves: number }

/** Hours of extreme heat or cold that came due: the `from`th to the `to`th since it set in. */
export interface HoursDue { label: string; shown: boolean; hazard: SceneHazard; from: number; to: number }

/** The hours the list's extreme heat and cold fill with these minutes; their whole time is kept, as the heat's DC grows by it. */
export function passHazardHours(list: readonly SceneCondition[], minutes: number): { list: SceneCondition[]; hours: HoursDue[] } {
  const hours: HoursDue[] = [];
  const after = list.map((c) => {
    const hazard = hazardOf(c);
    if (!hazard) return c;
    const before = c.passedMinutes ?? 0;
    const passed = before + minutes;
    const [from, to] = [Math.floor(before / 60) + 1, Math.floor(passed / 60)];
    if (to >= from) hours.push({ label: c.label, shown: c.shown, hazard, from, to });
    return { ...c, passedMinutes: passed };
  });
  return { list: after, hours };
}

/** The DC of an hour: 10 against the cold; against the heat 5, 1 higher for each hour after the first. */
export const hazardDc = (hazard: SceneHazard, hour: number): number => (hazard === 'extremeCold' ? 10 : 4 + hour);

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
