// Added for Mistwarden on 2026-12-27. Duplicated directory: see model.ts.
/**
 * A feature whose use is a turning (model.ts FeatureTurning): which one a listed feature has, by its own effects, else its
 * mapping's. Pure; the server rolls (services/turnUndead.ts).
 */

import type { FeatureEntry } from '../../featureEntries';
import { sheetModifiers } from './evaluate';
import { readEffects, type FeatureTurning, type Modifier } from './model';
import { baseFeatureName } from './srdFeatures';

const turning = (m: Modifier): m is Extract<Modifier, { kind: 'turning' }> => m.kind === 'turning';

export function featureTurningOf(sheet: unknown, entry: Pick<FeatureEntry, 'name' | 'effects'>): FeatureTurning | undefined {
  const own = (readEffects(entry.effects) ?? []).flatMap((e) => (e.off ? [] : e.modifiers)).find(turning);
  if (own) return own;
  const name = baseFeatureName(entry.name);
  for (const { source, modifier } of sheetModifiers(sheet)) if (turning(modifier) && baseFeatureName(source.name) === name) return modifier;
  return undefined;
}
