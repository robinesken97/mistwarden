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

/**
 * `folders` with the folders of `paths` it does not name, and their parents, each after its parent's last child:
 * the server's folders are the scenes', so a template may stand in one they leave out.
 */
export function withFolders(folders: readonly string[], paths: readonly (string | null | undefined)[]): string[] {
  const all = [...folders];
  for (const path of paths) {
    const parts = path ? path.split('/') : [];
    for (let n = 1; n <= parts.length; n++) {
      const sub = parts.slice(0, n).join('/');
      if (all.includes(sub)) continue;
      const parent = parentOf(sub);
      const at = parent === null ? all.length : all.reduce((last, f, i) => (f === parent || f.startsWith(`${parent}/`) ? i + 1 : last), all.length);
      all.splice(at, 0, sub);
    }
  }
  return all;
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
  // A folder only templates stand in has no place in the order.
  if (!folders.includes(path)) return null;
  const siblings = folders.filter((f) => parentOf(f) === parentOf(path));
  const other = siblings[siblings.indexOf(path) + dir];
  if (!other) return null;
  const next = [...folders];
  next[folders.indexOf(path)] = other;
  next[folders.indexOf(other)] = path;
  return next;
}

/**
 * The place an item moves to, up or down in its folder, or null at that end. `listed`: the items drawn in the
 * folder, where some stand elsewhere (the live scene): the neighbour is the next one drawn, its place counted among all.
 */
export function positionAfterMove<T extends { id: string; folder?: string | null }>(items: readonly T[], item: T, dir: -1 | 1, listed: readonly T[] = items): number | null {
  const inFolder = (list: readonly T[]) => list.filter((i) => (i.folder ?? null) === (item.folder ?? null));
  const shown = inFolder(listed);
  const other = shown[shown.findIndex((i) => i.id === item.id) + dir];
  return other ? inFolder(items).findIndex((i) => i.id === other.id) : null;
}
