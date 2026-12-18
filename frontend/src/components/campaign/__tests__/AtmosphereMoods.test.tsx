// Added for Mistwarden on 2026-12-05.
/**
 * The Atmosphere panel's moods and weather: a tap on a mood asks the server
 * to put it in force (the one in force shows Active, and a tap on it ends
 * its tint), Edit turns the tiles into doors to the mood dialog, and each
 * weather pill is a radio with an icon and its name.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { chooseOption, optionLabels } from '@/test/select';
import { useAtmosphereStore } from '@/stores/atmosphereStore';
import type { AtmosphereMood, NowPlaying } from '@/types';

const emitAtmosphereControl = vi.fn();
const emitAtmosphereEffectSet = vi.fn();
let activeEffect: string | null = 'leaves';

vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({ campaign: { id: 'c1', name: 'The Table' }, userRole: 'GM', currentVibe: null, activeAtmosphereEffect: activeEffect }),
}));
// The server's config: YouTube off, so the Music section is the playlists alone (Mistwarden).
vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));
vi.mock('@/contexts/WebSocketContext', () => ({
  useWebSocket: () => ({ socket: { emitAtmosphereControl, emitAtmosphereEffectSet }, isConnected: true }),
}));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'dm', platformRole: 'USER' } }),
}));

const MOODS: AtmosphereMood[] = [
  { id: 'm1', name: 'Crypt', hue: '#3b2a5e', effect: 'mist', playlistId: 'p1' },
  { id: 'm2', name: 'Tavern', hue: '#7a4a1e', effect: null, playlistId: null },
];

vi.mock('@/services/api', () => {
  const client = {
    listAssets: vi.fn().mockResolvedValue({ assets: [], pagination: { page: 1, limit: 25, total: 0 } }),
    listPlaylists: vi.fn().mockResolvedValue({ playlists: [{ id: 'p1', name: 'Crypt', shuffle: false, tracks: [] }] }),
    listOwnPlaylists: vi.fn().mockResolvedValue({ playlists: [] }),
    listMoods: vi.fn(),
    createMood: vi.fn().mockResolvedValue({}),
    updateMood: vi.fn().mockResolvedValue({}),
    deleteMood: vi.fn().mockResolvedValue(undefined),
  };
  return { api: client, default: client };
});

import { api } from '@/services/api';
import AtmospherePanel from '../AtmospherePanel';

const playing: NowPlaying = {
  version: 4, assetId: 'a1', title: 'Hollow Bells', source: 'playlist', videoId: null, playlistId: 'p1', playlistName: 'Crypt', trackId: 't1',
  order: ['t1', 't2'], trackIndex: 0, shuffle: false, nextAssetId: 'a2', startedAt: Date.now(), pausedAt: null,
  duration: 200, volume: 0.5, loop: false, crossfadeSeconds: 4, setBy: 'dm', mood: { id: 'm1', hue: '#3b2a5e' }, queue: [], fromQueue: false, resume: null, playersMayQueue: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  activeEffect = 'leaves';
  (api.listMoods as ReturnType<typeof vi.fn>).mockResolvedValue({ moods: MOODS });
  useAtmosphereStore.getState().reset();
  useAtmosphereStore.getState().setNowPlaying(playing, Date.now());
});

describe('the moods', () => {
  it('put a mood in force with one tap, and end the tint of the one in force with another', async () => {
    render(<AtmospherePanel isOpen onClose={() => {}} />);
    const crypt = await screen.findByRole('button', { name: 'Crypt', pressed: true });
    expect(within(crypt).getByText('Active')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tavern', pressed: false }));
    fireEvent.click(crypt);
    expect(emitAtmosphereControl.mock.calls.map(([e]) => e)).toEqual([
      { action: 'mood', moodId: 'm2' },
      { action: 'mood', moodId: null },
    ]);
  });

  it('name the mood in force on the Now playing card', async () => {
    render(<AtmospherePanel isOpen onClose={() => {}} />);
    await screen.findByRole('button', { name: 'Crypt', pressed: true });
    expect(screen.getByRole('region', { name: 'Now playing' })).toHaveTextContent('Mood: Crypt · Crypt · track 1 of 2');
  });

  it('open a mood to change after Edit, and save what was changed', async () => {
    render(<AtmospherePanel isOpen onClose={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit Tavern' }));
    expect(emitAtmosphereControl).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog', { name: 'Edit mood' });
    await waitFor(() => expect(optionLabels(within(dialog).getByLabelText('Playlist'))).toContain('Crypt'));
    fireEvent.change(within(dialog).getByLabelText(/^Name/), { target: { value: 'Inn' } });
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Snow' }));
    chooseOption(within(dialog).getByLabelText('Playlist'), 'p1');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.updateMood).toHaveBeenCalledWith('c1', 'm2', { name: 'Inn', hue: '#7a4a1e', effect: 'snow', playlistId: 'p1' }));
  });

  it('make a new mood from the dashed tile', async () => {
    render(<AtmospherePanel isOpen onClose={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'New mood' }));
    const dialog = await screen.findByRole('dialog', { name: 'New mood' });
    fireEvent.change(within(dialog).getByLabelText(/^Name/), { target: { value: 'Sewer' } });
    fireEvent.change(within(dialog).getByLabelText(/^Tint/), { target: { value: '#203020' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(api.createMood).toHaveBeenCalledWith('c1', { name: 'Sewer', hue: '#203020', effect: null, playlistId: null }));
  });
});

describe('the weather', () => {
  it('is a row of radio pills, each with an icon and its name', () => {
    render(<AtmospherePanel isOpen onClose={() => {}} />);
    const group = screen.getByRole('radiogroup', { name: 'Weather' });
    const pills = within(group).getAllByRole('radio');
    expect(pills.map((p) => p.textContent)).toEqual(['Rain', 'Mist', 'Leaves', 'Sparkles', 'Snow', 'Wind', 'None']);
    for (const pill of pills) expect(pill.querySelector('svg')).not.toBeNull();
    expect(within(group).getByRole('radio', { name: 'Leaves' })).toHaveAttribute('aria-checked', 'true');
  });

  it('sets the weather, and the chosen one again clears it', () => {
    render(<AtmospherePanel isOpen onClose={() => {}} />);
    const group = screen.getByRole('radiogroup', { name: 'Weather' });
    fireEvent.click(within(group).getByRole('radio', { name: 'Rain' }));
    fireEvent.click(within(group).getByRole('radio', { name: 'Leaves' }));
    fireEvent.click(within(group).getByRole('radio', { name: 'None' }));
    expect(emitAtmosphereEffectSet.mock.calls.map(([e]) => e)).toEqual([{ effect: 'rain' }, { effect: null }, { effect: null }]);
  });
});
