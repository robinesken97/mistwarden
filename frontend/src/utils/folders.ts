// Added for Mistwarden on 2026-12-05.
// Folders for scenes and notes, as the Scenes and Notes panels show them.
// The server sends items and folders already in order (backend
// utils/folders.ts); these group, fold, search and work out a move.

/** A folder's own name: "Arc C" of "Act I/Arc C". */
export const folderName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

/** How deep a folder is: 0 at the top level. */
export const folderDepth = (path: string): number => path.split('/').length - 1;

const parentOf = (path: string): string | null => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : null);

/** The folders shown: those with no folded folder above them. */
export function shownFolders(folders: readonly string[], folded: ReadonlySet<string>): string[] {
  return folders.filter((path) => ![...folded].some((f) => path.startsWith(`${f}/`)));
}

/** Whether a name matches a search: each word anywhere in it, ignoring case. */
export function matchesSearch(name: string, query: string): boolean {
  const lower = name.toLocaleLowerCase();
  return query.toLocaleLowerCase().split(/\s+/).filter(Boolean).every((word) => lower.includes(word));
}

/**
 * The folder order after moving `path` up or down among its siblings, or
 * null where it has none that way. The server orders siblings by their
 * place in the list (PUT …/folders), so swapping the two is enough.
 */
export function folderOrderAfterMove(folders: readonly string[], path: string, dir: -1 | 1): string[] | null {
  const siblings = folders.filter((f) => parentOf(f) === parentOf(path));
  const other = siblings[siblings.indexOf(path) + dir];
  if (!other) return null;
  const next = [...folders];
  next[folders.indexOf(path)] = other;
  next[folders.indexOf(other)] = path;
  return next;
}

/** The place an item moves to, up or down in its folder, or null at that end. */
export function positionAfterMove<T extends { id: string; folder?: string | null }>(items: readonly T[], item: T, dir: -1 | 1): number | null {
  const inFolder = items.filter((i) => (i.folder ?? null) === (item.folder ?? null));
  const to = inFolder.findIndex((i) => i.id === item.id) + dir;
  return to < 0 || to >= inFolder.length ? null : to;
}
