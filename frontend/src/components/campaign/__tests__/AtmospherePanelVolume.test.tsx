/**
 * The Now playing card's volume slider tells the table when it is let go,
 * not at every step of the drag.
 *
 * Each step sent the new volume to the server, which rewrote the campaign's
 * atmosphere settings and sent the change to every player, whose sound then
 * started a fresh fade. Dragging from silent to full was twenty of each.
 *
 * A browser fires `input` at each step and `change` when the value is
 * committed: a drag let go, a key pressed, or a value set by touch or a
 * screen reader. The volume is sent on `change`; it was sent on pointer-up
 * and key-up, which a screen reader setting the value fires neither of.
 *
 * Mistwarden: the card works the server's now-playing state through
 * atmosphere.control, and plays nothing itself.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { useAtmosphereStore } from '@/stores/atmosphereStore';
import type { NowPlaying } from '@/types';

const emitAtmosphereControl = vi.fn();

vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({ campaign: { id: 'c1', name: 'The Table' }, userRole: 'GM', currentVibe: null, activeAtmosphereEffect: null }),
}));
// The server's config: YouTube off, so the Music section is the playlists alone (Mistwarden).
vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));
vi.mock('@/contexts/WebSocketContext', () => ({
  useWebSocket: () => ({ socket: { emitAtmosphereControl, emitAtmosphereEffectSet: vi.fn() }, isConnected: true }),
}));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'dm', platformRole: 'USER' } }),
}));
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
import { NowPlayingCard } from '../AtmosphereMusic';

const playing: NowPlaying = {
  version: 1, assetId: 'rain', title: 'Rain on the roof', source: 'playlist', videoId: null, playlistId: 'p1', playlistName: 'Crypt',
  trackId: 't1', order: ['t1', 't2', 't3'], trackIndex: 1, shuffle: false, nextAssetId: 'wind',
  startedAt: Date.now() - 65_000, pausedAt: null, duration: 200, volume: 0.5, loop: false, crossfadeSeconds: 4, setBy: 'dm', mood: null, queue: [], fromQueue: false, resume: null, playersMayQueue: false,
};

// The card says how far along the track is by the clock: it stands still, so a slow run reads the same.
afterEach(() => { vi.useRealTimers(); });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(playing.startedAt! + 65_000);
  emitAtmosphereControl.mockClear();
  useAtmosphereStore.getState().reset();
  useAtmosphereStore.getState().setNowPlaying(playing, Date.now());
});

describe('the volume slider', () => {
  it('sends the volume once, where it was let go', () => {
    render(<AtmospherePanel isOpen onClose={() => {}} />);
    const slider = screen.getByRole('slider', { name: 'Volume for the table' });

    for (const step of [0.55, 0.6, 0.65, 0.7, 0.75, 0.8]) fireEvent.input(slider, { target: { value: String(step) } });
    expect(emitAtmosphereControl).not.toHaveBeenCalled();

    fireEvent.pointerUp(slider);
    fireEvent.change(slider);
    expect(emitAtmosphereControl).toHaveBeenCalledTimes(1);
    expect(emitAtmosphereControl).toHaveBeenCalledWith({ action: 'volume', value: 0.8 });
  });

  it('sends a volume set without a pointer or a key, as a screen reader sets it', () => {
    render(<AtmospherePanel isOpen onClose={() => {}} />);
    fireEvent.change(screen.getByRole('slider', { name: 'Volume for the table' }), { target: { value: '0.3' } });
    expect(emitAtmosphereControl).toHaveBeenCalledTimes(1);
    expect(emitAtmosphereControl).toHaveBeenCalledWith({ action: 'volume', value: 0.3 });
  });
});

describe('the Now playing card', () => {
  it('shows the track, where it comes from, and how far along it is', () => {
    render(<AtmospherePanel isOpen onClose={() => {}} />);
    const card = screen.getByRole('region', { name: 'Now playing' });
    expect(card).toHaveTextContent('Rain on the roof');
    expect(card).toHaveTextContent('Crypt');
    expect(card).toHaveTextContent('1:05');
    expect(card).toHaveTextContent('3:20');
  });

  it('works the table\'s player by name', () => {
    render(<AtmospherePanel isOpen onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Previous track' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next track' }));
    const fromMore = (name: RegExp) => {
      fireEvent.click(screen.getByRole('button', { name: 'More for the music' }));
      fireEvent.click(screen.getByRole('menuitemcheckbox', { name }));
    };
    fromMore(/Crossfade 4 s/);
    fromMore(/Shuffle/);
    expect(emitAtmosphereControl.mock.calls.map(([event]) => event)).toEqual([
      { action: 'previous' },
      { action: 'pause' },
      { action: 'next' },
      { action: 'crossfade', value: 0 },
      { action: 'shuffle', value: true },
    ]);
  });

  it('stops the table and clears its queue in one press, without asking', () => {
    render(<AtmospherePanel isOpen onClose={() => {}} />);
    const dialogs = screen.getAllByRole('dialog').length;
    fireEvent.click(screen.getByRole('button', { name: 'More for the music' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Stop and clear queue' }));
    expect(emitAtmosphereControl.mock.calls.map(([event]) => event)).toEqual([{ action: 'stop' }]);
    // The panel is the only dialog: no confirmation opened.
    expect(screen.getAllByRole('dialog')).toHaveLength(dialogs);
  });

  it('offers no stop to a player', () => {
    render(<NowPlayingCard readOnly />);
    expect(screen.queryByRole('button', { name: 'More for the music' })).toBeNull();
  });

  it('says how many players hear it', () => {
    useAtmosphereStore.getState().setListeners({ listening: 2, notListening: 1 });
    render(<AtmospherePanel isOpen onClose={() => {}} />);
    expect(screen.getByRole('region', { name: 'Now playing' })).toHaveTextContent('2 listening. 1 has not tapped Sound on yet.');
  });
});
