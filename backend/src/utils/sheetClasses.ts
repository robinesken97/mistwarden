import { normaliseGameSystem } from '../legacy/gameSystemAliases';
import { sheetClassLevels } from './rules/fifthEdition';

/** A 5E sheet's classes by name and level, and the levels' sum, for a list's rows; nothing for a sheet without a class or another system's. */
export function classesOf(gameSystem: string | null, data: unknown): { classes?: Array<{ name: string; level: number }>; level?: number } {
  if (normaliseGameSystem(gameSystem) !== 'FIFTH_EDITION') return {};
  const classes = sheetClassLevels(data).map(({ name, level }) => ({ name, level }));
  return classes.length > 0 ? { classes, level: classes.reduce((sum, c) => sum + c.level, 0) } : {};
}
