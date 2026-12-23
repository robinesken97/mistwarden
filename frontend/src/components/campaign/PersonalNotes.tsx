/**
 * Personal Notes
 *
 * A player's own notes for this campaign, written in Markdown.
 *
 * Private: the server scopes every request by the signed-in user, so there is
 * nothing here that could show someone else's notes even if it tried. Nobody
 * else reads these — the GM included.
 *
 * Markdown is rendered through the app's one Markdown component
 * (`components/common/Markdown`), which keeps raw HTML off, so a note containing
 * a `<script>` tag renders as literal text rather than running. That is the
 * whole XSS story for this feature, and it stays true only while nothing adds
 * `rehype-raw` to that component. Its tests pin it.
 *
 * Bodies are loaded one at a time. The list carries titles only, because a
 * campaign's notes can run to tens of thousands of characters each.
 *
 * Mistwarden, 2026-12-05: notes in folders. The Folder picker chooses one
 * (the top level first, then each folder in the writer's order) and the
 * note picker lists that folder's notes in their order, as the server sends
 * them. The folder's ⋯ moves it among its siblings; the open note's ⋯ moves
 * it to a folder or up and down in its own.
 *
 * Mistwarden, 2026-12-11: three tabs, Notes, Lore and Sessions (a note's
 * `kind`), each with its own folders. The tab chosen is kept per campaign. A
 * session note starts from a template. The GM can share a lore note with the
 * players, who read it in their Lore tab, marked from the GM, read-only.
 *
 * Mistwarden, 2026-12-12: the list is ordered like the Scenes. The two pickers
 * are gone: a search field, the notes in no folder under "No folder", then the
 * folders, nested and foldable (kept per device), each with its notes. A tap
 * opens a note, which reads rendered when it has text (the pencil edits, the
 * eye reads) and starts in the editor only when new or empty. "All notes" goes
 * back to the list. A folder's ⋯ makes a note in it and moves it among its
 * siblings; "+" makes one in the folder last open or used (the first folder
 * if none yet, no folder only where there are none). The notes in no folder
 * come last, under "No folder", and only when there are any.
 *
 * Mistwarden, 2026-12-12: Notes is what you write yourself, so the Lore tab
 * is gone: the GM's lore is read and edited on the Documents tab, which opens
 * it here with `only` (the one note, in the editor or read-only, and "back" to
 * the list it came from). A lore note a player wrote stays theirs and is listed
 * with their notes, as it is private; the data is not changed.
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import Markdown from '@/components/common/Markdown';
import { NotebookPen, Plus, Trash2, Eye, Pencil, Loader2, Folder, FolderInput, FilePlus, ArrowUp, ArrowDown, ArrowLeft, Ellipsis, BookOpen, ScrollText, ChevronDown, ChevronRight, Search } from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useGameStore } from '@/stores/gameStore';
import api from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import { IconButton, Input, StatusPill, Textarea } from '@/components/ui';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { optionalStorage } from '@/utils/optionalStorage';
import { useOpenNote } from './AiWriteCard';
import AiDraftsList from '@/components/ai/AiDraftsList';
import SessionSummaryHelp from '@/components/ai/SessionSummaryHelp';
import ScenesMenu from './ScenesMenu';
import MoveToFolderDialog from './MoveToFolderDialog';
import type { MenuItem } from '@/components/ui/menu';
import { folderName, folderOrderAfterMove, matchesSearch, positionAfterMove } from '@/utils/folders';
import { cn } from '@/utils/cn';
import type { NoteKind, PersonalNoteSummary } from '@/types';
import '@/styles/note-markdown.css';
import { TITLE_FACE } from '@/components/ui/PanelHeader';

/** Matches the server's cap; the counter turns amber as it is approached. */
const MAX_CONTENT = 100_000;

/** How long to wait after the last keystroke before saving. */
const SAVE_DEBOUNCE_MS = 1200;

const KINDS: readonly (readonly [NoteKind, string])[] = [['note', 'Notes'], ['session', 'Sessions']];
const KIND_ICON = { note: NotebookPen, lore: ScrollText, session: ScrollText } as const;
const NEW_TITLE: Record<NoteKind, string> = { note: 'Untitled note', lore: 'Untitled lore', session: '' };

/** What a new session note starts with. */
export const SESSION_TEMPLATE = '## Recap\n\n## Happened\n\n## Loose ends\n';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Session 3 — 11 Dec 2026", for the third session note, on the day's local date. */
export const sessionTitle = (existing: number, now = new Date()): string =>
  `Session ${existing + 1} — ${now.getDate()} ${MONTHS[now.getMonth()]} ${now.getFullYear()}`;

const kindKey = (campaignId: string) => `mistwarden.notes.kind.${campaignId}`;
const storedKind = (campaignId: string | undefined): NoteKind => {
  const stored = campaignId ? optionalStorage.getItem(kindKey(campaignId)) : null;
  return stored === 'session' ? stored : 'note';
};

/** The note folders folded in a campaign's tab, kept per device. */
const foldedKey = (campaignId: string, kind: NoteKind) => `mistwarden.noteFolders.${campaignId}.${kind}`;

/** The folder a new note goes into, in a campaign's tab, kept per device. */
const lastFolderKey = (campaignId: string, kind: NoteKind) => `mistwarden.noteFolderLast.${campaignId}.${kind}`;

/** "11 Dec", with the year when it is not this one. */
const shortDate = (iso: string, now = new Date()): string => {
  const d = new Date(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() === now.getFullYear() ? '' : ` ${d.getFullYear()}`}`;
};

/** A ⋯ button's look, the size of the row's other icon buttons. */
const MORE_BUTTON =
  // The New note button's box (IconButton), its 44-px hit area on touch too, so the rows end flush.
  'touch-hit inline-flex size-8 pointer-coarse:size-9 shrink-0 items-center justify-center rounded-[10px] border border-transparent text-ink-muted hover:bg-ink/5 hover:text-ink ' +
  'focus-visible:outline-2 focus-visible:outline-brand aria-expanded:border-brand aria-expanded:bg-brand/20 aria-expanded:text-brand-ink';

/** Move up and Move down, each disabled at its end. */
const moveRows = (up: (() => void) | null, down: (() => void) | null): MenuItem[] => [
  { kind: 'command', id: 'move-up', label: 'Move up', icon: ArrowUp, run: () => up?.(), busy: { active: !up, label: 'Move up (already first)' } },
  { kind: 'command', id: 'move-down', label: 'Move down', icon: ArrowDown, run: () => down?.(), busy: { active: !down, label: 'Move down (already last)' } },
];

/** A note at a point in time, tagged with which note it is. */
interface NoteSnapshot {
  noteId: string;
  title: string;
  content: string;
}

/** Whether a draft holds anything the server has not been told about. */
function isUnsaved(draft: NoteSnapshot | null, saved: NoteSnapshot | null): boolean {
  if (!draft) return false;
  return (
    saved?.noteId !== draft.noteId ||
    saved.content !== draft.content ||
    saved.title !== draft.title
  );
}

/** Opens one note and nothing else, as the Documents tab does: `edit` starts in the editor, `onClose` is "back". */
export interface OnlyNote { noteId: string; edit?: boolean; back?: string; onClose: () => void }

export default function PersonalNotes({ only }: { only?: OnlyNote } = {}) {
  const { campaign, userRole } = useCampaign();
  const campaignId = campaign?.id;
  const isGm = userRole === 'GM';
  const inOnly = only !== undefined;
  const onlyEdit = only?.edit === true;
  const [kind, setKind] = useState<NoteKind>(() => storedKind(campaignId));
  /** The DM's list of what the AI wrote for players, in place of a tab's notes. */
  const [showDrafts, setShowDrafts] = useState(false);
  useEffect(() => { setKind(storedKind(campaignId)); }, [campaignId]);

  const [notes, setNotes] = useState<PersonalNoteSummary[]>([]);
  /** The writer's folders in order. */
  const [folders, setFolders] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  /** The folders folded in this tab, kept per device. */
  const [folded, setFolded] = useState<Set<string>>(new Set());
  /** The folder a new note goes into: the last one opened, folded or made a note in, kept per device. */
  const [lastFolder, setLastFolder] = useState<string | null>(null);
  /** The note being fetched, which its row shows. */
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [movingNote, setMovingNote] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [content, setContent] = useState('');
  const [title, setTitle] = useState('');
  /** Whether the open note is in the editor; a note with text opens rendered. */
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  /** The GM's shared lore is read-only for the players it is shared with. */
  const [openFromGm, setOpenFromGm] = useState(false);
  const readOnly = openFromGm || notes.find((n) => n.id === selectedId)?.fromGm === true;

  /** A note's text at a moment in time — what is in the editor, or what the server has. */
  const [savedSnapshot, setSavedSnapshot] = useState<NoteSnapshot | null>(null);

  /** Set while loading a note, so the load does not look like an edit. */
  const loadingBodyRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // The autosave has to be readable from a cleanup function, which runs with the
  // values from the render it was created in. Refs give the cleanup the *latest*
  // text instead, which is the whole point: when the cleanup fires it is because
  // the component is going away, and the newest keystrokes are the ones at risk.
  const draftRef = useRef<NoteSnapshot | null>(null);
  const savedRef = useRef<NoteSnapshot | null>(null);
  savedRef.current = savedSnapshot;

  const loadList = useCallback(async () => {
    if (!campaignId) return;
    try {
      const { notes: fetched, folders: inOrder } = await api.listNotes(campaignId);
      setNotes(fetched);
      setFolders(inOrder ?? []);
      return fetched;
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'Could not load your notes.');
      return [];
    }
  }, [campaignId]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (!campaignId) return;
    try {
      const stored: unknown = JSON.parse(optionalStorage.getItem(foldedKey(campaignId, kind)) ?? '[]');
      setFolded(new Set(Array.isArray(stored) ? stored.filter((f): f is string => typeof f === 'string') : []));
    } catch {
      setFolded(new Set());
    }
    setLastFolder(optionalStorage.getItem(lastFolderKey(campaignId, kind)) || null);
  }, [campaignId, kind]);

  // The panel stays mounted while another tab is shown, so read the list again
  // each time it comes back: the GM may have shared or unshared lore meanwhile,
  // and an open note of the GM's that is no longer shared closes.
  const onScreen = useGameStore((s) => s.sessionShown && s.sessionTab === 'notes');
  const openRef = useRef<string | null>(null);
  openRef.current = readOnly ? selectedId : null; // only the DM's lore can vanish from under the reader
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) { firstRun.current = false; return; }
    if (!onScreen) return;
    void loadList().then((fetched) => {
      if (openRef.current && fetched && !fetched.some((n) => n.id === openRef.current)) deselect();
    });
  }, [onScreen, loadList]);

  /**
   * Write one note's text to the server.
   *
   * Takes what to save rather than reading it from state, because the flush
   * below saves the note being *left behind* — by the time it runs, `selectedId`
   * may already point at a different note.
   */
  const save = useCallback(
    async (snapshot: NoteSnapshot) => {
      if (!campaignId) return;
      setSaving(true);
      setError(null);
      try {
        // A blank title is left out rather than sent: the server requires a
        // non-empty one, and refusing the whole save would take the body with
        // it. The title is restored from the server the next time the note is
        // opened.
        const trimmedTitle = snapshot.title.trim();
        await api.updateNote(campaignId, snapshot.noteId, {
          content: snapshot.content,
          ...(trimmedTitle && { title: trimmedTitle }),
        });
        setSavedSnapshot(snapshot);
        setNotes((prev) =>
          prev.map((n) =>
            n.id === snapshot.noteId
              ? {
                  ...n,
                  ...(trimmedTitle && { title: trimmedTitle }),
                  updatedAt: new Date().toISOString(),
                }
              : n
          )
        );
      } catch (err) {
        setError(apiErrorMessage(err) ?? 'Could not save. Your text is still here — try again.');
      } finally {
        setSaving(false);
      }
    },
    [campaignId]
  );

  /** Save now, if there is anything the server has not been told about. */
  const flush = useCallback(() => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const draft = draftRef.current;
    if (!isUnsaved(draft, savedRef.current) || !draft) return;
    void save(draft);
  }, [save]);

  /** Remembers the folder a new note goes into next. */
  const rememberFolder = useCallback((path: string | null) => {
    setLastFolder(path);
    if (campaignId) optionalStorage.setItem(lastFolderKey(campaignId, kind), path ?? '');
  }, [campaignId, kind]);

  /** Open a note, fetching its body. */
  const openNote = useCallback(
    async (noteId: string) => {
      if (!campaignId) return;
      // Before anything else, because loading overwrites the draft. Relying on
      // the unmount cleanup alone was not enough: the new note's text landed in
      // `draftRef` first, and the outgoing note's edits were gone by the time
      // the cleanup looked for them.
      flush();
      setLoading(true);
      setOpeningId(noteId);
      setError(null);
      loadingBodyRef.current = true;
      try {
        const { note } = await api.getNote(campaignId, noteId);
        setSelectedId(note.id);
        setOpenFromGm(note.fromGm === true);
        if (!inOnly) rememberFolder(note.folder ?? null);
        // A note with text reads rendered; an empty one starts in the editor.
        setEditing((onlyEdit || !note.content.trim()) && !note.fromGm);
        setTitle(note.title);
        setContent(note.content);
        // What was just loaded is, by definition, what the server has. Setting
        // both means a note opened and not typed in is never treated as unsaved.
        // Read-only lore has no draft: nothing of it is ever written back.
        draftRef.current = note.fromGm ? null : { noteId: note.id, title: note.title, content: note.content };
        setSavedSnapshot({ noteId: note.id, title: note.title, content: note.content });
      } catch (err) {
        setError(apiErrorMessage(err) ?? 'Could not open that note.');
      } finally {
        setLoading(false);
        setOpeningId(null);
        // Cleared after the state above has been applied, so the effect that
        // watches `content` does not treat loading a note as a change to save.
        setTimeout(() => { loadingBodyRef.current = false; }, 0);
      }
    },
    [campaignId, flush, rememberFolder, inOnly, onlyEdit]
  );

  // On the Documents tab one note is opened at once, and nothing else is listed.
  const onlyId = only?.noteId;
  useEffect(() => {
    if (onlyId) void openNote(onlyId);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per note asked for; openNote changes with the campaign
  }, [onlyId]);

  // Autosave after a pause in typing. A note is long-form writing; making
  // someone press Save is how work gets lost.
  useEffect(() => {
    if (!selectedId || loadingBodyRef.current || readOnly) return;
    draftRef.current = { noteId: selectedId, title, content };
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(flush, SAVE_DEBOUNCE_MS);
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [content, title, selectedId, readOnly, flush]);

  /**
   * Write out the pending draft when the note is switched or the panel closes.
   *
   * Without this the cleanup above simply cancelled the timer, so anything typed
   * in the last 1.2 seconds before switching notes or navigating away was thrown
   * out — while the panel said "Saved automatically" the whole time. Depending on
   * `selectedId` alone means this cleanup runs when the note changes and on
   * unmount, and not on every keystroke.
   */
  useEffect(() => flush, [selectedId, flush]);

  // The one case a flush cannot cover: the tab closing takes the request with
  // it. Warn instead of pretending, and let the browser word the prompt.
  useEffect(() => {
    const warnIfUnsaved = (event: BeforeUnloadEvent) => {
      if (!isUnsaved(draftRef.current, savedRef.current)) return;
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warnIfUnsaved);
    return () => window.removeEventListener('beforeunload', warnIfUnsaved);
  }, []);

  // The top bar's AI writing help (AiWriteCard) inserts into the open note
  // at its cursor, through the draft, so the autosave carries it; a note it
  // saves joins the list.
  // Where the GM last put the cursor in this note; none yet, and the text goes at its end.
  const cursorRef = useRef<{ start: number; end: number } | null>(null);
  useEffect(() => { cursorRef.current = null; }, [selectedId]);
  useEffect(() => {
    useOpenNote.setState({ refresh: () => { void loadList(); } });
    return () => useOpenNote.setState({ refresh: null });
  }, [loadList]);
  useEffect(() => {
    if (!selectedId) return;
    useOpenNote.setState({
      note: {
        title,
        insert: (text) => setContent((prev) => {
          const start = Math.min(cursorRef.current?.start ?? prev.length, prev.length);
          const end = Math.min(cursorRef.current?.end ?? prev.length, prev.length);
          const before = prev.slice(0, start);
          const gap = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
          return `${before}${gap}${text}${prev.slice(end)}`;
        }),
      },
    });
    return () => useOpenNote.setState({ note: null });
  }, [selectedId, title]);

  /** Makes a note in a folder (the one last open or used unless one is given) and opens it in the editor. */
  const handleCreate = async (inFolder: string | null = newNoteFolder) => {
    if (!campaignId) return;
    // Same reason as openNote: this replaces the draft.
    flush();
    setError(null);
    try {
      // Sessions are numbered by how many of your own there already are.
      const isSession = kind === 'session';
      const start = isSession ? SESSION_TEMPLATE : '';
      const { note } = await api.createNote(
        campaignId,
        isSession ? sessionTitle(notes.filter((n) => n.kind === 'session' && !n.fromGm).length) : NEW_TITLE[kind],
        start,
        inFolder,
        kind,
      );
      await loadList();
      rememberFolder(inFolder);
      setSelectedId(note.id);
      setTitle(note.title);
      setContent(start);
      draftRef.current = { noteId: note.id, title: note.title, content: start };
      setSavedSnapshot({ noteId: note.id, title: note.title, content: start });
      setEditing(true);
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'Could not create a note.');
    }
  };

  /**
   * Renaming is local; the autosave carries it to the server with the body.
   *
   * It used to PUT on every keystroke, so typing a title sent a request per
   * character — up to 120 of them for one rename, with no ordering guarantee
   * between the responses.
   */
  const handleRename = (next: string) => {
    setTitle(next);
    if (!selectedId) return;
    // The list reads from `notes`, so it has to follow along as you type.
    const trimmed = next.trim();
    if (trimmed) {
      setNotes((prev) => prev.map((n) => (n.id === selectedId ? { ...n, title: trimmed } : n)));
    }
  };

  /** Closes the open note. The draft goes first, or the flush on the way out would write it back (a deleted note's text too). */
  const deselect = () => {
    draftRef.current = null;
    setSavedSnapshot(null);
    setSelectedId(null);
    setTitle('');
    setContent('');
  };

  /** Shows another tab: the open note is saved and closed, and the list read again (the GM may have shared more). */
  const chooseKind = (next: NoteKind) => {
    if (next === kind || !campaignId) return;
    flush();
    deselect();
    setSearch('');
    setKind(next);
    optionalStorage.setItem(kindKey(campaignId), next);
    void loadList();
  };

  /** Moves the open note to another tab. */
  const moveToKind = async (to: NoteKind) => {
    if (!campaignId || !selectedId) return;
    flush();
    try {
      await api.updateNote(campaignId, selectedId, { kind: to });
      deselect();
      await loadList();
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'Could not move that note.');
    }
  };

  const handleDelete = async () => {
    if (!campaignId || !selectedId) return;
    setConfirmDelete(false);
    try {
      await api.deleteNote(campaignId, selectedId);
      deselect();
      await loadList();
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'Could not delete that note.');
    }
  };

  /** Moves the open note to a folder or a place in its folder; answers a refusal's message. */
  const placeNote = async (place: { folder?: string | null; position?: number }): Promise<string | null> => {
    if (!campaignId || !selectedId) return null;
    try {
      await api.updateNote(campaignId, selectedId, place);
      await loadList();
      return null;
    } catch (err) {
      return apiErrorMessage(err) ?? 'Could not move that note.';
    }
  };

  const moveFolder = async (path: string, dir: -1 | 1) => {
    // Among this tab's folders; the other tabs' keep their places after them.
    const moved = folderOrderAfterMove(kindFolders, path, dir);
    if (!campaignId || !moved) return;
    try {
      setFolders((await api.orderNoteFolders(campaignId, [...moved, ...folders.filter((f) => !kindFolders.includes(f))])).folders);
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'Could not move that folder.');
    }
  };

  if (!campaignId) return null;

  // The GM's lore is on the Documents tab; a player's own lore note is theirs, so it is listed with their notes.
  const inKind = notes.filter((n) => !n.fromGm && (kind === 'session' ? n.kind === 'session' : (n.kind ?? 'note') === 'note' || (n.kind === 'lore' && !isGm)));
  const kindFolders = folders.filter((path) => inKind.some((n) => n.folder === path || n.folder?.startsWith(`${path}/`)));
  // Where "+" puts a note: the folder last open or used while it holds a note, else the first one; no folder only where there are none.
  const newNoteFolder = lastFolder !== null && kindFolders.includes(lastFolder) ? lastFolder : (kindFolders.find((f) => !f.includes('/')) ?? null);
  const kindLabel = KINDS.find(([k]) => k === kind)?.[1] ?? 'Notes';
  const openSummary = notes.find((n) => n.id === selectedId);
  const noteMove = (dir: -1 | 1) => {
    // Places are among your own notes of this tab; the GM's lore is not yours to place.
    const position = openSummary ? positionAfterMove(inKind.filter((n) => !n.fromGm), openSummary, dir) : null;
    return position === null ? null : () => { void placeNote({ position }).then((refused) => refused && setError(refused)); };
  };
  const noteMenu: MenuItem[] = [
    { kind: 'command', id: 'move-to-folder', label: 'Move to folder…', icon: FolderInput, run: () => setMovingNote(true) },
    ...moveRows(noteMove(-1), noteMove(1)),
    ...KINDS.filter(([k]) => k !== kind).map(([k, label]): MenuItem => ({
      kind: 'command', id: `kind-${k}`, label: `Move to ${label}`, icon: KIND_ICON[k], run: () => { void moveToKind(k); },
    })),
  ];

  /** Back to the list: the draft is written first, as on a tab change. */
  const closeNote = () => { flush(); deselect(); only?.onClose(); };

  const toggleFolder = (path: string) => {
    const next = new Set(folded);
    if (!next.delete(path)) next.add(path);
    setFolded(next);
    optionalStorage.setItem(foldedKey(campaignId, kind), JSON.stringify([...next]));
    rememberFolder(path);
  };

  // Derived from state rather than the refs, so the label re-renders with it.
  const unsaved =
    selectedId !== null && isUnsaved({ noteId: selectedId, title, content }, savedSnapshot);
  const nearLimit = content.length > MAX_CONTENT * 0.9;

  // ---- The list ----
  const Icon = KIND_ICON[kind];
  const query = search.trim();
  const countIn = (path: string) => inKind.filter((n) => n.folder === path || n.folder?.startsWith(`${path}/`)).length;
  /** The notes of one folder ('' none): yours in their order, then the GM's. */
  const notesIn = (path: string) => {
    const here = inKind.filter((n) => (n.folder ?? '') === path);
    return [...here.filter((n) => !n.fromGm), ...here.filter((n) => n.fromGm)];
  };
  /** The notes in no folder come last, and under a heading only where folders stand beside them. */
  const looseNotes = notesIn('');

  /** A note's row: the ring icon, its name in bold, and under it what is worth knowing. A search hit also names its folder. */
  const noteRow = (note: PersonalNoteSummary, showFolder = false) => {
    const meta = [
      note.fromGm ? 'From the DM' : isGm && note.shared ? 'Shared' : null,
      note.updatedAt && shortDate(note.updatedAt),
    ].filter(Boolean).join(' · ');
    return (
      <li key={note.id} className="border-t border-hairline first:border-t-0">
        <button
          type="button"
          onClick={() => { void openNote(note.id); }}
          disabled={openingId !== null}
          className="grid w-full min-h-11 grid-cols-[2.5rem_minmax(0,1fr)_1rem] items-center gap-x-3 rounded-xl px-1 py-2.5 text-left hover:bg-ink/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand disabled:cursor-progress"
        >
          <span aria-hidden="true" className="inline-flex size-10 shrink-0 items-center justify-center rounded-full border border-brand/40 bg-brand/10 text-brand-ink">
            <Icon className="size-5" strokeWidth={1.8} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm leading-5 font-semibold text-ink [overflow-wrap:anywhere]">{note.title}</span>
            <span className="mt-1.5 block text-xs leading-4 text-stone-gray [overflow-wrap:anywhere]">
              {showFolder && note.folder && <><span className="sr-only">In folder </span>{note.folder} · </>}
              {meta}
            </span>
          </span>
          {openingId === note.id
            ? <Loader2 className="size-4 shrink-0 animate-spin text-stone-gray" aria-label="Opening" />
            : <ChevronRight className="size-4 shrink-0 text-stone-gray" aria-hidden="true" />}
        </button>
      </li>
    );
  };

  /** A folder's row: it folds and unfolds, and its ⋯ makes a note in it and moves it among its siblings. */
  const folderRow = (path: string) => {
    const open = !folded.has(path);
    const name = folderName(path);
    const count = countIn(path);
    const at = (dir: -1 | 1) => (folderOrderAfterMove(kindFolders, path, dir) ? () => { void moveFolder(path, dir); } : null);
    return (
      <div key={`folder:${path}`} className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-1">
        <button
          type="button"
          onClick={() => toggleFolder(path)}
          aria-expanded={open}
          aria-label={`${name}, ${count} note${count === 1 ? '' : 's'}`}
          title={open ? `Fold ${name}` : `Show ${name}`}
          className={cn('flex min-h-10 pointer-coarse:min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl border border-transparent px-1 text-left text-sm font-medium hover:bg-ink/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand', path === newNoteFolder ? 'text-brand-ink' : 'text-ink')}
        >
          {open ? <ChevronDown className="w-4 h-4 shrink-0 translate-y-[0.1rem] text-stone-gray" aria-hidden="true" /> : <ChevronRight className="w-4 h-4 shrink-0 translate-y-[0.1rem] text-stone-gray" aria-hidden="true" />}
          <Folder className="w-[18px] h-[18px] shrink-0 text-brand-ink" strokeWidth={1.8} aria-hidden="true" />
          <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
          <span className="inline-flex h-5 shrink-0 items-center justify-center rounded-full bg-ink/10 px-u8 text-xs font-medium tabular-nums text-warm-gray"><span className="translate-y-[0.05rem] [text-box:trim-both_cap_alphabetic]">{count}</span></span>
        </button>
        <ScenesMenu
          label={`More for folder ${name}`}
          sheetTitle={name}
          title={`More for folder ${name}`}
          items={[
            { kind: 'command', id: 'new-here', label: 'New note here', icon: FilePlus, run: () => { void handleCreate(path); } },
            ...moveRows(at(-1), at(1)),
          ]}
          buttonClassName={cn(
            'inline-flex size-10 pointer-coarse:size-11 shrink-0 items-center justify-center rounded-xl border border-transparent text-stone-gray hover:bg-ink/5 hover:text-ink',
            'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand aria-expanded:bg-brand/20 aria-expanded:text-brand-ink aria-expanded:border-brand',
          )}
        >
          <Ellipsis className="w-5 h-5" aria-hidden="true" />
        </ScenesMenu>
      </div>
    );
  };

  /** A folder's row, then one block under its line with its notes and its subfolders, as the Scenes. */
  const folderTree = (parent: string | null): ReactNode[] =>
    kindFolders
      .filter((path) => (parent === null ? !path.includes('/') : path.startsWith(`${parent}/`) && !path.slice(parent.length + 1).includes('/')))
      .flatMap((path) => {
        if (folded.has(path)) return [folderRow(path)];
        const inside = notesIn(path);
        const sub = folderTree(path);
        if (inside.length === 0 && sub.length === 0) return [folderRow(path)];
        return [
          folderRow(path),
          <div key={`in:${path}`} className="ml-[7px] flex shrink-0 flex-col gap-2 border-l border-hairline pl-2">
            {inside.length > 0 && <ul>{inside.map((n) => noteRow(n))}</ul>}
            {sub}
          </div>,
        ];
      });

  const hits = query ? inKind.filter((n) => matchesSearch(n.title, query)) : [];

  const listView = (
    <>
      <div className="flex items-center gap-u8">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 z-10 size-[18px] -translate-y-1/2 text-stone-gray" aria-hidden="true" />
          <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search notes" aria-label={`Search ${kindLabel.toLowerCase()}`} className="h-10 pl-10 text-sm" />
        </div>
        <IconButton icon={Plus} label="New note" title={newNoteFolder ? `New note in ${folderName(newNoteFolder)}` : 'New note'} onClick={() => { void handleCreate(); }} className="size-10! pointer-coarse:size-11!" />
      </div>

      {error && <p className="text-xs text-danger-ink">{error}</p>}

      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain pb-4">
        {query ? (
          hits.length === 0
            ? <p className="px-1 pt-4 text-center text-sm text-stone-gray">No note is named like that.</p>
            : <ul aria-label="Search results">{hits.map((n) => noteRow(n, true))}</ul>
        ) : inKind.length === 0 ? (
          <div className="flex flex-col items-center px-4 pt-6 text-center">
            <Icon className="w-9 h-9 text-warm-gray/40 mb-2" aria-hidden="true" />
            <p className="text-xs text-warm-gray">
              {kind === 'session' && 'One note per session: what happened and what is still open. Only you can read them.'}
              {kind === 'note' && 'Notes only you can read. Write in Markdown — headings, lists, links — and read them laid out.'}
            </p>
          </div>
        ) : (
          <>
            {folderTree(null)}
            {looseNotes.length > 0 && kindFolders.length > 0 && <h3 className="px-1 pt-1 font-body text-xs font-medium text-stone-gray">No folder</h3>}
            {looseNotes.length > 0 && <ul>{looseNotes.map((n) => noteRow(n))}</ul>}
          </>
        )}
      </div>
    </>
  );

  // ---- One note ----
  const noteView = (
    <>
      <div className="flex items-center gap-u8">
        <button
          type="button"
          onClick={closeNote}
          className="touch-hit inline-flex min-h-10 pointer-coarse:min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl px-1 text-left text-sm font-medium text-ink hover:bg-ink/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
        >
          <ArrowLeft className="size-4 shrink-0 text-stone-gray" aria-hidden="true" />
          {only ? only.back ?? 'Back to documents' : `All ${kindLabel.toLowerCase()}`}
        </button>
        {readOnly ? (
          <StatusPill tone="brand" icon={BookOpen}>from the DM</StatusPill>
        ) : (
          <>
            <IconButton
              icon={editing ? Eye : Pencil}
              label={editing ? 'Preview' : 'Edit'}
              title={editing ? 'Preview' : 'Edit'}
              onClick={() => setEditing((on) => !on)}
            />
            {!only && (
              <>
                <ScenesMenu label={`More for ${title || 'this note'}`} sheetTitle={title || 'Note'} title="More for this note" items={noteMenu} buttonClassName={MORE_BUTTON}>
                  <Ellipsis className="size-4 shrink-0 pointer-coarse:size-[18px]" aria-hidden="true" />
                </ScenesMenu>
                <IconButton icon={Trash2} label="Delete note" title="Delete note" tone="danger" onClick={() => setConfirmDelete(true)} />
              </>
            )}
          </>
        )}
      </div>

      {error && <p className="text-xs text-danger-ink">{error}</p>}

      {/* Reading: the title is a heading, which wraps, and a line says where the note is filed. Editing: the title is a field. */}
      {editing && !readOnly ? (
        <Input
          value={title}
          onChange={(e) => handleRename(e.target.value)}
          maxLength={120}
          aria-label="Note title"
          className="text-sm font-semibold"
        />
      ) : (
        <div className="flex flex-col gap-1.5 px-1">
          <h3 className={`text-base leading-6 [overflow-wrap:anywhere] ${TITLE_FACE}`}>{title}</h3>
          {openSummary && (readOnly || openSummary.folder || openSummary.updatedAt) && (
            <p className="text-xs leading-4 text-stone-gray [overflow-wrap:anywhere]">
              {/* Opened from a panel of handouts, a reader is told no folder of the DM's. */}
              {openSummary.folder && !(only && readOnly) && <><Folder className="mr-1 inline size-3.5 align-[-2px]" aria-hidden="true" /><span className="sr-only">In folder </span>{openSummary.folder} · </>}
              {[readOnly && 'From the DM', openSummary.updatedAt && shortDate(openSummary.updatedAt)].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>
      )}
      {loading ? (
        <div className="flex-1 flex items-center justify-center text-warm-gray">
          <Loader2 className="w-5 h-5 animate-spin" />
        </div>
      ) : editing && !readOnly ? (
        <Textarea
          onSelect={(e) => { cursorRef.current = { start: e.currentTarget.selectionStart, end: e.currentTarget.selectionEnd }; }}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder={'# Heading\n\n- a list\n- of things\n\n[a link](https://example.com)'}
          aria-label="Note content"
          // Matches the server's cap, so the editor cannot get into a
          // state where every autosave is refused.
          maxLength={MAX_CONTENT}
          className="flex-1 min-h-48 text-sm font-mono"
        />
      ) : (
        /* Rendered preview, through the app's one Markdown component:
           raw HTML off, unsafe links stripped, tables and single-newline
           breaks on. */
        <div className="flex-1 min-h-48 overflow-y-auto px-3 py-2 border border-warm-amber/30 rounded-ui bg-parchment/60 prose-notes">
          {content.trim() ? (
            <Markdown>{content}</Markdown>
          ) : (
            <p className="text-xs text-warm-gray italic">Nothing written yet.</p>
          )}
        </div>
      )}

      {!readOnly && !loading && selectedId && campaignId && openSummary?.kind === 'session' && (
        <SessionSummaryHelp
          key={selectedId}
          campaignId={campaignId}
          noteId={selectedId}
          beforeWrite={async () => {
            if (saveTimerRef.current) { clearTimeout(saveTimerRef.current); saveTimerRef.current = null; }
            const draft = draftRef.current;
            if (draft && isUnsaved(draft, savedRef.current)) await save(draft);
          }}
          onAdd={(text) => setContent((prev) => `${prev.trimEnd()}${prev.trim() ? '\n\n' : ''}## AI summary\n\n${text.trim()}\n`)}
        />
      )}

      {!readOnly && (
        <div className="flex items-center justify-between text-xs text-warm-gray">
          <span aria-live="polite">
            {saving ? 'Saving' : unsaved ? 'Unsaved changes' : 'Saved'}
          </span>
          <span className={nearLimit ? 'text-danger-ink font-semibold' : ''}>
            {content.length.toLocaleString()} / {MAX_CONTENT.toLocaleString()}
          </span>
        </div>
      )}
    </>
  );

  return (
    <>
      <ConfirmDialog
        isOpen={confirmDelete}
        title="Delete note"
        message={`Delete "${title}"? This cannot be undone.`}
        confirmLabel="Delete"
        variant="danger"
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(false)}
      />

      {movingNote && openSummary && (
        <MoveToFolderDialog
          itemName={openSummary.title}
          current={openSummary.folder ?? null}
          folders={kindFolders}
          onSubmit={async (to) => {
            const refused = await placeNote({ folder: to });
            if (!refused) setMovingNote(false);
            return refused;
          }}
          onClose={() => setMovingNote(false)}
        />
      )}

      <div className="h-full flex flex-col gap-u8 overflow-y-auto">
        {!selectedId && !only && (
          <ChoiceSegments
            label="Kind of note"
            hideLabel
            value={showDrafts ? 'drafts' : kind}
            options={isGm ? [...KINDS, ['drafts', 'Drafts'] as const] : KINDS}
            onChange={(next) => {
              if (next === 'drafts') { setShowDrafts(true); return; }
              setShowDrafts(false);
              chooseKind(next);
            }}
          />
        )}
        {showDrafts && !selectedId && !only && campaignId ? <AiDraftsList campaignId={campaignId} /> : selectedId || only ? noteView : listView}
      </div>
    </>
  );
}
