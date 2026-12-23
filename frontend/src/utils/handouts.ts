// The Handouts list: gallery pictures, campaign documents and lore notes as one list.
// Pure; hooks/useHandouts.ts asks the server. The server has two folder models (a
// picture's folder is a name, a document's or lore note's a path under Lore, Handouts
// or Rules); they are joined here by name, in the view only.

import type { CampaignDocument, GalleryPicture, GmOverviewCharacter, PersonalNoteSummary } from '@/types';
import { naturalCompare, shownLoreFolder } from './documentFolders';
import { sheetClassLevels } from './rules/fifthEdition';

/** The GM's view, kept per device: 'all' is one list without folders. */
export const GALLERY_VIEW_KEY = 'mistwarden.galleryView';
/** The Handouts folders folded in a campaign, kept per device. */
export const handoutFoldedKey = (campaignId: string) => `mistwarden.handoutFolders.${campaignId}`;

/** Who to show something to: everyone, nobody, or these players by user id (none is nobody). */
export type Audience = 'everyone' | 'hidden' | readonly string[];

export type HandoutRow = {
  /** Unique across the three kinds. */
  key: string;
  id: string;
  name: string;
  /** The folder as this list shows it, '' for none. Always none for a player: their list has no folders. */
  folder: string;
  /** The GM's: when it was last changed or shared. A player's: since when they see it, null when that was not kept yet. */
  date: string | null;
  /** Who sees it. The GM's alone: a player's lists do not say. */
  seen: 'everyone' | 'players' | 'hidden';
  /** With `seen` 'players': the chosen ones who are still players here. */
  shownTo: string[];
  /** False for a second GM's lore note: no select, move, edit or delete. */
  mine: boolean;
} & (
  | { kind: 'picture'; picture: GalleryPicture }
  | { kind: 'document'; doc: CampaignDocument }
  | { kind: 'lore'; note: PersonalNoteSummary }
);

/** A document's path as this list shows it: Handouts and Lore themselves are loose, and are not named above a folder. */
export const viewFolder = (path: string): string => (path === 'Handouts' || path === 'Lore' ? '' : path.replace(/^(Handouts|Lore)\//, ''));

/** The three lists as rows, newest first, those without a date last. `playerIds` are the members other than the GM. */
export function handoutRows(
  lists: { pictures: readonly GalleryPicture[]; documents: readonly CampaignDocument[]; notes: readonly PersonalNoteSummary[] },
  { isGM, playerIds }: { isGM: boolean; playerIds: readonly string[] },
): HandoutRow[] {
  const audience = (everyone: boolean, list: readonly string[] | undefined) => {
    const shownTo = everyone ? [] : (list ?? []).filter((id) => playerIds.includes(id));
    return { seen: everyone ? ('everyone' as const) : shownTo.length > 0 ? ('players' as const) : ('hidden' as const), shownTo };
  };
  // The server sends a player no folder of the GM's; their list takes none even if one arrived.
  const filed = (folder: string) => (isGM ? folder : '');
  const dated = (changed: string | null | undefined, shownAt: string | null | undefined) => (isGM ? changed : shownAt) ?? null;
  const at = (row: HandoutRow) => (row.date ? Date.parse(row.date) : 0);
  const rows: HandoutRow[] = [
    ...lists.pictures.map((picture): HandoutRow => ({
      kind: 'picture', picture, key: `p:${picture.id}`, id: picture.id, name: picture.name, folder: filed(picture.folder ?? ''),
      date: dated(picture.updatedAt, picture.shownAt), mine: true, ...audience(picture.shownToAll === true, picture.shownTo),
    })),
    ...lists.documents.map((doc): HandoutRow => ({
      kind: 'document', doc, key: `d:${doc.id}`, id: doc.id, name: doc.name, folder: filed(viewFolder(doc.folder || 'Handouts')),
      date: dated(doc.linkedAt, doc.shownAt), mine: true, ...audience(!doc.hidden, doc.shownTo),
    })),
    // A player's notes hold their own lore too; only the GM's shared lore is a handout.
    ...lists.notes.filter((n) => n.kind === 'lore' && (isGM || n.fromGm)).map((note): HandoutRow => ({
      kind: 'lore', note, key: `n:${note.id}`, id: note.id, name: note.title, folder: filed(viewFolder(shownLoreFolder(note.folder))),
      date: dated(note.updatedAt, note.shownAt), mine: !note.fromGm, ...audience(note.fromGm === true || note.shared === true, []),
    })),
  ];
  // The key settles a tie, so the order does not depend on how the server happened to send them.
  return rows.sort((a, b) => at(b) - at(a) || naturalCompare(a.name, b.name) || a.key.localeCompare(b.key));
}

/** The picture folders in the server's order; one a picture is in that the order does not name yet (a stale list) goes last. */
export function galleryFolders(pictures: readonly GalleryPicture[], ordered: readonly string[] | undefined): string[] {
  const used = [...new Set(pictures.map((p) => p.folder ?? '').filter(Boolean))];
  const known = (ordered ?? []).filter((f) => used.includes(f));
  return [...known, ...used.filter((f) => !known.includes(f)).sort((a, b) => a.localeCompare(b))];
}

/** The folders with `name` one place up or down; null at the end. A gallery folder is one name: a "/" nests nothing. */
export function swapFolder(folders: readonly string[], name: string, dir: -1 | 1): string[] | null {
  const at = folders.indexOf(name);
  const to = at + dir;
  if (at < 0 || to < 0 || to >= folders.length) return null;
  const next = [...folders];
  [next[at], next[to]] = [next[to], next[at]];
  return next;
}

export interface HandoutFolder {
  /** '' for the rows without a folder, a name no real folder has: that group folds, but takes no rename or move. */
  name: string;
  title: string;
  rows: HandoutRow[];
  /** Move up and down; null for a folder without pictures, which has no order. */
  order: { up: boolean; down: boolean } | null;
}

/**
 * The GM's folder view: "No folder", the pictures' folders in the server's order, then the others: those
 * the GM's note folder order names, in that order, and the rest by name. Rows keep their order.
 */
export function groupHandouts(rows: readonly HandoutRow[], pictureFolders: readonly string[], noteFolders: readonly string[] = []): HandoutFolder[] {
  const inside = new Map<string, HandoutRow[]>();
  for (const row of rows) {
    const list = inside.get(row.folder);
    if (list) list.push(row);
    else inside.set(row.folder, [row]);
  }
  const rank = new Map(noteFolders.map((f, i) => [viewFolder(shownLoreFolder(f)), i]));
  const others = [...inside.keys()].filter((f) => f && !pictureFolders.includes(f))
    .sort((a, b) => (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity) || naturalCompare(a, b));
  return [...(inside.has('') ? [''] : []), ...pictureFolders, ...others].map((name) => ({
    name,
    title: name || 'No folder',
    rows: inside.get(name) ?? [],
    order: pictureFolders.includes(name)
      ? { up: swapFolder(pictureFolders, name, -1) !== null, down: swapFolder(pictureFolders, name, 1) !== null }
      : null,
  }));
}

export interface HandoutPeriod<T = HandoutRow> {
  key: string;
  title: string;
  rows: T[];
}

/**
 * The player's list, the GM's flat view and search results: "Today", then one group per month, by the viewer's
 * local time, and "Earlier" for the rows without a date. Groups and rows keep the order of `rows`, so give them
 * newest first. `today: false` leaves today's rows in their month (past sessions).
 */
export function timeGroups<T extends { date?: string | null }>(rows: readonly T[], now = new Date(), { today: ownDay = true } = {}): HandoutPeriod<T>[] {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const groups = new Map<string, HandoutPeriod<T>>();
  for (const row of rows) {
    const d = row.date ? new Date(row.date) : null;
    // Everything from midnight on, a server clock running ahead included.
    const today = ownDay && d !== null && d.getTime() >= midnight;
    const key = !d ? 'earlier' : today ? 'today' : `${d.getFullYear()}-${d.getMonth() + 1}`;
    const group = groups.get(key);
    if (group) {
      group.rows.push(row);
      continue;
    }
    const month = d?.toLocaleDateString('en-US', { month: 'long' });
    const title = !d ? 'Earlier' : today ? 'Today' : d.getFullYear() === now.getFullYear() ? `${month}` : `${month} ${d.getFullYear()}`;
    groups.set(key, { key, title, rows: [row] });
  }
  return [...groups.values()];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * "Today 20:05", else "14 Dec", with the year when it is not this one. Under the "Today" head (`underToday`) the
 * time alone.
 */
export function handoutDate(iso: string, now = new Date(), underToday = false): string {
  const d = new Date(iso);
  if (d.toDateString() === now.toDateString()) {
    const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    return underToday ? time : `Today ${time}`;
  }
  return dayText(iso, now);
}

/** "14 Dec", with the year when it is not this one. */
export function dayText(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const day = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? day : `${day} ${d.getFullYear()}`;
}

/** The first half of a row's second line: for the GM who sees it (the chosen players by name), for a player what it is. */
export function handoutLead(row: HandoutRow, isGM: boolean, nameOf: (userId: string) => string): string {
  if (!isGM) return row.kind === 'picture' ? 'Picture' : 'Document';
  if (row.seen === 'players') return row.shownTo.map(nameOf).join(', ');
  return row.seen === 'everyone' ? 'Everyone' : 'Hidden';
}

/** What a picture's PATCH takes. */
export const pictureAudience = (who: Audience) =>
  who === 'everyone' ? { shownToAll: true, shownTo: [] } : { shownToAll: false, shownTo: who === 'hidden' ? [] : [...who] };

/** What a document's PATCH takes. */
export const documentAudience = (who: Audience) =>
  who === 'everyone' ? { hidden: false } : { hidden: true, shownTo: who === 'hidden' ? [] : [...who] };

/** The line under a player's name in the chooser: "Wizard 9" from their first sheet with a class, else their character's name. */
export function classLinesOf(characters: readonly GmOverviewCharacter[]): Record<string, string> {
  const lines: Record<string, string> = {};
  for (const c of characters) {
    const classes = sheetClassLevels(c.data).map((k) => `${k.name} ${k.level}`).join(' / ');
    if (classes) lines[c.userId] ??= classes;
  }
  for (const c of characters) lines[c.userId] ??= c.name;
  return lines;
}
