// Added for Mistwarden on 2026-12-05.
/**
 * The order of scenes and notes in their folders (validators/folders.ts).
 *
 * Within a folder, what the GM or the note's author moved keeps its place
 * (sortIndex), and everything never moved (sortIndex null) goes where the
 * natural order of its name puts it among them: "Room 2" before "Room 10".
 * Folders are ordered the same way among their siblings, by their place in
 * the stored folder order. The lists are sent in this order, so the panels
 * and the MCP server only group them.
 */

import type { Prisma } from '@prisma/client';

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** Natural order: numbers by value, case and accents aside. */
export const naturalCompare = (a: string, b: string): number => collator.compare(a, b);

/** Items in their place order: placed ones by sortIndex, each unplaced one after the last whose name comes before its own. */
export function inPlaceOrder<T extends { sortIndex: number | null }>(items: readonly T[], nameOf: (item: T) => string): T[] {
  const out = items
    .filter((item) => item.sortIndex !== null)
    .sort((a, b) => a.sortIndex! - b.sortIndex! || naturalCompare(nameOf(a), nameOf(b)));
  const loose = items.filter((item) => item.sortIndex === null).sort((a, b) => naturalCompare(nameOf(a), nameOf(b)));
  // After the last one whose name comes before it, so a new "Room 3" joins a
  // moved "Room 10, Room 1, Room 2" at the end, not before "Room 10".
  for (const item of loose) {
    let at = out.length;
    while (at > 0 && naturalCompare(nameOf(out[at - 1]), nameOf(item)) > 0) at--;
    out.splice(at, 0, item);
  }
  return out;
}

const parentOf = (path: string): string | null => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : null);
const lastName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

/**
 * Every folder the items are in, and each folder above one, parents before
 * their children (depth first), siblings in the stored order.
 */
export function orderedFolders(used: Iterable<string | null>, stored: unknown): string[] {
  const order = Array.isArray(stored) ? stored.filter((p): p is string => typeof p === 'string') : [];
  const all = new Set<string>();
  for (const folder of used) {
    if (!folder) continue;
    const parts = folder.split('/');
    for (let i = 1; i <= parts.length; i++) all.add(parts.slice(0, i).join('/'));
  }
  const out: string[] = [];
  const visit = (parent: string | null) => {
    const children = [...all].filter((path) => parentOf(path) === parent).map((path) => {
      const at = order.indexOf(path);
      return { path, sortIndex: at === -1 ? null : at };
    });
    for (const { path } of inPlaceOrder(children, (c) => lastName(c.path))) {
      out.push(path);
      visit(path);
    }
  };
  visit(null);
  return out;
}

/** The items as a panel lists them: the top level first, then each folder in order, each in place order. */
export function inFolderOrder<T extends { folder: string | null; sortIndex: number | null }>(
  items: readonly T[], folders: readonly string[], nameOf: (item: T) => string,
): T[] {
  return [null, ...folders].flatMap((folder) => inPlaceOrder(items.filter((item) => item.folder === folder), nameOf));
}

/** A scene's or note's siblings, as placing it reads and writes them. */
interface PlaceableRows {
  /** The other items in the folder, the one being placed left out. */
  siblings: () => Promise<Array<{ id: string; name: string; sortIndex: number | null }>>;
  setIndex: (id: string, sortIndex: number) => Promise<unknown>;
}

/**
 * The sortIndex an item placed at `position` in its folder takes, writing
 * the new place of each sibling that moves. Without a position it goes
 * where its name falls (null).
 */
export async function placeAt(rows: PlaceableRows, position: number | undefined): Promise<number | null> {
  if (position === undefined) return null;
  const ordered = inPlaceOrder(await rows.siblings(), (s) => s.name);
  const at = Math.min(position, ordered.length);
  for (const [i, sibling] of ordered.entries()) {
    const index = i < at ? i : i + 1;
    if (sibling.sortIndex !== index) await rows.setIndex(sibling.id, index);
  }
  return at;
}

/** Where to put a scene or note (FolderPlaceSchema): its folder, its place there, or both. */
export interface FolderPlace { folder?: string | null; position?: number }

/**
 * What to store on an item put where `place` says, its siblings moved to make
 * room: null when that changes nothing. A folder alone puts it where its
 * name falls there; the folder it is in again leaves it as it is.
 */
export async function placement(
  item: { folder: string | null }, place: FolderPlace, rows: (folder: string | null) => PlaceableRows,
): Promise<{ folder: string | null; sortIndex: number | null } | null> {
  const folder = place.folder === undefined ? item.folder : place.folder;
  if (folder === item.folder && place.position === undefined) return null;
  return { folder, sortIndex: await placeAt(rows(folder), place.position) };
}

/** Placing a scene among the campaign's other scenes (or templates) in a folder. */
export function mapSiblings(db: Prisma.TransactionClient, map: { id: string; campaignId: string; isTemplate: boolean }, folder: string | null): PlaceableRows {
  return {
    siblings: () => db.map.findMany({
      where: { campaignId: map.campaignId, isTemplate: map.isTemplate, folder, id: { not: map.id } },
      select: { id: true, name: true, sortIndex: true },
    }),
    setIndex: (id, sortIndex) => db.map.update({ where: { id }, data: { sortIndex }, select: { id: true } }),
  };
}

/** Placing a note among its author's other notes of its kind in the campaign in a folder. */
export function noteSiblings(db: Prisma.TransactionClient, note: { id: string; campaignId: string; userId: string; kind: string }, folder: string | null): PlaceableRows {
  return {
    siblings: async () => (await db.personalNote.findMany({
      where: { campaignId: note.campaignId, userId: note.userId, kind: note.kind, folder, id: { not: note.id } },
      select: { id: true, title: true, sortIndex: true },
    })).map(({ title, ...rest }) => ({ ...rest, name: title })),
    setIndex: (id, sortIndex) => db.personalNote.update({ where: { id }, data: { sortIndex }, select: { id: true } }),
  };
}
