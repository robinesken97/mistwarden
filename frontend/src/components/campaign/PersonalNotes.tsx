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
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import Markdown from '@/components/common/Markdown';
import { NotebookPen, Plus, Trash2, Eye, Pencil, Loader2, Folder, FolderInput, ArrowUp, ArrowDown, Ellipsis, BookOpen, ScrollText } from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useGameStore } from '@/stores/gameStore';
import api from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import { IconButton, Input, Select, StatusPill, Textarea } from '@/components/ui';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import CheckChip from '@/components/ui/CheckChip';
import { optionalStorage } from '@/utils/optionalStorage';
import { useOpenNote } from './AiWriteCard';
import ScenesMenu from './ScenesMenu';
import MoveToFolderDialog from './MoveToFolderDialog';
import type { MenuItem } from '@/components/ui/menu';
import { folderDepth, folderName, folderOrderAfterMove, positionAfterMove } from '@/utils/folders';
import type { NoteKind, PersonalNoteSummary } from '@/types';
import '@/styles/note-markdown.css';

/** Matches the server's cap; the counter turns amber as it is approached. */
const MAX_CONTENT = 100_000;

/** How long to wait after the last keystroke before saving. */
const SAVE_DEBOUNCE_MS = 1200;

const KINDS: readonly (readonly [NoteKind, string])[] = [['note', 'Notes'], ['lore', 'Lore'], ['session', 'Sessions']];
const KIND_ICON = { note: NotebookPen, lore: BookOpen, session: ScrollText } as const;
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
  return stored === 'lore' || stored === 'session' ? stored : 'note';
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

export default function PersonalNotes() {
  const { campaign, userRole } = useCampaign();
  const campaignId = campaign?.id;
  const isGm = userRole === 'GM';
  const [kind, setKind] = useState<NoteKind>(() => storedKind(campaignId));
  useEffect(() => { setKind(storedKind(campaignId)); }, [campaignId]);

  const [notes, setNotes] = useState<PersonalNoteSummary[]>([]);
  /** The writer's folders in order, and the one the note picker lists ('' the top level). */
  const [folders, setFolders] = useState<string[]>([]);
  const [folder, setFolder] = useState('');
  const [movingNote, setMovingNote] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [content, setContent] = useState('');
  const [title, setTitle] = useState('');
  const [editing, setEditing] = useState(true);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  /** The GM's shared lore is read-only for the players it is shared with. */
  const readOnly = notes.find((n) => n.id === selectedId)?.fromGm === true;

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

  // The panel stays mounted while another tab is shown, so read the list again
  // each time it comes back: the GM may have shared or unshared lore meanwhile,
  // and an open note of the GM's that is no longer shared closes.
  const onScreen = useGameStore((s) => s.sessionShown && s.sessionTab === 'notes');
  const openRef = useRef<string | null>(null);
  openRef.current = readOnly ? selectedId : null; // only the GM's lore can vanish from under the reader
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
      setError(null);
      loadingBodyRef.current = true;
      try {
        const { note } = await api.getNote(campaignId, noteId);
        setSelectedId(note.id);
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
        // Cleared after the state above has been applied, so the effect that
        // watches `content` does not treat loading a note as a change to save.
        setTimeout(() => { loadingBodyRef.current = false; }, 0);
      }
    },
    [campaignId, flush]
  );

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

  const handleCreate = async () => {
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
        chosenFolder || null,
        kind,
      );
      await loadList();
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
    // The picker reads from `notes`, so it has to follow along as you type.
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
    setFolder('');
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

  /** The GM's switch: whether the players can read the open lore note. */
  const share = async (shared: boolean) => {
    if (!campaignId || !selectedId) return;
    try {
      await api.updateNote(campaignId, selectedId, { shared });
      setNotes((prev) => prev.map((n) => (n.id === selectedId ? { ...n, shared } : n)));
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'Could not change who can read that note.');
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
      const { note } = await api.updateNote(campaignId, selectedId, place);
      await loadList();
      // The picker follows it to its folder.
      setFolder(note.folder ?? '');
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

  // This tab's notes, and the folders they use (and those above them).
  const inKind = notes.filter((n) => (n.kind ?? 'note') === kind);
  const kindFolders = folders.filter((path) => inKind.some((n) => n.folder === path || n.folder?.startsWith(`${path}/`)));
  // The folder chosen, while it still holds a note; the top level otherwise.
  const chosenFolder = kindFolders.includes(folder) ? folder : '';
  const inFolder = inKind.filter((n) => (n.folder ?? '') === chosenFolder);
  const gmInFolder = inFolder.filter((n) => n.fromGm);
  const ownInFolder = inFolder.filter((n) => !n.fromGm);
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
  const folderMove = (dir: -1 | 1) => (chosenFolder && folderOrderAfterMove(kindFolders, chosenFolder, dir) ? () => { void moveFolder(chosenFolder, dir); } : null);

  // Derived from state rather than the refs, so the label re-renders with it.
  const unsaved =
    selectedId !== null && isUnsaved({ noteId: selectedId, title, content }, savedSnapshot);
  const nearLimit = content.length > MAX_CONTENT * 0.9;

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

      <div className="h-full flex flex-col gap-u8">
        <ChoiceSegments label="Kind of note" hideLabel value={kind} options={KINDS} onChange={chooseKind} />

        {/* Folder picker, shown once there is a folder */}
        {kindFolders.length > 0 && (
          <div className="flex items-center gap-u8">
            <Folder className="w-4 h-4 text-accent-ink shrink-0" aria-hidden="true" />
            <Select value={chosenFolder} onChange={(e) => setFolder(e.target.value)} aria-label="Folder" className="flex-1 min-w-0 text-sm">
              <option value="">Top level</option>
              {kindFolders.map((path) => (
                <option key={path} value={path}>{'\u00a0\u00a0'.repeat(folderDepth(path))}{folderName(path)}</option>
              ))}
            </Select>
            <ScenesMenu
              label={chosenFolder ? `More for folder ${folderName(chosenFolder)}` : 'More for the top level'}
              sheetTitle={chosenFolder ? folderName(chosenFolder) : 'Top level'}
              title="More for this folder"
              items={moveRows(folderMove(-1), folderMove(1))}
              buttonClassName={MORE_BUTTON}
            >
              <Ellipsis className="size-4 shrink-0 pointer-coarse:size-[18px]" aria-hidden="true" />
            </ScenesMenu>
          </div>
        )}

        {/* Picker */}
        <div className="flex items-center gap-u8">
          <NotebookPen className="w-4 h-4 text-accent-ink shrink-0" aria-hidden="true" />
          <Select
            value={selectedId ?? ''}
            onChange={(e) => { void openNote(e.target.value); }}
            aria-label="Choose a note"
            className="flex-1 min-w-0 text-sm"
          >
            <option value="" disabled>
              {inFolder.length ? 'Choose a note…' : inKind.length ? 'No notes in this folder' : 'No notes yet'}
            </option>
            {ownInFolder.map((note) => (
              <option key={note.id} value={note.id}>
                {note.title}{isGm && note.shared ? ' · shared' : ''}
              </option>
            ))}
            {gmInFolder.length > 0 && (
              <optgroup label="From the GM">
                {gmInFolder.map((note) => <option key={note.id} value={note.id}>{note.title}</option>)}
              </optgroup>
            )}
          </Select>
          <IconButton icon={Plus} label="New note" title="New note" onClick={handleCreate} />
        </div>

        {error && <p className="text-xs text-danger-ink">{error}</p>}

        {!selectedId ? (
          <div className="flex-1 flex flex-col items-center text-center px-4 pt-6">
            {(() => { const Icon = KIND_ICON[kind]; return <Icon className="w-9 h-9 text-warm-gray/40 mb-2" />; })()}
            <p className="text-xs text-warm-gray">
              {kind === 'lore' && (isGm
                ? 'The world as you know it. Only you can read it, until you share a note with the players.'
                : 'The world as you know it. Only you can read your own; the GM may share some with you.')}
              {kind === 'session' && 'One note per session: what happened and what is still open. Only you can read them.'}
              {kind === 'note' && 'Notes only you can read. Write in Markdown — headings, lists, links — and switch to the preview to see it laid out.'}
            </p>
          </div>
        ) : (
          <>
            {/* Title + mode; the GM's shared lore, which is yours to read only, has just its title and who it is from */}
            {readOnly ? (
              <div className="flex items-center gap-u8">
                <h3 className="flex-1 min-w-0 truncate text-sm font-semibold text-ink">{title}</h3>
                <StatusPill tone="brand" icon={BookOpen}>from the GM</StatusPill>
              </div>
            ) : (
              <div className="flex items-center gap-u8">
                <Input
                  value={title}
                  onChange={(e) => handleRename(e.target.value)}
                  maxLength={120}
                  aria-label="Note title"
                  className="flex-1 min-w-0 text-sm font-semibold"
                />
                <IconButton
                  icon={editing ? Eye : Pencil}
                  label={editing ? 'Preview' : 'Edit'}
                  title={editing ? 'Preview' : 'Edit'}
                  onClick={() => setEditing((on) => !on)}
                />
                <ScenesMenu label={`More for ${title || 'this note'}`} sheetTitle={title || 'Note'} title="More for this note" items={noteMenu} buttonClassName={MORE_BUTTON}>
                  <Ellipsis className="size-4 shrink-0 pointer-coarse:size-[18px]" aria-hidden="true" />
                </ScenesMenu>
                <IconButton icon={Trash2} label="Delete note" title="Delete note" tone="danger" onClick={() => setConfirmDelete(true)} />
              </div>
            )}
            {isGm && kind === 'lore' && !readOnly && (
              <div>
                <CheckChip checked={openSummary?.shared === true} onChange={(e) => { void share(e.target.checked); }}>
                  Shared with players
                </CheckChip>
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
                className="flex-1 min-h-0 text-sm font-mono"
              />
            ) : (
              /* Rendered preview, through the app's one Markdown component:
                 raw HTML off, unsafe links stripped, tables and single-newline
                 breaks on. */
              <div className="flex-1 min-h-0 overflow-y-auto px-3 py-2 border border-warm-amber/30 rounded-ui bg-parchment/60 prose-notes">
                {content.trim() ? (
                  <Markdown>{content}</Markdown>
                ) : (
                  <p className="text-xs text-warm-gray italic">Nothing written yet.</p>
                )}
              </div>
            )}

            {!readOnly && (
              <div className="flex items-center justify-between text-xs text-warm-gray">
                <span aria-live="polite">
                  {saving ? 'Saving…' : unsaved ? 'Unsaved changes…' : 'Saved'}
                </span>
                <span className={nearLimit ? 'text-danger-ink font-semibold' : ''}>
                  {content.length.toLocaleString()} / {MAX_CONTENT.toLocaleString()}
                </span>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
