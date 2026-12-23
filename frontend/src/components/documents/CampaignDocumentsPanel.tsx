/**
 * Documents: everything the table reads, in one folder list. The table's
 * Documents tab, a Library panel (tableChromeStore's `library`) in the side
 * panel or, on a compact layout, a sheet.
 *
 * "Notes" is what you write yourself and keep to yourself; "Documents" is what
 * everyone reads. Three kinds of thing sit here, in the folders Lore, Handouts
 * and Rules (utils/documentFolders.ts):
 *  - the GM's lore notes, which the GM edits in place with the Notes editor
 *    (PersonalNotes `only`),
 *  - documents of the campaign: handouts and files the GM uploaded or shared,
 *  - rulebooks of the server's Library the GM has added to the campaign.
 *
 * The GM sees all of it. Each row has a Shared or Hidden pill that toggles
 * (a lore note's `shared`, a document's `hidden`), and a ⋯ menu. A player sees
 * what is shared, read-only; what is hidden never reaches their browser, not
 * even as a count (the server leaves it out of both lists). The server checks
 * every one of these again, so nothing here is a lock.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BookOpen, Check, ChevronDown, ChevronRight, Ellipsis, FileText, Folder, FolderInput, Library, Loader2, Pencil, Plus, ScrollText, Search, Trash2, Unlink, Upload } from 'lucide-react';
import { Button, Input, Modal } from '@/components/ui';
import { Hint } from '@/components/ui/Block';
import SlideOver, { SlideOverHeader } from '@/components/ui/SlideOver';
import { LibraryScroll } from '@/components/campaign/LibraryScroll';
import { LibraryEmpty } from '@/components/campaign/LibraryControls';
import ScenesMenu from '@/components/campaign/ScenesMenu';
import MoveToFolderDialog from '@/components/campaign/MoveToFolderDialog';
import PersonalNotes from '@/components/campaign/PersonalNotes';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import type { MenuItem } from '@/components/ui/menu';
import DocumentReader, { documentFormat, FORMAT_LABEL } from './DocumentReader';
import AssetUploadModal from '@/components/assets/AssetUploadModal';
import { useAuth } from '@/contexts/AuthContext';
import { useAssetDelete } from '@/hooks/useAssetDelete';
import { useChangeReload } from '@/hooks/useChangeReload';
import api from '@/services/api';
import { listEveryAsset } from '@/services/assetPages';
import { apiErrorMessage } from '@/utils/errors';
import { cn } from '@/utils/cn';
import { formatFileSize } from '@/utils/format';
import { folderName, matchesSearch } from '@/utils/folders';
import { folderList, naturalCompare, shownLoreFolder, storedLoreFolder, underRoot } from '@/utils/documentFolders';
import { optionalStorage } from '@/utils/optionalStorage';
import { AssetType, AssetScope, type Asset, type CampaignDocument, type PersonalNoteSummary } from '@/types';

interface CampaignDocumentsPanelProps {
  isOpen: boolean;
  onClose: () => void;
  campaignId: string;
  /** Whether the viewer is the GM. The server decides for real. */
  isGM: boolean;
}

/** One row: a lore note or a document, with where it is filed and whether the players can read it. */
interface Entry {
  key: string;
  kind: 'note' | 'doc';
  id: string;
  name: string;
  /** The folder as shown, a path. */
  folder: string;
  hidden: boolean;
  /** The grey line under the name. */
  meta: string;
  /** Whether its pill toggles and its folder moves: not a second GM's lore, which is theirs. */
  mine: boolean;
  note?: PersonalNoteSummary;
  doc?: CampaignDocument;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDate = (iso: string): string => { const d = new Date(iso); return `${d.getDate()} ${MONTHS[d.getMonth()]}`; };

const foldedKey = (campaignId: string) => `mistwarden.documentFolders.${campaignId}`;

/** The row's columns: ring, name, pill, ⋯ for the GM; ring, name, chevron for a player. */
const ROW_GM = 'grid-cols-[2.5rem_minmax(0,1fr)_5.25rem_2rem]';
const ROW_PLAYER = 'grid-cols-[2.5rem_minmax(0,1fr)_2rem]';

const MORE_BUTTON =
  'touch-hit inline-flex h-11 w-8 shrink-0 items-center justify-center rounded-[10px] border border-transparent text-ink-muted hover:bg-ink/5 hover:text-ink ' +
  'focus-visible:outline-2 focus-visible:outline-brand aria-expanded:border-brand aria-expanded:bg-brand/20 aria-expanded:text-brand-ink';
const PLUS_BUTTON =
  'touch-hit inline-flex size-11 shrink-0 items-center justify-center rounded-xl border border-ink/20 text-warm-gray hover:bg-warm-amber/10 hover:text-accent-ink ' +
  'focus-visible:outline-2 focus-visible:outline-brand aria-expanded:border-brand aria-expanded:bg-brand/15 aria-expanded:text-brand-ink';

export default function CampaignDocumentsPanel({ isOpen, onClose, campaignId, isGM }: CampaignDocumentsPanelProps) {
  const [docs, setDocs] = useState<CampaignDocument[]>([]);
  const [lore, setLore] = useState<PersonalNoteSummary[]>([]);
  /** The order the writer put the lore folders in, as the server sends it. */
  const [loreFolders, setLoreFolders] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The read's own failure, apart from a refused change, which a read in the background leaves standing. */
  const [loadError, setLoadError] = useState<string | null>(null);
  const readNumber = useRef(0);

  const [reading, setReading] = useState<CampaignDocument | null>(null);
  const [openNote, setOpenNote] = useState<{ id: string; edit: boolean } | null>(null);
  const [moving, setMoving] = useState<Entry | null>(null);
  const [removing, setRemoving] = useState<Entry | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [folded, setFolded] = useState<Set<string>>(new Set());

  // GM only: what could be added from the Library.
  const [mine, setMine] = useState<Asset[] | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  /** A refused add, kept apart from the panel's error: load() clears that one and its alert sits behind the dialog. */
  const [pickerError, setPickerError] = useState('');
  /** The library documents chosen in the open picker; nothing is added before Done (Robin 19.12.), Cancel and the X drop them. */
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set());
  const [showUpload, setShowUpload] = useState(false);

  const { user } = useAuth();

  /** `quiet` for a read nobody asked for (documents.changed). A read a later one overtook is dropped. */
  const load = useCallback(async (quiet = false) => {
    const number = ++readNumber.current;
    if (!quiet) {
      setLoading(true);
      setError(null);
      setLoadError(null);
    }
    try {
      const [{ documents }, { notes, folders }] = await Promise.all([api.listCampaignDocuments(campaignId), api.listNotes(campaignId)]);
      if (number !== readNumber.current) return;
      setLoadError(null);
      setDocs(documents);
      // A player's list holds the GM's shared lore (fromGm) and their own notes; only the lore is read here.
      setLore(notes.filter((n) => n.kind === 'lore' && (isGM || n.fromGm)));
      setLoreFolders(folders ?? []);
    } catch (err) {
      if (number === readNumber.current) setLoadError(apiErrorMessage(err) ?? 'Could not load the documents.');
    } finally {
      if (number === readNumber.current) setLoading(false);
    }
  }, [campaignId, isGM]);

  useEffect(() => {
    if (!isOpen) return;
    void load();
    setMine(null);
    setPickerOpen(false);
  }, [isOpen, load]);

  useChangeReload('documents.changed', isOpen ? campaignId : undefined, () => { void load(true); });

  useEffect(() => {
    try {
      const stored: unknown = JSON.parse(optionalStorage.getItem(foldedKey(campaignId)) ?? '[]');
      setFolded(new Set(Array.isArray(stored) ? stored.filter((f): f is string => typeof f === 'string') : []));
    } catch {
      setFolded(new Set());
    }
  }, [campaignId]);

  const entries: Entry[] = useMemo(() => [
    ...docs.map((doc): Entry => ({
      key: `d:${doc.id}`, kind: 'doc', id: doc.id, name: doc.name, folder: doc.folder || 'Handouts', hidden: doc.hidden, mine: true, doc,
      meta: `${FORMAT_LABEL[documentFormat(doc.filename)]} · ${formatFileSize(doc.fileSize)}`,
    })),
    ...lore.map((note): Entry => ({
      key: `n:${note.id}`, kind: 'note', id: note.id, name: note.title, folder: shownLoreFolder(note.folder),
      hidden: !note.fromGm && note.shared !== true, mine: !note.fromGm, note,
      meta: `Note · ${(note.fromGm && !isGM) || !note.updatedAt ? 'from the DM' : shortDate(note.updatedAt)}`,
    })),
  ], [docs, lore, isGM]);

  const rank = useMemo(() => new Map(loreFolders.map((f, i) => [shownLoreFolder(f), i])), [loreFolders]);
  const folders = useMemo(() => folderList(entries.map((e) => e.folder), isGM, rank), [entries, isGM, rank]);

  const patchDoc = (id: string, patch: Partial<CampaignDocument>) => setDocs((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  const patchNote = (id: string, patch: Partial<PersonalNoteSummary>) => setLore((prev) => prev.map((n) => (n.id === id ? { ...n, ...patch } : n)));

  /** The pill: a lore note is shared or not, a document hidden or not. */
  const toggle = async (entry: Entry) => {
    setBusyKey(entry.key);
    setError(null);
    try {
      if (entry.note) {
        await api.updateNote(campaignId, entry.id, { shared: entry.hidden });
        patchNote(entry.id, { shared: entry.hidden });
      } else {
        await api.updateCampaignDocument(campaignId, entry.id, { hidden: !entry.hidden });
        patchDoc(entry.id, { hidden: !entry.hidden });
      }
    } catch (err) {
      setError(apiErrorMessage(err) ?? `Could not change who can read ${entry.name}.`);
    } finally {
      setBusyKey(null);
    }
  };

  /** Files an entry in a folder as shown; answers a refusal's message. */
  const moveTo = async (entry: Entry, to: string | null): Promise<string | null> => {
    try {
      if (entry.note) {
        await api.updateNote(campaignId, entry.id, { folder: storedLoreFolder(to === null ? null : underRoot(to, 'Lore')) });
      } else {
        await api.updateCampaignDocument(campaignId, entry.id, { folder: to === null ? null : underRoot(to, 'Handouts') });
      }
      await load();
      return null;
    } catch (err) {
      return apiErrorMessage(err) ?? 'Could not move that.';
    }
  };

  const documentDelete = useAssetDelete({
    onDeleted: (deleted) => setDocs((prev) => prev.filter((d) => d.id !== deleted.id)),
    onError: setError,
    failureMessage: 'Could not delete that document.',
  });

  /** Remove or delete, as the row's ⋯ says: a note is deleted, a shared document unshared, the campaign's own deleted. */
  const remove = async () => {
    if (!removing) return;
    const entry = removing;
    setRemoving(null);
    setBusyKey(entry.key);
    setError(null);
    try {
      if (entry.note) {
        await api.deleteNote(campaignId, entry.id);
        setLore((prev) => prev.filter((n) => n.id !== entry.id));
      } else if (entry.doc?.shared) {
        await api.unlinkCampaignDocument(campaignId, entry.id);
        setDocs((prev) => prev.filter((d) => d.id !== entry.id));
      } else if (entry.doc) {
        await documentDelete.deleteAsset(entry.doc);
      }
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'Could not remove that.');
    } finally {
      setBusyKey(null);
    }
  };

  const newLore = async () => {
    setError(null);
    try {
      const { note } = await api.createNote(campaignId, 'Untitled lore', '', null, 'lore');
      await load();
      setOpenNote({ id: note.id, edit: true });
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'Could not create a lore note.');
    }
  };

  const openPicker = async () => {
    setPickerOpen(true);
    if (mine === null) {
      try { setMine(await listEveryAsset({ type: AssetType.DOCUMENT })); } catch (err) { setError(apiErrorMessage(err) ?? 'Could not load your library.'); setPickerOpen(false); }
    }
  };

  const closePicker = () => { setPickerOpen(false); setChosen(new Set()); setPickerError(''); };
  const toggleChosen = (id: string) => { setPickerError(''); setChosen((c) => { const n = new Set(c); if (!n.delete(id)) n.add(id); return n; }); };

  /** Done: links the chosen documents one after the other; a refusal keeps the dialog open with what is left. */
  const addChosen = async () => {
    setBusyKey('a');
    setError(null);
    setPickerError('');
    const left = new Set(chosen);
    let current = '';
    try {
      for (const id of chosen) {
        current = id;
        await api.linkCampaignDocument(campaignId, id);
        left.delete(id);
      }
      closePicker();
    } catch (err) {
      setChosen(left);
      const name = mine?.find((a) => a.id === current)?.name ?? 'that document';
      setPickerError(`Could not add ${name}. ${apiErrorMessage(err) ?? ''}`.trim());
    } finally {
      await load();
      setBusyKey(null);
    }
  };

  const open = (entry: Entry) => {
    if (entry.note) setOpenNote({ id: entry.id, edit: false });
    else if (entry.doc) setReading(entry.doc);
  };

  // The server only lets a GM add their own or a global document, admin or not, so only those are offered.
  const inCampaign = new Set(docs.map((d) => d.id));
  const addable = (mine ?? []).filter((a) => (a.scope === AssetScope.GLOBAL || a.uploadedById === user?.id) && !inCampaign.has(a.id));

  const query = search.trim();
  const countIn = (path: string) => entries.filter((e) => e.folder === path || e.folder.startsWith(`${path}/`)).length;
  const entriesIn = (path: string) => entries.filter((e) => e.folder === path).sort((a, b) => naturalCompare(a.name, b.name));

  const entryMenu = (entry: Entry): MenuItem[] => [
    { kind: 'command', id: 'open', label: 'Open', icon: BookOpen, run: () => open(entry) },
    ...(entry.note && entry.mine ? [{ kind: 'command', id: 'edit', label: 'Edit', icon: Pencil, run: () => setOpenNote({ id: entry.id, edit: true }) } as MenuItem] : []),
    ...(entry.mine ? [{ kind: 'command', id: 'move', label: 'Move to folder…', icon: FolderInput, run: () => setMoving(entry) } as MenuItem] : []),
    ...(entry.mine ? [{
      kind: 'command', id: 'remove', tone: 'danger', icon: entry.doc?.shared ? Unlink : Trash2,
      label: entry.doc?.shared ? 'Remove from campaign' : 'Delete', run: () => setRemoving(entry),
    } as MenuItem] : []),
  ];

  const row = (entry: Entry, showFolder = false): ReactNode => {
    const Icon = entry.kind === 'note' ? ScrollText : FileText;
    const on = !entry.hidden;
    const busy = busyKey === entry.key;
    return (
      <li key={entry.key} className="border-t border-hairline first:border-t-0">
        {/* The hover fill is a pseudo-element behind the row: 6 px in front of the ring (and 6 px from the folder's guide line), 6 px past the ⋯ slot, 4 px in from the row's top and bottom. It takes no room, so nothing moves. */}
        <div className={cn("relative isolate grid min-h-16 items-center gap-x-2 py-2.5 before:absolute before:inset-y-1 before:-right-1.5 before:-left-1.5 before:-z-10 before:rounded-xl before:bg-ink/5 before:opacity-0 before:content-[''] hover:before:opacity-100", isGM ? ROW_GM : ROW_PLAYER)}>
          <button
            type="button"
            onClick={() => open(entry)}
            aria-label={`Open ${entry.name}`}
            className={cn(
              'grid min-h-11 min-w-0 grid-cols-subgrid items-center rounded-xl text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand',
              isGM ? 'col-span-2' : 'col-span-3',
            )}
          >
            <span aria-hidden="true" className={cn(
              'inline-flex size-10 shrink-0 items-center justify-center rounded-full border-2',
              entry.kind === 'note' ? 'border-brand/40 bg-brand/10 text-brand-ink' : 'border-info-ink/45 bg-info-ink/10 text-info-ink',
            )}>
              <Icon className="size-[18px]" strokeWidth={1.8} />
            </span>
            <span className="min-w-0">
              <span className="block text-base leading-5 font-semibold text-ink [overflow-wrap:anywhere]">{entry.name}</span>
              <span className="mt-1.5 block text-[0.8125rem] leading-4 text-stone-gray [overflow-wrap:anywhere]">
                {showFolder && <><span className="sr-only">In folder </span>{entry.folder} · </>}{entry.meta}
              </span>
            </span>
            {!isGM && <ChevronRight className="size-4 justify-self-center text-stone-gray" aria-hidden="true" />}
          </button>
          {isGM && (
            <>
              {/* A fixed slot: the dot at a fixed left, the word centred in what is left. */}
              <button
                type="button"
                onClick={() => { void toggle(entry); }}
                disabled={busy || !entry.mine}
                aria-pressed={on}
                aria-label={`${entry.name}: ${on ? 'Shared' : 'Hidden'}. ${entry.mine ? (on ? 'Hide it from the players' : 'Share it with the players') : 'Belongs to another DM'}`}
                className={cn(
                  "touch-hit relative flex h-8 w-full items-center justify-center rounded-full border pl-3 text-sm pointer-coarse:text-base before:absolute before:top-1/2 before:left-2.5 before:size-2 before:-translate-y-1/2 before:rounded-full before:bg-current before:content-[''] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:cursor-default",
                  on ? 'border-brand bg-brand/15 text-ink before:bg-brand' : 'border-ink/20 text-ink-muted',
                )}
              >
                {/* Centred on the x-height, as the dot is; a hair lower so the capital and the ascenders sit inside the box too. */}
                <span className="translate-y-[0.05rem] [text-box:trim-both_ex_alphabetic]">{on ? 'Shared' : 'Hidden'}</span>
              </button>
              <div className="flex h-11 w-8 items-center justify-center">
                {busy ? <Loader2 className="size-4 animate-spin text-stone-gray" aria-label="Working" /> : (
                  <ScenesMenu label={`More for ${entry.name}`} sheetTitle={entry.name} title="More" items={entryMenu(entry)} buttonClassName={MORE_BUTTON}>
                    <Ellipsis className="size-4 shrink-0 pointer-coarse:size-[18px]" aria-hidden="true" />
                  </ScenesMenu>
                )}
              </div>
            </>
          )}
        </div>
      </li>
    );
  };

  const toggleFolder = (path: string) => {
    const next = new Set(folded);
    if (!next.delete(path)) next.add(path);
    setFolded(next);
    optionalStorage.setItem(foldedKey(campaignId), JSON.stringify([...next]));
  };

  const folderRow = (path: string): ReactNode => {
    const unfolded = !folded.has(path);
    const count = countIn(path);
    return (
      <button
        key={`folder:${path}`}
        type="button"
        onClick={() => toggleFolder(path)}
        aria-expanded={unfolded}
        aria-label={`${folderName(path)}, ${count} item${count === 1 ? '' : 's'}`}
        className="flex min-h-11 w-full min-w-0 items-center gap-2 rounded-xl px-1 text-left text-base font-semibold text-ink hover:bg-ink/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
      >
        {unfolded ? <ChevronDown className="size-[18px] shrink-0 translate-y-[0.1rem] text-stone-gray" aria-hidden="true" /> : <ChevronRight className="size-[18px] shrink-0 translate-y-[0.1rem] text-stone-gray" aria-hidden="true" />}
        <Folder className="size-[18px] shrink-0 text-stone-gray" strokeWidth={1.8} aria-hidden="true" />
        <span className="min-w-0 [overflow-wrap:anywhere] [text-box:trim-both_cap_alphabetic]">{folderName(path)}</span>
        <span className="inline-flex h-5 min-w-6 shrink-0 items-center justify-center rounded-full bg-ink/10 px-u8 text-xs font-medium tabular-nums text-warm-gray"><span className="translate-y-[0.05rem] [text-box:trim-both_cap_alphabetic]">{count}</span></span>
      </button>
    );
  };

  /** A folder's row, then under it its rows and its subfolders, folded or not. */
  const tree = (parent: string | null): ReactNode[] =>
    folders
      .filter((path) => (parent === null ? !path.includes('/') : path.startsWith(`${parent}/`) && !path.slice(parent.length + 1).includes('/')))
      .flatMap((path) => {
        if (folded.has(path)) return [folderRow(path)];
        const inside = entriesIn(path);
        const sub = tree(path);
        return [
          folderRow(path),
          ...(inside.length > 0 || sub.length > 0 ? [
            <div key={`in:${path}`} className="ml-[9px] flex flex-col border-l border-hairline pl-3">
              {inside.length > 0 && <ul>{inside.map((e) => row(e))}</ul>}
              {sub}
            </div>,
          ] : []),
        ];
      });

  const hits = query ? entries.filter((e) => matchesSearch(e.name, query)).sort((a, b) => naturalCompare(a.name, b.name)) : [];
  const plusItems: MenuItem[] = [
    { kind: 'command', id: 'new-lore', label: 'New lore note', icon: ScrollText, run: () => { void newLore(); } },
    { kind: 'command', id: 'upload', label: 'Upload document', icon: Upload, run: () => setShowUpload(true) },
    { kind: 'command', id: 'library', label: 'Add from library', icon: Library, run: () => { void openPicker(); } },
  ];

  return (
    <>
      <SlideOver open={isOpen} onClose={onClose} side="left" backdropClassName="bg-black/40" className="max-w-md bg-paper-white shadow-2xl flex flex-col">
        <SlideOverHeader icon={BookOpen} title="Documents" count={loading ? undefined : entries.length} countLabel={`${entries.length} item${entries.length === 1 ? '' : 's'}`} />
        {openNote ? (
          <div className="min-h-0 flex-1 p-u12">
            <PersonalNotes only={{ noteId: openNote.id, edit: openNote.edit, onClose: () => { setOpenNote(null); void load(); } }} />
          </div>
        ) : (
          <>
            <div className="shrink-0 border-b border-hairline px-4 py-3">
              <div className={cn('grid gap-2', isGM ? 'grid-cols-[minmax(0,1fr)_2.75rem]' : 'grid-cols-1')}>
                <div className="relative min-w-0">
                  <Search className="pointer-events-none absolute left-3 top-1/2 z-10 size-[18px] -translate-y-1/2 text-stone-gray" aria-hidden="true" />
                  <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search documents" aria-label="Search documents" className="h-11 pl-10 text-sm" />
                </div>
                {isGM && (
                  <ScenesMenu label="Add" title="Add" items={plusItems} buttonClassName={PLUS_BUTTON}>
                    <Plus className="size-5 shrink-0" aria-hidden="true" />
                  </ScenesMenu>
                )}
              </div>
            </div>
            <LibraryScroll className="scroll-py-u8 px-4 py-2">
              {(error ?? loadError) && <p className="pb-2 text-xs text-danger-ink" role="alert">{error ?? loadError}</p>}
              {loading && entries.length === 0 ? (
                <div className="flex items-center gap-2 text-xs text-stone-gray"><Loader2 className="size-4 animate-spin" />Loading</div>
              ) : query ? (
                hits.length === 0
                  ? <LibraryEmpty icon={BookOpen} title="Nothing is named like that." />
                  : <ul aria-label="Search results">{hits.map((e) => row(e, true))}</ul>
              ) : entries.length === 0 && !isGM ? (
                <LibraryEmpty icon={BookOpen} title="The DM has not shared anything yet." />
              ) : (
                tree(null)
              )}
            </LibraryScroll>
          </>
        )}
      </SlideOver>

      <DocumentReader
        isOpen={reading !== null}
        onClose={() => setReading(null)}
        documentId={reading?.id ?? null}
        name={reading?.name ?? ''}
        filename={reading?.filename ?? ''}
        layer="overlay"
        // Edit rights follow the rule for deleting, which turns on facts this
        // page does not have, so the list says, per document, whether the
        // server will take an edit from this user.
        canEdit={reading?.canEdit === true}
        onSaved={(id, fileSize) => patchDoc(id, { fileSize })}
      />

      {isGM && (
        <>
          <AssetUploadModal
            isOpen={showUpload}
            onClose={() => setShowUpload(false)}
            // Uploaded at CAMPAIGN scope, so it is the campaign's own and lists under Handouts with no share step.
            onSuccess={() => { void load(); }}
            defaultType={AssetType.DOCUMENT}
            defaultScope={AssetScope.CAMPAIGN}
            defaultCampaignId={campaignId}
          />
          <Modal open={pickerOpen} onClose={closePicker} closeDisabled={busyKey === 'a'} title="Add from library" icon={Library} size="md" footer={<>
            <Button type="button" variant="soft" onClick={closePicker} disabled={busyKey === 'a'}>Cancel</Button>
            <Button type="button" variant="soft-accent" onClick={() => { void addChosen(); }} loading={busyKey === 'a'}>Done</Button>
          </>}>
            {mine === null ? (
              <div className="flex items-center gap-2 text-xs text-stone-gray"><Loader2 className="size-4 animate-spin" />Loading</div>
            ) : addable.length === 0 ? (
              <p className="text-sm text-stone-gray">Everything you can add is already here. Upload a rulebook to the Library from Documents on your dashboard.</p>
            ) : (
              <ul className="flex flex-col gap-u8">
                {addable.map((asset) => (
                  <li key={asset.id} className="flex items-center gap-u8 rounded-lg border border-dashed border-moss-green/30 py-u8 pl-u12 pr-u8">
                    <span className="min-w-0 flex-1 break-words text-sm text-ink">{asset.name}</span>
                    <span className="shrink-0 text-xs text-stone-gray">{FORMAT_LABEL[documentFormat(asset.filename)]}</span>
                    {chosen.has(asset.id)
                      ? <Button type="button" variant="soft" aria-pressed aria-label={`Take back ${asset.name}`} onClick={() => toggleChosen(asset.id)} disabled={busyKey === 'a'}><Check className="size-4 text-brand-ink" aria-hidden="true" /></Button>
                      : <Button type="button" variant="secondary" onClick={() => toggleChosen(asset.id)} disabled={busyKey === 'a'} className="text-xs">Add</Button>}
                  </li>
                ))}
              </ul>
            )}
            <Hint role="alert" className="mt-4 text-danger-ink! empty:mt-0">{pickerError}</Hint>
          </Modal>
        </>
      )}

      {moving && (
        <MoveToFolderDialog
          itemName={moving.name}
          // The empty choice is the top-level folder it defaults to, so that one is not listed twice.
          current={moving.folder === (moving.note ? 'Lore' : 'Handouts') ? null : moving.folder}
          folders={folders.filter((f) => f !== (moving.note ? 'Lore' : 'Handouts'))}
          noneLabel={moving.note ? 'Lore' : 'Handouts'}
          hint="Pick one above or type a new one. Use / for a folder inside another, as in Lore/Act I. A new folder goes under Lore or Handouts. Empty means the top-level folder."
          onSubmit={async (to) => {
            const refused = await moveTo(moving, to);
            if (!refused) setMoving(null);
            return refused;
          }}
          onClose={() => setMoving(null)}
        />
      )}

      <ConfirmDialog
        isOpen={removing !== null}
        title={removing?.doc?.shared ? 'Remove from campaign' : removing?.note ? 'Delete lore note' : 'Delete document'}
        message={
          removing?.doc?.shared
            ? `Remove "${removing.name}" from this campaign? Players will no longer be able to read it. The document itself is not deleted.`
            : removing?.note
              ? `Delete "${removing.name}"? This cannot be undone.`
              : `Delete "${removing?.name ?? ''}"? It belongs to this campaign, so it is deleted for everyone: it leaves this list and the asset library, and cannot be brought back.`
        }
        confirmLabel={removing?.doc?.shared ? 'Remove' : 'Delete'}
        cancelLabel="Cancel"
        variant={removing?.doc?.shared ? 'warning' : 'danger'}
        onConfirm={() => { void remove(); }}
        onCancel={() => setRemoving(null)}
      />
      {documentDelete.inUseDialog}
    </>
  );
}
