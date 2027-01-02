/**
 * Personal notes autosave.
 *
 * These pin the one behaviour a notes editor cannot get wrong: text that has
 * been typed must reach the server. Autosave is debounced, so there is always a
 * window in which the newest keystrokes exist only in the component — and the
 * component can go away during that window, by switching notes or by closing
 * the panel.
 *
 * It did: the debounce cleanup cancelled the pending write and nothing replaced
 * it, so up to 1.2 seconds of writing was dropped while the panel displayed
 * "Saved automatically" throughout. That is the worst shape a data-loss bug can
 * take — silent, and actively reassuring.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import PersonalNotes, { sessionTitle, SESSION_TEMPLATE } from '../PersonalNotes';
import AiWriteCard from '../AiWriteCard';
import { useGameStore } from '@/stores/gameStore';
import { LayoutProvider } from '@/contexts/LayoutContext';
import type { PersonalNote, PersonalNoteSummary } from '@/types';

const campaign = { id: 'camp-1', name: 'The Keep: II' };
const downloadTextFile = vi.hoisted(() => vi.fn());
vi.mock('@/utils/download', () => ({ downloadTextFile }));
const me = vi.hoisted(() => ({ role: null as string | null, joined: 1, changed: null as ((d: { campaignId: string }) => void) | null }));
const socket = vi.hoisted(() => ({ onDocumentsChanged: (cb: (d: { campaignId: string }) => void) => { me.changed = cb; }, off: () => undefined }));

vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({ campaign, userRole: me.role }),
}));

vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket, joinedEpoch: me.joined }) }));

vi.mock('@/services/api', () => {
  const client = {
    listNotes: vi.fn(),
    getNote: vi.fn(),
    createNote: vi.fn(),
    updateNote: vi.fn(),
    deleteNote: vi.fn(),
    orderNoteFolders: vi.fn(),
    writeWithAi: vi.fn(),
    downloadMyNotes: vi.fn(),
    downloadCampaignNotes: vi.fn(),
  };
  return { api: client, default: client };
});

import api from '@/services/api';

const listNotes = api.listNotes as ReturnType<typeof vi.fn>;
const getNote = api.getNote as ReturnType<typeof vi.fn>;
const updateNote = api.updateNote as ReturnType<typeof vi.fn>;
const deleteNote = api.deleteNote as ReturnType<typeof vi.fn>;

const summary = (id: string, title: string): PersonalNoteSummary => ({
  id,
  title,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});

const full = (id: string, title: string, content: string): PersonalNote => ({
  ...summary(id, title),
  content,
});

/** The title the last list read gave a note id: the list shows titles, a test names ids. */
async function titleOf(id: string): Promise<string> {
  const read = (await listNotes.mock.results[listNotes.mock.results.length - 1]?.value) as { notes: PersonalNoteSummary[] };
  return read.notes.find((n) => n.id === id)?.title ?? id;
}

/** Tap a note's row in the list and wait for its body to arrive. */
async function openNote(id: string) {
  const title = await titleOf(id);
  // The row is there once the list has been read.
  const row = await screen.findByRole('button', { name: `Open ${title}` });
  fireEvent.click(row);
  await waitFor(() => expect(getNote).toHaveBeenCalledWith('camp-1', id));
  // openNote clears its loading flag on a zero-delay timer.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

/** A choice of the "+" menu. */
async function add(what: 'New note' | 'New session note') {
  fireEvent.click(await screen.findByRole('button', { name: 'Add or download' }));
  fireEvent.click(screen.getByRole('menuitem', { name: what }));
}

/** A note opens rendered when it has text; the pencil puts it in the editor. */
async function openForEdit(id: string) {
  await openNote(id);
  fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
}

beforeEach(() => {
  vi.clearAllMocks();
  me.role = null;
  me.joined = 1;
  useGameStore.setState({ notesTab: 'mine' });
  window.localStorage.clear();
  // `shouldAdvanceTime` lets testing-library's waitFor keep polling; without it
  // the fake clock never moves and every wait deadlocks.
  vi.useFakeTimers({ shouldAdvanceTime: true });
  listNotes.mockResolvedValue({ notes: [summary('n1', 'First'), summary('n2', 'Second')] });
  getNote.mockImplementation((_c: string, id: string) =>
    Promise.resolve({ note: full(id, id === 'n1' ? 'First' : 'Second', `body of ${id}`) })
  );
  updateNote.mockResolvedValue({ note: full('n1', 'First', '') });
  deleteNote.mockResolvedValue({ message: 'ok' });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('the DM\'s lore', () => {
  it('joins an open list when the server says it was shared, without a reload', async () => {
    me.role = 'PLAYER';
    render(<PersonalNotes />);
    await screen.findByRole('button', { name: 'Open First' });
    listNotes.mockResolvedValue({ notes: [summary('n1', 'First'), { ...summary('l1', 'The Mist'), kind: 'lore', fromGm: true }] });
    act(() => me.changed?.({ campaignId: 'camp-1' }));
    expect(await screen.findByRole('button', { name: 'Open The Mist' })).toBeInTheDocument();
  });
});

describe('who reads it', () => {
  it('says under the field of a note of your own that nobody else does', async () => {
    render(<PersonalNotes />);
    await waitFor(() => expect(listNotes).toHaveBeenCalled());
    await openForEdit('n1');
    expect(screen.getByText('Only you can read this note.')).toBeInTheDocument();
  });
});

describe('PersonalNotes autosave', () => {
  it('saves after a pause in typing', async () => {
    render(<PersonalNotes />);
    await waitFor(() => expect(listNotes).toHaveBeenCalled());
    await openForEdit('n1');

    fireEvent.change(screen.getByLabelText('Note content'), { target: { value: 'a thought' } });
    expect(updateNote).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200);
    });

    expect(updateNote).toHaveBeenCalledWith('camp-1', 'n1', {
      content: 'a thought',
      title: 'First',
    });
  });

  it('does not save merely opening a note', async () => {
    render(<PersonalNotes />);
    await waitFor(() => expect(listNotes).toHaveBeenCalled());
    await openNote('n1');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });

    expect(updateNote).not.toHaveBeenCalled();
  });

  it('keeps the text when the panel closes mid-debounce', async () => {
    const { unmount } = render(<PersonalNotes />);
    await waitFor(() => expect(listNotes).toHaveBeenCalled());
    await openForEdit('n1');

    fireEvent.change(screen.getByLabelText('Note content'), {
      target: { value: 'written but not yet saved' },
    });

    // Well inside the debounce — nothing has been sent.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(updateNote).not.toHaveBeenCalled();

    unmount();

    expect(updateNote).toHaveBeenCalledWith('camp-1', 'n1', {
      content: 'written but not yet saved',
      title: 'First',
    });
  });

  it('keeps the text when the list is shown again, or another note opened, mid-debounce', async () => {
    render(<PersonalNotes />);
    await waitFor(() => expect(listNotes).toHaveBeenCalled());
    await openForEdit('n1');

    fireEvent.change(screen.getByLabelText('Note content'), { target: { value: 'about to switch' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });

    // The back row writes the draft before the list replaces the note.
    fireEvent.click(screen.getByRole('button', { name: 'All notes' }));
    expect(screen.queryByLabelText('Note content')).toBeNull();
    await openNote('n2');

    // Saved against the note it was typed in, not the one now on screen.
    expect(updateNote).toHaveBeenCalledWith('camp-1', 'n1', {
      content: 'about to switch',
      title: 'First',
    });
  });

  it('does not resurrect a deleted note on the way out', async () => {
    const { unmount } = render(<PersonalNotes />);
    await waitFor(() => expect(listNotes).toHaveBeenCalled());
    await openForEdit('n1');

    fireEvent.change(screen.getByLabelText('Note content'), { target: { value: 'doomed text' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });

    fireEvent.click(screen.getByRole('button', { name: 'More for First' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(deleteNote).toHaveBeenCalledWith('camp-1', 'n1'));

    updateNote.mockClear();
    unmount();
    expect(updateNote).not.toHaveBeenCalled();
  });

  /**
   * Renaming used to PUT on every keystroke: typing a title sent one request per
   * character, with no ordering guarantee between the responses. It rides the
   * same debounce as the body now.
   */
  describe('renaming', () => {
    const rename = (to: string) =>
      fireEvent.change(screen.getByLabelText('Note title'), { target: { value: to } });

    it('does not send a request per keystroke', async () => {
      render(<PersonalNotes />);
      await waitFor(() => expect(listNotes).toHaveBeenCalled());
      await openForEdit('n1');

      for (const partial of ['A', 'An', 'An ', 'An i', 'An id', 'An ide', 'An idea']) {
        rename(partial);
      }
      expect(updateNote).not.toHaveBeenCalled();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1200);
      });

      expect(updateNote).toHaveBeenCalledTimes(1);
      expect(updateNote).toHaveBeenCalledWith('camp-1', 'n1', {
        content: 'body of n1',
        title: 'An idea',
      });
    });

    it('shows the new title in the list as it is typed', async () => {
      render(<PersonalNotes />);
      await waitFor(() => expect(listNotes).toHaveBeenCalled());
      await openForEdit('n1');

      rename('Renamed');
      fireEvent.click(screen.getByRole('button', { name: 'All notes' }));
      expect(screen.getByRole('button', { name: 'Open Renamed' })).toBeInTheDocument();
    });

    it('keeps a rename that has not been saved yet when the panel closes', async () => {
      const { unmount } = render(<PersonalNotes />);
      await waitFor(() => expect(listNotes).toHaveBeenCalled());
      await openForEdit('n1');

      rename('Nearly lost');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(200);
      });
      unmount();

      expect(updateNote).toHaveBeenCalledWith('camp-1', 'n1', {
        content: 'body of n1',
        title: 'Nearly lost',
      });
    });

    it('does not send a blank title, which the server would refuse', async () => {
      render(<PersonalNotes />);
      await waitFor(() => expect(listNotes).toHaveBeenCalled());
      await openForEdit('n1');

      rename('   ');
      fireEvent.change(screen.getByLabelText('Note content'), { target: { value: 'still saves' } });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1200);
      });

      // The body still reaches the server; the title is simply left alone.
      expect(updateNote).toHaveBeenCalledWith('camp-1', 'n1', { content: 'still saves' });
    });
  });

  it('reports unsaved changes rather than claiming everything is saved', async () => {
    render(<PersonalNotes />);
    await waitFor(() => expect(listNotes).toHaveBeenCalled());
    await openForEdit('n1');

    expect(screen.getByText('Saved')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Note content'), { target: { value: 'typing' } });
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200);
    });
    await waitFor(() => expect(screen.getByText('Saved')).toBeInTheDocument());
  });
});

// In the compact layout's Notes sheet the icon buttons were 30 px, under a
// fingertip's 44. They are IconButtons: 36 px drawn on a touch screen, with a
// 44-px hit area round them (touch-hit).
describe('in the compact layout', () => {
  it('sizes its icon buttons for a finger', async () => {
    listNotes.mockResolvedValue({ notes: [] });
    const { unmount } = render(<LayoutProvider compact><PersonalNotes /></LayoutProvider>);
    // 44 px drawn, whatever the pointer.
    expect((await screen.findByRole('button', { name: 'Add or download' })).className.split(/\s+/)).toContain('size-11');
    unmount();
  });
});

// The top bar's AI writing help (AiWriteCard), into the note open here.
describe('AI writing help', () => {
  const writeWithAi = api.writeWithAi as ReturnType<typeof vi.fn>;
  const createNote = api.createNote as ReturnType<typeof vi.fn>;
  const both = () => render(
    <LayoutProvider compact={false}>
      <PersonalNotes />
      <AiWriteCard open onClose={() => {}} campaignId="camp-1" phone={false} root={{ current: document.body }} button={{ current: null }} />
    </LayoutProvider>,
  );
  const generate = async (kind: string, request: string) => {
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'What to write' })).getByRole('radio', { name: kind }));
    fireEvent.change(screen.getByRole('textbox', { name: 'What the text is about' }), { target: { value: request } });
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
    await screen.findByRole('region', { name: 'Preview' });
  };

  it('previews the text, inserts it at the cursor of the open note, and the autosave keeps it', async () => {
    writeWithAi.mockResolvedValue({ text: '## Old Tamas\nGrey-bearded.' });
    both();
    await waitFor(() => expect(listNotes).toHaveBeenCalled());
    await generate('NPC', 'A tired ferryman');
    expect(writeWithAi).toHaveBeenCalledWith('camp-1', 'npc', 'A tired ferryman');
    expect(screen.getByRole('heading', { name: 'NPC: Old Tamas' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Insert into note' })).toBeDisabled();
    expect(screen.getByText('No note open in Notes. Open one to insert into it.')).toBeInTheDocument();

    await openForEdit('n1');
    expect(screen.getByText('Inserts at the cursor in "First", open in Notes.')).toBeInTheDocument();
    const editor = screen.getByLabelText<HTMLTextAreaElement>('Note content');
    fireEvent.click(screen.getByRole('button', { name: 'Insert into note' }));
    expect(editor.value).toBe('body of n1\n\n## Old Tamas\nGrey-bearded.');
    fireEvent.change(editor, { target: { value: 'body of n1' } });
    editor.setSelectionRange(4, 4);
    fireEvent.select(editor);
    fireEvent.click(screen.getByRole('button', { name: 'Insert into note' }));
    expect(editor.value).toBe('body\n\n## Old Tamas\nGrey-bearded. of n1');
    await act(async () => { await vi.advanceTimersByTimeAsync(1200); });
    expect(updateNote).toHaveBeenCalledWith('camp-1', 'n1', { content: 'body\n\n## Old Tamas\nGrey-bearded. of n1', title: 'First' });
  });

  it('saves the text as a new note, which joins the list', async () => {
    writeWithAi.mockResolvedValue({ text: 'Three rumours.' });
    createNote.mockResolvedValue({ note: { id: 'n3', title: 'Notes: Three rumours.', content: 'Three rumours.' } });
    both();
    await waitFor(() => expect(listNotes).toHaveBeenCalledTimes(1));
    await generate('Notes', 'Rumours about the castle');
    fireEvent.click(screen.getByRole('button', { name: 'Save as note' }));
    await waitFor(() => expect(createNote).toHaveBeenCalledWith('camp-1', 'Notes: Three rumours.', 'Three rumours.'));
    expect(await screen.findByText('Saved as "Notes: Three rumours." in Notes.')).toBeInTheDocument();
    expect(listNotes).toHaveBeenCalledTimes(2);
  });

  it('says why nothing was written', async () => {
    writeWithAi.mockRejectedValue(new Error('down'));
    both();
    fireEvent.change(screen.getByRole('textbox', { name: 'What the text is about' }), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Preview' })).toBeNull();
  });
});

/** The names of the note rows on screen, top to bottom. */
const titles = () => Array.from(document.querySelectorAll('.row-title')).map((e) => e.textContent);

// Mistwarden, 2026-12-05: notes in folders.
describe('PersonalNotes folders', () => {
  const filed = (id: string, title: string, folder: string | null) => ({ ...summary(id, title), folder, sortIndex: null });

  beforeEach(() => {
    listNotes.mockResolvedValue({
      notes: [filed('n1', 'First', null), filed('n2', 'Second', 'Act I'), filed('n3', 'Third', 'Act I')],
      folders: ['Act I', 'Act I/Arc C'],
    });
    getNote.mockImplementation((_c: string, id: string) => Promise.resolve({ note: { ...full(id, id === 'n2' ? 'Second' : 'Third', ''), folder: 'Act I' } }));
  });

  it('lists the notes in no folder first, then each folder with its notes in the order sent, and moves one down', async () => {
    render(<PersonalNotes />);
    await screen.findByText('First');
    expect(titles()).toEqual(['First', 'Second', 'Third']);
    const heading = screen.getByRole('button', { name: 'No folder, 1 note' });
    expect(heading.compareDocumentPosition(screen.getByText('First')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Only folders with a note in them, each with its count.
    expect(screen.getByRole('button', { name: 'Act I, 2 notes' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.queryByRole('button', { name: /^Act I \/ Arc C/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'More for Second' }));
    const menu = screen.getByRole('menu', { name: 'More for Second' });
    expect(within(menu).getByRole('menuitem', { name: 'Move up' })).toBeDisabled();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Move down' }));
    await waitFor(() => expect(updateNote).toHaveBeenCalledWith('camp-1', 'n2', { position: 1 }));
  });

  it('folds a folder and keeps it folded on this device', async () => {
    const { unmount } = render(<PersonalNotes />);
    await screen.findByText('Second');
    fireEvent.click(screen.getByRole('button', { name: 'Act I, 2 notes' }));
    expect(titles()).toEqual(['First']);
    expect(screen.getByRole('button', { name: 'Act I, 2 notes' })).toHaveAttribute('aria-expanded', 'false');
    expect(JSON.parse(window.localStorage.getItem('mistwarden.noteFolders.camp-1.note') ?? '[]')).toEqual(['Act I']);

    unmount();
    render(<PersonalNotes />);
    await screen.findByText('First');
    expect(titles()).toEqual(['First']);
  });

  it('names a nested folder by its path, and a folded folder hides the ones in it', async () => {
    listNotes.mockResolvedValue({
      notes: [filed('n1', 'Deep', 'Act I/Arc C/Scenes'), filed('n2', 'Mid', 'Act I')],
      folders: ['Act I', 'Act I/Arc C', 'Act I/Arc C/Scenes'],
    });
    render(<PersonalNotes />);
    await screen.findByRole('button', { name: 'Act I / Arc C / Scenes, 1 note' });
    expect(screen.getByRole('button', { name: 'Act I, 2 notes' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Act I / Arc C, 1 note' }));
    expect(screen.queryByRole('button', { name: 'Act I / Arc C / Scenes, 1 note' })).toBeNull();
    expect(titles()).toEqual(['Mid']);
  });

  it('makes a new note in a folder from the folder\'s menu, then + uses the folder last used', async () => {
    const createNote = api.createNote as ReturnType<typeof vi.fn>;
    createNote.mockResolvedValue({ note: { ...full('n4', 'Untitled note', ''), folder: 'Act I' } });
    render(<PersonalNotes />);
    fireEvent.contextMenu(await screen.findByRole('button', { name: /^Act I, / }), { button: 2 });
    fireEvent.click(within(screen.getByRole('menu', { name: 'More for Act I' })).getByRole('menuitem', { name: 'New note here' }));
    await waitFor(() => expect(createNote).toHaveBeenCalledWith('camp-1', 'Untitled note', '', 'Act I', 'note'));
    // A new note starts in the editor.
    expect(await screen.findByLabelText('Note content')).toHaveValue('');

    fireEvent.click(screen.getByRole('button', { name: 'All notes' }));
    await add('New note');
    await waitFor(() => expect(createNote).toHaveBeenLastCalledWith('camp-1', 'Untitled note', '', 'Act I', 'note'));
  });

  it('puts a new note from + into the folder of the note last opened, else the first folder', async () => {
    const createNote = api.createNote as ReturnType<typeof vi.fn>;
    createNote.mockResolvedValue({ note: { ...full('n4', 'Untitled note', ''), folder: 'Act II' } });
    listNotes.mockResolvedValue({ notes: [filed('n2', 'Second', 'Act I'), filed('n3', 'Third', 'Act II')], folders: ['Act I', 'Act II'] });
    getNote.mockImplementation((_c: string, id: string) => Promise.resolve({ note: { ...full(id, 'Third', 'text'), folder: 'Act II' } }));
    render(<PersonalNotes />);
    // Nothing opened or used yet: the first folder.
    await screen.findByText('Third');
    await add('New note');
    await waitFor(() => expect(createNote).toHaveBeenCalledWith('camp-1', 'Untitled note', '', 'Act I', 'note'));
    fireEvent.click(await screen.findByRole('button', { name: 'All notes' }));
    await openNote('n3');
    fireEvent.click(screen.getByRole('button', { name: 'All notes' }));
    await add('New note');
    await waitFor(() => expect(createNote).toHaveBeenLastCalledWith('camp-1', 'Untitled note', '', 'Act II', 'note'));
  });

  it('puts a new note at the root only where there are no folders', async () => {
    const createNote = api.createNote as ReturnType<typeof vi.fn>;
    createNote.mockResolvedValue({ note: { ...full('n4', 'Untitled note', ''), folder: null } });
    listNotes.mockResolvedValue({ notes: [filed('n1', 'First', null)], folders: [] });
    render(<PersonalNotes />);
    await screen.findByText('First');
    await add('New note');
    await waitFor(() => expect(createNote).toHaveBeenCalledWith('camp-1', 'Untitled note', '', null, 'note'));
  });

  it('shows No folder only when it holds notes, under every filter, and never says Top level', async () => {
    listNotes.mockResolvedValue({
      notes: [filed('n1', 'Filed', 'Act I'), { ...filed('s1', 'Session filed', 'Places'), kind: 'session' }, { ...filed('s2', 'Session loose', null), kind: 'session' }],
      folders: ['Act I', 'Places'],
    });
    render(<PersonalNotes />);
    await screen.findByText('Filed');
    fireEvent.click(screen.getByRole('radio', { name: 'Notes' }));
    expect(screen.queryByRole('button', { name: /^No folder/ })).toBeNull();
    expect(screen.queryByText(/top level/i)).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Session notes' }));
    expect(screen.getByRole('button', { name: 'No folder, 1 note' })).toBeInTheDocument();
    expect(titles()).toEqual(['Session loose', 'Session filed']);
    expect(screen.queryByText(/top level/i)).toBeNull();
  });

  it('never preselects No folder in Move to folder…, which also says no Top level', async () => {
    updateNote.mockResolvedValue({ note: full('n1', 'First', '') });
    getNote.mockResolvedValue({ note: { ...full('n1', 'First', 'text'), folder: null } });
    render(<PersonalNotes />);
    await screen.findByText('First');
    fireEvent.click(screen.getByRole('button', { name: 'More for First' }));
    fireEvent.click(within(screen.getByRole('menu', { name: 'More for First' })).getByRole('menuitem', { name: 'Move to folder' }));
    const dialog = await screen.findByRole('dialog');
    const none = within(dialog).getByRole('button', { name: 'No folder' });
    expect(none).toHaveAttribute('aria-pressed', 'false');
    expect(within(dialog).queryByText(/top level/i)).toBeNull();
    expect(dialog.textContent).not.toMatch(/top level/i);
    // Picking a folder, then No folder, marks it; only a pick does.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Act I' }));
    expect(within(dialog).getByRole('button', { name: 'Act I' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(none);
    expect(none).toHaveAttribute('aria-pressed', 'true');
  });

  it('moves a folder among its siblings from its menu', async () => {
    const orderNoteFolders = api.orderNoteFolders as ReturnType<typeof vi.fn>;
    orderNoteFolders.mockResolvedValue({ folders: ['Act II', 'Act I'] });
    listNotes.mockResolvedValue({ notes: [filed('n2', 'Second', 'Act I'), filed('n3', 'Third', 'Act II')], folders: ['Act I', 'Act II'] });
    render(<PersonalNotes />);
    fireEvent.contextMenu(await screen.findByRole('button', { name: /^Act I, / }), { button: 2 });
    const menu = screen.getByRole('menu', { name: 'More for Act I' });
    expect(within(menu).getByRole('menuitem', { name: 'Move up' })).toBeDisabled();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Move down' }));
    await waitFor(() => expect(orderNoteFolders).toHaveBeenCalledWith('camp-1', ['Act II', 'Act I']));
  });

  it('searches by name across the folders, each hit naming its folder', async () => {
    render(<PersonalNotes />);
    await screen.findByText('First');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search notes' }), { target: { value: 'thi' } });
    expect(titles()).toEqual(['Third']);
    expect(screen.getByRole('button', { name: 'Open Third' }).closest('.row')).toHaveTextContent('Act I');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search notes' }), { target: { value: 'zzz' } });
    expect(screen.getByText('No note is named like that.')).toBeInTheDocument();
  });
});

describe('PersonalNotes reads rendered', () => {
  it('opens a note with text rendered, the pencil edits and the eye reads again', async () => {
    listNotes.mockResolvedValue({ notes: [summary('n1', 'First')] });
    getNote.mockResolvedValue({ note: full('n1', 'First', '# Heading\n\n**bold** text') });
    render(<PersonalNotes />);
    await openNote('n1');
    // Rendered, not raw: a heading and bold, no Markdown marks, no editor, and the title is a heading.
    expect(screen.getByRole('heading', { name: 'Heading', level: 1 })).toBeInTheDocument();
    expect(screen.getByText('bold').tagName).toBe('STRONG');
    expect(screen.queryByLabelText('Note content')).toBeNull();
    expect(screen.queryByLabelText('Note title')).toBeNull();
    expect(screen.getByRole('heading', { name: 'First', level: 3 })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByLabelText('Note content')).toHaveValue('# Heading\n\n**bold** text');
    expect(screen.getByLabelText('Note title')).toHaveValue('First');
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(screen.getByRole('heading', { name: 'Heading', level: 1 })).toBeInTheDocument();
  });

  it('opens an empty note in the editor', async () => {
    listNotes.mockResolvedValue({ notes: [summary('n1', 'First')] });
    getNote.mockResolvedValue({ note: full('n1', 'First', '  \n') });
    render(<PersonalNotes />);
    await openNote('n1');
    expect(screen.getByLabelText('Note content')).toBeInTheDocument();
  });
});

// Mistwarden, 2026-12-23: My notes holds the private notes and session notes, filtered by kind.
describe('PersonalNotes kinds', () => {
  const of = (id: string, title: string, kind: 'note' | 'lore' | 'session', extra: Partial<PersonalNoteSummary> = {}): PersonalNoteSummary =>
    ({ ...summary(id, title), kind, folder: null, sortIndex: null, ...extra });
  const createNote = api.createNote as ReturnType<typeof vi.fn>;
  const show = (name: string) => fireEvent.click(screen.getByRole('radio', { name }));

  beforeEach(() => {
    listNotes.mockResolvedValue({
      notes: [of('n1', 'A note', 'note'), of('l1', 'The Mist', 'lore'), of('s1', 'Session 1, 4 Dec 2026', 'session'), of('s2', 'Session 2, 11 Dec 2026', 'session')],
      folders: [],
    });
    getNote.mockImplementation((_c: string, id: string) => Promise.resolve({ note: { ...full(id, id, `body of ${id}`), kind: 'lore' } }));
  });

  it('has the tabs My notes and Sessions, and Drafts for the DM alone', async () => {
    const { unmount } = render(<PersonalNotes />);
    await screen.findByText('A note');
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['My notes', 'Sessions']);
    unmount();
    me.role = 'GM';
    render(<PersonalNotes />);
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['My notes', 'Sessions', 'Drafts']);
  });

  it('filters by kind and remembers the choice per campaign', async () => {
    const { unmount } = render(<PersonalNotes />);
    await waitFor(() => expect(titles()).toHaveLength(4));
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual(['All', 'Notes', 'Session notes']);
    show('Session notes');
    expect(titles()).toEqual(['Session 1, 4 Dec 2026', 'Session 2, 11 Dec 2026']);
    expect(window.localStorage.getItem('mistwarden.notes.kind.camp-1')).toBe('session');

    unmount();
    render(<PersonalNotes />);
    await waitFor(() => expect(titles()).toHaveLength(2));
    expect(screen.getByRole('radio', { name: 'Session notes' })).toBeChecked();
    show('Notes');
    expect(titles()).toEqual(['A note', 'The Mist']);
    expect(window.localStorage.getItem('mistwarden.notes.kind.camp-1')).toBe('notes');
  });

  it("leaves the DM's lore to Handouts, and lists what the DM shares with a player, read-only", async () => {
    me.role = 'GM';
    const { unmount } = render(<PersonalNotes />);
    await waitFor(() => expect(titles()).toEqual(['A note', 'Session 1, 4 Dec 2026', 'Session 2, 11 Dec 2026']));
    unmount();
    me.role = null;
    listNotes.mockResolvedValue({ notes: [of('n1', 'A note', 'note'), of('g1', 'Mist history', 'lore', { shared: true, fromGm: true, folder: 'DM only' })], folders: [] });
    render(<PersonalNotes />);
    await waitFor(() => expect(titles()).toEqual(['A note', 'Mist history']));
    expect(screen.getByRole('button', { name: 'Open Mist history' }).closest('.row')).toHaveTextContent('From the DM');
    expect(screen.queryByRole('button', { name: 'More for Mist history' })).toBeNull();
    expect(screen.queryByText('DM only')).toBeNull();
  });

  it('a stored Lore tab opens on All', async () => {
    window.localStorage.setItem('mistwarden.notes.kind.camp-1', 'lore');
    render(<PersonalNotes />);
    await waitFor(() => expect(screen.getByRole('radio', { name: 'All' })).toBeChecked());
  });

  it('treats a note with no kind as a note', async () => {
    listNotes.mockResolvedValue({ notes: [summary('n1', 'Old answer')], folders: [] });
    render(<PersonalNotes />);
    await screen.findByText('Old answer');
    show('Notes');
    expect(titles()).toEqual(['Old answer']);
  });

  it('numbers a new session note and starts it from the template', async () => {
    createNote.mockResolvedValue({ note: { ...full('s3', 'x', ''), kind: 'session' } });
    render(<PersonalNotes />);
    await waitFor(() => expect(titles()).toHaveLength(4));
    await add('New session note');
    await waitFor(() => expect(createNote).toHaveBeenCalled());
    const [, title, content, folder, kind] = createNote.mock.calls[0];
    expect(title).toMatch(/^Session 3, \d{1,2} [A-Z][a-z]{2} \d{4}$/);
    expect(content).toBe(SESSION_TEMPLATE);
    expect([folder, kind]).toEqual([null, 'session']);
    expect(await screen.findByLabelText('Note content')).toHaveValue('## Recap\n\n## Happened\n\n## Loose ends\n');
  });

  it('writes the date as the local day', () => {
    expect(sessionTitle(0, new Date(2026, 11, 11))).toBe('Session 1, 11 Dec 2026');
    expect(sessionTitle(9, new Date(2026, 8, 3))).toBe('Session 10, 3 Sep 2026');
  });

  it('changes a note to a session note from its menu, and offers no Lore', async () => {
    updateNote.mockResolvedValue({ note: full('n1', 'A note', '') });
    render(<PersonalNotes />);
    fireEvent.click(await screen.findByRole('button', { name: 'More for A note' }));
    const menu = screen.getByRole('menu', { name: 'More for A note' });
    expect(within(menu).queryByRole('menuitem', { name: /Lore/ })).toBeNull();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Change to session note' }));
    await waitFor(() => expect(updateNote).toHaveBeenCalledWith('camp-1', 'n1', { kind: 'session' }));
  });

  it('lists only the folders its notes are in', async () => {
    listNotes.mockResolvedValue({
      notes: [of('n1', 'A note', 'note'), of('s1', 'Session', 'session', { folder: 'Places/Mist' })],
      folders: ['Places', 'Places/Mist'],
    });
    render(<PersonalNotes />);
    await screen.findByText('A note');
    show('Notes');
    expect(titles()).toEqual(['A note']);
    expect(screen.queryByRole('button', { name: /^Places/ })).toBeNull();
    show('Session notes');
    expect(screen.getByRole('button', { name: 'Places, 1 note' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Places / Mist, 1 note' })).toBeInTheDocument();
    expect(titles()).toEqual(['Session']);
  });
});

// Mistwarden, 2026-12-12: the Documents tab opens one note and nothing else.
describe('PersonalNotes only', () => {
  const lore = (id: string, extra: Partial<PersonalNote> = {}): PersonalNote => ({ ...full(id, 'The Mist', 'text of ' + id), kind: 'lore', folder: null, ...extra });

  it("opens the DM's own lore note in the editor and writes it back, with no list and no tabs", async () => {
    me.role = 'GM';
    const onClose = vi.fn();
    listNotes.mockResolvedValue({ notes: [{ ...summary('l1', 'The Mist'), kind: 'lore' }], folders: [] });
    getNote.mockResolvedValue({ note: lore('l1') });
    updateNote.mockResolvedValue({ note: lore('l1') });
    render(<PersonalNotes only={{ noteId: 'l1', edit: true, onClose }} />);
    const editor = await screen.findByLabelText('Note content');
    expect(editor).toHaveValue('text of l1');
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.queryByRole('button', { name: 'More for The Mist' })).toBeNull();
    fireEvent.change(editor, { target: { value: 'new text' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    await waitFor(() => expect(updateNote).toHaveBeenCalledWith('camp-1', 'l1', expect.objectContaining({ content: 'new text' })));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onClose).toHaveBeenCalled();
  });

  it.each([['its date', '2026-12-14T12:00:00.000Z', true], ['no date where none is known', null, false]])(
    "says under a lore note of the DM's %s", async (_what, updatedAt, dated) => {
      const shared = lore('g1', { fromGm: true, shared: true, updatedAt: updatedAt as string });
      getNote.mockResolvedValue({ note: shared });
      listNotes.mockResolvedValue({ notes: [shared], folders: [] });
      render(<PersonalNotes only={{ noteId: 'g1', onClose: vi.fn() }} />);
      expect(await screen.findByText('text of g1')).toBeInTheDocument();
      expect(screen.getByText('From the DM')).toBeInTheDocument();
      expect(screen.queryByText(/^14 Dec/) !== null).toBe(dated);
    });

  it("reads a lore note of the DM's to a player, marked from the DM, and never writes it back", async () => {
    getNote.mockResolvedValue({ note: lore('g1', { fromGm: true, shared: true }) });
    listNotes.mockResolvedValue({ notes: [], folders: [] });
    render(<PersonalNotes only={{ noteId: 'g1', onClose: vi.fn() }} />);
    expect(await screen.findByText('text of g1')).toBeInTheDocument();
    expect(screen.getByText('From the DM')).toBeInTheDocument();
    expect(screen.queryByLabelText('Note content')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete note' })).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(updateNote).not.toHaveBeenCalled();
  });

  /** A row as the server dates it for a player: the day it was shown, which an edit leaves. */
  const shownRow = () => ({ id: 'g1', date: '2026-12-01T00:00:00.000Z' });

  it('reads the open note again after each read of the lists, though its date stays', async () => {
    getNote.mockResolvedValue({ note: lore('g1', { fromGm: true, shared: true }) });
    listNotes.mockResolvedValue({ notes: [], folders: [] });
    const onClose = vi.fn();
    const row = shownRow();
    const { rerender } = render(<PersonalNotes only={{ noteId: 'g1', stamp: row, onClose }} />);
    expect(await screen.findByText('text of g1')).toBeInTheDocument();
    getNote.mockClear();
    rerender(<PersonalNotes only={{ noteId: 'g1', stamp: row, onClose }} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(getNote).not.toHaveBeenCalled(); // the same read of the lists asks for nothing
    getNote.mockResolvedValue({ note: lore('g1', { fromGm: true, shared: true, content: 'new words' }) });
    rerender(<PersonalNotes only={{ noteId: 'g1', stamp: shownRow(), onClose }} />);
    expect(await screen.findByText('new words')).toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(getNote).toHaveBeenCalledTimes(1); // and the answer asks for nothing further
  });

  it('drops the late answer of an older read', async () => {
    const note = (content: string) => ({ note: lore('g1', { fromGm: true, shared: true, content }) });
    getNote.mockResolvedValue(note('text of g1'));
    listNotes.mockResolvedValue({ notes: [], folders: [] });
    const onClose = vi.fn();
    const { rerender } = render(<PersonalNotes only={{ noteId: 'g1', stamp: shownRow(), onClose }} />);
    expect(await screen.findByText('text of g1')).toBeInTheDocument();
    let late: (value: unknown) => void = () => undefined;
    getNote.mockReturnValueOnce(new Promise((resolve) => { late = resolve; }));
    rerender(<PersonalNotes only={{ noteId: 'g1', stamp: shownRow(), onClose }} />);
    getNote.mockResolvedValue(note('newest words'));
    rerender(<PersonalNotes only={{ noteId: 'g1', stamp: shownRow(), onClose }} />);
    expect(await screen.findByText('newest words')).toBeInTheDocument();
    await act(async () => { late(note('older words')); });
    expect(screen.getByText('newest words')).toBeInTheDocument();
    expect(screen.queryByText('older words')).toBeNull();
  });

  it.each(['the tab is shown again', 'a reconnect'])('reads a shared note open in My notes again when %s, and closes it once withdrawn', async (how) => {
    const shared = lore('g1', { fromGm: true, shared: true }); // updatedAt is the day it was shown, before and after an edit
    listNotes.mockImplementation(async () => ({ notes: [{ ...shared }], folders: [] })); // every read is new objects, as from the server
    getNote.mockResolvedValue({ note: shared });
    useGameStore.setState({ sessionTab: 'notes', sessionShown: true });
    const { rerender } = render(<PersonalNotes />);
    await openNote('g1');
    let reads = 0;
    const again = async () => {
      reads += 1;
      if (how === 'a reconnect') { me.joined = 1 + reads; rerender(<PersonalNotes />); }
      else {
        await act(async () => { useGameStore.setState({ sessionShown: false }); });
        await act(async () => { useGameStore.setState({ sessionShown: true }); });
      }
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    };
    getNote.mockResolvedValue({ note: { ...shared, content: 'new words' } });
    await again();
    expect(await screen.findByText('new words')).toBeInTheDocument();
    // A read that fails closes nothing.
    listNotes.mockRejectedValueOnce(new Error('offline'));
    await again();
    expect(screen.getByText('new words')).toBeInTheDocument();
    listNotes.mockResolvedValue({ notes: [], folders: [] });
    await again();
    await waitFor(() => expect(screen.queryByText('new words')).toBeNull());
    expect(updateNote).not.toHaveBeenCalled();
  });

  it('leaves the DM\'s editor alone when the row changes', async () => {
    me.role = 'GM';
    listNotes.mockResolvedValue({ notes: [{ ...summary('l1', 'The Mist'), kind: 'lore' }], folders: [] });
    getNote.mockResolvedValue({ note: lore('l1') });
    const onClose = vi.fn();
    const { rerender } = render(<PersonalNotes only={{ noteId: 'l1', edit: true, stamp: {}, onClose }} />);
    const editor = await screen.findByLabelText('Note content');
    fireEvent.change(editor, { target: { value: 'half typed' } });
    getNote.mockClear();
    rerender(<PersonalNotes only={{ noteId: 'l1', edit: true, stamp: {}, onClose }} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(getNote).not.toHaveBeenCalled();
    expect(editor).toHaveValue('half typed');
  });
});

describe('downloading notes', () => {
  const choose = async (what: RegExp) => {
    fireEvent.click(await screen.findByRole('button', { name: 'Add or download' }));
    fireEvent.click(screen.getByRole('menuitem', { name: what }));
  };
  const mine = vi.mocked(api.downloadMyNotes);
  const campaigns = vi.mocked(api.downloadCampaignNotes);
  beforeEach(() => {
    vi.useRealTimers();
    downloadTextFile.mockReset();
    mine.mockReset();
    campaigns.mockReset();
    listNotes.mockResolvedValue({ notes: [], folders: [] });
  });
  afterEach(() => { me.role = null; });

  it('saves a player\'s own notes and saved rolls as one Markdown file, and says so', async () => {
    me.role = 'PLAYER';
    mine.mockResolvedValue({ notes: [full('a', 'Suspects', 'The baron.')], macros: [{ id: 'm', name: 'Sneak Attack', expression: '3d6', characterName: null, purpose: null }] } as never);
    render(<PersonalNotes />);
    await choose(/^Download my notes/);
    expect(await screen.findByText('Downloaded your notes.')).toBeInTheDocument();
    expect(mine).toHaveBeenCalledExactlyOnceWith('camp-1');
    expect(downloadTextFile).toHaveBeenCalledExactlyOnceWith('The Keep II notes.md', '# The Keep: II\n\n## Suspects\n\nThe baron.\n\n## Saved rolls\n\n- Sneak Attack: `3d6`\n', 'text/markdown');
  });

  it('offers the campaign\'s notes to the DM alone', async () => {
    me.role = 'PLAYER';
    render(<PersonalNotes />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add or download' }));
    expect(screen.getByRole('menuitem', { name: /^Download my notes/ })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /^Download campaign notes/ })).toBeNull();
  });

  it('saves the DM\'s lore, a former DM\'s and the recaps as the campaign\'s, and says how many of whom', async () => {
    me.role = 'GM';
    campaigns.mockResolvedValue({ notes: [{ ...full('a', 'The old king', 'He lives.'), author: 'Arlo' }, { ...full('b', 'The mill', 'It burned.'), author: 'Mara' }, { ...full('c', 'The ford', 'Deep.'), author: 'Arlo' }], sessions: [{ id: 's', sessionNumber: 2, startedAt: '2026-03-04T12:00:00.000Z', endedAt: null, notes: 'They fled.' }] });
    render(<PersonalNotes />);
    await choose(/^Download campaign notes/);
    expect(await screen.findByText('Downloaded 2 lore notes by Arlo, 1 lore note by Mara and 1 recap.')).toBeInTheDocument();
    expect(downloadTextFile).toHaveBeenCalledExactlyOnceWith('The Keep II campaign notes.md', '# The Keep: II\n\n## The old king\n\nBy Arlo.\n\nHe lives.\n\n## The mill\n\nBy Mara.\n\nIt burned.\n\n## The ford\n\nBy Arlo.\n\nDeep.\n\n## Session 2, 4 Mar 2026\n\nThey fled.\n', 'text/markdown');
  });

  it('saves no empty file, and says why one was refused', async () => {
    me.role = 'PLAYER';
    mine.mockResolvedValueOnce({ notes: [], macros: [] });
    mine.mockRejectedValueOnce({ response: { status: 429, data: { message: 'You have downloaded your notes 60 times.' } } });
    render(<PersonalNotes />);
    await choose(/^Download my notes/);
    expect(await screen.findByText('You have no notes to download yet.')).toBeInTheDocument();
    await choose(/^Download my notes/);
    expect(await screen.findByText('You have downloaded your notes 60 times.')).toBeInTheDocument();
    expect(downloadTextFile).not.toHaveBeenCalled();
  });
});
