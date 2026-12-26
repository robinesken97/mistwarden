/** The Handouts panel's data: every request of the three kinds, the live events, and what stays when a read fails. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useHandouts } from '../useHandouts';
import { CHANGE_RELOAD_MS } from '../useChangeReload';
import { handoutFoldedKey, type HandoutRow } from '@/utils/handouts';
import { AssetScope } from '@/types';

let role: 'GM' | 'PLAYER' | 'SPECTATOR' = 'GM';
const CAMPAIGN = {
  id: 'c1',
  memberships: [
    { userId: 'gm', role: 'GM' }, { userId: 'p1', role: 'PLAYER' }, { userId: 's1', role: 'SPECTATOR' },
  ],
};
vi.mock('@/contexts/CampaignContext', () => ({ useCampaign: () => ({ campaign: CAMPAIGN, userRole: role }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'gm' } }) }));

const listeners = new Map<string, (data: { campaignId: string }) => void>();
const socket = {
  onGalleryChanged: (cb: (d: { campaignId: string }) => void) => listeners.set('gallery.changed', cb),
  onDocumentsChanged: (cb: (d: { campaignId: string }) => void) => listeners.set('documents.changed', cb),
  off: (event: string, cb: unknown) => { if (listeners.get(event) === cb) listeners.delete(event); },
};
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket }) }));

vi.mock('@/services/api', () => {
  const client = Object.fromEntries([
    'listGallery', 'listCampaignDocuments', 'listNotes', 'updateGalleryPicture', 'removeGalleryPicture', 'orderGalleryFolders',
    'renameGalleryFolder', 'uploadAsset', 'addGalleryPicture', 'updateCampaignDocument', 'unlinkCampaignDocument', 'linkCampaignDocument',
    'deleteAsset', 'listAssets', 'updateNote', 'deleteNote', 'createNote', 'getCampaignCharacterOverview',
  ].map((name) => [name, vi.fn()]));
  return { api: client, default: client };
});

import api from '@/services/api';

const m = (fn: unknown) => fn as ReturnType<typeof vi.fn>;

const PICTURE = { id: 'g1', assetId: 'a1', name: 'Crypt', folder: 'Act 1', shownToAll: false, shownTo: [], url: '/u', thumbnailUrl: '/t', updatedAt: '2026-12-03T00:00:00Z' };
const DOC = { id: 'd1', name: 'Letter', folder: 'Handouts/Act 1', hidden: false, shared: true, linkedAt: '2026-12-02T00:00:00Z' };
const OWN = { ...DOC, id: 'd2', name: 'Own', folder: 'Handouts', shared: false, linkedAt: '2026-12-01T00:00:00Z' };
const LORE = { id: 'l1', title: 'Tale', kind: 'lore', folder: 'Act 1', shared: true, updatedAt: '2026-11-30T00:00:00Z' };
const THEIRS = { ...LORE, id: 'l2', title: 'Theirs', fromGm: true, updatedAt: '2026-11-29T00:00:00Z' };

/** A request that is answered when the test says so. */
function held<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

beforeEach(() => {
  role = 'GM';
  CAMPAIGN.id = 'c1';
  window.localStorage.clear();
  listeners.clear();
  for (const fn of Object.values(api)) m(fn).mockReset().mockResolvedValue({});
  m(api.listGallery).mockResolvedValue({ pictures: [PICTURE], folders: ['Act 1', 'Act 2'] });
  m(api.listCampaignDocuments).mockResolvedValue({ documents: [DOC, OWN] });
  m(api.listNotes).mockResolvedValue({ notes: [LORE, THEIRS], folders: [] });
});
afterEach(() => { vi.useRealTimers(); });

async function loaded() {
  const hook = renderHook(() => useHandouts());
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  return hook;
}
const row = (hook: Awaited<ReturnType<typeof loaded>>, key: string) => hook.result.current.rows.find((r) => r.key === key) as HandoutRow;

describe('reading', () => {
  it('reads all three and one that fails blanks none, at first or later', async () => {
    m(api.listCampaignDocuments).mockRejectedValueOnce(new Error('down'));
    const hook = await loaded();
    expect(hook.result.current.rows.map((r) => r.key)).toEqual(['p:g1', 'n:l1', 'n:l2']);
    expect(hook.result.current.error).toBe('Could not load all handouts.');
    await act(() => hook.result.current.reload());
    expect(hook.result.current.error).toBeNull();
    m(api.listGallery).mockRejectedValue(new Error('down'));
    await act(() => hook.result.current.reload());
    expect(hook.result.current.rows.map((r) => r.key)).toEqual(['p:g1', 'd:d1', 'd:d2', 'n:l1', 'n:l2']);
  });

  it('reads once after a burst of events of this campaign, and not for another', async () => {
    await loaded();
    vi.useFakeTimers();
    const tell = async (event: string, campaignId: string) => {
      act(() => listeners.get(event)?.({ campaignId }));
      await act(() => vi.advanceTimersByTimeAsync(CHANGE_RELOAD_MS - 1));
    };
    await tell('documents.changed', 'other');
    await act(() => vi.advanceTimersByTimeAsync(CHANGE_RELOAD_MS));
    expect(api.listCampaignDocuments).toHaveBeenCalledTimes(1);
    await tell('documents.changed', 'c1');
    await tell('documents.changed', 'c1');
    expect(api.listCampaignDocuments).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(api.listCampaignDocuments).toHaveBeenCalledTimes(2);
    await tell('gallery.changed', 'c1');
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(api.listGallery).toHaveBeenCalledTimes(3);
  });

  it('stops listening when it goes', async () => {
    const hook = await loaded();
    expect(listeners.size).toBe(2);
    hook.unmount();
    expect(listeners.size).toBe(0);
  });

  it('closes what is open once a read no longer lists it', async () => {
    const hook = await loaded();
    act(() => hook.result.current.open('d:d1'));
    expect(hook.result.current.opened?.name).toBe('Letter');
    m(api.listCampaignDocuments).mockResolvedValueOnce({ documents: [] });
    await act(() => hook.result.current.reload());
    expect(hook.result.current.opened).toBeNull();
    await act(() => hook.result.current.reload());
    expect(hook.result.current.opened).toBeNull();
  });

  it('drops a read that a later one overtook', async () => {
    const hook = await loaded();
    const slow = held<{ documents: unknown[] }>();
    m(api.listCampaignDocuments).mockReturnValueOnce(slow.promise).mockResolvedValueOnce({ documents: [] });
    let first!: Promise<void>;
    act(() => { first = hook.result.current.reload(); });
    await act(() => hook.result.current.reload());
    await act(async () => { slow.resolve({ documents: [DOC] }); await first; });
    expect(hook.result.current.rows.map((r) => r.key)).toEqual(['p:g1', 'n:l1', 'n:l2']);
  });

  it('writes nothing for a change or upload that finishes after the campaign switched', async () => {
    const hook = await loaded();
    const change = held<unknown>();
    const upload = held<unknown>();
    m(api.updateCampaignDocument).mockReturnValueOnce(change.promise);
    m(api.uploadAsset).mockReturnValueOnce(upload.promise);
    let changed!: Promise<string | null>;
    let added!: Promise<string[]>;
    act(() => {
      changed = hook.result.current.setSeen(row(hook, 'd:d1'), 'everyone');
      added = hook.result.current.addPictures([new File(['x'], 'a.png')]);
    });
    CAMPAIGN.id = 'c2';
    m(api.listGallery).mockResolvedValue({ pictures: [], folders: [] });
    m(api.listCampaignDocuments).mockResolvedValue({ documents: [OWN] });
    m(api.listNotes).mockResolvedValue({ notes: [], folders: [] });
    hook.rerender();
    await waitFor(() => expect(hook.result.current.loading).toBe(false));
    expect(hook.result.current.busyKey).toBeNull();
    expect(hook.result.current.uploading).toBe(false);
    m(api.listCampaignDocuments).mockClear();
    await act(async () => {
      change.reject({ response: { data: { message: 'Kept at home' } } });
      upload.reject(new Error('down'));
      await Promise.all([changed, added]);
    });
    expect(api.listCampaignDocuments).not.toHaveBeenCalled();
    expect(hook.result.current.error).toBeNull();
    expect(hook.result.current.rows.map((r) => r.key)).toEqual(['d:d2']);
  });

  it.each(['PLAYER', 'SPECTATOR'] as const)("gives a %s the GM's lore only", async (who) => {
    role = who;
    const hook = await loaded();
    expect(hook.result.current.isGM).toBe(false);
    expect(hook.result.current.rows.map((r) => r.key)).toEqual(['p:g1', 'd:d1', 'd:d2', 'n:l2']);
  });
});

describe('who sees it', () => {
  it('sends each kind its own shape, with players still here only, spectators among them', async () => {
    const hook = await loaded();
    expect(hook.result.current.players.map((p) => p.userId)).toEqual(['p1', 's1']);
    await act(() => hook.result.current.setSeen(row(hook, 'p:g1'), ['p1', 'gone', 's1']));
    expect(api.updateGalleryPicture).toHaveBeenLastCalledWith('c1', 'g1', { shownToAll: false, shownTo: ['p1', 's1'] });
    await act(() => hook.result.current.setSeen(row(hook, 'd:d1'), ['gone']));
    expect(api.updateCampaignDocument).toHaveBeenLastCalledWith('c1', 'd1', { hidden: true, shownTo: [] });
    await act(() => hook.result.current.setSeen(row(hook, 'd:d1'), 'everyone'));
    expect(api.updateCampaignDocument).toHaveBeenLastCalledWith('c1', 'd1', { hidden: false });
    await act(() => hook.result.current.setSeen(row(hook, 'n:l1'), 'hidden'));
    expect(api.updateNote).toHaveBeenLastCalledWith('c1', 'l1', { shared: false });
  });

  it('keeps a refusal to show, over the read that follows', async () => {
    const hook = await loaded();
    m(api.updateCampaignDocument).mockRejectedValue({ response: { data: { message: 'Kept at home' } } });
    let refused: string | null = null;
    await act(async () => { refused = await hook.result.current.setSeen(row(hook, 'd:d1'), 'everyone'); });
    expect(refused).toBe('Kept at home');
    expect(hook.result.current.error).toBe('Kept at home');
    expect(api.listCampaignDocuments).toHaveBeenCalledTimes(2);
  });

  it("leaves a second GM's lore alone", async () => {
    const hook = await loaded();
    const theirs = row(hook, 'n:l2');
    await act(async () => {
      await hook.result.current.setSeen(theirs, 'hidden');
      await hook.result.current.move([theirs], 'Act 9');
      await hook.result.current.remove(theirs);
    });
    expect(api.updateNote).not.toHaveBeenCalled();
    expect(api.deleteNote).not.toHaveBeenCalled();
  });
});

describe('filing', () => {
  it('moves each kind into its own folder model, and out again', async () => {
    const hook = await loaded();
    const which = ['p:g1', 'd:d2', 'n:l1'].map((key) => row(hook, key));
    await act(() => hook.result.current.move(which, ' Act 2 '));
    expect(api.updateGalleryPicture).toHaveBeenLastCalledWith('c1', 'g1', { folder: 'Act 2' });
    expect(api.updateCampaignDocument).toHaveBeenLastCalledWith('c1', 'd2', { folder: 'Handouts/Act 2' });
    expect(api.updateNote).toHaveBeenLastCalledWith('c1', 'l1', { folder: 'Act 2' });
    await act(() => hook.result.current.move(which, null));
    expect(api.updateGalleryPicture).toHaveBeenLastCalledWith('c1', 'g1', { folder: '' });
    // d2 is loose already.
    expect(api.updateCampaignDocument).toHaveBeenCalledTimes(1);
    expect(api.updateNote).toHaveBeenLastCalledWith('c1', 'l1', { folder: null });
  });

  it('renames a mixed folder through the gallery and each other item, and keeps it folded', async () => {
    const hook = await loaded();
    act(() => hook.result.current.toggleFolder('Act 1'));
    await act(() => hook.result.current.renameFolder('Act 1', 'Harbour'));
    expect(api.renameGalleryFolder).toHaveBeenCalledWith('c1', 'Act 1', 'Harbour');
    expect(api.updateGalleryPicture).not.toHaveBeenCalled();
    expect(api.updateCampaignDocument).toHaveBeenCalledWith('c1', 'd1', { folder: 'Handouts/Harbour' });
    expect(api.updateNote).toHaveBeenCalledWith('c1', 'l1', { folder: 'Harbour' });
    expect(JSON.parse(window.localStorage.getItem(handoutFoldedKey('c1'))!)).toEqual(['Harbour']);
  });

  it('empties a folder renamed to Handouts, without the gallery rename, which needs a name', async () => {
    const hook = await loaded();
    await act(() => hook.result.current.renameFolder('Act 1', 'Handouts'));
    expect(api.renameGalleryFolder).not.toHaveBeenCalled();
    expect(api.updateGalleryPicture).toHaveBeenCalledWith('c1', 'g1', { folder: '' });
    expect(api.updateCampaignDocument).toHaveBeenCalledWith('c1', 'd1', { folder: 'Handouts' });
  });

  it('renames a folder without pictures through its items alone', async () => {
    m(api.listGallery).mockResolvedValue({ pictures: [], folders: [] });
    const hook = await loaded();
    await act(() => hook.result.current.renameFolder('Act 1', 'Harbour'));
    expect(api.renameGalleryFolder).not.toHaveBeenCalled();
    expect(api.updateCampaignDocument).toHaveBeenCalledWith('c1', 'd1', { folder: 'Handouts/Harbour' });
  });

  it('leaves "No folder" open when a folded folder is renamed to loose, unless it was folded itself', async () => {
    const hook = await loaded();
    act(() => hook.result.current.toggleFolder('Act 1'));
    await act(() => hook.result.current.renameFolder('Act 1', 'Lore'));
    expect([...hook.result.current.folded]).toEqual([]);
    act(() => hook.result.current.toggleFolder(''));
    act(() => hook.result.current.toggleFolder('Act 1'));
    await act(() => hook.result.current.renameFolder('Act 1', 'Handouts'));
    expect([...hook.result.current.folded]).toEqual(['']);
  });

  it('takes subfolders along, every item under its own top folder', async () => {
    m(api.listGallery).mockResolvedValue({ pictures: [{ ...PICTURE, folder: 'Act 1/Letters' }, PICTURE], folders: ['Act 1', 'Act 1/Letters'] });
    m(api.listCampaignDocuments).mockResolvedValue({ documents: [{ ...DOC, folder: 'Lore/Act 1' }, { ...OWN, folder: 'Handouts/Act 1/Letters' }, { ...DOC, id: 'd3', folder: 'Handouts/Act 10' }] });
    m(api.listNotes).mockResolvedValue({ notes: [{ ...LORE, folder: 'Handouts/Act 1' }], folders: [] });
    const hook = await loaded();
    act(() => hook.result.current.toggleFolder('Act 1/Letters'));
    await act(() => hook.result.current.renameFolder('Act 1', 'Act 2'));
    expect(m(api.renameGalleryFolder).mock.calls).toEqual([['c1', 'Act 1', 'Act 2'], ['c1', 'Act 1/Letters', 'Act 2/Letters']]);
    expect(m(api.updateCampaignDocument).mock.calls).toEqual([['c1', 'd1', { folder: 'Lore/Act 2' }], ['c1', 'd2', { folder: 'Handouts/Act 2/Letters' }]]);
    expect(api.updateNote).toHaveBeenCalledWith('c1', 'l1', { folder: 'Handouts/Act 2' });
    expect([...hook.result.current.folded]).toEqual(['Act 2/Letters']);
  });

  it('renames a folder into itself from the deepest up', async () => {
    m(api.listGallery).mockResolvedValue({ pictures: [PICTURE, { ...PICTURE, id: 'g2', folder: 'Act 1/Old' }], folders: ['Act 1', 'Act 1/Old'] });
    const hook = await loaded();
    await act(() => hook.result.current.renameFolder('Act 1', 'Act 1/Old'));
    expect(m(api.renameGalleryFolder).mock.calls).toEqual([['c1', 'Act 1/Old', 'Act 1/Old/Old'], ['c1', 'Act 1', 'Act 1/Old']]);
  });

  it.each([['x'.repeat(81)], ['A/B/C/D']])('refuses the name %s before the first request', async (name) => {
    const hook = await loaded();
    let refused: string | null = null;
    await act(async () => { refused = await hook.result.current.renameFolder('Act 1', name); });
    expect(refused).toContain('Nothing was renamed');
    expect(hook.result.current.error).toBe(refused);
    for (const call of [api.renameGalleryFolder, api.updateGalleryPicture, api.updateCampaignDocument, api.updateNote]) expect(call).not.toHaveBeenCalled();
    act(() => hook.result.current.clearError());
    expect(hook.result.current.error).toBeNull();
  });

  it('passes a folder that is there through as it is named', async () => {
    m(api.listGallery).mockResolvedValue({ pictures: [PICTURE, { ...PICTURE, id: 'g2', folder: 'Act 1 / Night' }], folders: ['Act 1', 'Act 1 / Night'] });
    const hook = await loaded();
    await act(() => hook.result.current.move([row(hook, 'p:g1')], 'Act 1 / Night'));
    expect(api.updateGalleryPicture).toHaveBeenCalledWith('c1', 'g1', { folder: 'Act 1 / Night' });
  });

  it('neither renames nor orders the group without a folder', async () => {
    const hook = await loaded();
    expect(hook.result.current.folders[0]).toMatchObject({ name: '', order: null });
    await act(async () => {
      await hook.result.current.renameFolder('', 'Act 9');
      await hook.result.current.moveFolder('', 1);
    });
    expect(api.updateCampaignDocument).not.toHaveBeenCalled();
    expect(api.orderGalleryFolders).not.toHaveBeenCalled();
  });

  it("orders the pictures' folders alone, and renames a picture", async () => {
    m(api.listGallery).mockResolvedValue({ pictures: [PICTURE, { ...PICTURE, id: 'g2', folder: 'Act 2' }], folders: ['Act 1', 'Act 2'] });
    m(api.listCampaignDocuments).mockResolvedValue({ documents: [{ ...DOC, folder: 'Rules' }] });
    const hook = await loaded();
    await act(() => hook.result.current.moveFolder('Act 2', -1));
    expect(api.orderGalleryFolders).toHaveBeenCalledWith('c1', ['Act 2', 'Act 1']);
    await act(() => hook.result.current.rename(row(hook, 'p:g1') as never, 'Vault'));
    expect(api.updateGalleryPicture).toHaveBeenCalledWith('c1', 'g1', { name: 'Vault' });
  });
});

describe('adding and removing', () => {
  it('removes each kind its own way', async () => {
    const hook = await loaded();
    for (const key of ['p:g1', 'n:l1', 'd:d1', 'd:d2']) await act(() => hook.result.current.remove(row(hook, key)));
    expect(api.removeGalleryPicture).toHaveBeenCalledWith('c1', 'g1');
    expect(api.deleteNote).toHaveBeenCalledWith('c1', 'l1');
    expect(api.unlinkCampaignDocument).toHaveBeenCalledWith('c1', 'd1');
    expect(api.deleteAsset).toHaveBeenCalledWith('d2');
  });

  it('tells a refused removal from a done one', async () => {
    const hook = await loaded();
    let answer: string | null = 'unset';
    await act(async () => { answer = await hook.result.current.remove(row(hook, 'd:d2')); });
    expect(answer).toBeNull();
    m(api.deleteAsset).mockRejectedValue({ response: { data: { message: 'Not yours' } } });
    await act(async () => { answer = await hook.result.current.remove(row(hook, 'd:d2')); });
    expect(answer).toBe('Not yours');
    expect(hook.result.current.error).toBe('Not yours');
  });

  it('uploads pictures into a folder and keeps those in before a refusal', async () => {
    m(api.uploadAsset).mockResolvedValueOnce({ asset: { id: 'a9' } }).mockRejectedValueOnce({ response: { data: { message: 'Too large' } } });
    m(api.addGalleryPicture).mockResolvedValue({ picture: { id: 'g9' } });
    const hook = await loaded();
    let added: string[] = [];
    await act(async () => { added = await hook.result.current.addPictures([new File(['x'], 'Old map.png'), new File(['x'], 'big.png')], 'Act 1'); });
    expect(api.addGalleryPicture).toHaveBeenCalledWith('c1', { assetId: 'a9', name: 'Old map', folder: 'Act 1' });
    expect(added).toEqual(['p:g9']);
    expect(hook.result.current.error).toBe('Too large');
    expect(hook.result.current.uploading).toBe(false);
  });

  it('writes a new lore note and answers its key', async () => {
    m(api.createNote).mockResolvedValue({ note: { id: 'l9' } });
    const hook = await loaded();
    let key: string | null = null;
    await act(async () => { key = await hook.result.current.newLore(); });
    expect(api.createNote).toHaveBeenCalledWith('c1', 'Untitled lore', '', null, 'lore');
    expect(key).toBe('n:l9');
  });

  it("offers only own or global documents not here yet, and keeps what a refusal left", async () => {
    const asset = (id: string, extra = {}) => ({ id, name: id, scope: AssetScope.USER, uploadedById: 'gm', ...extra });
    m(api.listAssets).mockResolvedValue({ assets: [asset('d1'), asset('a'), asset('b', { uploadedById: 'x' }), asset('c', { uploadedById: 'x', scope: AssetScope.GLOBAL })], pagination: { totalPages: 1 } });
    m(api.linkCampaignDocument).mockResolvedValueOnce({}).mockRejectedValueOnce({ response: { data: { message: 'No.' } } });
    const hook = await loaded();
    await act(() => hook.result.current.loadLibrary());
    expect(hook.result.current.addable?.map((a) => a.id)).toEqual(['a', 'c']);
    let result: unknown;
    await act(async () => { result = await hook.result.current.addFromLibrary(['a', 'c']); });
    expect(result).toEqual({ left: ['c'], refused: 'Could not add c. No.' });
  });

  it('reads the class lines once', async () => {
    m(api.getCampaignCharacterOverview).mockResolvedValue({ characters: [{ userId: 'p1', name: 'Ilse', data: {} }] });
    const hook = await loaded();
    await act(async () => { hook.result.current.loadClassLines(); hook.result.current.loadClassLines(); });
    expect(api.getCampaignCharacterOverview).toHaveBeenCalledTimes(1);
    expect(hook.result.current.classLines).toEqual({ p1: ['Ilse'] });
  });
});
