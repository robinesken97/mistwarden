// Added for Mistwarden on 2026-12-18 (table rules).
/**
 * What the campaign's table rules (rules/tableRules.ts) say about the level-ups
 * an incoming sheet adds to a stored one: the way each took its hit points, and
 * the ability minimums of a new class. The character route applies it to a
 * player's save; the GM can always level up.
 *
 * A new class is judged whether or not the save records a level-up for it: every
 * class name the incoming sheet adds to the stored ones (one with minimums, the SRD's or
 * its library row's, so a rename is no new class) must meet the minimums. The hit points way is judged on the
 * recorded level-up only (a new `levelUps` entry with its `choices`).
 * shortcut: a level raised by hand, or an entry without a recorded hit point choice,
 * is the sheet's own freedom, as the Rules tab's Feats and Multiclassing are. Refuse
 * those too when a table asks for it.
 */

import { levelUpHpAllowed, mayMulticlassInto, minimumOf, type ClassMinimums, type MulticlassAbility, type TableRules } from './rules/tableRules';

export interface LevelUpRefusal { error: string; code: string; message: string }

type Sheet = Record<string, unknown> | null;
type Entry = { className?: unknown; choices?: { hp?: unknown } } | null;

const classNames = (sheet: Sheet): string[] => (Array.isArray(sheet?.classes) ? sheet.classes : []).map((c) => (c as { name?: unknown } | null)?.name).filter((n): n is string => typeof n === 'string');
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Whether the incoming sheet adds a level-up entry or a class name: the only saves the rules above judge, so the rest need no campaign read. */
export function addsLevelUpOrClass(stored: Sheet, next: Sheet): boolean {
  const held = classNames(stored);
  return (Array.isArray(next?.levelUps) ? next.levelUps.length : 0) > (Array.isArray(stored?.levelUps) ? stored.levelUps.length : 0)
    || classNames(next).some((n) => !held.some((h) => same(h, n)));
}

const refused: LevelUpRefusal = { error: 'Forbidden', code: 'MULTICLASS_MINIMUMS', message: 'This campaign asks for the ability scores of a new class and of the classes held.' };

/** `own`: the minimums the campaign's class rows state (rules/tableRules.ts classMinimums); the SRD table for the others. */
export function levelUpRefusal(rules: TableRules, multiclassing: boolean, stored: Sheet, next: Sheet, own?: ClassMinimums): LevelUpRefusal | null {
  const had = Array.isArray(stored?.levelUps) ? stored.levelUps.length : 0;
  const added = (Array.isArray(next?.levelUps) ? next.levelUps.slice(had) : []) as Entry[];
  const held = classNames(stored);
  const stats = (stored?.stats ?? {}) as Record<string, { score?: unknown } | undefined>;
  const score = (ability: MulticlassAbility): number => { const s = stats[ability]?.score; return typeof s === 'number' ? s : 10; };
  for (const entry of added) {
    const taken = entry?.choices?.hp;
    if (taken !== undefined && !levelUpHpAllowed(rules.levelUpHp, taken)) {
      return { error: 'Forbidden', code: 'LEVEL_UP_HP_RULE', message: 'This campaign does not allow taking hit points that way on a level-up.' };
    }
    const name = typeof entry?.className === 'string' ? entry.className : null;
    const isNew = !!name && held.length > 0 && !held.some((h) => same(h, name));
    if (multiclassing && isNew && !mayMulticlassInto(rules, name, held, score, own)) return refused;
  }
  // A class added with no level-up entry for it is judged the same way.
  if (multiclassing && held.length > 0) {
    for (const name of classNames(next)) {
      if (!held.some((h) => same(h, name)) && minimumOf(name, own) && !mayMulticlassInto(rules, name, held, score, own)) return refused;
    }
  }
  return null;
}
