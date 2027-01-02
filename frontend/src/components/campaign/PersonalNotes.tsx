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
 * is gone: the GM's lore is read and edited from Handouts, which opens it here
 * with `only` (the one note, in the editor or read-only, and "back" to the list
 * it came from). A lore note a player wrote stays theirs and is listed with
 * their notes, as it is private; the data is not changed.
 *
 * Mistwarden, 2026-12-23: tabs My notes, Sessions (the past sessions, for every
 * role) and, for the DM, Drafts. My notes filters All, Notes, Session notes, and
 * draws flat folder groups and rows as Handouts does (panelList). The DM's lore
 * shared with a player is listed among their notes, read-only and in no folder.
 *
 * Mistwarden, 2027-01-01: the "+" menu downloads one's own notes as a Markdown file, and for the DM the campaign's (lore
 * and recaps), in the format of a left campaign's download (utils/leftCampaignNotes).
 */

import Unfold from '@/components/ui/Unfold';
import { useCallback, useEffect, useRef, useState } from 'react';
import { tabShown, useTabShown } from '@/hooks/useTabShown';
import Markdown from '@/components/common/Markdown';
import { ArrowDown, ArrowLeftRight, ArrowUp, CalendarDays, ChevronLeft, Download, Ellipsis, Eye, FolderInput, Loader2, NotebookPen, Pencil, Plus, ScrollText, Sparkles, Trash2 } from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useChangeReload } from '@/hooks/useChangeReload';
import { useOnRejoin } from '@/hooks/useOnRejoin';
import { sharedRows, useRowsNear } from '@/hooks/useRowsNear';
import { useGameStore, type NotesTab } from '@/stores/gameStore';
import api from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import { downloadTextFile } from '@/utils/download';
import { campaignNotesSummary, leftCampaignFilename, leftCampaignMarkdown } from '@/utils/leftCampaignNotes';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import Button from '@/components/ui/Button';
import { Hint, Input, Textarea } from '@/components/ui';
import FormatBar from '@/components/common/FormatBar';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { Row, RowGroup } from '@/components/ui/Row';
import type { HeadTab } from '@/components/sheet-head/HeadTabs';
import PressedTabs from '@/components/sheet-head/PressedTabs';
import { optionalStorage } from '@/utils/optionalStorage';
import { useOpenNote } from './AiWriteCard';
import AiDraftsList from '@/components/ai/AiDraftsList';
import SessionSummaryHelp from '@/components/ai/SessionSummaryHelp';
import ScenesMenu from './ScenesMenu';
import MoveToFolderDialog from './MoveToFolderDialog';
import SessionHistory, { type RecapDrafts } from './SessionHistory';
import { HandoutRing } from './HandoutsDialogs';
import { LibraryScroll } from './LibraryScroll';
import { LibraryStatus } from './LibraryControls';
import { CAP, CHOSEN, FolderHead, LIST_SCROLL, ListSearch, MORE, NONE, PLUS_BUTTON, RowMore, SEGMENTS, useRowMenu } from './panelList';
import type { MenuItem } from '@/components/ui/menu';
import { folderOrderAfterMove, matchesSearch, positionAfterMove } from '@/utils/folders';
import { handoutDate, timeGroups } from '@/utils/handouts';
import { groupThousands } from '@/utils/itemCost';
import { cn } from '@/utils/cn';
import type { PersonalNoteSummary } from '@/types';
import { dayText } from '@/utils/format';
import '@/styles/note-markdown.css';

/** Matches the server's cap; the counter turns amber as it is approached. */
const MAX_CONTENT = 100_000;

/** How long to wait after the last keystroke before saving. */
const SAVE_DEBOUNCE_MS = 1200;

/** What the list shows: everything, the notes, or the session notes. */
type Filter = 'all' | 'note' | 'session';
const FILTERS = [['all', 'All'], ['note', 'Notes'], ['session', 'Session notes']] as const;
type Tab = NotesTab;
const TABS: HeadTab<Tab>[] = [{ id: 'mine', label: 'My notes', icon: NotebookPen }, { id: 'sessions', label: 'Sessions', icon: CalendarDays }];
const DM_TABS: HeadTab<Tab>[] = [...TABS, { id: 'drafts', label: 'Drafts', icon: Sparkles }];

/** What a new session note starts with. */
export const SESSION_TEMPLATE = '## Recap\n\n## Happened\n\n## Loose ends\n';

/** "Session 3, 11 Dec 2026", for the third session note, on the day's local date. */
export const sessionTitle = (existing: number, now = new Date()): string =>
  `Session ${existing + 1}, ${dayText(now, now, true)}`;

/** The filter is kept per campaign under the key of the old tabs: their 'session' still opens the session notes. */
const filterKey = (campaignId: string) => `mistwarden.notes.kind.${campaignId}`;
const storedFilter = (campaignId: string | undefined): Filter => {
  const stored = campaignId ? optionalStorage.getItem(filterKey(campaignId)) : null;
  return stored === 'session' ? 'session' : stored === 'notes' ? 'note' : 'all';
};

/** The note folders folded in a campaign, kept per device. */
const foldedKey = (campaignId: string) => `mistwarden.noteFolders.${campaignId}.note`;

/** The folder a new note goes into, kept per device. */
const lastFolderKey = (campaignId: string) => `mistwarden.noteFolderLast.${campaignId}.note`;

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

/**
 * Opens one note and nothing else, as Handouts does: `edit` starts in the editor, `onClose` is "back", and a change of
 * `stamp` (the row as the last read of the lists made it) reads the open note again.
 */
export interface OnlyNote { noteId: string; edit?: boolean; back?: string; /** Who reads it, said under the field. */ readers?: string; stamp?: object | null; onClose: () => void }

export default function PersonalNotes({ only }: { only?: OnlyNote } = {}) {
  const { campaign, userRole } = useCampaign();
  const campaignId = campaign?.id;
  const isGm = userRole === 'GM';
  const inOnly = only !== undefined;
  const onlyEdit = only?.edit === true;
  // In the store: the Session tab's "Past sessions" opens Sessions here.
  const tab = useGameStore((s) => s.notesTab);
  const setTab = useGameStore((s) => s.setNotesTab);
  const [filter, setFilter] = useState<Filter>(() => storedFilter(campaignId));
  useEffect(() => { setFilter(storedFilter(campaignId)); }, [campaignId]);

  const [notes, setNotes] = useState<PersonalNoteSummary[]>([]);
  /** The writer's folders in order. */
  const [folders, setFolders] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  /** The folders folded, kept per device; '' is "No folder". */
  const [folded, setFolded] = useState<Set<string>>(new Set());
  /** The folder a new note goes into: the last one opened, folded or made a note in, kept per device. */
  const [lastFolder, setLastFolder] = useState<string | null>(null);
  /** The note being fetched, which its row shows. */
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [movingId, setMovingId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [content, setContent] = useState('');
  const [title, setTitle] = useState('');
  /** Whether the open note is in the editor; a note with text opens rendered. */
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The download under way, and what the last one did. */
  const [downloading, setDownloading] = useState<'mine' | 'campaign' | null>(null);
  const [downloaded, setDownloaded] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<{ id: string; title: string } | null>(null);
  /** The GM's shared lore is read-only for the players it is shared with. */
  const [openFromGm, setOpenFromGm] = useState(false);
  const readOnly = openFromGm || notes.find((n) => n.id === selectedId)?.fromGm === true;
  const { menu, setMenu, toggleMenu, handlers: menuHandlers } = useRowMenu();
  // Held here: the Sessions tab goes away when another is chosen.
  const recapDrafts: RecapDrafts = useState<Record<string, string>>({});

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
  /** The save on its way, which a download waits for. */
  const savingRef = useRef<Promise<void> | null>(null);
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
      return undefined; // nothing is known of the list, so an open note does not close over it
    }
  }, [campaignId]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (!campaignId) return;
    try {
      const stored: unknown = JSON.parse(optionalStorage.getItem(foldedKey(campaignId)) ?? '[]');
      setFolded(new Set(Array.isArray(stored) ? stored.filter((f): f is string => typeof f === 'string') : []));
    } catch {
      setFolded(new Set());
    }
    setLastFolder(optionalStorage.getItem(lastFolderKey(campaignId)) || null);
  }, [campaignId]);

  // The panel stays mounted while another tab is shown, so read the list again
  // each time it comes back and after a reconnect: the GM may have shared, edited
  // or unshared lore meanwhile, and an open note of the GM's that is no longer
  // shared closes.
  const openRef = useRef<string | null>(null);
  openRef.current = readOnly ? selectedId : null; // only the DM's lore can vanish from under the reader
  const readAgain = () => {
    if (inOnly) return; // Handouts reads its own list and closes what left it
    void loadList().then((fetched) => {
      if (openRef.current && fetched && !fetched.some((n) => n.id === openRef.current)) deselect();
    });
  };
  useTabShown('notes', readAgain);
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) { firstRun.current = false; return; }
    if (tabShown('notes')) readAgain();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the campaign changes
  }, [loadList]);
  const { joinedEpoch } = useWebSocket();
  useOnRejoin(joinedEpoch, readAgain);
  // The DM shared, hid or deleted lore.
  useChangeReload('documents.changed', campaignId, readAgain);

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
    savingRef.current = save(draft);
  }, [save]);

  /** Remembers the folder a new note goes into next. */
  const rememberFolder = useCallback((path: string | null) => {
    setLastFolder(path);
    if (campaignId) optionalStorage.setItem(lastFolderKey(campaignId), path ?? '');
  }, [campaignId]);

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

  // The open note may have changed elsewhere (the DM's lore, or a note Handouts shows): read it again after each read of
  // the list, never over text being typed. The row itself is the sign, not its date: a player's date of a shared note
  // stays the day it was shown, so that the server never says when a note was edited.
  const stamp: object | null | undefined = only ? only.stamp : readOnly ? notes.find((n) => n.id === selectedId) : undefined;
  const seenStamp = useRef<{ id: string | null; stamp: object | null | undefined }>({ id: null, stamp: undefined });
  const openIdRef = useRef<string | null>(null);
  openIdRef.current = selectedId;
  const editingRef = useRef(editing);
  editingRef.current = editing;
  useEffect(() => {
    const was = seenStamp.current;
    seenStamp.current = { id: selectedId, stamp };
    if (!campaignId || !selectedId || was.id !== selectedId || !was.stamp || !stamp || was.stamp === stamp) return;
    const before = draftRef.current;
    if (editingRef.current || isUnsaved(before, savedRef.current)) return;
    let latest = true;
    api.getNote(campaignId, selectedId).then(({ note }) => {
      // A newer read asked, typed or left meanwhile: what is on screen stays.
      if (!latest || openIdRef.current !== note.id || editingRef.current || draftRef.current !== before) return;
      draftRef.current = before && { noteId: note.id, title: note.title, content: note.content };
      setTitle(note.title);
      setContent(note.content);
      setSavedSnapshot({ noteId: note.id, title: note.title, content: note.content });
    }, () => undefined);
    return () => { latest = false; };
  }, [campaignId, selectedId, stamp]);

  // From Handouts one note is opened at once, and nothing else is listed.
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
  const fieldRef = useRef<HTMLTextAreaElement>(null);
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

  /** Makes a note or a session note in a folder and opens it in the editor. */
  const handleCreate = async (kind: 'note' | 'session', inFolder: string | null) => {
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
        isSession ? sessionTitle(notes.filter((n) => n.kind === 'session' && !n.fromGm).length) : 'Untitled note',
        start,
        inFolder,
        kind,
      );
      await loadList();
      // A filter that would hide the new note on the way back gives way.
      if (filter !== 'all' && filter !== kind) chooseFilter('all');
      rememberFolder(inFolder);
      setSelectedId(note.id);
      setOpenFromGm(false);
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

  /** Saves a Markdown file of one's own notes, or for the DM of the campaign's: its lore and the recaps. */
  const download = async (which: 'mine' | 'campaign') => {
    if (!campaign || downloading) return;
    setDownloading(which);
    setDownloaded(null);
    setError(null);
    try {
      // The note just left may still be on its way to the server.
      await savingRef.current;
      const mine = which === 'mine' ? await api.downloadMyNotes(campaign.id) : null;
      const campaigns = mine ? null : await api.downloadCampaignNotes(campaign.id);
      const file = { notes: [], ...mine, ...campaigns };
      if (Object.values(file).every((list) => list.length === 0)) {
        setDownloaded(which === 'mine' ? 'You have no notes to download yet.' : 'The campaign has no lore notes and no recaps yet.');
        return;
      }
      downloadTextFile(
        leftCampaignFilename(campaign.name, which === 'mine' ? 'notes' : 'campaign notes'),
        leftCampaignMarkdown({ campaign, ...file }),
        'text/markdown',
      );
      setDownloaded(campaigns ? campaignNotesSummary(campaigns.notes, campaigns.sessions.length) : 'Downloaded your notes.');
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'Could not download the notes.');
    } finally {
      setDownloading(null);
    }
  };

  const chooseFilter = (next: Filter) => {
    setFilter(next);
    if (campaignId) optionalStorage.setItem(filterKey(campaignId), next === 'note' ? 'notes' : next);
  };

  /** Shows another tab: the open note is saved and closed, and the list read again (the GM may have shared more). */
  const chooseTab = (next: Tab) => {
    flush();
    deselect();
    setSearch('');
    setTab(next);
    if (next === 'mine') void loadList();
  };

  /** Turns a note into a session note or back. */
  const changeKind = async (id: string, to: 'note' | 'session') => {
    if (!campaignId) return;
    if (id === selectedId) flush();
    try {
      await api.updateNote(campaignId, id, { kind: to });
      await loadList();
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'Could not move that note.');
    }
  };

  const handleDelete = async () => {
    if (!campaignId || !deleting) return;
    const { id } = deleting;
    setDeleting(null);
    try {
      await api.deleteNote(campaignId, id);
      if (id === selectedId) deselect();
      await loadList();
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'Could not delete that note.');
    }
  };

  /** Moves a note to a folder or a place in its folder; answers a refusal's message. */
  const placeNote = async (id: string, place: { folder?: string | null; position?: number }): Promise<string | null> => {
    if (!campaignId) return null;
    try {
      await api.updateNote(campaignId, id, place);
      await loadList();
      return null;
    } catch (err) {
      return apiErrorMessage(err) ?? 'Could not move that note.';
    }
  };

  const moveFolder = async (path: string, dir: -1 | 1) => {
    // Among the folders on screen; the others keep their places after them.
    const moved = folderOrderAfterMove(shownFolders, path, dir);
    if (!campaignId || !moved) return;
    try {
      setFolders((await api.orderNoteFolders(campaignId, [...moved, ...folders.filter((f) => !shownFolders.includes(f))])).folders);
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'Could not move that folder.');
    }
  };

  /** The notes near the part on screen, over all folders. */
  const near = useRowsNear(Infinity, JSON.stringify([search, filter]));

  if (!campaignId) return null;

  // The GM's lore is in Handouts; a player also reads what is shared with them here, in no folder (the DM's folders are
  // not theirs). A player's own lore note is theirs, so it is listed with their notes.
  const listed = notes
    .filter((n) => (isGm ? !n.fromGm && n.kind !== 'lore' : true))
    .filter((n) => filter === 'all' || (filter === 'session') === (n.kind === 'session'))
    .map((n) => (n.fromGm ? { ...n, folder: null } : n));
  const shownFolders = folders.filter((path) => listed.some((n) => n.folder === path || n.folder?.startsWith(`${path}/`)));
  // Where "+" puts a note: the folder last open or used while it holds a note, else the first one; no folder only where there are none.
  const newNoteFolder = lastFolder !== null && shownFolders.includes(lastFolder) ? lastFolder : (shownFolders.find((f) => !f.includes('/')) ?? null);
  const openSummary = notes.find((n) => n.id === selectedId);

  /** A note's place is among your own notes of its kind, as the server counts. */
  const noteMove = (note: PersonalNoteSummary, dir: -1 | 1) => {
    const position = positionAfterMove(notes.filter((n) => !n.fromGm && (n.kind ?? 'note') === (note.kind ?? 'note')), note, dir);
    return position === null ? null : () => { void placeNote(note.id, { position }).then((refused) => refused && setError(refused)); };
  };
  const noteItems = (note: PersonalNoteSummary): MenuItem[] => {
    const up = noteMove(note, -1);
    const down = noteMove(note, 1);
    const to = note.kind === 'session' ? 'note' : 'session';
    return [
      { kind: 'command', id: 'move', icon: FolderInput, label: 'Move to folder', run: () => setMovingId(note.id) },
      { kind: 'command', id: 'up', icon: ArrowUp, label: 'Move up', disabled: !up, run: () => up?.() },
      { kind: 'command', id: 'down', icon: ArrowDown, label: 'Move down', disabled: !down, run: () => down?.() },
      { kind: 'command', id: 'kind', icon: ArrowLeftRight, label: to === 'note' ? 'Change to note' : 'Change to session note', run: () => { void changeKind(note.id, to); } },
      { kind: 'separator', id: 'end' },
      { kind: 'command', id: 'delete', icon: Trash2, label: 'Delete', tone: 'danger', run: () => setDeleting({ id: note.id, title: note.title }) },
    ];
  };
  const folderItems = (path: string): MenuItem[] => {
    const can = (dir: -1 | 1) => folderOrderAfterMove(shownFolders, path, dir) !== null;
    return [
      { kind: 'command', id: 'new', icon: Plus, label: 'New note here', run: () => { void handleCreate(filter === 'session' ? 'session' : 'note', path); } },
      { kind: 'separator', id: 'order' },
      { kind: 'command', id: 'up', icon: ArrowUp, label: 'Move up', disabled: !can(-1), run: () => { void moveFolder(path, -1); } },
      { kind: 'command', id: 'down', icon: ArrowDown, label: 'Move down', disabled: !can(1), run: () => { void moveFolder(path, 1); } },
    ];
  };

  /** Back to the list: the draft is written first, as on a tab change. */
  const closeNote = () => { flush(); deselect(); only?.onClose(); };

  const toggleFolder = (path: string) => {
    const next = new Set(folded);
    if (!next.delete(path)) next.add(path);
    setFolded(next);
    optionalStorage.setItem(foldedKey(campaignId), JSON.stringify([...next]));
    if (path) rememberFolder(path);
  };

  // Derived from state rather than the refs, so the label re-renders with it.
  const unsaved =
    selectedId !== null && isUnsaved({ noteId: selectedId, title, content }, savedSnapshot);
  const nearLimit = content.length > MAX_CONTENT * 0.9;
  const spinner = <Loader2 className="size-5 animate-spin" aria-hidden="true" />;

  // ---- The list ----
  const now = new Date();
  const query = search.trim();

  /** A note's row: its ring, its name, and under it who it is from and when; a search hit names its folder. */
  const noteRow = (note: PersonalNoteSummary, inSearch = false, underToday = false) => {
    const parts = [
      note.fromGm && 'From the DM',
      inSearch && note.folder,
      // A session note's name holds its date.
      note.kind !== 'session' && note.updatedAt && handoutDate(note.updatedAt, now, underToday),
    ].filter((p): p is string => typeof p === 'string' && p !== '');
    const own = !note.fromGm;
    return (
      <Row
        key={note.id}
        data-menu={own ? note.id : undefined}
        lead={<HandoutRing icon={note.kind === 'note' || !note.kind ? NotebookPen : ScrollText} />}
        title={note.title}
        line={parts.length ? <span className="library-row-parts text-sm">{parts.map((p, i) => <span key={i}>{p}</span>)}</span> : undefined}
        fill="hover:before:bg-ink/[.06]"
        trailing={openingId === note.id
          ? <span role="status" aria-label="Opening" className="-my-0.5 -mr-3 grid size-11 place-items-center text-ink-secondary">{spinner}</span>
          : own ? <span className="relative z-10 -my-0.5 -mr-3 flex"><RowMore name={note.title} menuKey={note.id} open={menu?.key === note.id} onPress={toggleMenu} /></span> : undefined}
      >
        <button type="button" aria-label={`Open ${note.title}`} disabled={openingId !== null} onClick={() => { void openNote(note.id); }} className="absolute inset-0 rounded-lg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand disabled:cursor-progress" />
      </Row>
    );
  };

  const shared = sharedRows(near.drawn);

  /** Top folders in the writer's order, each followed by the folders in it; a folded one hides them. */
  const tree = (parent: string | null): string[] =>
    shownFolders
      .filter((path) => (parent === null ? !path.includes('/') : path.startsWith(`${parent}/`) && !path.slice(parent.length + 1).includes('/')))
      .flatMap((path) => [path, ...(folded.has(path) ? [] : tree(path))]);

  const folderGroup = (path: string) => {
    const open = !folded.has(path);
    const here = listed.filter((n) => (n.folder ?? '') === path);
    // The head counts what is inside it, its folders included; "No folder" its own.
    const count = path ? listed.filter((n) => n.folder === path || n.folder?.startsWith(`${path}/`)).length : here.length;
    return (
      <RowGroup as="div" key={path || 'none'}>
        <FolderHead title={path ? path.split('/').join(' / ') : 'No folder'} count={count} unit="note" open={open} menuKey={path ? `f:${path}` : undefined} menuOpen={!!path && menuFolder === path} onMenu={toggleMenu} onToggle={() => toggleFolder(path)} />
        <Unfold open={open}>{open && <div className="row-list">{shared.take(here.filter((n) => !n.fromGm).concat(here.filter((n) => n.fromGm))).map((n) => noteRow(n))}</div>}</Unfold>
      </RowGroup>
    );
  };

  const hits = query
    ? listed
      .filter((n) => matchesSearch(n.title, query))
      .map((n) => ({ ...n, date: n.updatedAt }))
      .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
    : [];
  const empty = query
    ? (hits.length === 0 ? 'No note is named like that.' : null)
    : listed.length > 0 ? null
      : filter === 'session'
        ? 'One note per session: what happened and what is still open. Only you can read them.'
        : 'Notes only you can read. Write in Markdown and read it laid out, with headings, lists and links.';

  const addItems: MenuItem[] = [
    { kind: 'command', id: 'note', icon: NotebookPen, label: 'New note', run: () => { void handleCreate('note', newNoteFolder); } },
    { kind: 'command', id: 'session', icon: CalendarDays, label: 'New session note', run: () => { void handleCreate('session', newNoteFolder); } },
    { kind: 'separator', id: 'files' },
    { kind: 'command', id: 'download', icon: Download, label: 'Download my notes', note: 'With your saved rolls, as one text file.', disabled: downloading !== null, run: () => { void download('mine'); } },
    // Players' own notes are theirs alone, so the DM's file has none.
    ...(isGm ? [{ kind: 'command', id: 'download-campaign', icon: Download, label: 'Download campaign notes', note: 'Lore and the recaps of past sessions.', disabled: downloading !== null, run: () => { void download('campaign'); } } as MenuItem] : []),
  ];

  const menuNote = menu && notes.find((n) => n.id === menu.key);
  const menuFolder = menu?.key.startsWith('f:') ? menu.key.slice(2) : null;
  const menuName = menuFolder ?? menuNote?.title ?? '';
  const menuItems = !menu ? [] : menuFolder !== null ? folderItems(menuFolder) : menuNote ? [{ kind: 'command', id: 'open', icon: Eye, label: 'Open', run: () => { void openNote(menuNote.id); } } as MenuItem, ...noteItems(menuNote)] : [];

  const listView = (
    <>
      <ListSearch
        label="Search notes"
        value={search}
        onChange={setSearch}
        buttons={(
          <ScenesMenu label="Add or download" title="Add or download." asPanel items={addItems} buttonClassName={PLUS_BUTTON}>
            <Plus className="size-5" aria-hidden="true" />
          </ScenesMenu>
        )}
      >
        <ChoiceSegments label="Show" hideLabel value={filter} options={FILTERS} onChange={chooseFilter} chosenClass={{ all: CHOSEN, note: CHOSEN, session: CHOSEN }} className={SEGMENTS} />
      </ListSearch>
      <LibraryStatus message={downloading ? { ok: true, text: 'Fetching the notes for the download.' } : downloaded ? { ok: true, text: downloaded } : null} />
      {error && <p role="alert" className={cn('mx-4 mt-6 text-center text-sm leading-5 text-danger-ink text-balance', CAP)}>{error}</p>}
      <LibraryScroll className={LIST_SCROLL}>
        <div {...menuHandlers}>
          {empty ? <p className={cn(NONE, CAP)}>{empty}</p> : query ? (
            timeGroups(hits, now).map((period) => (
              <RowGroup as="div" key={period.key} title={period.title} count={period.rows.length}>
                <div className="row-list">{shared.take(period.rows).map((n) => noteRow(n, true, period.key === 'today'))}</div>
              </RowGroup>
            ))
          ) : (
            <>
              {listed.some((n) => !n.folder) && folderGroup('')}
              {tree(null).map(folderGroup)}
            </>
          )}
          {shared.more() && <div ref={near.end} />}
        </div>
      </LibraryScroll>
      {menu && menuItems.length > 0 && (
        <ScenesMenu key={`${menu.key}:${menu.rect.left}:${menu.rect.top}`} label={`More for ${menuName}`} sheetTitle={menuName} asPanel items={menuItems} opened={menu} align={menu.align} onClose={() => setMenu(null)} />
      )}
    </>
  );

  // ---- One note ----
  const fieldLabel = 'mt-6 flex flex-col gap-3 text-sm font-semibold text-ink';
  const status = saving ? 'Saving' : unsaved ? 'Unsaved changes' : 'Saved';
  const noteView = (
    <>
      <div className="flex shrink-0 items-center gap-1 border-b border-hairline px-1 py-[3px]">
        <button
          type="button"
          onClick={closeNote}
          className="inline-flex min-h-11 min-w-0 items-center gap-1.5 rounded-[10px] px-2 text-left text-sm font-semibold text-ink-secondary hover:bg-fill focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
        >
          <ChevronLeft className="size-3.5 shrink-0" aria-hidden="true" />
          {only ? only.back ?? 'Back' : 'All notes'}
        </button>
        <span className="min-h-11 flex-1" />
        {!readOnly && !loading && selectedId && (
          <Button
            variant="soft-ghost"
            iconOnly
            icon={editing ? Eye : Pencil}
            className="[&>svg]:size-5 [&>svg]:[stroke-width:1.6]"
            aria-label={editing ? 'Preview' : 'Edit'}
            title={editing ? 'Preview.' : 'Edit.'}
            onClick={() => setEditing((on) => !on)}
          />
        )}
        {!readOnly && !only && openSummary && (
          <ScenesMenu label={`More for ${title || 'this note'}`} sheetTitle={title || 'Note'} title="More." asPanel items={noteItems(openSummary)} buttonClassName={MORE}>
            <Ellipsis className="size-5" aria-hidden="true" />
          </ScenesMenu>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4">
        {error && <p role="alert" className="mt-4 text-sm leading-5 text-danger-ink">{error}</p>}
        {loading ? (
          <div className="flex justify-center pt-6 text-ink-muted">{spinner}</div>
        ) : editing && !readOnly ? (
          <>
            <label className={fieldLabel}>
              <span className={CAP}>Title</span>
              <Input value={title} onChange={(e) => handleRename(e.target.value)} maxLength={120} aria-label="Note title" className="h-11 rounded-[10px]! border-ink/20! bg-surface-dark! px-3! text-base font-normal" />
            </label>
            <label className={fieldLabel}>
              <span className={CAP}>Note</span>
              <Textarea
                ref={fieldRef}
                onSelect={(e) => { cursorRef.current = { start: e.currentTarget.selectionStart, end: e.currentTarget.selectionEnd }; }}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder={'# Heading\n\n- a list\n- of things\n\n[a link](https://example.com)'}
                aria-label="Note content"
                // Matches the server's cap, so the editor cannot get into a
                // state where every autosave is refused.
                maxLength={MAX_CONTENT}
                className="h-80 rounded-[10px]! border-ink/20! bg-surface-dark! p-3! text-base leading-6 font-normal"
              />
            </label>
            <FormatBar field={fieldRef} className="mt-2" />
            <Hint className="mt-4">{only?.readers ?? 'Only you can read this note.'}</Hint>
          </>
        ) : (
          <>
            <h3 className={cn('mt-6 font-body text-xl leading-6 font-bold text-ink [overflow-wrap:anywhere]', CAP)}>{title}</h3>
            {(() => {
              const parts = [
                // A reader is told whose it is, and no folder of the DM's.
                readOnly ? 'From the DM' : openSummary?.folder,
                openSummary?.kind !== 'session' && openSummary?.updatedAt && handoutDate(openSummary.updatedAt, now),
              ].filter((p): p is string => typeof p === 'string' && p !== '');
              // .parts-line draws the hairlines between the parts.
              return parts.length > 0 && <div className="parts-line mt-3 text-sm"><p className="library-row-parts">{parts.map((p, i) => <span key={i}>{p}</span>)}</p></div>;
            })()}
            {/* Raw HTML off, unsafe links stripped, tables and single-newline breaks on: the app's one Markdown component. */}
            <div className="prose-notes note-read mt-[1.375rem] [overflow-wrap:anywhere]">
              {content.trim() ? <Markdown>{content}</Markdown> : <p className="text-sm text-ink-muted">Nothing written yet.</p>}
            </div>
          </>
        )}

        {!readOnly && !loading && selectedId && openSummary?.kind === 'session' && (
          <div>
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
          </div>
        )}

        {/* Reading, the line appears only while something is still on its way. */}
        {!readOnly && !loading && (editing || saving || unsaved) && (
          <div className="parts-line mt-3 text-sm">
            <p className="library-row-parts">
              <span aria-live="polite">{status}</span>
              <span className={nearLimit ? 'font-semibold text-danger-ink' : ''}>{groupThousands(content.length)} / {groupThousands(MAX_CONTENT)}</span>
            </p>
          </div>
        )}
      </div>
    </>
  );

  const movingNote = notes.find((n) => n.id === movingId);
  return (
    <>
      <ConfirmDialog
        isOpen={deleting !== null}
        title="Delete note"
        icon={Trash2}
        message={`Delete "${deleting?.title ?? ''}"? This cannot be undone.`}
        confirmLabel="Delete"
        variant="danger"
        onConfirm={handleDelete}
        onCancel={() => setDeleting(null)}
      />

      {movingNote && (
        <MoveToFolderDialog
          itemName={movingNote.title}
          current={movingNote.folder ?? null}
          folders={folders.filter((path) => notes.some((n) => !n.fromGm && (n.folder === path || n.folder?.startsWith(`${path}/`))))}
          onSubmit={async (to) => {
            const refused = await placeNote(movingNote.id, { folder: to });
            if (!refused) setMovingId(null);
            return refused;
          }}
          onClose={() => setMovingId(null)}
        />
      )}

      <div className="flex h-full min-h-0 flex-col">
        {!only && <PressedTabs id="notes" flush label="Notes" tabs={isGm ? DM_TABS : TABS} active={tab} onSelect={chooseTab} />}
        <div className="flex min-h-0 flex-1 flex-col" {...(only ? {} : { id: 'notes-panel', role: 'tabpanel', 'aria-labelledby': `notes-tab-${tab}` })}>
          {only ? noteView : tab === 'sessions' ? <SessionHistory drafts={recapDrafts} /> : tab === 'drafts' && isGm ? <AiDraftsList campaignId={campaignId} /> : selectedId ? noteView : listView}
        </div>
      </div>
    </>
  );
}
