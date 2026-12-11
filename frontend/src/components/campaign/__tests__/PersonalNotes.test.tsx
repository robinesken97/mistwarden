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
import { LayoutProvider } from '@/contexts/LayoutContext';
import type { PersonalNote, PersonalNoteSummary } from '@/types';

const campaign = { id: 'camp-1' };
const me = vi.hoisted(() => ({ role: null as string | null }));

vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({ campaign, userRole: me.role }),
}));

vi.mock('@/services/api', () => {
  const client = {
    listNotes: vi.fn(),
    getNote: vi.fn(),
    createNote: vi.fn(),
    updateNote: vi.fn(),
    deleteNote: vi.fn(),
    orderNoteFolders: vi.fn(),
    writeWithAi: vi.fn(),
  };
  return { api: client, default: client };
});

import api from '@/services/api';
import { useGameStore } from '@/stores/gameStore';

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

/** Open the picker's first note and wait for its body to arrive. */
async function openNote(id: string) {
  // Choose only once the list has drawn the note's option: a <select> given a
  // value it has no option for falls back to the empty one, and the note
  // asked for is ''.
  const picker = screen.getByLabelText<HTMLSelectElement>('Choose a note');
  await waitFor(() => expect(picker.querySelector(`option[value="${id}"]`)).not.toBeNull());
  fireEvent.change(picker, { target: { value: id } });
  await waitFor(() => expect(getNote).toHaveBeenCalledWith('camp-1', id));
  // openNote clears its loading flag on a zero-delay timer.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  me.role = null;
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

describe('PersonalNotes autosave', () => {
  it('saves after a pause in typing', async () => {
    render(<PersonalNotes />);
    await waitFor(() => expect(listNotes).toHaveBeenCalled());
    await openNote('n1');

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
    await openNote('n1');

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

  it('keeps the text when another note is opened mid-debounce', async () => {
    render(<PersonalNotes />);
    await waitFor(() => expect(listNotes).toHaveBeenCalled());
    await openNote('n1');

    fireEvent.change(screen.getByLabelText('Note content'), { target: { value: 'about to switch' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });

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
    await openNote('n1');

    fireEvent.change(screen.getByLabelText('Note content'), { target: { value: 'doomed text' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });

    fireEvent.click(screen.getByLabelText('Delete note'));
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
      await openNote('n1');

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

    it('shows the new title in the picker as it is typed', async () => {
      render(<PersonalNotes />);
      await waitFor(() => expect(listNotes).toHaveBeenCalled());
      await openNote('n1');

      rename('Renamed');
      expect(screen.getByRole('option', { name: 'Renamed' })).toBeInTheDocument();
    });

    it('keeps a rename that has not been saved yet when the panel closes', async () => {
      const { unmount } = render(<PersonalNotes />);
      await waitFor(() => expect(listNotes).toHaveBeenCalled());
      await openNote('n1');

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
      await openNote('n1');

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
    await openNote('n1');

    expect(screen.getByText('Saved')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Note content'), { target: { value: 'typing' } });
    expect(screen.getByText('Unsaved changes…')).toBeInTheDocument();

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
    const compactButton = await screen.findByRole('button', { name: 'New note' });
    expect(compactButton.className.split(/\s+/)).toEqual(expect.arrayContaining(['touch-hit', 'pointer-coarse:size-9']));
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
    expect(screen.getByRole('heading', { name: 'Preview · NPC: Old Tamas' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Insert into note' })).toBeDisabled();
    expect(screen.getByText('No note open in Notes. Open one to insert into it.')).toBeInTheDocument();

    await openNote('n1');
    expect(screen.getByText('Inserts at the cursor in “First”, open in Notes.')).toBeInTheDocument();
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
    expect(await screen.findByText('Saved as “Notes: Three rumours.” in Notes.')).toBeInTheDocument();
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

  it('lists only the chosen folder\'s notes, in the order sent, and moves the open one down', async () => {
    render(<PersonalNotes />);
    const folder = await screen.findByLabelText<HTMLSelectElement>('Folder');
    const titles = () => Array.from(screen.getByLabelText<HTMLSelectElement>('Choose a note').options).slice(1).map((o) => o.textContent);
    expect(titles()).toEqual(['First']);
    fireEvent.change(folder, { target: { value: 'Act I' } });
    expect(titles()).toEqual(['Second', 'Third']);

    await openNote('n2');
    fireEvent.click(screen.getByRole('button', { name: 'More for Second' }));
    const menu = screen.getByRole('menu', { name: 'More for Second' });
    expect(within(menu).getByRole('menuitem', { name: 'Move up (already first)' })).toBeDisabled();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Move down' }));
    await waitFor(() => expect(updateNote).toHaveBeenCalledWith('camp-1', 'n2', { position: 1 }));
  });

  it('makes a new note in the chosen folder', async () => {
    const createNote = api.createNote as ReturnType<typeof vi.fn>;
    createNote.mockResolvedValue({ note: { ...full('n4', 'Untitled note', ''), folder: 'Act I' } });
    render(<PersonalNotes />);
    fireEvent.change(await screen.findByLabelText('Folder'), { target: { value: 'Act I' } });
    fireEvent.click(screen.getByRole('button', { name: 'New note' }));
    await waitFor(() => expect(createNote).toHaveBeenCalledWith('camp-1', 'Untitled note', '', 'Act I', 'note'));
  });
});

// Mistwarden, 2026-12-11: Notes, Lore and Sessions.
describe('PersonalNotes kinds', () => {
  const of = (id: string, title: string, kind: 'note' | 'lore' | 'session', extra: Partial<PersonalNoteSummary> = {}): PersonalNoteSummary =>
    ({ ...summary(id, title), kind, folder: null, sortIndex: null, ...extra });
  const createNote = api.createNote as ReturnType<typeof vi.fn>;
  const titles = () => Array.from(screen.getByLabelText<HTMLSelectElement>('Choose a note').options).slice(1).map((o) => o.textContent);
  const tab = (name: string) => fireEvent.click(screen.getByRole('radio', { name }));

  beforeEach(() => {
    listNotes.mockResolvedValue({
      notes: [of('n1', 'A note', 'note'), of('l1', 'The Mist', 'lore'), of('s1', 'Session 1 — 4 Dec 2026', 'session'), of('s2', 'Session 2 — 11 Dec 2026', 'session')],
      folders: [],
    });
    getNote.mockImplementation((_c: string, id: string) => Promise.resolve({ note: { ...full(id, id, `body of ${id}`), kind: 'lore' } }));
  });

  it('shows only the notes of the chosen kind, and remembers the choice per campaign', async () => {
    const { unmount } = render(<PersonalNotes />);
    await waitFor(() => expect(titles()).toEqual(['A note']));
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual(['Notes', 'Lore', 'Sessions']);
    tab('Lore');
    expect(titles()).toEqual(['The Mist']);
    tab('Sessions');
    expect(titles()).toEqual(['Session 1 — 4 Dec 2026', 'Session 2 — 11 Dec 2026']);
    expect(window.localStorage.getItem('mistwarden.notes.kind.camp-1')).toBe('session');

    unmount();
    render(<PersonalNotes />);
    await waitFor(() => expect(titles()).toHaveLength(2));
    expect(screen.getByRole('radio', { name: 'Sessions' })).toBeChecked();
  });

  it('treats a note with no kind as a note', async () => {
    listNotes.mockResolvedValue({ notes: [summary('n1', 'Old answer')], folders: [] });
    render(<PersonalNotes />);
    await waitFor(() => expect(titles()).toEqual(['Old answer']));
  });

  it('numbers a new session note and starts it from the template', async () => {
    createNote.mockResolvedValue({ note: { ...full('s3', 'x', ''), kind: 'session' } });
    render(<PersonalNotes />);
    await waitFor(() => expect(titles()).toHaveLength(1));
    tab('Sessions');
    fireEvent.click(screen.getByRole('button', { name: 'New note' }));
    await waitFor(() => expect(createNote).toHaveBeenCalled());
    const [, title, content, folder, kind] = createNote.mock.calls[0];
    expect(title).toMatch(/^Session 3 — \d{1,2} [A-Z][a-z]{2} \d{4}$/);
    expect(content).toBe(SESSION_TEMPLATE);
    expect([folder, kind]).toEqual([null, 'session']);
    expect(await screen.findByLabelText('Note content')).toHaveValue('## Recap\n\n## Happened\n\n## Loose ends\n');
  });

  it('writes the date as the local day', () => {
    expect(sessionTitle(0, new Date(2026, 11, 11))).toBe('Session 1 — 11 Dec 2026');
    expect(sessionTitle(9, new Date(2026, 8, 3))).toBe('Session 10 — 3 Sep 2026');
  });

  it('starts a lore note as "Untitled lore", empty', async () => {
    createNote.mockResolvedValue({ note: { ...full('l2', 'Untitled lore', ''), kind: 'lore' } });
    render(<PersonalNotes />);
    await waitFor(() => expect(titles()).toHaveLength(1));
    tab('Lore');
    fireEvent.click(screen.getByRole('button', { name: 'New note' }));
    await waitFor(() => expect(createNote).toHaveBeenCalledWith('camp-1', 'Untitled lore', '', null, 'lore'));
  });

  it('moves a note to another kind from its menu', async () => {
    updateNote.mockResolvedValue({ note: full('n1', 'A note', '') });
    render(<PersonalNotes />);
    await openNote('n1');
    fireEvent.click(screen.getByRole('button', { name: 'More for n1' }));
    const menu = screen.getByRole('menu', { name: 'More for n1' });
    expect(within(menu).getAllByRole('menuitem').map((i) => i.textContent)).toEqual(
      expect.arrayContaining(['Move to Lore', 'Move to Sessions']),
    );
    expect(within(menu).queryByRole('menuitem', { name: 'Move to Notes' })).toBeNull();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Move to Lore' }));
    await waitFor(() => expect(updateNote).toHaveBeenCalledWith('camp-1', 'n1', { kind: 'lore' }));
  });

  it('lists only the folders its notes are in', async () => {
    listNotes.mockResolvedValue({
      notes: [of('n1', 'A note', 'note'), of('l1', 'The Mist', 'lore', { folder: 'Places/Mist' })],
      folders: ['Places', 'Places/Mist'],
    });
    render(<PersonalNotes />);
    await waitFor(() => expect(titles()).toEqual(['A note']));
    expect(screen.queryByLabelText('Folder')).toBeNull();
    tab('Lore');
    expect(Array.from(screen.getByLabelText<HTMLSelectElement>('Folder').options).map((o) => o.value)).toEqual(['', 'Places', 'Places/Mist']);
  });

  it('gives the GM a "Shared with players" pill on own lore', async () => {
    me.role = 'GM';
    listNotes.mockResolvedValue({ notes: [of('l1', 'The Mist', 'lore', { shared: false })], folders: [] });
    updateNote.mockResolvedValue({ note: full('l1', 'The Mist', '') });
    render(<PersonalNotes />);
    tab('Lore');
    await openNote('l1');
    const pill = screen.getByRole('checkbox', { name: 'Shared with players' });
    expect(pill).not.toBeChecked();
    fireEvent.click(pill);
    await waitFor(() => expect(updateNote).toHaveBeenCalledWith('camp-1', 'l1', { shared: true }));
    await waitFor(() => expect(pill).toBeChecked());
  });

  it('shows a player no sharing pill, and the GM\'s lore read-only, marked from the GM', async () => {
    listNotes.mockResolvedValue({
      notes: [of('l1', 'My own lore', 'lore'), of('g1', 'Mist history', 'lore', { shared: true, fromGm: true })],
      folders: [],
    });
    getNote.mockImplementation((_c: string, id: string) =>
      Promise.resolve({ note: { ...full(id, id === 'g1' ? 'Mist history' : 'My own lore', 'text of ' + id), kind: 'lore', fromGm: id === 'g1' } }));
    render(<PersonalNotes />);
    tab('Lore');
    await waitFor(() => expect(titles()).toEqual(['My own lore', 'Mist history']));
    expect(screen.getByRole('group', { name: 'From the GM' })).toHaveTextContent('Mist history');
    await openNote('l1');
    expect(screen.queryByRole('checkbox', { name: 'Shared with players' })).toBeNull();

    await openNote('g1');
    expect(screen.getByText('from the GM')).toBeInTheDocument();
    expect(screen.getByText('text of g1')).toBeInTheDocument();
    expect(screen.queryByLabelText('Note content')).toBeNull();
    expect(screen.queryByLabelText('Note title')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete note' })).toBeNull();
    // Nothing of it is ever written back.
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(updateNote).not.toHaveBeenCalled();
  });

  it("reads the list again when the panel comes back, and closes an open note of the GM's that is no longer shared", async () => {
    useGameStore.setState({ sessionTab: 'notes', sessionShown: true });
    const shared = of('g1', 'Mist history', 'lore', { shared: true, fromGm: true });
    listNotes.mockResolvedValue({ notes: [shared], folders: [] });
    getNote.mockImplementation((_c: string, id: string) => Promise.resolve({ note: { ...full(id, 'Mist history', 'text of ' + id), kind: 'lore', fromGm: true } }));
    render(<PersonalNotes />);
    tab('Lore');
    await openNote('g1');
    expect(screen.getByText('text of g1')).toBeInTheDocument();
    const reads = listNotes.mock.calls.length;

    // The GM unshares it while the player is on another tab.
    listNotes.mockResolvedValue({ notes: [], folders: [] });
    act(() => { useGameStore.setState({ sessionShown: false }); }); // another panel, such as Party, over it
    expect(listNotes).toHaveBeenCalledTimes(reads);
    act(() => { useGameStore.setState({ sessionShown: true }); });
    await waitFor(() => expect(listNotes).toHaveBeenCalledTimes(reads + 1));
    await waitFor(() => expect(screen.queryByText('text of g1')).toBeNull());
    expect(titles()).toEqual([]);
  });
});
