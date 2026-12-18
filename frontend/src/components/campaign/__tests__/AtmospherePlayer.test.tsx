// Modified for Mistwarden on 2026-12-05: rewritten for the server's now-playing state
/**
 * The page's player asks for the table's music on every join, and shows the
 * Sound on pill while the browser will not play until a tap. One tap on it
 * starts the sound and tells the server this page hears it.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useAtmosphereStore } from '@/stores/atmosphereStore';
import type { NowPlaying } from '@/types';

let refuse = true;
class FakeAudio {
  preload = '';
  loop = false;
  volume = 1;
  paused = true;
  currentTime = 0;
  duration = NaN;
  readyState = 0;
  private address: string | null = null;
  get src() { return this.address ?? ''; }
  set src(v: string) { this.address = v; }
  getAttribute(name: string) { return name === 'src' ? this.address : null; }
  removeAttribute() { this.address = null; }
  addEventListener() {}
  removeEventListener() {}
  load() {}
  pause() { this.paused = true; }
  play() {
    if (refuse) return Promise.reject(Object.assign(new Error('blocked'), { name: 'NotAllowedError' }));
    this.paused = false;
    return Promise.resolve();
  }
}
vi.stubGlobal('Audio', FakeAudio);

const socket = {
  onAtmosphereState: vi.fn(), onAtmosphereListeners: vi.fn(), onAtmosphereEffectUpdated: vi.fn(), off: vi.fn(),
  emitAtmosphereStateRequest: vi.fn(), emitAtmosphereListening: vi.fn(), emitAtmosphereTrackEnded: vi.fn(),
};
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({ userRole: 'PLAYER', updateAtmosphereEffect: vi.fn() }),
}));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket, joinedEpoch: 1 }) }));

import AtmospherePlayer from '../AtmospherePlayer';

const playing: NowPlaying = {
  version: 1, assetId: 'rain', title: 'Rain', source: 'track', videoId: null, playlistId: null, playlistName: null, trackId: null,
  order: [], trackIndex: -1, shuffle: false, nextAssetId: null, startedAt: Date.now() - 10_000, pausedAt: null,
  duration: null, volume: 0.5, loop: true, crossfadeSeconds: 4, setBy: 'gm', mood: null, queue: [], fromQueue: false, resume: null, playersMayQueue: false,
};

beforeEach(() => {
  refuse = true;
  vi.clearAllMocks();
  useAtmosphereStore.getState().reset();
});

describe('the music on a player\'s page', () => {
  it('asks for the state and the server\'s clock when it joins', () => {
    render(<AtmospherePlayer />);
    expect(socket.emitAtmosphereStateRequest).toHaveBeenCalledTimes(1);
    // And says whether its sound is on, for the GM's count.
    expect(socket.emitAtmosphereListening).toHaveBeenCalledTimes(1);
  });

  it('shows Sound on while the browser refuses to play, and one tap turns it on', async () => {
    render(<AtmospherePlayer />);
    act(() => useAtmosphereStore.getState().setNowPlaying(playing, Date.now()));
    const pill = await screen.findByRole('status');
    expect(pill).toHaveTextContent('The DM is playing music.');
    expect(socket.emitAtmosphereListening).toHaveBeenLastCalledWith(false);

    refuse = false;
    fireEvent.click(screen.getByRole('button', { name: 'Sound on' }));
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    expect(socket.emitAtmosphereListening).toHaveBeenLastCalledWith(true);
  });

  it('shows nothing while nothing plays', async () => {
    render(<AtmospherePlayer />);
    act(() => useAtmosphereStore.getState().setBlocked(true));
    expect(screen.queryByRole('status')).toBeNull();
  });
});
