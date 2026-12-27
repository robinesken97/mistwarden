// Added for Mistwarden on 2026-12-27. Duplicated directory: see model.ts.
/** The teleports of a feature the sheet lists (model.ts FeatureTeleport). Pure; the server moves (services/featureTeleport.ts). */

import { usesNotBegun, type FeatureEntry } from '../../featureEntries';
import { sheetModifiers } from './evaluate';
import { readEffects, type FeatureTeleport, type Modifier } from './model';
import { baseFeatureName } from './srdFeatures';

const teleport = (m: Modifier): m is Extract<Modifier, { kind: 'teleport' }> => m.kind === 'teleport' && m.feet > 0;

/** Its own effects', else its mapping's; none while a count it pays with has not begun. A request names one by its place here. */
export function featureTeleportsOf(sheet: unknown, entry: Pick<FeatureEntry, 'name' | 'effects' | 'uses'>): FeatureTeleport[] {
  const own = (readEffects(entry.effects) ?? []).flatMap((e) => (e.off ? [] : e.modifiers)).filter(teleport);
  const name = baseFeatureName(entry.name);
  const found = own.length > 0 ? own : sheetModifiers(sheet).flatMap(({ source, modifier }) => (teleport(modifier) && baseFeatureName(source.name) === name ? [modifier] : []));
  return usesNotBegun(entry) ? found.filter((t) => t.cost) : found;
}
