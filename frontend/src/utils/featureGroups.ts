// Added for Mistwarden on 2026-12-12.
/**
 * The 5E sheet's features grouped by where they came from, for display only:
 * nothing is stored. A feature's origin is the one it was written with
 * (`origin`, the effects mapping) or else the library row a held-back text
 * points at ("See Wizard in the class library."), else the library row that
 * lists a feature of its name (inferOrigin over the library the sheet's names
 * point at, read from GET /api/feature-mappings/origins), else, while that is
 * not loaded or finds one owner at most, the owner its SRD mapping names where
 * the sheet has that class, subclass, species or background. A feature with
 * none of these (typed by hand) is in "Other". Feats
 * are one group, "Feats", before it: a feat is its own origin, so a header per
 * feat would only repeat its name.
 */

import type { OriginWords } from '@/utils/originWords';
import type { FeatureEntry } from './featureEntries';
import { SRD_FEATURES, baseFeatureName, mappingKeyParts, type FeatureKind } from './rules/effects/srdFeatures';
import { inferOrigin, type OriginLibrary } from './rules/effects/resync';
import { sheetClassLevels } from './rules/fifthEdition';
import { parseFeaturePointer } from './levelUp';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

export type OriginKind = 'Species' | 'Background' | 'Class' | 'Subclass' | 'Feat' | 'Other';
/** A kind as it is read: the edition's word for a species. */
export const kindWord = (kind: OriginKind, words: OriginWords): string => (kind === 'Species' ? words.One : kind);
type Library = 'class library' | 'character options';

export interface FeatureGroup {
  key: string;
  kind: OriginKind;
  /** The library row's name; a species has the sheet's own name for it ("High Elf"), "Feats" and "Other" the last two groups. */
  name: string;
  /** The library row's name where `name` is another: its text is read by it. */
  owner?: string;
  /** A class group's level, from the sheet's class split. */
  level?: number;
  /** A subclass group's class, from the sheet's class split: its rows show that class's symbol. */
  ofClass?: string;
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

/** The names a sheet's library rows are read by (the query of GET /api/feature-mappings/origins). */
export interface OriginNames { classes: string[]; subclasses: string[]; race?: string; background?: string }

export function originNames(data: FifthEditionCharacterData): OriginNames {
  return {
    classes: sheetClassLevels(data).map((c) => c.name),
    subclasses: (data.classes ?? []).flatMap((c) => (c.subclass?.trim() ? [c.subclass.trim()] : [])),
    ...(data.race?.trim() ? { race: data.race.trim() } : {}),
    ...(data.background?.trim() ? { background: data.background.trim() } : {}),
  };
}

const slug = (s: string | undefined) => (s ?? '').trim().toLowerCase().replace(/\s+/g, '-');

/**
 * A mapped SRD feature's origin from the sheet alone: the owner of the one SRD_FEATURES key of its name that the sheet has
 * (a "*" class owner counts for a sheet with a single class). Two owners, or none, leave it in "Other".
 * shortcut: only the mapped features, as the library is not read here; the others take the origin the level-up, builder or re-sync writes.
 */
function srdOrigin(name: string, data: FifthEditionCharacterData): { kind: OriginKind; name: string; library: Library } | null {
  const base = baseFeatureName(name.replace(/^fighting style:\s*/i, ''));
  const classes = (data.classes ?? []).length ? data.classes! : data.class ? [{ name: data.class, subclass: undefined }] : [];
  const found = new Map<string, { kind: OriginKind; name: string; library: Library }>();
  for (const key of Object.keys(SRD_FEATURES)) {
    const { kind, owner, name: mapped } = mappingKeyParts(key);
    if (mapped !== base) continue;
    const add = (k: OriginKind, n: string, library: Library) => found.set(`${k}:${slug(n)}`, { kind: k, name: n, library });
    if (kind === 'class') {
      const cls = owner === '*' ? (classes.length === 1 ? classes[0] : undefined) : classes.find((c) => slug(c.name) === owner);
      if (cls) add('Class', cls.name, 'class library');
    } else if (kind === 'subclass') {
      const cls = classes.find((c) => slug(c.subclass) === owner);
      if (cls?.subclass) add('Subclass', cls.subclass, 'class library');
    } else if (kind === 'species' && data.race && slug(data.race).includes(owner)) add('Species', data.race, 'character options');
    else if (kind === 'background' && slug(data.background) === owner) add('Background', data.background!, 'character options');
  }
  return found.size === 1 ? [...found.values()][0] : null;
}

/** The origin the library gives a feature without one: its one owner, in the kinds the groups show. */
function libraryOrigin(name: string, data: FifthEditionCharacterData, library: OriginLibrary): { kind: OriginKind; name: string; library?: Library } | null {
  const found = inferOrigin(data, name, library);
  if (!('origin' in found)) return null;
  const { kind, owner } = found.origin;
  // One Species group, named as the sheet names its race (a subspecies's trait and the species' own sit together, as the srdOrigin and the held-back texts place them).
  if (kind === 'species') return { ...STORED.species!, name: data.race!.trim() };
  return kind === 'feat' ? FEAT : STORED[kind] ? { ...STORED[kind]!, name: owner } : null;
}

/** A species under the name the sheet has for it, as its head and the editor say it: "High Elf" for Elf. */
const speciesNamed = (owner: string, data: FifthEditionCharacterData) => {
  const race = data.race?.trim();
  return race && !same(race, owner) && slug(race).includes(slug(owner)) ? { name: race, owner } : { name: owner };
};

/** The origin of one feature, or null for none. */
function originOf(feature: FeatureEntry, data: FifthEditionCharacterData, library?: OriginLibrary): { kind: OriginKind; name: string; owner?: string; library?: Library } | null {
  const stored = feature.origin;
  if (stored?.kind === 'feat') return FEAT;
  const hit = stored && STORED[stored.kind];
  if (stored && hit) return { ...hit, ...(stored.kind === 'species' ? speciesNamed(stored.owner, data) : { name: stored.owner }) };
  const pointer = parseFeaturePointer(feature.description);
  if (!pointer) return (library && libraryOrigin(feature.name, data, library)) || srdOrigin(feature.name, data);
  if (pointer.library === 'class library') {
    return { kind: (data.classes ?? []).some((c) => same(c.name, pointer.owner)) || same(data.class, pointer.owner) ? 'Class' : 'Subclass', name: pointer.owner, library: pointer.library };
  }
  // A feat's text is held back under the feat's own name; the builder stores a subspecies as the race, so species is matched by elimination.
  if (same(pointer.owner, feature.name)) return FEAT;
  return same(pointer.owner, data.background) ? { kind: 'Background', name: pointer.owner, library: pointer.library } : { kind: 'Species', ...speciesNamed(pointer.owner, data), library: pointer.library };
}

/** Each class followed by its subclass, then species, background, "Feats" and "Other" (the approved mock's order, 13.12.); the features of a group in the order the sheet lists them. */
export function groupFeatures(data: FifthEditionCharacterData, features: FeatureEntry[], library?: OriginLibrary): FeatureGroup[] {
  const classes = data.classes ?? [];
  const levelOf = (name: string) => classes.find((c) => same(c.name, name))?.level ?? (same(data.class, name) ? data.level : undefined);
  const classOf = (subclass: string) => classes.find((c) => same(c.subclass, subclass))?.name;
  const classAt = (kind: OriginKind, name: string) => {
    const i = classes.findIndex((c) => (kind === 'Class' ? same(c.name, name) : same(c.subclass, name)));
    return i === -1 ? 98 : i;
  };
  const rank = (g: FeatureGroup) => (g.kind === 'Species' ? 900 : g.kind === 'Background' ? 901 : g.kind === 'Feat' ? 999 : g.kind === 'Other' ? 1000 : 10 + classAt(g.kind, g.name) * 2 + (g.kind === 'Subclass' ? 1 : 0));
  const groups = new Map<string, FeatureGroup>();
  // A name listed more than once on the sheet (a species trait and a feat of one name, an ASI per class) cannot be told apart by name: the library is not asked, as the re-sync leaves it alone too.
  const seen = new Map<string, number>();
  for (const f of features) seen.set(baseFeatureName(f.name), (seen.get(baseFeatureName(f.name)) ?? 0) + 1);
  features.forEach((feature, index) => {
    const origin = originOf(feature, data, library && (seen.get(baseFeatureName(feature.name)) ?? 0) < 2 ? library : undefined);
    const key = origin ? `${origin.kind}:${origin.name.trim().toLowerCase()}` : 'Other';
    if (!groups.has(key)) {
      groups.set(key, origin
        ? { key, kind: origin.kind, name: origin.name, ...(origin.owner ? { owner: origin.owner } : {}), ...(origin.library ? { library: origin.library } : {}), ...(origin.kind === 'Class' && levelOf(origin.name) ? { level: levelOf(origin.name) } : {}), ...(origin.kind === 'Subclass' && classOf(origin.name) ? { ofClass: classOf(origin.name) } : {}), items: [] }
        : { key, kind: 'Other', name: 'Other', items: [] });
    }
    groups.get(key)!.items.push({ feature, index });
  });
  return [...groups.values()].sort((a, b) => rank(a) - rank(b));
}
