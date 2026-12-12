// Added for Mistwarden on 2026-12-12.
/**
 * The 5E sheet's features grouped by where they came from, for display only:
 * nothing is stored. A feature's origin is the one it was written with
 * (`origin`, the effects mapping) or else the library row a held-back text
 * points at ("See Wizard in the class library."). A feature with neither
 * (typed by hand, or an SRD text copied into the sheet) is in "Other". Feats
 * are one group, "Feats", before it: a feat is its own origin, so a header per
 * feat would only repeat its name.
 */

import type { FeatureEntry } from './featureEntries';
import type { FeatureKind } from './rules/effects/srdFeatures';
import { parseFeaturePointer } from './levelUp';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

export type OriginKind = 'Species' | 'Background' | 'Class' | 'Subclass' | 'Feat' | 'Other';
type Library = 'class library' | 'character options';

export interface FeatureGroup {
  key: string;
  kind: OriginKind;
  /** The library row's name; "Feats" and "Other" for the last two groups. */
  name: string;
  /** A class group's level, from the sheet's class split. */
  level?: number;
  /** Where the origin's own description is read; absent for "Other". */
  library?: Library;
  /** Each feature with its position as collectSheetFeatures lists them, which a use tick is saved by. */
  items: Array<{ feature: FeatureEntry; index: number }>;
}

const same = (a: string | undefined, b: string | undefined) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
const FEAT = { kind: 'Feat', name: 'Feats' } as const;
const STORED: Partial<Record<FeatureKind, { kind: OriginKind; library: Library }>> = {
  class: { kind: 'Class', library: 'class library' }, subclass: { kind: 'Subclass', library: 'class library' },
  species: { kind: 'Species', library: 'character options' }, background: { kind: 'Background', library: 'character options' },
};

/** The origin of one feature, or null for none. */
function originOf(feature: FeatureEntry, data: FifthEditionCharacterData): { kind: OriginKind; name: string; library?: Library } | null {
  const stored = feature.origin;
  if (stored?.kind === 'feat') return FEAT;
  const hit = stored && STORED[stored.kind];
  if (stored && hit) return { ...hit, name: stored.owner };
  const pointer = parseFeaturePointer(feature.description);
  if (!pointer) return null;
  if (pointer.library === 'class library') {
    return { kind: (data.classes ?? []).some((c) => same(c.name, pointer.owner)) || same(data.class, pointer.owner) ? 'Class' : 'Subclass', name: pointer.owner, library: pointer.library };
  }
  // A feat's text is held back under the feat's own name; the builder stores a subspecies as the race, so species is matched by elimination.
  if (same(pointer.owner, feature.name)) return FEAT;
  return { kind: same(pointer.owner, data.background) ? 'Background' : 'Species', name: pointer.owner, library: pointer.library };
}

/** Species, background, then each class followed by its subclass, then "Feats" and "Other"; the features of a group in the order the sheet lists them. */
export function groupFeatures(data: FifthEditionCharacterData, features: FeatureEntry[]): FeatureGroup[] {
  const classes = data.classes ?? [];
  const levelOf = (name: string) => classes.find((c) => same(c.name, name))?.level ?? (same(data.class, name) ? data.level : undefined);
  const classAt = (kind: OriginKind, name: string) => {
    const i = classes.findIndex((c) => (kind === 'Class' ? same(c.name, name) : same(c.subclass, name)));
    return i === -1 ? 98 : i;
  };
  const rank = (g: FeatureGroup) => (g.kind === 'Species' ? 0 : g.kind === 'Background' ? 1 : g.kind === 'Feat' ? 999 : g.kind === 'Other' ? 1000 : 10 + classAt(g.kind, g.name) * 2 + (g.kind === 'Subclass' ? 1 : 0));
  const groups = new Map<string, FeatureGroup>();
  features.forEach((feature, index) => {
    const origin = originOf(feature, data);
    const key = origin ? `${origin.kind}:${origin.name.trim().toLowerCase()}` : 'Other';
    if (!groups.has(key)) {
      groups.set(key, origin
        ? { key, kind: origin.kind, name: origin.name, ...(origin.library ? { library: origin.library } : {}), ...(origin.kind === 'Class' && levelOf(origin.name) ? { level: levelOf(origin.name) } : {}), items: [] }
        : { key, kind: 'Other', name: 'Other', items: [] });
    }
    groups.get(key)!.items.push({ feature, index });
  });
  return [...groups.values()].sort((a, b) => rank(a) - rank(b));
}
