// Added for Mistwarden on 2026-12-12.
// The Documents tab's folders. Lore notes, handouts and rulebooks share one
// folder list, and three top-level folders are always there: Lore, Handouts
// and Rules. A document stores its path as it is shown (CampaignDocument.folder,
// "Handouts" when never moved). A lore note keeps the folder it already had
// (PersonalNote.folder, null at the top level), and is shown by the rule below,
// so the data of an existing campaign is not rewritten.

/** Natural order: numbers by value, case and accents aside (the server's, backend utils/folders.ts). */
export const naturalCompare = (a: string, b: string): number => collator.compare(a, b);
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export const DOCUMENT_ROOTS = ['Lore', 'Handouts', 'Rules'] as const;
export type DocumentRoot = (typeof DOCUMENT_ROOTS)[number];

const rootOf = (path: string): string => path.split('/')[0];
const isRoot = (name: string): boolean => (DOCUMENT_ROOTS as readonly string[]).includes(name);

/**
 * Where a lore note shows: no folder is Lore; a folder that already starts
 * with one of the three top-level folders stays where it says; any other
 * ("The Harbour Town") goes inside Lore ("Lore/The Harbour Town").
 */
export function shownLoreFolder(stored: string | null | undefined): string {
  if (!stored) return 'Lore';
  return isRoot(rootOf(stored)) ? stored : `Lore/${stored}`;
}

/** What a lore note stores for a path it is moved to: the reverse of shownLoreFolder. */
export function storedLoreFolder(shown: string | null): string | null {
  if (!shown || shown === 'Lore') return null;
  return shown.startsWith('Lore/') ? shown.slice('Lore/'.length) : shown;
}

/** A path typed or picked, put under a top-level folder: one outside the three goes under `fallback`. */
export function underRoot(path: string | null, fallback: DocumentRoot): string {
  const clean = (path ?? '').split('/').map((part) => part.trim()).filter(Boolean).join('/');
  if (!clean) return fallback;
  return isRoot(rootOf(clean)) ? clean : `${fallback}/${clean}`;
}

/**
 * The folders to draw, parents before their children: the three roots first
 * (for the GM even while empty), then every folder an item is in and each
 * folder above it. Siblings go by `rank` (the order the writer put them in),
 * then by name, numbers by value.
 */
export function folderList(used: Iterable<string>, withEmptyRoots: boolean, rank: ReadonlyMap<string, number> = new Map()): string[] {
  const all = new Set<string>(withEmptyRoots ? DOCUMENT_ROOTS : []);
  for (const folder of used) {
    const parts = folder.split('/');
    for (let i = 1; i <= parts.length; i++) all.add(parts.slice(0, i).join('/'));
  }
  const out: string[] = [];
  const visit = (parent: string | null) => {
    const children = [...all].filter((path) => (parent === null ? !path.includes('/') : path.startsWith(`${parent}/`) && !path.slice(parent.length + 1).includes('/')));
    children.sort((a, b) => {
      if (parent === null) {
        const ra = (DOCUMENT_ROOTS as readonly string[]).indexOf(a);
        const rb = (DOCUMENT_ROOTS as readonly string[]).indexOf(b);
        if (ra !== rb) return (ra === -1 ? 99 : ra) - (rb === -1 ? 99 : rb);
      }
      return (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity) || naturalCompare(a, b);
    });
    for (const path of children) { out.push(path); visit(path); }
  };
  visit(null);
  return out;
}
