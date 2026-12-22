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
  /** The folder as this list shows it; '' stands loose, without a head. */
  folder: string;
  date: string;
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

/** The three lists as rows, newest first. `playerIds` are the members other than the GM. */
export function handoutRows(
  lists: { pictures: readonly GalleryPicture[]; documents: readonly CampaignDocument[]; notes: readonly PersonalNoteSummary[] },
  { isGM, playerIds }: { isGM: boolean; playerIds: readonly string[] },
): HandoutRow[] {
  const audience = (everyone: boolean, list: readonly string[] | undefined) => {
    const shownTo = everyone ? [] : (list ?? []).filter((id) => playerIds.includes(id));
    return { seen: everyone ? ('everyone' as const) : shownTo.length > 0 ? ('players' as const) : ('hidden' as const), shownTo };
  };
  const rows: HandoutRow[] = [
    ...lists.pictures.map((picture): HandoutRow => ({
      kind: 'picture', picture, key: `p:${picture.id}`, id: picture.id, name: picture.name, folder: picture.folder ?? '',
      date: picture.updatedAt, mine: true, ...audience(picture.shownToAll === true, picture.shownTo),
    })),
    ...lists.documents.map((doc): HandoutRow => ({
      kind: 'document', doc, key: `d:${doc.id}`, id: doc.id, name: doc.name, folder: viewFolder(doc.folder || 'Handouts'),
      date: doc.linkedAt, mine: true, ...audience(!doc.hidden, doc.shownTo),
    })),
    // A player's notes hold their own lore too; only the GM's shared lore is a handout.
    ...lists.notes.filter((n) => n.kind === 'lore' && (isGM || n.fromGm)).map((note): HandoutRow => ({
      kind: 'lore', note, key: `n:${note.id}`, id: note.id, name: note.title, folder: viewFolder(shownLoreFolder(note.folder)),
      date: note.updatedAt, mine: !note.fromGm, ...audience(note.fromGm === true || note.shared === true, []),
    })),
  ];
  return rows.sort((a, b) => Date.parse(b.date) - Date.parse(a.date) || naturalCompare(a.name, b.name));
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
  name: string;
  rows: HandoutRow[];
  /** Move up and down; null for a folder without pictures, which has no order. */
  order: { up: boolean; down: boolean } | null;
}

/** The loose rows, then the folders: the pictures' in the server's order, then the others by name. Rows keep their order. */
export function groupHandouts(rows: readonly HandoutRow[], pictureFolders: readonly string[]): { loose: HandoutRow[]; folders: HandoutFolder[] } {
  const inside = new Map<string, HandoutRow[]>();
  for (const row of rows) {
    const list = inside.get(row.folder);
    if (list) list.push(row);
    else inside.set(row.folder, [row]);
  }
  const others = [...inside.keys()].filter((f) => f && !pictureFolders.includes(f)).sort(naturalCompare);
  return {
    loose: inside.get('') ?? [],
    folders: [...pictureFolders, ...others].map((name) => ({
      name,
      rows: inside.get(name) ?? [],
      order: pictureFolders.includes(name)
        ? { up: swapFolder(pictureFolders, name, -1) !== null, down: swapFolder(pictureFolders, name, 1) !== null }
        : null,
    })),
  };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Today" (a player's with the time), else "14 Dec", with the year when it is not this one. */
export function handoutDate(iso: string, isGM: boolean, now = new Date()): string {
  const d = new Date(iso);
  if (d.toDateString() === now.toDateString()) {
    return isGM ? 'Today' : `Today ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
  }
  const day = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? day : `${day} ${d.getFullYear()}`;
}

/** The first half of a row's second line: for the GM who sees it, for a player what it is. */
export function handoutLead(row: HandoutRow, isGM: boolean): string {
  if (!isGM) return row.kind === 'picture' ? 'Picture' : 'Document';
  if (row.seen === 'players') return `${row.shownTo.length} player${row.shownTo.length === 1 ? '' : 's'}`;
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
