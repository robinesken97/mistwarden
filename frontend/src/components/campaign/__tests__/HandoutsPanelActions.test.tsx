/**
 * What the DM does in Handouts, and what a change on the server does to it:
 * the guarantees the Gallery and Documents panels' tests held before those
 * panels gave way to Handouts.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import HandoutsPanel from '../HandoutsPanel';
import { useGameStore } from '@/stores/gameStore';
import { waitForDialogFocus } from '@/test/dialogFocus';
import { AssetScope } from '@/types';

let role: 'GM' | 'PLAYER' = 'GM';
const CAMPAIGN = {
  id: 'c1',
  memberships: [
    { userId: 'gm', role: 'GM', user: { displayName: 'Arlo' } },
    { userId: 'p1', role: 'PLAYER', user: { displayName: 'Ada' } },
    { userId: 'p2', role: 'PLAYER', user: { displayName: 'Bo' } },
  ],
};
vi.mock('@/contexts/CampaignContext', () => ({ useCampaign: () => ({ campaign: CAMPAIGN, userRole: role }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: role === 'GM' ? 'gm' : 'p1' } }) }));
const socket = vi.hoisted(() => ({
  changed: (_: { campaignId: string }) => {},
  onDocumentsChanged(cb: (data: { campaignId: string }) => void) { this.changed = cb; },
  onGalleryChanged: () => undefined,
  off: () => undefined,
}));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket, joinedEpoch: 1 }) }));
vi.mock('@/components/assets/AssetUploadModal', () => ({
  default: ({ isOpen, onSuccess, askAudience }: { isOpen: boolean; onSuccess: (asset: { id: string }, sees: string) => void; askAudience?: boolean }) =>
    (isOpen ? <div>Upload form{askAudience && ['everyone', 'players'].map((sees) => <button key={sees} onClick={() => onSuccess({ id: 'd9' }, sees)}>Uploaded for {sees}</button>)}</div> : null),
}));
vi.mock('@/components/documents/DocumentReader', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/documents/DocumentReader')>()),
  default: ({ name }: { name: string }) => <div>Reading {name}</div>,
}));
vi.mock('../PersonalNotes', () => ({
  default: ({ only }: { only: { noteId: string; edit?: boolean } }) => <div>Note editor {only.noteId} {only.edit ? 'editing' : 'reading'}</div>,
}));
vi.mock('@/services/api', () => {
  const client = Object.fromEntries([
    'listGallery', 'listCampaignDocuments', 'listNotes', 'listAssets', 'getCampaignCharacterOverview',
    'updateGalleryPicture', 'removeGalleryPicture', 'orderGalleryFolders', 'renameGalleryFolder',
    'updateCampaignDocument', 'linkCampaignDocument', 'unlinkCampaignDocument', 'deleteAsset',
    'updateNote', 'createNote', 'deleteNote',
  ].map((name) => [name, vi.fn()]));
  return { api: client, default: client };
});

import api from '@/services/api';

const m = (fn: unknown) => fn as ReturnType<typeof vi.fn>;

const picture = (id: string, name: string, extra = {}) => ({ id, assetId: id, name, folder: 'Act 1', shownToAll: false, shownTo: [], url: '/u', thumbnailUrl: '/t', updatedAt: '2026-12-03T00:00:00Z', ...extra });
const doc = (id: string, name: string, extra = {}) => ({ id, name, filename: `${id}.pdf`, folder: 'Handouts', hidden: false, shared: true, canEdit: true, linkedAt: '2026-12-02T00:00:00Z', ...extra });
const lore = (id: string, title: string, extra = {}) => ({ id, title, kind: 'lore', folder: null, shared: false, updatedAt: '2026-11-30T00:00:00Z', ...extra });
const asset = (id: string, name: string, extra = {}) => ({ id, name, filename: `${id}.pdf`, scope: AssetScope.USER, uploadedById: 'gm', ...extra });

const lists = (pictures: unknown[] = [picture('g1', 'Crypt')], documents: unknown[] = [doc('d1', 'Letter')], notes: unknown[] = [lore('l1', 'Tale')], folders = ['Act 1']) => {
  m(api.listGallery).mockResolvedValue({ pictures, folders });
  m(api.listCampaignDocuments).mockResolvedValue({ documents });
  m(api.listNotes).mockResolvedValue({ notes, folders: [] });
};

beforeEach(() => {
  role = 'GM';
  useGameStore.setState({ sessionTab: 'log', sessionShown: true });
  window.localStorage.clear();
  for (const fn of Object.values(api)) m(fn).mockReset().mockResolvedValue({});
  m(api.getCampaignCharacterOverview).mockResolvedValue({ characters: [{ id: 'ch1', userId: 'p1', name: 'Nesk', data: { class: 'Wizard', level: 9 } }] });
  lists();
});

const panel = () => render(<QueryClientProvider client={new QueryClient()}><HandoutsPanel /></QueryClientProvider>);
async function shown(name = 'Crypt') {
  const view = panel();
  await screen.findByRole('button', { name: `Open ${name}` });
  return view;
}
const press = (name: string | RegExp, kind: 'button' | 'menuitem' | 'combobox' | 'option' | 'switch' = 'button') =>
  fireEvent.click(screen.getByRole(kind, { name }));
const see = async (name: string, was: string, to: string) => {
  press(`Who sees ${name}: ${was}`, 'combobox');
  fireEvent.click(await screen.findByRole('option', { name: to }));
};
const rowMenu = (name: string) => {
  press(`More for ${name}`);
  return screen.getAllByRole('menuitem').map((item) => item.textContent);
};
const chooseIn = async (name: string, item: string) => {
  press(`More for ${name}`);
  fireEvent.click(await screen.findByRole('menuitem', { name: item }));
};
const add = async (item: string) => {
  press('Add');
  fireEvent.click(await screen.findByRole('menuitem', { name: item }));
};

describe('who sees it', () => {
  it('asks for the players once a document uploaded for some of them is in the list, and else for nothing', async () => {
    await shown();
    await add('Upload document');
    lists(undefined, [doc('d1', 'Letter'), doc('d9', 'New letter', { hidden: true })]);
    press('Uploaded for everyone');
    await screen.findByRole('button', { name: 'Open New letter' });
    expect(screen.queryByRole('switch')).toBeNull();
    press('Uploaded for players');
    const who = await screen.findByRole('dialog');
    expect(who).toHaveTextContent('New letter');
    fireEvent.click(within(who).getByRole('switch', { name: /Ada/ }));
    fireEvent.click(within(who).getByRole('button', { name: /^(Done|Save|Show)/ }));
    await waitFor(() => expect(api.updateCampaignDocument).toHaveBeenCalledWith('c1', 'd9', { hidden: true, shownTo: ['p1'] }));
  });

  it('shows a picture to everyone or hides it with one choice, and a document and a lore note the same', async () => {
    lists([picture('g1', 'Crypt'), picture('g2', 'Gate', { shownToAll: true })], [doc('d1', 'Letter')], [lore('l1', 'Tale', { shared: true })]);
    await shown();
    await see('Crypt', 'Hidden', 'Everyone');
    await waitFor(() => expect(api.updateGalleryPicture).toHaveBeenCalledWith('c1', 'g1', { shownToAll: true, shownTo: [] }));
    await see('Gate', 'Everyone', 'Hidden');
    await waitFor(() => expect(api.updateGalleryPicture).toHaveBeenCalledWith('c1', 'g2', { shownToAll: false, shownTo: [] }));
    await see('Letter', 'Everyone', 'Hidden');
    await waitFor(() => expect(api.updateCampaignDocument).toHaveBeenCalledWith('c1', 'd1', { hidden: true, shownTo: [] }));
    await see('Tale', 'Everyone', 'Hidden');
    await waitFor(() => expect(api.updateNote).toHaveBeenCalledWith('c1', 'l1', { shared: false }));
  });

  it('keeps what is shown and says so when the server refuses, over a later read too', async () => {
    m(api.updateCampaignDocument).mockRejectedValue({ response: { data: { message: 'Kept at home' } } });
    await shown();
    await see('Letter', 'Everyone', 'Hidden');
    expect(await screen.findByRole('alert')).toHaveTextContent('Kept at home');
    expect(screen.getByRole('combobox', { name: 'Who sees Letter: Everyone' })).toBeInTheDocument();

    // A read overtaken by a later one is dropped, and neither clears the refusal.
    let answerLate!: (value: unknown) => void;
    const reads = m(api.listCampaignDocuments).mock.calls.length;
    m(api.listCampaignDocuments).mockReturnValueOnce(new Promise((resolve) => { answerLate = resolve; }));
    socket.changed({ campaignId: 'c1' });
    await waitFor(() => expect(api.listCampaignDocuments).toHaveBeenCalledTimes(reads + 1));
    m(api.listCampaignDocuments).mockResolvedValue({ documents: [doc('d9', 'New letter')] });
    socket.changed({ campaignId: 'c1' });
    await screen.findByRole('button', { name: 'Open New letter' });
    await act(async () => { answerLate({ documents: [doc('d1', 'Letter')] }); });
    expect(screen.queryByRole('button', { name: 'Open Letter' })).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent('Kept at home');
  });

  it('gives each player their class line, starts with everyone on for one shown to all, and sends nothing on Cancel', async () => {
    lists([picture('g1', 'Crypt', { shownToAll: true })]);
    await shown();
    await see('Crypt', 'Everyone', 'Players');
    const dialog = await screen.findByRole('dialog', { name: 'Who sees it' });
    expect(await within(dialog).findByText('Wizard 9')).toBeInTheDocument();
    expect(within(dialog).getByText('No character')).toBeInTheDocument();
    for (const name of ['Ada', 'Bo']) expect(within(dialog).getByRole('switch', { name: `Show to ${name}` })).toBeChecked();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(api.updateGalleryPicture).not.toHaveBeenCalled();
  });

  it('keeps the player choice open with the refusal', async () => {
    m(api.updateGalleryPicture).mockRejectedValue({ response: { data: { message: 'Only players of this campaign' } } });
    await shown();
    await see('Crypt', 'Hidden', 'Players');
    const dialog = await screen.findByRole('dialog', { name: 'Who sees it' });
    fireEvent.click(within(dialog).getByRole('switch', { name: 'Show to Ada' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent('Only players of this campaign'));
    expect(within(dialog).getByRole('switch', { name: 'Show to Ada' })).toBeChecked();
  });
});

describe('the menus', () => {
  it('offers each kind of row what it can do', async () => {
    lists([picture('g1', 'Crypt')], [doc('d1', 'Letter'), doc('d5', 'Minutes', { shared: false })], [lore('l1', 'Tale')]);
    await shown();
    expect(rowMenu('Crypt')).toEqual(['Open', 'Rename', 'Move to folder', 'Remove']);
    press('More for Crypt');
    expect(rowMenu('Letter')).toEqual(['Open', 'Move to folder', 'Remove from campaign']);
    press('More for Letter');
    expect(rowMenu('Minutes')).toEqual(['Open', 'Move to folder', 'Delete']);
    press('More for Minutes');
    expect(rowMenu('Tale')).toEqual(['Open', 'Edit', 'Move to folder', 'Delete']);
  });

  it('opens a lore note in the editor from Edit, to read from its row, and a document in the reader', async () => {
    const view = await shown();
    await chooseIn('Tale', 'Edit');
    expect(screen.getByText('Note editor l1 editing')).toBeInTheDocument();
    view.unmount();
    const again = await shown();
    press('Open Tale');
    expect(screen.getByText('Note editor l1 reading')).toBeInTheDocument();
    again.unmount();
    await shown();
    press('Open Letter');
    expect(screen.getByText('Reading Letter')).toBeInTheDocument();
  });

  it('moves a folder and renames it, the name in focus', async () => {
    lists([picture('g1', 'Crypt'), picture('g2', 'Gate', { folder: 'Act 2' })], [], [], ['Act 1', 'Act 2']);
    await shown();
    fireEvent.contextMenu(screen.getByRole('button', { name: /^Act 1/ }), { button: 2 });
    expect(screen.getByRole('menuitem', { name: 'Move up' })).toBeDisabled();
    press('Move down', 'menuitem');
    await waitFor(() => expect(api.orderGalleryFolders).toHaveBeenCalledWith('c1', ['Act 2', 'Act 1']));

    fireEvent.contextMenu(screen.getByRole('button', { name: /^Act 2/ }), { button: 2 });
    press('Rename', 'menuitem');
    const dialog = await screen.findByRole('dialog', { name: 'Rename folder' });
    // The name, not the X: typing at once and Enter used to close the dialog.
    await waitForDialogFocus(dialog);
    expect(within(dialog).getByLabelText('Name')).toHaveFocus();
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Name' }), { target: { value: 'Act 3' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rename' }));
    await waitFor(() => expect(api.renameGalleryFolder).toHaveBeenCalledWith('c1', 'Act 2', 'Act 3'));
  });

  it('puts a new folder typed for a document under Handouts, and takes a lore note out of its folder', async () => {
    lists([], [doc('d1', 'Letter')], [lore('l1', 'Tale', { folder: 'Part 2' })]);
    await shown('Letter');
    await chooseIn('Letter', 'Move to folder');
    fireEvent.change(screen.getByLabelText('Folder'), { target: { value: 'Scenes' } });
    press('Move');
    await waitFor(() => expect(api.updateCampaignDocument).toHaveBeenCalledWith('c1', 'd1', { folder: 'Handouts/Scenes' }));

    await chooseIn('Tale', 'Move to folder');
    fireEvent.change(screen.getByLabelText('Folder'), { target: { value: '' } });
    press('Move');
    await waitFor(() => expect(api.updateNote).toHaveBeenCalledWith('c1', 'l1', { folder: null }));
  });

  it('asks before it removes a shared document or deletes a lore note or the campaign\'s own document', async () => {
    lists([], [doc('d1', 'Letter'), doc('d5', 'Minutes', { shared: false })], [lore('l1', 'Tale')]);
    await shown('Letter');
    await chooseIn('Letter', 'Remove from campaign');
    expect(api.unlinkCampaignDocument).not.toHaveBeenCalled();
    press('Remove');
    await waitFor(() => expect(api.unlinkCampaignDocument).toHaveBeenCalledWith('c1', 'd1'));
    await chooseIn('Tale', 'Delete');
    press('Delete');
    await waitFor(() => expect(api.deleteNote).toHaveBeenCalledWith('c1', 'l1'));
    await chooseIn('Minutes', 'Delete');
    press('Delete');
    await waitFor(() => expect(api.deleteAsset).toHaveBeenCalledWith('d5'));
  });
});

describe('the plus', () => {
  it('offers pictures, a document, the library and a lore note, and starts the note in the editor', async () => {
    m(api.createNote).mockImplementation(async () => {
      lists([], [], [lore('l9', 'Untitled lore')]);
      return { note: { id: 'l9' } };
    });
    await shown();
    press('Add');
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Upload pictures', 'Upload document', 'Add from library', 'New lore note']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Upload document' }));
    expect(screen.getByText('Upload form')).toBeInTheDocument();
    await add('New lore note');
    await waitFor(() => expect(api.createNote).toHaveBeenCalledWith('c1', 'Untitled lore', '', null, 'lore'));
    expect(await screen.findByText('Note editor l9 editing')).toBeInTheDocument();
  });

  const library = async () => {
    await add('Add from library');
    return screen.findByRole('dialog', { name: 'Add from library' });
  };

  it('offers from the library only what is not here yet and what the DM may share, across pages, and links on Done', async () => {
    m(api.listAssets).mockImplementation(async ({ page }: { page: number }) => ({
      assets: page === 2 ? [asset('d7', 'Later handout')] : [
        asset('d1', 'Letter'),
        asset('d8', 'Global handbook', { scope: AssetScope.GLOBAL, uploadedById: 'admin' }),
        asset('d9', "Someone else's", { scope: AssetScope.CAMPAIGN, uploadedById: 'other' }),
      ],
      pagination: { totalPages: 2 },
    }));
    await shown();
    const dialog = await library();
    expect(await within(dialog).findByText('Later handout')).toBeInTheDocument();
    expect(within(dialog).queryByText("Someone else's")).toBeNull();
    expect(within(dialog).queryByText('Letter')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add Global handbook' }));
    // Nothing is added before Done.
    expect(api.linkCampaignDocument).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(api.linkCampaignDocument).toHaveBeenCalledWith('c1', 'd8'));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add from library' })).toBeNull());
  });

  it('keeps a refusal inside the dialog, naming the document, and keeps it chosen', async () => {
    m(api.listAssets).mockResolvedValue({ assets: [asset('d8', 'Global handbook')] });
    m(api.linkCampaignDocument).mockRejectedValue(new Error('No.'));
    await shown();
    const dialog = await library();
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Add Global handbook' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent('Global handbook'));
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Done' })).toBeEnabled());
    expect(within(dialog).getByRole('button', { name: 'Take back Global handbook' })).toBeInTheDocument();
  });

  it('drops what was chosen on Cancel and on the X, and takes a choice back', async () => {
    m(api.listAssets).mockResolvedValue({ assets: [asset('d8', 'Global handbook')] });
    await shown();
    for (const way of ['Cancel', 'Close dialog']) {
      const dialog = await library();
      fireEvent.click(await within(dialog).findByRole('button', { name: 'Add Global handbook' }));
      fireEvent.click(within(dialog).getByRole('button', { name: way }));
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add from library' })).toBeNull());
    }
    const dialog = await library();
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Add Global handbook' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Take back Global handbook' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add from library' })).toBeNull());
    expect(api.linkCampaignDocument).not.toHaveBeenCalled();
  });
});

describe('the list', () => {
  it('folds a folder and keeps it folded on this device', async () => {
    const view = await shown();
    press(/^Act 1/);
    expect(screen.queryByRole('button', { name: 'Open Crypt' })).toBeNull();
    view.unmount();
    panel();
    expect(await screen.findByRole('button', { name: /^Act 1/ })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: 'Open Crypt' })).toBeNull();
  });

  it('searches every folder and names the folder of a hit', async () => {
    lists([picture('g1', 'Crypt'), picture('g2', 'Gate', { folder: 'Act 2' })]);
    await shown();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search handouts' }), { target: { value: 'gate' } });
    expect(screen.queryByRole('button', { name: 'Open Crypt' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Act 2/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Open Gate' }).parentElement).toHaveTextContent('Act 2');
  });

  it('reads the lists again when the server says the documents changed', async () => {
    await shown();
    lists([], [doc('d9', 'New letter')]);
    socket.changed({ campaignId: 'c1' });
    expect(await screen.findByRole('button', { name: 'Open New letter' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open Letter' })).toBeNull();
  });

  it('tells a player when nothing is shared yet, and never asks for a library', async () => {
    role = 'PLAYER';
    lists([], [], []);
    panel();
    expect(await screen.findByText('Nothing has been shown to you yet.')).toBeInTheDocument();
    expect(api.listAssets).not.toHaveBeenCalled();
  });
});
