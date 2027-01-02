// Added for Mistwarden on 2026-12-13. Duplicated directory: see model.ts.
/**
 * What the sheet's features do as a turn begins or ends, a combat starts, or
 * its holder rolls initiative: the modifiers of kind `turn` (model.ts
 * FeatureTurnHook), read the way every other modifier is, from the SRD
 * table, a listed feature's own effects or an instance mapping's copy.
 * Pure: the server applies and says them (services/featureTurn.ts).
 *
 * - `turnStartHealing` is Survivor: hit points back while it has some, where the hook says so no more than half.
 * - `regainAtInitiative` is Superior Inspiration and Perfect Self: into a pool, or the uses of a feature, that is empty.
 * - `rageEndHint` is the end of a rage that no attack or damage kept up; Persistent Rage ends the hint.
 * - `combatStartPrompts` is a line for the combat's start (Thief's Reflexes).
 */

import { poolRemaining, readFeaturePool, restoreToPool } from '../fifthEdition';
import { readFeatureUses } from '../../featureEntries';
import { collectModifiers, hpMaxBonus } from './evaluate';
import { effectiveMaxHitPoints } from '../hitPoints';
import { formulaValue } from './formula';
import type { Effect, FeatureTurnHook } from './model';
import { baseFeatureName } from './srdFeatures';
import { isRageName, RAGE_STATE, statesOn } from './states';
import { readFormHp } from '../../characterHp';

type TurnHookOf<D extends FeatureTurnHook['do']> = Extract<FeatureTurnHook, { do: D }>;

const rec = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

/** The sheet's turn hooks of one kind, each with the name of the feature it comes from. */
export function turnHooks<D extends FeatureTurnHook['do']>(sheet: unknown, kind: D, applied?: readonly Effect[]): Array<{ name: string; hook: TurnHookOf<D> }> {
  return collectModifiers({ sheet, applied }).flatMap(({ source, modifier }) => (modifier.kind === 'turn' && modifier.hook.do === kind ? [{ name: source.name, hook: modifier.hook as TurnHookOf<D> }] : []));
}

/** What each of the sheet's turn-start heals gives now, a number, `dice` to roll for the rest of it, or both: nothing at 0 hit points, nor above half for one that asks. `applied`: the table's effects on it, for the states it is in. */
export function turnStartHealing(sheet: unknown, applied?: readonly Effect[]): Array<{ name: string; amount: number; dice?: string }> {
  const hp = rec(rec(sheet).hp);
  // In a form (Wild Shape) its hit points are the ones in play, and the heal goes to them (utils/characterHp.ts).
  const form = readFormHp(hp.form);
  // Half of the maximum as it is now (a drain lowers it).
  const [current, maximum] = form ? [form.current, form.max] : [hp.current, typeof hp.maximum === 'number' ? effectiveMaxHitPoints(hp.maximum, hpMaxBonus(sheet)) : hp.maximum];
  if (typeof current !== 'number' || typeof maximum !== 'number' || current <= 0) return [];
  return turnHooks(sheet, 'heal', applied).flatMap(({ name, hook }) => {
    if (hook.atMostHalf && current * 2 > maximum) return [];
    const amount = hook.amount === undefined ? 0 : Math.floor(formulaValue(hook.amount, sheet));
    const count = hook.dice ? Math.min(100, formulaValue(hook.dice.count, sheet)) : 0;
    return amount > 0 || count > 0 ? [{ name, amount, ...(count > 0 && { dice: `${count}d${hook.dice!.sides}` }) }] : [];
  });
}

/** Whether the sheet lists a Rage among its active effects, by name as a player puts the state on, or one of the table's effects on it (`applied`) is one. */
export const isRaging = (sheet: unknown, applied: readonly Effect[] = []): boolean =>
  (Array.isArray(rec(sheet).activeEffects) && (rec(sheet).activeEffects as unknown[]).some((e) => isRageName(rec(e).name))) || statesOn({ sheet, applied }).has(RAGE_STATE);

/** What a raging character is told where it casts a spell (SRD 5.1, Rage: "you can't cast them or concentrate on them while raging"), or null. A hint, never a lock. */
export const rageCastingHint = (sheet: unknown, applied?: readonly Effect[]): string | null =>
  (isRaging(sheet, applied) ? 'Raging: by the rules it can neither cast a spell nor concentrate on one until the rage ends' : null);

/** Whether the holder's rage "ends early only if you fall unconscious or if you choose to end it" (Persistent Rage). */
export const ragePersists = (sheet: unknown): boolean => turnHooks(sheet, 'rage').some(({ hook }) => hook.persistent);

/** The line (after "Rage: ") for the end of a raging character's turn, or null: not raging, or a rage that only ends by choice. */
export function rageEndHint(sheet: unknown, applied?: readonly Effect[]): string | null {
  if (!isRaging(sheet, applied) || ragePersists(sheet)) return null;
  return 'ends now unless you attacked a hostile creature or took damage since your last turn';
}

/** The lines the sheet's features say where a combat starts. */
export const combatStartPrompts = (sheet: unknown): Array<{ name: string; text: string }> =>
  turnHooks(sheet, 'prompt').map(({ name, hook }) => ({ name, text: hook.text }));

/** One regain: the feature that took it, how many, and the hook's name. */
export interface Regained { name: string; feature: string; amount: number }

/**
 * The sheet after its initiative regains: each hook gives its points to the
 * first listed feature it names, a pool or a count of uses, where none are
 * left. The sheet comes back as it was (the same object) where nothing was
 * regained.
 */
export function regainAtInitiative<T>(data: T): { data: T; regained: Regained[] } {
  const hooks = turnHooks(data, 'regain');
  const features = rec(data).featuresAndTraits;
  if (!hooks.length || !Array.isArray(features)) return { data, regained: [] };
  const next = [...features];
  const regained: Regained[] = [];
  for (const { name, hook } of hooks) {
    const names = [hook.pool].flat().map(baseFeatureName);
    const at = next.findIndex((f) => names.includes(baseFeatureName(String(rec(f).name ?? ''))));
    if (at < 0) continue;
    const entry = rec(next[at]);
    const amount = Math.floor(formulaValue(hook.amount, data));
    const pool = readFeaturePool(entry.pool);
    const uses = readFeatureUses(entry.uses);
    if (amount < 1) continue;
    if (pool) {
      if (poolRemaining(pool, data) > 0) continue;
      const back = Math.min(amount, pool.used);
      next[at] = { ...entry, pool: { ...rec(entry.pool), used: restoreToPool(pool, back).pool.used } };
      regained.push({ name, feature: String(entry.name), amount: back });
    } else if (uses && uses.used >= uses.max) {
      const back = Math.min(amount, uses.max);
      next[at] = { ...entry, uses: { ...rec(entry.uses), used: uses.used - back } };
      regained.push({ name, feature: String(entry.name), amount: back });
    }
  }
  return regained.length ? { data: { ...rec(data), featuresAndTraits: next } as T, regained } : { data, regained: [] };
}
