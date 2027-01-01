// Added for Mistwarden on 2026-12-11.
/**
 * What Administration › Library shows of the server's books: their order,
 * names and tags, the names several books share, and the counts after those.
 */

import { originWords } from '@/utils/originWords';
import { Backpack, GraduationCap, ScrollText, Skull, Sparkles, Star, Users, type LucideIcon } from 'lucide-react';
import { sourceAbbreviation } from '@/utils/sourceAbbreviation';
import type { LibraryDuplicate, LibrarySource, LibrarySourceCounts } from '@/types/librarySources';
import { dayText } from '@/utils/format';

export type LibraryKind = keyof LibrarySourceCounts;

export const LIBRARY_KINDS: readonly LibraryKind[] = ['creatures', 'spells', 'items', 'classes', 'subclasses', 'species', 'backgrounds', 'feats'];

/** The server's books are of both editions, and no campaign decides. */
const WORDS = originWords();

export const KIND_LABELS: Record<LibraryKind, string> = {
  creatures: 'Creatures', spells: 'Spells', items: 'Items', classes: 'Classes',
  subclasses: 'Subclasses', species: WORDS.Many, backgrounds: 'Backgrounds', feats: 'Feats',
};

/** Each kind's symbol in a row's ring (design rules 5), the ones the app uses for it elsewhere. */
export const KIND_ICONS: Record<LibraryKind, LucideIcon> = {
  creatures: Skull, spells: Sparkles, items: Backpack, classes: GraduationCap,
  subclasses: GraduationCap, species: Users, backgrounds: ScrollText, feats: Star,
};

const ONE: Record<LibraryKind, string> = {
  creatures: 'creature', spells: 'spell', items: 'item', classes: 'class',
  subclasses: 'subclass', species: WORDS.one, backgrounds: 'background', feats: 'feat',
};

/** "12 classes", "1 background". */
export function countOf(kind: LibraryKind, n: number): string {
  return `${n} ${n === 1 ? ONE[kind] : KIND_LABELS[kind].toLowerCase()}`;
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

export function totalCounts(sources: LibrarySource[]): LibrarySourceCounts {
  const total = Object.fromEntries(LIBRARY_KINDS.map((k) => [k, 0])) as unknown as LibrarySourceCounts;
  for (const s of sources) for (const k of LIBRARY_KINDS) total[k] += s.counts[k];
  return total;
}

/** The totals as the lists show them: each name shared by several books counted once, and its DM only entries beside it. */
export function afterDuplicates(total: LibrarySourceCounts, duplicates: LibraryDuplicate[]): LibrarySourceCounts {
  const hidden = (kind: string) => duplicates.filter((d) => d.kind === kind).reduce((n, d) => n + d.sources.filter((s) => !d.shown.includes(s) && !d.dmOnly?.includes(s)).length, 0);
  return Object.fromEntries(Object.entries(total).map(([kind, n]) => [kind, n - hidden(kind)])) as unknown as LibrarySourceCounts;
}

/** "28 Nov". */
export function importedDay(importedAt: string): string {
  return dayText(importedAt);
}
