// Added for Mistwarden on 2026-12-25. Duplicated directory: see model.ts.
/**
 * A feature that works by chance (model.ts FeatureChance; SRD 5.1: Divine Intervention): which one a listed feature has, what its
 * percentile roll must not exceed, and the effect that holds it back after a success. Pure; the server rolls (services/featureChance.ts).
 */

import type { FeatureEntry } from '../../featureEntries';
import { sheetModifiers } from './evaluate';
import { formulaValue } from './formula';
import { noCountToPay } from './heal';
import { readEffects, type Effect, type FeatureChance } from './model';
import { baseFeatureName } from './srdFeatures';

/** The chance of a feature the sheet lists: its own effects', else its mapping's; undefined for a feature that has none. */
export function featureChanceOf(sheet: unknown, entry: Pick<FeatureEntry, 'name' | 'effects' | 'uses' | 'blocksMode'>): FeatureChance | undefined {
  const own = readEffects(entry.effects)?.flatMap((e) => (e.off ? [] : e.modifiers)).find((m) => m.kind === 'chance');
  if (own?.kind === 'chance') return noCountToPay(entry) ? undefined : own;
  const name = baseFeatureName(entry.name);
  for (const { source, modifier } of sheetModifiers(sheet)) if (modifier.kind === 'chance' && baseFeatureName(source.name) === name) return modifier;
  return undefined;
}

/** The highest d100 that is a success on this sheet, 0 to 100. */
export const chanceAtMost = (chance: FeatureChance, sheet: unknown): number => Math.min(100, Math.max(0, formulaValue(chance.atMost, sheet)));

/** A day on the effect clock, in rounds. */
export const ROUNDS_PER_DAY = 14400;

/** What the character carries after a success, for as many days as the feature then rests: counted down as the campaign lets time pass, and by no rest ended. */
export const chanceRest = (name: string, days: number): Effect =>
  ({ name: `${name}: used`, source: { kind: 'feature', name }, modifiers: [], duration: { rounds: days * ROUNDS_PER_DAY }, tone: 'neutral' });
