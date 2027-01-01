// Added for Mistwarden on 2026-12-31. Duplicated directory: see model.ts.
/** Which feature mappings hold for a sheet, for a block read as it is used and not copied onto the sheet. Pure. */

import { sheetClassLevel } from '../fifthEdition';
import { replacedFeatures } from './evaluate';
import { mappingName, type MappingRow } from './resync';
import { mappingKeyParts, SRD_FEATURES, type FeatureMapping } from './srdFeatures';

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/**
 * The mappings that apply to the sheet and hold what `has` asks for: the instance's rows over the SRD table's of the same key.
 * A class's or subclass's by the sheet's class levels, any other's where the sheet lists the feature.
 */
export function mappingsOnSheet(sheet: unknown, rows: readonly MappingRow[], has: (mapping: FeatureMapping) => boolean): Array<{ name: string; mapping: FeatureMapping }> {
  const all = new Map<string, FeatureMapping>(Object.entries(SRD_FEATURES));
  for (const row of rows) all.set(`${row.kind}:${row.owner}:${row.name}`.toLowerCase(), row.mapping);
  const s = rec(sheet);
  const replaced = replacedFeatures(sheet);
  const listed = new Set((Array.isArray(s.featuresAndTraits) ? s.featuresAndTraits : []).map((e) => mappingName(typeof e === 'string' ? e : String(rec(e).name ?? ''))));
  const subclasses = (Array.isArray(s.classes) ? s.classes : []).map(rec).flatMap((c) =>
    typeof c.subclass === 'string' && typeof c.level === 'number' ? [{ subclass: c.subclass.trim().toLowerCase(), level: c.level }] : []);
  return [...all.entries()].flatMap(([key, mapping]) => {
    if (!has(mapping)) return [];
    const { kind, owner, name } = mappingKeyParts(key);
    const from = mapping.level ?? 1;
    const applies = kind === 'class' && owner !== '*'
      ? sheetClassLevel(sheet, owner) >= from && !replaced.has(`${owner}:${name}`)
      : kind === 'subclass' && owner !== '*'
        ? subclasses.some((c) => c.subclass === owner && c.level >= from)
        : listed.has(name);
    return applies ? [{ name, mapping }] : [];
  });
}
