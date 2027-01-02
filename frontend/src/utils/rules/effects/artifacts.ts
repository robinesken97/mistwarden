// Added for Mistwarden on 2027-01-02. Duplicated directory: see model.ts.
/**
 * The good and bad properties of an artifact (SRD 5.1 gives the Orb of Dragonkind two minor beneficial ones, a minor and a major
 * detrimental one, and leaves which to the DM), each written by the DM.
 *
 * A property is a text, and where the app can count it also modifiers. The DM keeps them all (backend services/itemLore.ts);
 * a row's `artifact` holds those its owner knows, and only these count, while the item is in use as any item's effects are (evaluate.ts).
 */

import { readEffects, type Effect, type Modifier } from './model';

export const ARTIFACT_KINDS = ['minorGood', 'majorGood', 'minorBad', 'majorBad'] as const;
export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];
export interface ArtifactProperty { id: string; kind: ArtifactKind; text: string; modifiers?: Modifier[] }
/** The most properties one item keeps. */
export const ARTIFACT_PROPERTIES_MAX = 20;

/** What the properties a row shows do, as effects of the item. */
export function artifactEffects(row: unknown): Effect[] {
  const { artifact, name } = (row ?? {}) as { artifact?: unknown; name?: unknown };
  if (!Array.isArray(artifact)) return [];
  const source = { kind: 'item' as const, name: typeof name === 'string' ? name : 'Artifact' };
  return artifact.slice(0, ARTIFACT_PROPERTIES_MAX).flatMap((p: Partial<ArtifactProperty> | null) => (p && Array.isArray(p.modifiers) ? readEffects([{ name: source.name, source, modifiers: p.modifiers }]) ?? [] : []));
}
