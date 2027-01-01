// The data of the Handouts panel: pictures, documents and lore notes of the open
// campaign, and every request made of them. What the list is made of lives in
// utils/handouts.ts. The server checks every request again.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useCampaign } from '@/contexts/CampaignContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useAssetDelete } from '@/hooks/useAssetDelete';
import { useChangeReload } from '@/hooks/useChangeReload';
import { useOnRejoin } from '@/hooks/useOnRejoin';
import api from '@/services/api';
import { listEveryAsset } from '@/services/assetPages';
import { addPictureFile } from '@/services/galleryUpload';
import { useGameStore } from '@/stores/gameStore';
import { AssetScope, AssetType, type Asset, type CampaignDocument, type GalleryPicture, type PersonalNoteSummary } from '@/types';
import { DOCUMENT_ROOTS, shownLoreFolder, storedLoreFolder, underRoot } from '@/utils/documentFolders';
import { apiErrorMessage } from '@/utils/errors';
import {
  GALLERY_VIEW_KEY, classLinesOf, documentAudience, galleryFolders, groupHandouts, handoutFoldedKey,
  handoutRows, pictureAudience, swapFolder, viewFolder, type Audience, type HandoutRow,
} from '@/utils/handouts';
import { optionalStorage } from '@/utils/optionalStorage';

interface Lists {
  pictures: GalleryPicture[];
  /** The GM's order of the picture folders. */
  order?: string[];
  documents: CampaignDocument[];
  notes: PersonalNoteSummary[];
  /** The order the GM put their note folders in; lore folders are shown in it. */
  noteFolders?: string[];
}
const EMPTY: Lists = { pictures: [], documents: [], notes: [] };

export function useHandouts() {
  const { campaign, userRole } = useCampaign();
  const { user } = useAuth();
  const campaignId = campaign?.id ?? '';
  const isGM = userRole === 'GM';

  const [lists, setLists] = useState<Lists>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  /** A refused change, apart from the load's error: the read after the change clears that one. */
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [openKey, open] = useState<string | null>(null);
  const [flat, setFlat] = useState(() => optionalStorage.getItem(GALLERY_VIEW_KEY) === 'all');
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const [classLines, setClassLines] = useState<Record<string, string[]> | null>(null);
  const [library, setLibrary] = useState<Asset[] | null>(null);
  const classesAsked = useRef(false);
  const readNumber = useRef(0);
  const lastRead = useRef(Promise.resolve());
  const current = useRef(campaignId);
  /** Whether the campaign this was asked in is still the one shown: what finishes late writes nothing. */
  const here = () => current.current === campaignId;

  /** Reads all three lists; one that fails keeps what it had, so it blanks nothing. */
  const reload = useCallback((): Promise<void> => {
    if (!campaignId || current.current !== campaignId) return Promise.resolve();
    const number = ++readNumber.current;
    const read = Promise.allSettled([api.listGallery(campaignId), api.listCampaignDocuments(campaignId), api.listNotes(campaignId)])
      .then(([gallery, documents, notes]) => {
        // A later read overtook this one: whoever waits for this one waits for that.
        if (number !== readNumber.current) return lastRead.current;
        if (current.current !== campaignId) return undefined;
        setLists((was) => ({
          pictures: gallery.status === 'fulfilled' ? gallery.value.pictures : was.pictures,
          order: gallery.status === 'fulfilled' ? gallery.value.folders : was.order,
          documents: documents.status === 'fulfilled' ? documents.value.documents : was.documents,
          notes: notes.status === 'fulfilled' ? notes.value.notes : was.notes,
          noteFolders: notes.status === 'fulfilled' ? notes.value.folders : was.noteFolders,
        }));
        const failed = [gallery, documents, notes].find((r): r is PromiseRejectedResult => r.status === 'rejected');
        setLoadError(failed ? apiErrorMessage(failed.reason) ?? 'Could not load all handouts.' : null);
        setLoading(false);
        return undefined;
      });
    lastRead.current = read;
    return read;
  }, [campaignId]);

  // Another campaign or role: nothing of the old list stays.
  useEffect(() => {
    current.current = campaignId;
    setLists(EMPTY);
    setLoading(true);
    setBusyKey(null);
    setUploading(false);
    setActionError(null);
    open(null);
    setLibrary(null);
    setClassLines(null);
    classesAsked.current = false;
    void reload();
  }, [campaignId, reload, isGM]);

  useChangeReload('gallery.changed', campaignId, () => { void reload(); });
  useChangeReload('documents.changed', campaignId, () => { void reload(); });
  // documents.changed also says that lore was shared, hidden or deleted. No event says a lore note was renamed, or an asset deleted: the lists are read
  // each time the tab comes on screen, and again after a reconnect.
  const { joinedEpoch } = useWebSocket();
  useOnRejoin(joinedEpoch, () => { void reload(); });
  const onScreen = useGameStore((s) => s.sessionShown && s.sessionTab === 'handouts');
  const wasOnScreen = useRef(onScreen);
  useEffect(() => {
    if (onScreen && !wasOnScreen.current) void reload();
    wasOnScreen.current = onScreen;
  }, [onScreen, reload]);

  const players = useMemo(() => (campaign?.memberships ?? []).filter((m) => m.role !== 'GM'), [campaign?.memberships]);
  const rows = useMemo(() => handoutRows(lists, { isGM, playerIds: players.map((m) => m.userId) }), [lists, isGM, players]);
  const pictureFolders = useMemo(() => galleryFolders(lists.pictures, lists.order), [lists]);
  const folders = useMemo(() => groupHandouts(rows, pictureFolders, lists.noteFolders), [rows, pictureFolders, lists.noteFolders]);

  // What is open closes once a read no longer lists it.
  const opened = rows.find((r) => r.key === openKey) ?? null;
  if (openKey && !opened && !loading) open(null);

  useEffect(() => {
    try {
      const stored: unknown = JSON.parse(optionalStorage.getItem(handoutFoldedKey(campaignId)) ?? '[]');
      setFolded(new Set(Array.isArray(stored) ? stored.filter((f): f is string => typeof f === 'string') : []));
    } catch {
      setFolded(new Set());
    }
  }, [campaignId]);

  const keepFolded = (next: Set<string>) => {
    setFolded(next);
    optionalStorage.setItem(handoutFoldedKey(campaignId), JSON.stringify([...next]));
  };
  const toggleFolder = (name: string) => {
    const next = new Set(folded);
    if (!next.delete(name)) next.add(name);
    keepFolded(next);
  };
  const toggleFlat = () => {
    optionalStorage.setItem(GALLERY_VIEW_KEY, flat ? 'folders' : 'all');
    setFlat(!flat);
  };

  /** One change: `key` is busy meanwhile, a refusal comes back as its message, and the lists are read again either way. */
  const change = async (key: string, failure: string, request: () => Promise<unknown>): Promise<string | null> => {
    setBusyKey(key);
    setActionError(null);
    try {
      await request();
      return null;
    } catch (err) {
      const message = apiErrorMessage(err) ?? failure;
      if (here()) setActionError(message);
      return message;
    } finally {
      await reload();
      if (here()) setBusyKey(null);
    }
  };

  const setSeen = (row: HandoutRow, to: Audience) => {
    if (!row.mine) return Promise.resolve(null);
    // Only players who are still here: the server refuses the whole list otherwise.
    const who = typeof to === 'string' ? to : to.filter((id) => players.some((m) => m.userId === id));
    return change(row.key, `Could not change who can see ${row.name}.`, () => {
      if (row.kind === 'picture') return api.updateGalleryPicture(campaignId, row.id, pictureAudience(who));
      if (row.kind === 'document') return api.updateCampaignDocument(campaignId, row.id, documentAudience(who));
      return api.updateNote(campaignId, row.id, { shared: who === 'everyone' });
    });
  };

  const rename = (row: Extract<HandoutRow, { kind: 'picture' }>, name: string) =>
    change(row.key, 'The picture could not be renamed.', () => api.updateGalleryPicture(campaignId, row.id, { name }));

  /** What a document or lore note stores for `name`: under Handouts or Lore, or on a rename under its own top folder. */
  const pathFor = (row: Exclude<HandoutRow, { kind: 'picture' }>, name: string, ownRoot: boolean) => {
    const was = row.kind === 'lore' ? shownLoreFolder(row.note.folder) : row.doc.folder || 'Handouts';
    const home = row.kind === 'lore' ? 'Lore' : 'Handouts';
    const path = underRoot(name, (ownRoot && DOCUMENT_ROOTS.find((r) => r === was.split('/')[0])) || home);
    return row.kind === 'lore' ? storedLoreFolder(path) : path;
  };
  const file = (row: HandoutRow, name: string, ownRoot = false): Promise<unknown> => {
    if (row.kind === 'picture') return api.updateGalleryPicture(campaignId, row.id, { folder: name });
    if (row.kind === 'document') return api.updateCampaignDocument(campaignId, row.id, { folder: pathFor(row, name, ownRoot) });
    return api.updateNote(campaignId, row.id, { folder: pathFor(row, name, ownRoot) });
  };
  /** A folder there is, as it is; a typed one as this list names it. Null or empty is loose. */
  const folderFor = (typed: string | null) => folders.find((f) => f.name === typed)?.name ?? viewFolder(underRoot(typed, 'Handouts'));

  const move = (which: readonly HandoutRow[], to: string | null): Promise<string | null> => {
    const name = folderFor(to);
    const moving = which.filter((r) => r.mine && r.folder !== name);
    if (moving.length === 0) return Promise.resolve(null);
    return change(moving[0].key, 'Could not move that.', async () => {
      for (const row of moving) await file(row, name);
    });
  };

  const renameFolder = async (from: string, to: string): Promise<string | null> => {
    const name = folderFor(to);
    // '' is the group without a folder, which has no name to change.
    if (!from || name === from) return null;
    const under = (folder: string) => folder === from || folder.startsWith(`${from}/`);
    // Subfolders come along, the rest of their path unchanged.
    const renamed = (folder: string) => [name, folder.slice(from.length + 1)].filter(Boolean).join('/');
    const moves = rows.filter((r) => r.mine && under(r.folder)).map((row) => ({ row, to: renamed(row.folder) }));
    // Checked before the first request, so half of a mixed folder never moves: the gallery takes 80 characters, documents and lore four folders deep.
    if (moves.some((m) => m.to.length > 80 || (m.row.kind !== 'picture' && (pathFor(m.row, m.to, true) ?? '').split('/').length > 4))) {
      const message = 'Nothing was renamed: a folder name can be at most 80 characters, and folders go at most 4 deep.';
      setActionError(message);
      return message;
    }
    // The gallery's own rename keeps a folder's place in the order; it cannot rename to no folder.
    const galleryMoves = [...new Map(moves.filter((m) => m.row.kind === 'picture' && m.to).map((m) => [m.row.folder, m.to]))];
    // Renamed into itself, the deepest goes first, so no folder lands on one still to be moved.
    galleryMoves.sort(([a], [b]) => (under(name) ? b.length - a.length : a.length - b.length));
    const refused = await change(`f:${from}`, 'The folder could not be renamed.', async () => {
      for (const [old, next] of galleryMoves) await api.renameGalleryFolder(campaignId, old, next);
      for (const m of moves) if (!(m.row.kind === 'picture' && m.to)) await file(m.row, m.to, true);
    });
    // The folders fold as they did under their old names; renamed to loose, "No folder" does not fold with them.
    if (!refused && here()) keepFolded(new Set([...folded].map((f) => (under(f) ? renamed(f) : f)).filter((f) => f || folded.has(''))));
    return refused;
  };

  const moveFolder = (name: string, dir: -1 | 1): Promise<string | null> => {
    const next = swapFolder(pictureFolders, name, dir);
    if (!next) return Promise.resolve(null);
    return change(`f:${name}`, 'Could not move that folder. Try again.', () => api.orderGalleryFolders(campaignId, next));
  };

  /** useAssetDelete catches its own refusal, so change() does not see it: kept here for remove() to answer. */
  const notDeleted = useRef<string | null>(null);
  const documentDelete = useAssetDelete({
    onDeleted: () => { void reload(); },
    onError: (message) => {
      notDeleted.current = message;
      if (here()) setActionError(message);
    },
    failureMessage: 'Could not delete that document.',
  });

  /** A picture leaves the gallery, a lore note is deleted, a shared document unshared and the campaign's own deleted. */
  const remove = async (row: HandoutRow): Promise<string | null> => {
    if (!row.mine) return null;
    notDeleted.current = null;
    const refused = await change(row.key, 'Could not remove that.', async () => {
      if (row.kind === 'picture') await api.removeGalleryPicture(campaignId, row.id);
      else if (row.kind === 'lore') await api.deleteNote(campaignId, row.id);
      else if (row.doc.shared) await api.unlinkCampaignDocument(campaignId, row.id);
      else await documentDelete.deleteAsset(row.doc);
    });
    return refused ?? notDeleted.current;
  };

  /** Uploads into `folder` ('' none) and answers the new rows' keys; the first refusal stops it, what is in stays. */
  const addPictures = async (files: Iterable<File> | ArrayLike<File>, folder = ''): Promise<string[]> => {
    const added: string[] = [];
    setUploading(true);
    setActionError(null);
    try {
      for (const f of Array.from(files)) added.push(`p:${(await addPictureFile(campaignId, f, folder)).id}`);
    } catch (err) {
      if (here()) setActionError(apiErrorMessage(err) ?? 'The picture could not be added.');
    }
    await reload();
    if (!here()) return [];
    setUploading(false);
    return added;
  };

  /** Answers the new note's key, to open it in the editor; null when refused. */
  const newLore = async (): Promise<string | null> => {
    let key = null as string | null;
    await change('new-lore', 'Could not create a lore note.', async () => {
      key = `n:${(await api.createNote(campaignId, 'Untitled lore', '', null, 'lore')).note.id}`;
    });
    return here() ? key : null;
  };

  /** Reads the caller's documents for the picker; false when that failed. */
  const loadLibrary = async (): Promise<boolean> => {
    setLibrary(null);
    setActionError(null);
    try {
      setLibrary(await listEveryAsset({ type: AssetType.DOCUMENT }));
      return true;
    } catch (err) {
      setActionError(apiErrorMessage(err) ?? 'Could not load your library.');
      return false;
    }
  };
  // The server only lets a GM add their own or a global document, so only those are offered.
  const addable = library?.filter((a) => (a.scope === AssetScope.GLOBAL || a.uploadedById === user?.id) && !lists.documents.some((d) => d.id === a.id)) ?? null;

  /** Links one after the other; a refusal answers what is left and why, for the picker to stay open. */
  const addFromLibrary = async (ids: readonly string[]): Promise<{ left: string[]; refused: string } | null> => {
    const left = [...ids];
    setBusyKey('library');
    setActionError(null);
    try {
      while (left.length > 0) {
        await api.linkCampaignDocument(campaignId, left[0]);
        left.shift();
      }
      return null;
    } catch (err) {
      const name = library?.find((a) => a.id === left[0])?.name ?? 'that document';
      return { left, refused: `Could not add ${name}. ${apiErrorMessage(err) ?? ''}`.trim() };
    } finally {
      await reload();
      if (here()) setBusyKey(null);
    }
  };

  /** Reads each player's class line once, for the chooser. */
  const loadClassLines = () => {
    if (classesAsked.current) return;
    classesAsked.current = true;
    api.getCampaignCharacterOverview(campaignId)
      .then(({ characters }) => { if (here()) setClassLines(classLinesOf(characters)); })
      .catch(() => { /* The line under each name stays the fallback. */ });
  };

  return {
    isGM, loading, error: actionError ?? loadError, clearError: () => { setActionError(null); setLoadError(null); }, reload,
    rows, folders, players,
    flat, toggleFlat, folded, toggleFolder,
    opened, open,
    busyKey, uploading,
    setSeen, classLines, loadClassLines,
    rename, move, renameFolder, moveFolder,
    remove, inUseDialog: documentDelete.inUseDialog,
    addPictures, newLore, addable, loadLibrary, addFromLibrary,
  };
}
