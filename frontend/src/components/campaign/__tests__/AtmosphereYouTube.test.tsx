// Added for Mistwarden on 2026-12-05.
/**
 * YouTube at the table: while a video plays every member gets a card with
 * YouTube's player in it, 200 by 200, and the Sound on pill starts it where
 * the browser waits for a tap. The GM's Music section offers YouTube only
 * where the server has it switched on: a pasted link, its title, and Play
 * for everyone. The IFrame API is a fake here.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useAtmosphereStore } from '@/stores/atmosphereStore';
import { useTableChrome } from '@/stores/tableChromeStore';
import { LayoutProvider } from '@/contexts/LayoutContext';
import type { NowPlaying } from '@/types';

vi.stubGlobal('Audio', class {
  volume = 0; paused = true; preload = ''; loop = false; currentTime = 0; readyState = 0;
  addEventListener() {} removeAttribute() {} load() {} pause() {}
  play() { return Promise.resolve(); }
});

const socket = {
  onAtmosphereState: vi.fn(), onAtmosphereListeners: vi.fn(), onAtmosphereEffectUpdated: vi.fn(), off: vi.fn(),
  emitAtmosphereStateRequest: vi.fn(), emitAtmosphereListening: vi.fn(), emitAtmosphereTrackEnded: vi.fn(),
  emitAtmosphereControl: vi.fn(),
};
let youtubeOn = true;
const lookupYouTube = vi.fn();
vi.mock('@/contexts/CampaignContext', () => ({ useCampaign: () => ({ userRole: 'PLAYER', updateAtmosphereEffect: vi.fn() }) }));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket, joinedEpoch: 1 }) }));
vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: { youtube: { enabled: youtubeOn } } }) }));
vi.mock('@/services/api', () => ({ api: { lookupYouTube: (...a: unknown[]) => lookupYouTube(...a), listPlaylists: vi.fn(() => Promise.resolve({ playlists: [] })), listOwnPlaylists: vi.fn(() => Promise.resolve({ playlists: [] })) } }));

/** A stand-in for YT.Player: makes the frame and hands back the events it was given. */
const players: Array<{ events: Record<string, (e?: { data: number }) => void>; playVideo: ReturnType<typeof vi.fn>; loadVideoById: ReturnType<typeof vi.fn>; options: Record<string, unknown> }> = [];
class FakePlayer {
  events: Record<string, (e?: { data: number }) => void>;
  options: Record<string, unknown>;
  state = -1;
  playVideo = vi.fn();
  loadVideoById = vi.fn();
  cueVideoById = vi.fn();
  pauseVideo = vi.fn();
  seekTo = vi.fn();
  setVolume = vi.fn();
  destroy = vi.fn();
  getCurrentTime = () => 0;
  getDuration = () => 0;
  getPlayerState = () => this.state;
  constructor(el: HTMLElement, options: Record<string, unknown>) {
    this.options = options;
    this.events = options.events as FakePlayer['events'];
    const frame = document.createElement('iframe');
    frame.width = String(options.width);
    frame.height = String(options.height);
    el.replaceWith(frame);
    players.push(this);
  }
}
window.YT = { Player: FakePlayer as never };

import AtmospherePlayer from '../AtmospherePlayer';
import { MusicSources } from '../AtmosphereMusic';

const video: NowPlaying = {
  version: 2, assetId: null, title: 'Night rain', source: 'youtube', videoId: 'Ab3_-xYz012', playlistId: null, playlistName: null,
  trackId: null, order: [], trackIndex: 0, shuffle: false, nextAssetId: null, startedAt: Date.now() - 12_000, pausedAt: null,
  duration: null, volume: 0.5, loop: false, crossfadeSeconds: 4, setBy: 'gm', mood: null, queue: [], fromQueue: false, resume: null, playersMayQueue: false,
};

// Where the table is in the video is read off the clock: it stands still, however long the player takes to come.
afterEach(() => { vi.useRealTimers(); });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(video.startedAt! + 12_000);
  vi.clearAllMocks();
  players.length = 0;
  youtubeOn = true;
  useAtmosphereStore.getState().reset();
});

describe('the YouTube player card', () => {
  it('is there only while the table plays a YouTube video', () => {
    const { unmount } = render(<AtmospherePlayer />);
    expect(screen.queryByRole('complementary', { name: 'YouTube player' })).toBeNull();
    act(() => useAtmosphereStore.getState().setNowPlaying(video, Date.now()));
    const card = screen.getByRole('complementary', { name: 'YouTube player' });
    expect(card).toHaveTextContent('Night rain');
    expect(card).toHaveTextContent('From the DM');
    unmount();
  });

  it('keeps its height free of cards on an upright phone, and gives it back', () => {
    const tall = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(218);
    const { unmount } = render(<LayoutProvider compact layout="phone"><AtmospherePlayer /></LayoutProvider>);
    expect(useTableChrome.getState().videoRoom).toBe(0);
    act(() => useAtmosphereStore.getState().setNowPlaying(video, Date.now()));
    expect(useTableChrome.getState().videoRoom).toBe(226);
    unmount();
    expect(useTableChrome.getState().videoRoom).toBe(0);
    tall.mockRestore();
  });

  it('holds YouTube\'s own player from youtube-nocookie.com, 200 by 200, never hidden', async () => {
    render(<AtmospherePlayer />);
    act(() => useAtmosphereStore.getState().setNowPlaying(video, Date.now()));
    await waitFor(() => expect(players).toHaveLength(1));
    expect(players[0].options).toMatchObject({ host: 'https://www.youtube-nocookie.com', width: 200, height: 200 });
    const frame = screen.getByRole('complementary', { name: 'YouTube player' }).querySelector('iframe')!;
    expect(frame.width).toBe('200');
    expect(frame.height).toBe('200');
    const card = screen.getByRole('complementary', { name: 'YouTube player' });
    expect(card.className).not.toMatch(/\b(hidden|invisible|opacity-0|sr-only)\b/);
    expect(frame.parentElement!.className).toContain('size-[200px]');
    // Ready: the video loads where the table is.
    act(() => players[0].events.onReady());
    expect(players[0].loadVideoById).toHaveBeenCalledWith({ videoId: 'Ab3_-xYz012', startSeconds: expect.closeTo(12, 0) });
  });

  it('shows the Sound on pill while the browser waits for a tap, and the tap starts the video', async () => {
    render(<AtmospherePlayer />);
    act(() => useAtmosphereStore.getState().setNowPlaying(video, Date.now()));
    await waitFor(() => expect(players).toHaveLength(1));
    act(() => players[0].events.onReady());
    expect(screen.queryByRole('button', { name: 'Sound on' })).toBeNull();
    act(() => players[0].events.onAutoplayBlocked());
    fireEvent.click(screen.getByRole('button', { name: 'Sound on' }));
    expect(players[0].playVideo).toHaveBeenCalled();
    act(() => players[0].events.onStateChange({ data: 1 }));
    expect(screen.queryByRole('button', { name: 'Sound on' })).toBeNull();
  });

  it('tells the server when the video ends, and says so when YouTube will not play it', async () => {
    render(<AtmospherePlayer />);
    act(() => useAtmosphereStore.getState().setNowPlaying(video, Date.now()));
    await waitFor(() => expect(players).toHaveLength(1));
    act(() => players[0].events.onReady());
    act(() => players[0].events.onStateChange({ data: 0 }));
    expect(socket.emitAtmosphereTrackEnded).toHaveBeenCalledWith({ version: 2, videoId: 'Ab3_-xYz012' });
    act(() => players[0].events.onError());
    expect(screen.getByRole('complementary', { name: 'YouTube player' })).toHaveTextContent('YouTube will not play this video here.');
  });
});

describe('the Music section\'s YouTube tab', () => {
  it('is not offered while the server has YouTube switched off', () => {
    youtubeOn = false;
    render(<MusicSources campaignId="c1" userId="u1" />);
    expect(screen.queryByRole('tablist', { name: 'Music source' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'YouTube link' })).toBeNull();
  });

  it('reads a pasted link, shows its title, and plays it for everyone', async () => {
    lookupYouTube.mockResolvedValue({ videoId: 'Ab3_-xYz012', title: 'Night rain' });
    render(<MusicSources campaignId="c1" userId="u1" />);
    fireEvent.click(screen.getByRole('tab', { name: 'YouTube' }));
    expect(screen.getByRole('tab', { name: 'YouTube' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.change(screen.getByRole('textbox', { name: 'YouTube link' }), { target: { value: ' https://youtu.be/Ab3_-xYz012 ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(lookupYouTube).toHaveBeenCalledWith('c1', 'https://youtu.be/Ab3_-xYz012');
    expect(await screen.findByText('Night rain')).toBeInTheDocument();
    expect(screen.getByText(/may show ads/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Play for everyone/ }));
    expect(socket.emitAtmosphereControl).toHaveBeenCalledWith({ action: 'youtube', videoId: 'Ab3_-xYz012', title: 'Night rain' });
  });

  it('asks the DM for a title when YouTube could not be asked, and says why a link is refused', async () => {
    lookupYouTube.mockResolvedValueOnce({ videoId: 'Ab3_-xYz012', title: null });
    render(<MusicSources campaignId="c1" userId="u1" />);
    fireEvent.click(screen.getByRole('tab', { name: 'YouTube' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'YouTube link' }), { target: { value: 'Ab3_-xYz012' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Title' }), { target: { value: 'Rain, typed' } });
    fireEvent.click(screen.getByRole('button', { name: /Play for everyone/ }));
    expect(socket.emitAtmosphereControl).toHaveBeenCalledWith({ action: 'youtube', videoId: 'Ab3_-xYz012', title: 'Rain, typed' });

    lookupYouTube.mockRejectedValueOnce({ response: { data: { message: 'Paste a link to one YouTube video' } } });
    fireEvent.change(screen.getByRole('textbox', { name: 'YouTube link' }), { target: { value: 'https://example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Paste a link to one YouTube video');
    expect(screen.queryByRole('button', { name: /Play for everyone/ })).toBeNull();
  });
});
