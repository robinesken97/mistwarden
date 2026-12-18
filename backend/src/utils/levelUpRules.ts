// Added for Mistwarden on 2026-12-18 (table rules).
/**
 * What the campaign's table rules (rules/tableRules.ts) say about the level-ups
 * an incoming sheet adds to a stored one: the way each took its hit points, and
 * the ability minimums of a new class. The character route applies it to a
 * player's save; the GM can always level up.
 *
 * shortcut: only a recorded level-up (a new `levelUps` entry with its `choices`)
 * is checked. A sheet changed by hand, or an entry without a recorded choice, is
 * the sheet's own freedom, as the Rules tab's Feats and Multiclassing are. Refuse
 * those too when a table asks for it.
 */

import { levelUpHpAllowed, mayMulticlassInto, type MulticlassAbility, type TableRules } from './rules/tableRules';

export interface LevelUpRefusal { error: string; code: string; message: string }

type Sheet = Record<string, unknown> | null;
type Entry = { className?: unknown; choices?: { hp?: unknown } } | null;

export function levelUpRefusal(rules: TableRules, multiclassing: boolean, stored: Sheet, next: Sheet): LevelUpRefusal | null {
  const had = Array.isArray(stored?.levelUps) ? stored.levelUps.length : 0;
  const added = (Array.isArray(next?.levelUps) ? next.levelUps.slice(had) : []) as Entry[];
  const held = (Array.isArray(stored?.classes) ? stored.classes : []).map((c) => (c as { name?: unknown } | null)?.name).filter((n): n is string => typeof n === 'string');
  const stats = (stored?.stats ?? {}) as Record<string, { score?: unknown } | undefined>;
  const score = (ability: MulticlassAbility): number => { const s = stats[ability]?.score; return typeof s === 'number' ? s : 10; };
  for (const entry of added) {
    const taken = entry?.choices?.hp;
    if (taken !== undefined && !levelUpHpAllowed(rules.levelUpHp, taken)) {
      return { error: 'Forbidden', code: 'LEVEL_UP_HP_RULE', message: 'This campaign does not allow taking hit points that way on a level-up.' };
    }
    const name = typeof entry?.className === 'string' ? entry.className : null;
    const isNew = !!name && held.length > 0 && !held.some((h) => h.trim().toLowerCase() === name.trim().toLowerCase());
    if (multiclassing && isNew && !mayMulticlassInto(rules, name, held, score)) {
      return { error: 'Forbidden', code: 'MULTICLASS_MINIMUMS', message: 'This campaign asks for the ability scores of a new class and of the classes held.' };
    }
  }
  return null;
}
