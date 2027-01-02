// Added for Mistwarden on 2026-12-18 (table rules).
/**
 * What the campaign's table rules (rules/tableRules.ts) say about the level-ups
 * an incoming sheet adds to a stored one: the way each took its hit points, the
 * ability minimums of a new class, and the class's optional features. The character route applies it to a
 * player's save; the GM can always level up.
 *
 * A new class is judged whether or not the save records a level-up for it: every
 * class name the incoming sheet adds to the stored ones (one with minimums, the SRD's or
 * its library row's, so a rename is no new class) must meet the minimums. A stored sheet that keeps only its class line
 * gets its classes with that save: held are then the incoming ones but the class the level-up began. The hit points way is judged on the
 * recorded level-up only (a new `levelUps` entry with its `choices`).
 * shortcut: a level raised by hand, or an entry without a recorded hit point choice,
 * is the sheet's own freedom, as the Rules tab's Feats and Multiclassing are. Refuse
 * those too when a table asks for it.
 */

import { sheetClassLevels, totalLevel } from './rules/fifthEdition';
import { baseFeatureName } from './rules/effects/srdFeatures';
import { levelUpHpAllowed, mayMulticlassInto, minimumOf, type ClassMinimums, type MulticlassAbility, type TableRules } from './rules/tableRules';

export interface LevelUpRefusal { error: string; code: string; message: string }

type Sheet = Record<string, unknown> | null;
type Entry = { className?: unknown; classLevel?: unknown; level?: unknown; choices?: { hp?: unknown; optionalFeatures?: unknown }; changes?: unknown } | null;

const classNames = (sheet: Sheet): string[] => (Array.isArray(sheet?.classes) ? sheet.classes : []).map((c) => (c as { name?: unknown } | null)?.name).filter((n): n is string => typeof n === 'string');
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const entryId = (e: unknown) => { const x = rec(e); return JSON.stringify([x.at, x.className, x.classLevel, x.level]); };
/** The level a sheet says for the level-up rules (approval, training and its downtime): its `level`, or its classes' together where that is more. */
export function sheetLevel(sheet: unknown): number {
  const { level, classes } = (sheet ?? {}) as { level?: unknown; classes?: unknown };
  const sum = (Array.isArray(classes) ? classes : []).reduce((n: number, c) => {
    const l = (c as { level?: unknown } | null)?.level;
    return n + (typeof l === 'number' ? l : 0);
  }, 0);
  return Math.max(typeof level === 'number' ? level : 1, sum);
}

/** The level-up entries the incoming sheet adds: those past the stored ones, or after the stored last one, as a full list (20 kept) does not grow. */
export function addedLevelUps(stored: Sheet, next: Sheet): unknown[] {
  const had = list(stored?.levelUps);
  const now = list(next?.levelUps);
  if (now.length > had.length || !had.length) return now.slice(had.length);
  const at = now.map(entryId).lastIndexOf(entryId(had[had.length - 1]));
  return at >= 0 ? now.slice(at + 1) : [];
}

/** Whether a save levels the character up or takes a level back: its classes, a subclass, the class as written, its levels or its recorded level-ups change. */
export function changesLevels(stored: unknown, next: unknown): boolean {
  const trimmed = (text: unknown) => (typeof text === 'string' ? text.trim() : '');
  const subclasses = (sheet: unknown) => list(rec(sheet).classes).map((c) => [trimmed(rec(c).name), trimmed(rec(c).subclass)]).filter(([, subclass]) => subclass);
  const of = (sheet: unknown) => JSON.stringify([trimmed(rec(sheet).class), subclasses(sheet), totalLevel(sheet), sheetClassLevels(sheet).map((c) => [c.name, c.level]), list(rec(sheet).levelUps).map(entryId)]);
  return of(stored) !== of(next);
}

/** Whether the incoming sheet adds a level-up entry or a class name: the only saves the rules above judge, so the rest need no campaign read. */
export function addsLevelUpOrClass(stored: Sheet, next: Sheet): boolean {
  const held = classNames(stored);
  return addedLevelUps(stored, next).length > 0
    || classNames(next).some((n) => !held.some((h) => same(h, n)));
}

const refused: LevelUpRefusal = { error: 'Forbidden', code: 'MULTICLASS_MINIMUMS', message: 'This campaign asks for the ability scores of a new class and of the classes held.' };

const optionalRefused: LevelUpRefusal = { error: 'Forbidden', code: 'OPTIONAL_FEATURES_OFF', message: 'This campaign does not use the optional features of a class.' };
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/**
 * Whether a recorded level-up takes an optional feature of a class: by its choices, by a feature it replaced, or by a feature it
 * added under the name of one the class's row (`rows`, the campaign's) lists as optional and not among its own.
 */
function takesOptional(entry: Entry, rows: ReadonlyArray<{ name: string; progression: unknown }>): boolean {
  if (list(entry?.choices?.optionalFeatures).length > 0) return true;
  const changes = list(entry?.changes).map(rec).filter((c) => c.path === 'featuresAndTraits');
  if (changes.some((c) => list(c.removed).length > 0)) return true;
  const added = changes.flatMap((c) => list(c.added)).map(rec);
  if (added.some((f) => typeof f.replaces === 'string')) return true;
  const progression = rec(rows.find((r) => same(r.name, String(entry?.className ?? '')))?.progression);
  const own = list(progression.levels).flatMap((l) => list(rec(l).features)).map((n) => baseFeatureName(String(n)));
  const optional = new Set(list(progression.optionalFeatures).map((f) => baseFeatureName(String(rec(f).name))).filter((n) => !own.includes(n)));
  // A feat or a subclass's feature of the same name is not the class's.
  return added.some((f) => rec(f.origin).kind === 'class' && optional.has(baseFeatureName(String(f.name))));
}

/** A recorded level-up that takes an optional feature while the campaign's rule for them is off; the sheet keeps the ones it has. */
export function optionalFeatureRefusal(stored: Sheet, next: Sheet, rows: ReadonlyArray<{ name: string; progression: unknown }>): LevelUpRefusal | null {
  const added = addedLevelUps(stored, next) as Entry[];
  return added.some((entry) => takesOptional(entry, rows)) ? optionalRefused : null;
}

/** `own`: the minimums the campaign's class rows state (rules/tableRules.ts classMinimums); the SRD table for the others. */
export function levelUpRefusal(rules: TableRules, multiclassing: boolean, stored: Sheet, next: Sheet, own?: ClassMinimums): LevelUpRefusal | null {
  const added = addedLevelUps(stored, next) as Entry[];
  // A class changed for another is held no more: the new one is judged beside those that stay, and alone it is no multiclass.
  const listed = classNames(stored).filter((n) => classNames(next).some((m) => same(n, m)));
  // The class a recorded level-up began beside others, on a sheet that listed none before.
  const begun = listed.length > 0 ? undefined : added.find((e) => e?.classLevel === 1 && typeof e.level === 'number' && e.level > 1)?.className;
  const held = typeof begun === 'string' ? classNames(next).filter((n) => !same(n, begun)) : listed;
  // Several levels brought at once to such a sheet may have raised a score before the class was begun: the higher of before and after counts.
  const sheets = begun !== undefined && added.length > 1 ? [stored, next] : [stored];
  const score = (ability: MulticlassAbility): number => {
    const scores = sheets.map((s) => rec(rec(s?.stats)[ability]).score).filter((n): n is number => typeof n === 'number');
    // A score the sheet does not say refuses nothing.
    return scores.length > 0 ? Math.max(...scores) : Infinity;
  };
  for (const entry of added) {
    const taken = entry?.choices?.hp;
    if (taken !== undefined && !levelUpHpAllowed(rules.levelUpHp, taken)) {
      return { error: 'Forbidden', code: 'LEVEL_UP_HP_RULE', message: 'This campaign does not allow taking hit points that way on a level-up.' };
    }
    const name = typeof entry?.className === 'string' ? entry.className : null;
    const isNew = !!name && held.length > 0 && !held.some((h) => same(h, name));
    if (multiclassing && isNew && !mayMulticlassInto(rules, name, held, score, own)) return refused;
  }
  // A class added with no level-up entry for it is judged the same way. Where every class held was changed, each beside the others.
  if (multiclassing && classNames(stored).length > 0) {
    for (const name of classNames(next)) {
      const beside = held.length > 0 ? held : classNames(next).filter((n) => !same(n, name));
      if (beside.length > 0 && !held.some((h) => same(h, name)) && minimumOf(name, own) && !mayMulticlassInto(rules, name, beside, score, own)) return refused;
    }
  }
  return null;
}
