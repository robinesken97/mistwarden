/**
 * Documents: the GM's lore, handouts and rulebooks in one folder list.
 *
 * Pinned: a player sees what is shared, read-only, with no pill and no menu,
 * and the server's list is all they have (a hidden item is not in it, so there
 * is nothing to count). The GM sees everything, each row with a Shared or
 * Hidden pill that toggles (a lore note's `shared`, a document's `hidden`), a
 * ⋯ menu to open, edit, move and remove, and a "+" with the three ways in.
 * Existing lore keeps its folders and shows inside Lore.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import CampaignDocumentsPanel from '../CampaignDocumentsPanel';
import type { Asset, CampaignDocument, PersonalNoteSummary } from '@/types';
import { AssetType, AssetScope } from '@/types';

// Not under test here: the upload form, the reader, and the Notes editor the lore opens in.
vi.mock('@/components/assets/AssetUploadModal', () => ({ default: ({ isOpen }: { isOpen: boolean }) => (isOpen ? <div>Upload form</div> : null) }));
vi.mock('@/components/documents/DocumentReader', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../DocumentReader')>()),
  default: ({ isOpen, name }: { isOpen: boolean; name: string }) => (isOpen ? <div>Reading {name}</div> : null),
}));
vi.mock('@/components/campaign/PersonalNotes', () => ({
  default: ({ only }: { only?: { noteId: string; edit?: boolean; onClose: () => void } }) => (
    <div>
      Note editor {only?.noteId} {only?.edit ? 'editing' : 'reading'}
      <button type="button" onClick={only?.onClose}>Back to documents</button>
    </div>
  ),
}));

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'dm', platformRole: 'USER', globalAssetManager: false } }) }));
const socket = vi.hoisted(() => ({ changed: (_: { campaignId: string }) => {}, onDocumentsChanged(cb: (data: { campaignId: string }) => void) { this.changed = cb; }, off() {} }));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket }) }));

vi.mock('@/services/api', () => {
  const client = {
    listCampaignDocuments: vi.fn(),
    listNotes: vi.fn(),
    listAssets: vi.fn(),
    linkCampaignDocument: vi.fn(),
    unlinkCampaignDocument: vi.fn(),
    updateCampaignDocument: vi.fn(),
    updateNote: vi.fn(),
    createNote: vi.fn(),
    deleteNote: vi.fn(),
    deleteAsset: vi.fn(),
    getDocumentUrl: (id: string) => `/api/assets/documents/${id}`,
  };
  return { api: client, default: client };
});

import api from '@/services/api';

const m = (fn: unknown) => fn as ReturnType<typeof vi.fn>;

const doc = (id: string, name: string, extra: Partial<CampaignDocument> = {}): CampaignDocument => ({
  id, name, description: null, filename: `${id}.pdf`, originalName: `${name}.pdf`, mimeType: 'application/pdf', fileSize: 2048,
  createdAt: '2026-01-01T00:00:00.000Z', uploadedBy: { id: 'dm', displayName: 'The DM' }, linkedAt: '2026-01-02T00:00:00.000Z',
  linkedBy: { id: 'dm', displayName: 'The DM' }, shared: true, folder: 'Handouts', hidden: false, canEdit: true, ...extra,
});

const note = (id: string, title: string, extra: Partial<PersonalNoteSummary> = {}): PersonalNoteSummary => ({
  id, title, kind: 'lore', folder: null, sortIndex: null, shared: true, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-12T10:00:00.000Z', ...extra,
});

const asset = (id: string, name: string, extra: Partial<Asset> = {}): Asset => ({
  id, name, originalName: `${name}.pdf`, type: AssetType.DOCUMENT, scope: AssetScope.USER, uploadedById: 'dm', mimeType: 'application/pdf',
  fileSize: 1024, filename: `${id}.pdf`, description: null, tags: [], createdAt: '2026-01-01T00:00:00.000Z', ...extra,
} as unknown as Asset);

const renderPanel = (isGM: boolean) => render(<CampaignDocumentsPanel isOpen onClose={vi.fn()} campaignId="c1" isGM={isGM} />);
const rowOf = (name: string) => screen.getByRole('button', { name: `Open ${name}` }).closest('li') as HTMLElement;

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  m(api.listCampaignDocuments).mockResolvedValue({ documents: [doc('d1', 'Town map'), doc('d2', 'Rules handbook', { folder: 'Rules', hidden: true }), doc('d3', 'Guild draft', { folder: 'Handouts/Drafts' })] });
  m(api.listNotes).mockResolvedValue({
    notes: [
      note('l1', 'History of the harbour', { folder: 'The Harbour Town' }),
      note('l2', 'What the master hides', { shared: false }),
      { ...note('n1', 'My private note'), kind: 'note' },
    ],
    folders: ['The Harbour Town'],
  });
  m(api.listAssets).mockResolvedValue({ assets: [], pagination: { page: 1, limit: 100, total: 0, totalPages: 1 } });
});

describe('as a player', () => {
  beforeEach(() => {
    // What the server sends a player: nothing hidden, no folder of the GM's, their shared lore marked fromGm, the player's own notes among it.
    m(api.listCampaignDocuments).mockResolvedValue({ documents: [doc('d1', 'Town map', { folder: undefined }), doc('d3', 'Guild draft', { folder: undefined })] });
    m(api.listNotes).mockResolvedValue({
      notes: [note('g1', 'History of the harbour', { fromGm: true, folder: undefined, sortIndex: undefined }), { ...note('n1', 'My private note'), kind: 'note' }, note('mine', 'My own lore', { shared: false })],
      folders: [],
    });
  });

  it('lists what is shared in the folders, without their own notes or lore, and without a count of anything else', async () => {
    renderPanel(false);
    expect(await screen.findByText('Town map')).toBeInTheDocument();
    expect(screen.getByText('History of the harbour')).toBeInTheDocument();
    expect(screen.queryByText('My private note')).toBeNull();
    expect(screen.queryByText('My own lore')).toBeNull();
    // Only folders with something in them: no empty Rules, no Hidden.
    expect(screen.getByRole('button', { name: 'Lore, 1 item' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Handouts, 2 items' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Rules/ })).toBeNull();
    expect(screen.queryByText(/hidden/i)).toBeNull();
  });

  it("is read-only: no pill, no menu, no plus, and does not ask for the DM's library", async () => {
    renderPanel(false);
    await screen.findByText('Town map');
    expect(screen.queryByRole('button', { name: /: (Shared|Hidden)/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^More for/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add' })).toBeNull();
    expect(m(api.listAssets)).not.toHaveBeenCalled();
    expect(screen.getByText('Note · from the DM')).toBeInTheDocument();
    expect(screen.getAllByText('PDF · 2.0 KB')).toHaveLength(2);
  });

  it('opens a document in the reader and a lore note read-only in the notes reader', async () => {
    renderPanel(false);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Town map' }));
    expect(screen.getByText('Reading Town map')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open History of the harbour' }));
    expect(screen.getByText('Note editor g1 reading')).toBeInTheDocument();
  });

  it('says so when nothing is shared yet', async () => {
    m(api.listCampaignDocuments).mockResolvedValue({ documents: [] });
    m(api.listNotes).mockResolvedValue({ notes: [], folders: [] });
    renderPanel(false);
    expect(await screen.findByText('The DM has not shared anything yet.')).toBeInTheDocument();
  });
});

describe('as the DM', () => {
  it('searches across the folders and names the folder of a hit', async () => {
    renderPanel(true);
    await screen.findByText('Town map');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search documents' }), { target: { value: 'draft' } });
    expect(within(screen.getByRole('list', { name: 'Search results' })).getByText(/Handouts\/Drafts/)).toBeInTheDocument();
    expect(screen.queryByText('Town map')).toBeNull();
  });

  it('shows everything, with the three top-level folders, and files existing lore under Lore', async () => {
    renderPanel(true);
    expect(await screen.findByText('History of the harbour')).toBeInTheDocument();
    for (const name of ['Lore', 'Handouts', 'Rules']) expect(screen.getByRole('button', { name: new RegExp(`^${name}, `) })).toBeInTheDocument();
    // The old folder "The Harbour Town" is kept and shows inside Lore.
    expect(screen.getByRole('button', { name: 'The Harbour Town, 1 item' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Lore, 2 items' })).toBeInTheDocument();
    expect(screen.getByText('What the master hides')).toBeInTheDocument();
    expect(screen.getByText('Rules handbook')).toBeInTheDocument();
    expect(screen.queryByText('My private note')).toBeNull();
  });

  it('gives each row a Shared or Hidden pill', async () => {
    renderPanel(true);
    await screen.findByText('Town map');
    expect(within(rowOf('Town map')).getByRole('button', { name: /^Town map: Shared/ })).toHaveTextContent('Shared');
    expect(within(rowOf('Rules handbook')).getByRole('button', { name: /^Rules handbook: Hidden/ })).toHaveTextContent('Hidden');
    expect(within(rowOf('What the master hides')).getByRole('button', { name: /: Hidden/ })).toBeInTheDocument();
    expect(within(rowOf('History of the harbour')).getByRole('button', { name: /: Shared/ })).toBeInTheDocument();
  });

  it('toggles a document with hidden, and a lore note with shared', async () => {
    m(api.updateCampaignDocument).mockResolvedValue({ link: { id: 'x', folder: 'Rules', hidden: false } });
    m(api.updateNote).mockResolvedValue({ note: {} });
    renderPanel(true);
    await screen.findByText('Town map');
    fireEvent.click(within(rowOf('Rules handbook')).getByRole('button', { name: /^Rules handbook: Hidden/ }));
    await waitFor(() => expect(api.updateCampaignDocument).toHaveBeenCalledWith('c1', 'd2', { hidden: false }));
    await waitFor(() => expect(within(rowOf('Rules handbook')).getByRole('button', { name: /: Shared/ })).toBeInTheDocument());

    fireEvent.click(within(rowOf('Town map')).getByRole('button', { name: /^Town map: Shared/ }));
    await waitFor(() => expect(api.updateCampaignDocument).toHaveBeenCalledWith('c1', 'd1', { hidden: true }));

    fireEvent.click(within(rowOf('What the master hides')).getByRole('button', { name: /: Hidden/ }));
    await waitFor(() => expect(api.updateNote).toHaveBeenCalledWith('c1', 'l2', { shared: true }));
    fireEvent.click(within(rowOf('History of the harbour')).getByRole('button', { name: /: Shared/ }));
    await waitFor(() => expect(api.updateNote).toHaveBeenCalledWith('c1', 'l1', { shared: false }));
  });

  it('keeps the pill as it was and says so when the server refuses', async () => {
    m(api.updateCampaignDocument).mockRejectedValue({ response: { data: { message: 'Nope' } } });
    renderPanel(true);
    await screen.findByText('Town map');
    fireEvent.click(within(rowOf('Town map')).getByRole('button', { name: /^Town map: Shared/ }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(within(rowOf('Town map')).getByRole('button', { name: /: Shared/ })).toBeInTheDocument();
  });

  const menu = (name: string) => {
    fireEvent.click(screen.getByRole('button', { name: `More for ${name}` }));
    return screen.getByRole('menu', { name: `More for ${name}` });
  };

  it('offers Edit for lore notes only, with Open, Move to folder and Remove or Delete', async () => {
    renderPanel(true);
    await screen.findByText('Town map');
    expect(within(menu('History of the harbour')).getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Open', 'Edit', 'Move to folder…', 'Delete']);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(within(menu('Town map')).getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Open', 'Move to folder…', 'Remove from campaign']);
  });

  it('opens a lore note in the editor from Edit, and reads it from Open', async () => {
    renderPanel(true);
    await screen.findByText('Town map');
    fireEvent.click(within(menu('What the master hides')).getByRole('menuitem', { name: 'Edit' }));
    expect(screen.getByText('Note editor l2 editing')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back to documents' }));
    expect(await screen.findByText('Town map')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open What the master hides' }));
    expect(screen.getByText('Note editor l2 reading')).toBeInTheDocument();
  });

  it('moves a document to a folder, and a lore note back to its stored folder', async () => {
    m(api.updateCampaignDocument).mockResolvedValue({ link: {} });
    m(api.updateNote).mockResolvedValue({ note: {} });
    renderPanel(true);
    await screen.findByText('Town map');

    fireEvent.click(within(menu('Town map')).getByRole('menuitem', { name: 'Move to folder…' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rules' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move' }));
    await waitFor(() => expect(api.updateCampaignDocument).toHaveBeenCalledWith('c1', 'd1', { folder: 'Rules' }));

    fireEvent.click(within(menu('History of the harbour')).getByRole('menuitem', { name: 'Move to folder…' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lore' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move' }));
    // Lore itself is stored as no folder, as before.
    await waitFor(() => expect(api.updateNote).toHaveBeenCalledWith('c1', 'l1', { folder: null }));
  });

  it('puts a new folder typed for a document under Handouts', async () => {
    m(api.updateCampaignDocument).mockResolvedValue({ link: {} });
    renderPanel(true);
    await screen.findByText('Town map');
    fireEvent.click(within(menu('Town map')).getByRole('menuitem', { name: 'Move to folder…' }));
    fireEvent.change(screen.getByLabelText('Folder'), { target: { value: 'Scenes' } });
    fireEvent.click(screen.getByRole('button', { name: 'Move' }));
    await waitFor(() => expect(api.updateCampaignDocument).toHaveBeenCalledWith('c1', 'd1', { folder: 'Handouts/Scenes' }));
  });

  it('removes a shared document after asking, and deletes a lore note after asking', async () => {
    m(api.unlinkCampaignDocument).mockResolvedValue({ message: 'ok' });
    m(api.deleteNote).mockResolvedValue({ message: 'ok' });
    renderPanel(true);
    await screen.findByText('Town map');
    fireEvent.click(within(menu('Town map')).getByRole('menuitem', { name: 'Remove from campaign' }));
    expect(api.unlinkCampaignDocument).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(api.unlinkCampaignDocument).toHaveBeenCalledWith('c1', 'd1'));
    await waitFor(() => expect(screen.queryByText('Town map')).toBeNull());

    fireEvent.click(within(menu('What the master hides')).getByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.deleteNote).toHaveBeenCalledWith('c1', 'l2'));
  });

  it('deletes a document that belongs to the campaign through the asset', async () => {
    m(api.listCampaignDocuments).mockResolvedValue({ documents: [doc('d5', 'Campaign notes', { shared: false })] });
    m(api.deleteAsset).mockResolvedValue({ message: 'ok' });
    renderPanel(true);
    await screen.findByText('Campaign notes');
    fireEvent.click(within(menu('Campaign notes')).getByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.deleteAsset).toHaveBeenCalled());
  });

  describe('the plus', () => {
    const plus = () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add' }));
      return screen.getByRole('menu', { name: 'Add' });
    };

    it('offers a new lore note, an upload and Add from library', async () => {
      renderPanel(true);
      await screen.findByText('Town map');
      expect(within(plus()).getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['New lore note', 'Upload document', 'Add from library']);
    });

    it('starts a lore note in the editor', async () => {
      m(api.createNote).mockResolvedValue({ note: { ...note('l9', 'Untitled lore', { shared: false }), content: '' } });
      renderPanel(true);
      await screen.findByText('Town map');
      fireEvent.click(within(plus()).getByRole('menuitem', { name: 'New lore note' }));
      await waitFor(() => expect(api.createNote).toHaveBeenCalledWith('c1', 'Untitled lore', '', null, 'lore'));
      expect(await screen.findByText('Note editor l9 editing')).toBeInTheDocument();
    });

    it('opens the upload form', async () => {
      renderPanel(true);
      await screen.findByText('Town map');
      fireEvent.click(within(plus()).getByRole('menuitem', { name: 'Upload document' }));
      expect(screen.getByText('Upload form')).toBeInTheDocument();
    });

    it('offers from the library only what is not here yet and what the DM may share, across pages', async () => {
      m(api.listAssets).mockImplementation(async (params: { page?: number }) => (params.page === 2
        ? { assets: [asset('d7', 'Later handout')], pagination: { page: 2, limit: 100, total: 101, totalPages: 2 } }
        : { assets: [asset('d1', 'Town map'), asset('d8', 'Global handbook', { scope: AssetScope.GLOBAL, uploadedById: 'admin' }), asset('d9', "Someone else's", { scope: AssetScope.CAMPAIGN, uploadedById: 'other' })], pagination: { page: 1, limit: 100, total: 101, totalPages: 2 } }));
      m(api.linkCampaignDocument).mockResolvedValue({ link: { id: 'x' } });
      renderPanel(true);
      await screen.findByText('Town map');
      fireEvent.click(within(plus()).getByRole('menuitem', { name: 'Add from library' }));
      const dialog = await screen.findByRole('dialog', { name: 'Add from library' });
      expect(await within(dialog).findByText('Later handout')).toBeInTheDocument();
      expect(within(dialog).getByText('Global handbook')).toBeInTheDocument();
      expect(within(dialog).queryByText("Someone else's")).toBeNull();
      expect(within(dialog).queryByText('Town map')).toBeNull();
      fireEvent.click(within(within(dialog).getByText('Global handbook').closest('li') as HTMLElement).getByRole('button', { name: 'Add' }));
      // Nothing is added before Done (Robin 19.12.).
      expect(api.linkCampaignDocument).not.toHaveBeenCalled();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
      await waitFor(() => expect(api.linkCampaignDocument).toHaveBeenCalledWith('c1', 'd8'));
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add from library' })).toBeNull());
    });

    it('keeps a refusal inside the dialog, naming the document, and keeps it chosen', async () => {
      m(api.listAssets).mockResolvedValue({ assets: [asset('d8', 'Global handbook', { scope: AssetScope.GLOBAL, uploadedById: 'admin' })], pagination: { page: 1, limit: 100, total: 1, totalPages: 1 } });
      m(api.linkCampaignDocument).mockRejectedValue(new Error('No.'));
      renderPanel(true);
      await screen.findByText('Town map');
      fireEvent.click(within(plus()).getByRole('menuitem', { name: 'Add from library' }));
      const dialog = await screen.findByRole('dialog', { name: 'Add from library' });
      fireEvent.click(within((await within(dialog).findByText('Global handbook')).closest('li') as HTMLElement).getByRole('button', { name: 'Add' }));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
      await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent('Global handbook'));
      await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Done' })).not.toBeDisabled());
      expect(within(dialog).getByRole('alert')).toHaveTextContent('Global handbook');
      expect(within(dialog).getByRole('button', { name: 'Take back Global handbook' })).toBeInTheDocument();
    });

    it('drops what was chosen on Cancel and on the X, and takes a choice back', async () => {
      m(api.listAssets).mockResolvedValue({ assets: [asset('d8', 'Global handbook', { scope: AssetScope.GLOBAL, uploadedById: 'admin' })], pagination: { page: 1, limit: 100, total: 1, totalPages: 1 } });
      m(api.linkCampaignDocument).mockResolvedValue({ link: { id: 'x' } });
      renderPanel(true);
      await screen.findByText('Town map');
      for (const way of ['Cancel', 'Close dialog']) {
        fireEvent.click(within(plus()).getByRole('menuitem', { name: 'Add from library' }));
        const dialog = await screen.findByRole('dialog', { name: 'Add from library' });
        fireEvent.click(within((await within(dialog).findByText('Global handbook')).closest('li') as HTMLElement).getByRole('button', { name: 'Add' }));
        fireEvent.click(within(dialog).getByRole('button', { name: way }));
        await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add from library' })).toBeNull());
      }
      fireEvent.click(within(plus()).getByRole('menuitem', { name: 'Add from library' }));
      const dialog = await screen.findByRole('dialog', { name: 'Add from library' });
      fireEvent.click(within((await within(dialog).findByText('Global handbook')).closest('li') as HTMLElement).getByRole('button', { name: 'Add' }));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Take back Global handbook' }));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add from library' })).toBeNull());
      expect(api.linkCampaignDocument).not.toHaveBeenCalled();
    });
  });

  it('folds a folder and keeps it folded per device', async () => {
    const { unmount } = renderPanel(true);
    await screen.findByText('Town map');
    fireEvent.click(screen.getByRole('button', { name: 'Handouts, 2 items' }));
    expect(screen.queryByText('Town map')).toBeNull();
    unmount();
    renderPanel(true);
    await screen.findByRole('button', { name: 'Handouts, 2 items' });
    expect(screen.queryByText('Town map')).toBeNull();
  });
});

describe('live', () => {
  it('reads the list again when the server says the documents changed', async () => {
    renderPanel(false);
    await screen.findByRole('button', { name: 'Open Town map' });
    m(api.listCampaignDocuments).mockResolvedValue({ documents: [doc('d9', 'New letter')] });
    socket.changed({ campaignId: 'c1' });
    expect(await screen.findByRole('button', { name: 'Open New letter' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open Town map' })).toBeNull();
  });

  it('leaves a refusal standing over such a read, and drops a read a later one overtook', async () => {
    renderPanel(true);
    await screen.findByRole('button', { name: 'Open Town map' });
    m(api.updateCampaignDocument).mockRejectedValue({ response: { data: { message: 'Kept at home' } } });
    fireEvent.click(within(rowOf('Town map')).getByRole('button', { name: /Shared/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Kept at home');

    let answerLate!: (value: unknown) => void;
    m(api.listCampaignDocuments).mockReturnValueOnce(new Promise((resolve) => { answerLate = resolve; }));
    socket.changed({ campaignId: 'c1' });
    await waitFor(() => expect(api.listCampaignDocuments).toHaveBeenCalledTimes(2));
    m(api.listCampaignDocuments).mockResolvedValue({ documents: [doc('d9', 'New letter')] });
    socket.changed({ campaignId: 'c1' });
    await screen.findByRole('button', { name: 'Open New letter' });
    await act(async () => { answerLate({ documents: [doc('d1', 'Town map')] }); });
    expect(screen.getByRole('button', { name: 'Open New letter' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Kept at home');
  });
});
