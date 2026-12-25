// Added for Mistwarden on 2026-12-11.
/**
 * What Administration › Library shows of the server's books: their order,
 * names and tags, the names two books share, and the counts after those.
 */

import { Backpack, Dices, GraduationCap, ScrollText, Skull, Sparkles, Star, Users, type LucideIcon } from 'lucide-react';
import { sourceAbbreviation } from '@/utils/sourceAbbreviation';
import type { LibraryDuplicate, LibrarySource, LibrarySourceCounts } from '@/types/librarySources';

/** `tables`: the random tables, which an older server's counts leave out. */
export type LibraryKind = keyof LibrarySourceCounts | 'tables';

export const LIBRARY_KINDS: readonly LibraryKind[] = ['creatures', 'spells', 'items', 'classes', 'subclasses', 'species', 'backgrounds', 'feats', 'tables'];

export const KIND_LABELS: Record<LibraryKind, string> = {
  creatures: 'Creatures', spells: 'Spells', items: 'Items', classes: 'Classes',
  subclasses: 'Subclasses', species: 'Species', backgrounds: 'Backgrounds', feats: 'Feats', tables: 'Tables',
};

/** Each kind's symbol in a row's ring (design rules 5), the ones the app uses for it elsewhere. */
export const KIND_ICONS: Record<LibraryKind, LucideIcon> = {
  creatures: Skull, spells: Sparkles, items: Backpack, classes: GraduationCap,
  subclasses: GraduationCap, species: Users, backgrounds: ScrollText, feats: Star, tables: Dices,
};

const ONE: Record<LibraryKind, string> = {
  creatures: 'creature', spells: 'spell', items: 'item', classes: 'class',
  subclasses: 'subclass', species: 'species', backgrounds: 'background', feats: 'feat', tables: 'table',
};

/** "12 classes", "1 background". */
export function countOf(kind: LibraryKind, n: number): string {
  return `${n} ${n === 1 ? ONE[kind] : kind}`;
}

/** A source's short tag: SRD, XGtE for "custom:xgte", the key as stored for an unknown one (abc), Homebrew for the bare "custom". */
export function tagLabel(tag: string): string {
  if (tag === 'srd') return 'SRD';
  return tag.startsWith('custom:') ? sourceAbbreviation(tag.slice('custom:'.length)) : 'Homebrew';
}

/** The title an administrator gave, else one from the tag. */
export function sourceName(source: Pick<LibrarySource, 'tag' | 'name'>): string {
  return source.name ?? (source.tag === 'srd' ? 'SRD 5.1' : tagLabel(source.tag));
}

const sortKey = (name: string) => name.replace(/^the\s+/i, '');

/** Built in first, then imported, each alphabetical with a leading "The" ignored. */
export function sortSources(sources: LibrarySource[]): LibrarySource[] {
  return [...sources].sort((a, b) =>
    Number(b.builtIn) - Number(a.builtIn)
    || sortKey(sourceName(a)).localeCompare(sortKey(sourceName(b)), undefined, { sensitivity: 'base' }));
}

/** "A and B", "A, B and C". */
function listed(names: string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** One row per kind and pair of books: "12 classes" beside "SRD and ABC, shown: ABC". */
export function duplicateRows(duplicates: LibraryDuplicate[]): Array<{ label: string; detail: string }> {
  const groups = new Map<string, { kind: LibraryKind; n: number; detail: string }>();
  for (const d of duplicates) {
    const detail = `${listed(d.sources.map(tagLabel))}, shown: ${listed(d.shown.map(tagLabel))}`;
    const key = `${d.kind}|${detail}`;
    const group = groups.get(key) ?? { kind: d.kind, n: 0, detail };
    group.n += 1;
    groups.set(key, group);
  }
  return [...groups.values()]
    .sort((a, b) => LIBRARY_KINDS.indexOf(a.kind) - LIBRARY_KINDS.indexOf(b.kind))
    .map((g) => ({ label: countOf(g.kind, g.n), detail: g.detail }));
}

export function totalCounts(sources: LibrarySource[]): Record<LibraryKind, number> {
  const total = Object.fromEntries(LIBRARY_KINDS.map((k) => [k, 0])) as Record<LibraryKind, number>;
  for (const s of sources) for (const k of LIBRARY_KINDS) total[k] += s.counts[k] ?? 0;
  return total;
}

/** "13 classes, 44 species": what the lists show once each name shared by two books is shown once. */
export function afterDuplicates(total: LibrarySourceCounts, duplicates: LibraryDuplicate[]): string {
  return (['classes', 'species'] as const)
    .map((kind) => countOf(kind, total[kind] - duplicates.filter((d) => d.kind === kind).reduce((n, d) => n + d.sources.length - d.shown.length, 0)))
    .join(', ');
}

/** "28 Nov". */
export function importedDay(importedAt: string): string {
  return new Date(importedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
