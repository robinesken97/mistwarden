// Added for Mistwarden on 2026-12-05.
/**
 * The music queue in the Atmosphere panel: everyone sees it under Now
 * playing; a player only reads it, or adds and takes out their own while the
 * GM lets players add; the GM reorders by the grip and opens it to players.
 * The server checks all of this again; here only what each is offered.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { useAtmosphereStore } from '@/stores/atmosphereStore';
import type { NowPlaying } from '@/types';

const emitAtmosphereQueue = vi.fn();
let role: 'GM' | 'PLAYER' = 'GM';
let youtubeOn = false;

vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({
    campaign: { id: 'c1', name: 'The Table', memberships: [{ userId: 'p1', user: { id: 'p1', displayName: 'Ana' } }] },
    userRole: role, currentVibe: null, activeAtmosphereEffect: null,
  }),
}));
vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: { youtube: { enabled: youtubeOn } } }) }));
let wsStatus = 'connected';
vi.mock('@/contexts/WebSocketContext', () => ({
  useWebSocket: () => ({ socket: { emitAtmosphereQueue, emitAtmosphereControl: vi.fn(), emitAtmosphereEffectSet: vi.fn() }, status: wsStatus }),
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: role === 'GM' ? 'dm' : 'p1', platformRole: 'USER' } }) }));
vi.mock('@/services/api', () => {
  const client = {
    listAssets: vi.fn().mockResolvedValue({ assets: [], pagination: { page: 1, limit: 25, total: 0 } }),
    listPlaylists: vi.fn().mockResolvedValue({ playlists: [] }),
    listOwnPlaylists: vi.fn().mockResolvedValue({ playlists: [] }),
    listMoods: vi.fn().mockResolvedValue({ moods: [] }),
  };
  return { api: client, default: client };
});

import AtmospherePanel from '../AtmospherePanel';
import api from '@/services/api';

const state = (over: Partial<NowPlaying> = {}): NowPlaying => ({
  version: 1, assetId: 'q1', title: 'Bells', source: 'track', videoId: null, playlistId: null, playlistName: null,
  trackId: null, order: [], trackIndex: 0, shuffle: false, nextAssetId: null, startedAt: Date.now(), pausedAt: null, duration: null,
  volume: 0.5, loop: false, crossfadeSeconds: 4, setBy: 'dm', mood: null, fromQueue: true,
  queue: [
    { id: 'i1', videoId: 'abcdefghijk', title: 'Storm', addedBy: 'dm' },
    { id: 'i2', videoId: null, title: 'Lute', addedBy: 'p1' },
  ],
  resume: { playlistId: 'pl', playlistName: 'Crypt' }, playersMayQueue: false,
  ...over,
});

beforeEach(() => {
  youtubeOn = false;
  emitAtmosphereQueue.mockClear();
  useAtmosphereStore.getState().reset();
});

describe('the queue', () => {
  it('sends what a player chose from their audio only on Done, in the order pressed; Cancel sends nothing', async () => {
    role = 'PLAYER';
    (api.listAssets as ReturnType<typeof vi.fn>).mockResolvedValue({ assets: [
      { id: 'a1', name: 'Rain', type: 'AUDIO', scope: 'GLOBAL', filename: 'rain.mp3' },
    ], pagination: { page: 1, limit: 25, total: 1, totalPages: 1 } });
    useAtmosphereStore.getState().setNowPlaying(state({ playersMayQueue: true }), Date.now());
    render(<AtmospherePanel isOpen onClose={() => {}} />);
    const open = async () => { fireEvent.click(screen.getByRole('button', { name: /Queue a track from your audio/ })); return screen.findByRole('dialog', { name: 'Add to the queue' }); };
    let dialog = await open();
    const pick = async (where: 'Add to end' | 'Play next', name: string) => {
      fireEvent.click(within(dialog).getByRole('radio', { name: where }));
      fireEvent.click(await within(dialog).findByRole('button', { name }));
    };
    await pick('Play next', 'Play Rain next');
    await pick('Add to end', 'Add Rain to the end of the queue');
    expect(emitAtmosphereQueue).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(emitAtmosphereQueue).not.toHaveBeenCalled();
    dialog = await open();
    await pick('Play next', 'Play Rain next');
    await pick('Add to end', 'Add Rain to the end of the queue');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(emitAtmosphereQueue.mock.calls).toEqual([[{ action: 'add', assetId: 'a1', at: 'next' }], [{ action: 'add', assetId: 'a1', at: 'end' }]]);
  });

  it('sends once when Done is pressed twice, and says so in the dialog and keeps the choice when the socket is down', async () => {
    role = 'PLAYER';
    (api.listAssets as ReturnType<typeof vi.fn>).mockResolvedValue({ assets: [
      { id: 'a1', name: 'Rain', type: 'AUDIO', scope: 'GLOBAL', filename: 'rain.mp3' },
    ], pagination: { page: 1, limit: 25, total: 1, totalPages: 1 } });
    useAtmosphereStore.getState().setNowPlaying(state({ playersMayQueue: true }), Date.now());
    render(<AtmospherePanel isOpen onClose={() => {}} />);
    const open = async () => { fireEvent.click(screen.getByRole('button', { name: /Queue a track from your audio/ })); return screen.findByRole('dialog', { name: 'Add to the queue' }); };
    wsStatus = 'disconnected';
    const dialog = await open();
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Add Rain to the end of the queue' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(emitAtmosphereQueue).not.toHaveBeenCalled();
    expect(within(screen.getByRole('dialog', { name: 'Add to the queue' })).getByRole('alert')).toHaveTextContent(/not connected/i);
    wsStatus = 'connected';
    // The mock is read at render: one more pick re-renders the dialog with the socket back.
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Play next' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Play Rain next' }));
    const doneButton = within(screen.getByRole('dialog', { name: 'Add to the queue' })).getByRole('button', { name: 'Done' });
    fireEvent.click(doneButton);
    fireEvent.click(doneButton);
    expect(emitAtmosphereQueue.mock.calls).toEqual([[{ action: 'add', assetId: 'a1', at: 'end' }], [{ action: 'add', assetId: 'a1', at: 'next' }]]);
  });

  it('shows a player the queue and the playlist it goes back to, with nothing to change while the DM has not opened it', () => {
    role = 'PLAYER';
    useAtmosphereStore.getState().setNowPlaying(state(), Date.now());
    render(<AtmospherePanel isOpen onClose={() => {}} />);
    const queue = screen.getByRole('region', { name: /^Up next/ });
    expect(queue).toHaveTextContent('Storm');
    expect(queue).toHaveTextContent('Lute');
    expect(queue).toHaveTextContent('Added by Ana');
    expect(queue).toHaveTextContent('Then back to Crypt');
    expect(screen.queryByRole('button', { name: /Take .* out of the queue/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Move / })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();
    expect(screen.queryByText('Add to the queue')).toBeNull();
  });

  it('lets a player take out only their own and add while the DM allows it', () => {
    role = 'PLAYER';
    useAtmosphereStore.getState().setNowPlaying(state({ playersMayQueue: true }), Date.now());
    render(<AtmospherePanel isOpen onClose={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Take Storm out of the queue' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Take Lute out of the queue' }));
    expect(emitAtmosphereQueue).toHaveBeenCalledWith({ action: 'remove', itemId: 'i2' });
    expect(screen.getByRole('button', { name: 'Queue a track from your audio' })).toBeInTheDocument();
  });

  it('lets the DM move an item by its grip, take any out and open the queue to players', () => {
    role = 'GM';
    useAtmosphereStore.getState().setNowPlaying(state(), Date.now());
    render(<AtmospherePanel isOpen onClose={() => {}} />);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Move Lute' }), { key: 'ArrowUp' });
    expect(emitAtmosphereQueue).toHaveBeenCalledWith({ action: 'move', itemId: 'i2', toIndex: 0 });
    fireEvent.click(screen.getByRole('button', { name: 'Take Storm out of the queue' }));
    expect(emitAtmosphereQueue).toHaveBeenCalledWith({ action: 'remove', itemId: 'i1' });
    fireEvent.click(screen.getByRole('switch', { name: 'Players may add' }));
    expect(emitAtmosphereQueue).toHaveBeenCalledWith({ action: 'players', value: true });
  });

  it('reads "Music from the DM" to a player for what the DM keeps the titles of, and a player\'s own item by its title', () => {
    role = 'PLAYER';
    useAtmosphereStore.getState().setNowPlaying(state({
      title: null, source: 'playlist', playlistId: 'pl', order: ['t1', 't2'], fromQueue: false, playersSeeTitles: false,
      queue: [{ id: 'i1', videoId: null, title: null, addedBy: 'dm' }, { id: 'i2', videoId: null, title: 'Lute', addedBy: 'p1' }],
      resume: null,
    }), Date.now());
    render(<AtmospherePanel isOpen onClose={() => {}} />);
    const playing = screen.getByRole('region', { name: 'Now playing' });
    expect(playing).toHaveTextContent('Music from the DM');
    expect(playing).toHaveTextContent('Playlist, 1 of 2');
    const [dms, own] = within(screen.getByRole('list', { name: 'Queue' })).getAllByRole('listitem');
    expect(dms).toHaveTextContent('Music from the DM');
    expect(dms).not.toHaveTextContent('Audio');
    expect(own).toHaveTextContent('Lute');
    expect(screen.getByRole('region', { name: /^Up next/ })).toHaveTextContent('Then back to the playlist.');
    expect(screen.queryByRole('switch', { name: 'Players see titles' })).toBeNull();
  });

  it('lets the DM show players the titles, off at first, and says what YouTube shows anyway', () => {
    role = 'GM';
    useAtmosphereStore.getState().setNowPlaying(state(), Date.now());
    render(<AtmospherePanel isOpen onClose={() => {}} />);
    const titles = screen.getByRole('switch', { name: 'Players see titles' });
    expect(titles).not.toBeChecked();
    expect(screen.getByText('YouTube videos always show their own title.')).toBeInTheDocument();
    fireEvent.click(titles);
    expect(emitAtmosphereQueue).toHaveBeenCalledWith({ action: 'titles', value: true });
  });

  it('offers YouTube in the queue\'s sources only while the server has it on, for the DM and a player', () => {
    for (const r of ['GM', 'PLAYER'] as const) {
      role = r;
      for (const on of [false, true]) {
        youtubeOn = on;
        useAtmosphereStore.getState().setNowPlaying(state({ playersMayQueue: true }), Date.now());
        const { unmount } = render(<AtmospherePanel isOpen onClose={() => {}} />);
        expect(screen.queryAllByRole('tab', { name: /YouTube/ })).toHaveLength(on ? 1 : 0);
        unmount();
      }
    }
  });

  it('names the playing playlist as the one to go back to while items wait for its track to end', () => {
    role = 'PLAYER';
    useAtmosphereStore.getState().setNowPlaying(state({ source: 'playlist', playlistId: 'pl', playlistName: 'Crypt', fromQueue: false, resume: null }), Date.now());
    render(<AtmospherePanel isOpen onClose={() => {}} />);
    expect(screen.getByRole('region', { name: /^Up next/ })).toHaveTextContent('Then back to Crypt');
  });

  it('says the queue waits for Next while a looping single track plays, and only then', () => {
    role = 'GM';
    const hint = 'Waits for Next: the track loops.';
    useAtmosphereStore.getState().setNowPlaying(state({ source: 'track', loop: true, fromQueue: false, resume: null }), Date.now());
    const { unmount } = render(<AtmospherePanel isOpen onClose={() => {}} />);
    expect(screen.getByRole('region', { name: /^Up next/ })).toHaveTextContent(hint);
    unmount();
    for (const over of [{ loop: false }, { loop: true, queue: [] }, { loop: true, source: 'playlist' as const, playlistId: 'pl' }]) {
      useAtmosphereStore.getState().setNowPlaying(state({ source: 'track', fromQueue: false, resume: null, ...over }), Date.now());
      const view = render(<AtmospherePanel isOpen onClose={() => {}} />);
      expect(screen.getByRole('region', { name: /^Up next/ })).not.toHaveTextContent(hint);
      view.unmount();
    }
  });

  it('moves an item dropped on another to its place', () => {
    role = 'GM';
    useAtmosphereStore.getState().setNowPlaying(state(), Date.now());
    render(<AtmospherePanel isOpen onClose={() => {}} />);
    const grip = screen.getByRole('button', { name: 'Move Storm' });
    fireEvent.dragStart(grip);
    fireEvent.dragOver(screen.getByText('Lute').closest('li')!);
    fireEvent.drop(screen.getByText('Lute').closest('li')!);
    expect(emitAtmosphereQueue).toHaveBeenCalledWith({ action: 'move', itemId: 'i1', toIndex: 1 });
  });
});
