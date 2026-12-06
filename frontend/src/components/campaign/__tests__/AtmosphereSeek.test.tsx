// Added for Mistwarden on 2026-12-06.
/**
 * The Now playing card's seek bar: the GM drags, clicks or keys the table to
 * another point of the track. The time dragged to shows at once and is sent
 * once, when let go (the native `change`), as the volume slider is; arrow keys
 * move 5 s. A player's card keeps the plain progress bar.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { useAtmosphereStore } from '@/stores/atmosphereStore';
import type { NowPlaying } from '@/types';

const emitAtmosphereControl = vi.fn();

vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({ campaign: { id: 'c1', name: 'The Table' }, userRole: 'GM', currentVibe: null, activeAtmosphereEffect: null }),
}));
vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));
vi.mock('@/contexts/WebSocketContext', () => ({
  useWebSocket: () => ({ socket: { emitAtmosphereControl }, isConnected: true }),
}));

import { NowPlayingCard } from '../AtmosphereMusic';

const NOW = Date.now();
// Paused 16 s into a 3:08 track, so the position stands still.
const paused: NowPlaying = {
  version: 1, assetId: 'rain', title: 'Rain on the roof', source: 'playlist', videoId: null, playlistId: 'p1', playlistName: 'Crypt',
  trackId: 't1', order: ['t1', 't2'], trackIndex: 0, shuffle: false, nextAssetId: 'wind',
  startedAt: NOW - 16_000, pausedAt: NOW, duration: 188, volume: 0.5, loop: false, crossfadeSeconds: 4, setBy: 'dm', mood: null, queue: [], fromQueue: false, resume: null, playersMayQueue: false,
};

beforeEach(() => {
  emitAtmosphereControl.mockClear();
  useAtmosphereStore.getState().reset();
  useAtmosphereStore.getState().setNowPlaying(paused, NOW);
});

const seekBar = () => screen.getByRole('slider', { name: 'Seek' });

describe('the seek bar', () => {
  it('is a slider with the time as words', () => {
    render(<NowPlayingCard />);
    const bar = seekBar();
    expect(bar).toHaveAttribute('aria-valuetext', '0:16 of 3:08');
    expect(bar).toHaveAttribute('min', '0');
    expect(bar).toHaveAttribute('max', '188');
    expect(bar).toHaveValue('16');
  });

  it('shows the time while dragged and seeks once, where it was let go', () => {
    render(<NowPlayingCard />);
    const bar = seekBar();
    for (const at of [30, 45, 60, 90]) fireEvent.input(bar, { target: { value: String(at) } });
    expect(emitAtmosphereControl).not.toHaveBeenCalled();
    expect(bar).toHaveAttribute('aria-valuetext', '1:30 of 3:08');
    expect(screen.getByText('1:30')).toBeInTheDocument();

    fireEvent.change(bar);
    expect(emitAtmosphereControl).toHaveBeenCalledTimes(1);
    expect(emitAtmosphereControl).toHaveBeenCalledWith({ action: 'seek', value: 90 });
  });

  it('moves 5 s per arrow key, within the track', () => {
    render(<NowPlayingCard />);
    const bar = seekBar();
    fireEvent.keyDown(bar, { key: 'ArrowRight' });
    expect(emitAtmosphereControl).toHaveBeenLastCalledWith({ action: 'seek', value: 21 });
    fireEvent.keyDown(bar, { key: 'ArrowUp' });
    expect(emitAtmosphereControl).toHaveBeenLastCalledWith({ action: 'seek', value: 26 });
    fireEvent.keyDown(bar, { key: 'ArrowLeft' });
    fireEvent.keyDown(bar, { key: 'ArrowDown' });
    expect(emitAtmosphereControl).toHaveBeenLastCalledWith({ action: 'seek', value: 16 });
    for (let i = 0; i < 5; i++) fireEvent.keyDown(bar, { key: 'ArrowLeft' });
    expect(emitAtmosphereControl).toHaveBeenLastCalledWith({ action: 'seek', value: 0 });
    expect(emitAtmosphereControl).toHaveBeenCalledTimes(9);
  });

  it('seeks to the start and the end with Home and End (the native change)', () => {
    render(<NowPlayingCard />);
    fireEvent.change(seekBar(), { target: { value: '0' } });
    expect(emitAtmosphereControl).toHaveBeenLastCalledWith({ action: 'seek', value: 0 });
    fireEvent.change(seekBar(), { target: { value: '188' } });
    expect(emitAtmosphereControl).toHaveBeenLastCalledWith({ action: 'seek', value: 188 });
  });

  it('lets go of the dragged time once the table has moved there', () => {
    const { rerender } = render(<NowPlayingCard />);
    fireEvent.change(seekBar(), { target: { value: '100' } });
    // The server's answer: the table paused at 0:40 (another seek won).
    useAtmosphereStore.getState().setNowPlaying({ ...paused, version: 2, startedAt: NOW - 40_000 }, NOW);
    rerender(<NowPlayingCard />);
    expect(seekBar()).toHaveAttribute('aria-valuetext', '0:40 of 3:08');
  });

  it('is a plain progress bar on a player\'s card, and while the length is unknown', () => {
    const { unmount } = render(<NowPlayingCard readOnly />);
    expect(screen.queryByRole('slider', { name: 'Seek' })).toBeNull();
    expect(screen.getByRole('progressbar', { name: 'Track position' })).toBeInTheDocument();
    unmount();
    useAtmosphereStore.getState().setNowPlaying({ ...paused, duration: null }, NOW);
    render(<NowPlayingCard />);
    expect(screen.queryByRole('slider', { name: 'Seek' })).toBeNull();
  });
});
