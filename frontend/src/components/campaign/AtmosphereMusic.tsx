// Added for Mistwarden on 2026-12-05.
// ============================================
// The Atmosphere panel's music (GM only): the Now playing card, which works
// the table's player through atmosphere.control, and the playlists, made from
// the audio this GM may open to the table. What plays is the server's
// (stores/atmosphereStore, written by AtmospherePlayer); nothing here plays.
// ============================================

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Ellipsis, ListMusic, Music, Pause, Pencil, Play, Plus, Shuffle, SkipBack, SkipForward, Trash2, Users, Volume2, Waves, X } from 'lucide-react';
import { useAtmosphereStore } from '@/stores/atmosphereStore';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { api } from '@/services/api';
import { listEveryAsset } from '@/services/assetPages';
import { settableAudioAssets } from '@/utils/audioAssets';
import { formatTime, positionSeconds } from '@/utils/nowPlaying';
import { cn } from '@/utils/cn';
import { Button, CheckChip, Field, IconButton, Input, Modal, DIALOG_ACTIONS } from '@/components/ui';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import ScenesMenu from './ScenesMenu';
import type { MenuItem } from '@/components/ui/menu';
import type { Asset, AtmospherePlaylist, NowPlaying } from '@/types';

const DEFAULT_CROSSFADE = 4;
const LINE = 'border-ink/15';

/** The card's second line: where the track comes from, and how far along the list. */
export function sourceLine(state: NowPlaying, currentVibe: string | null, moodName: string | null = null): string {
  const parts: string[] = moodName ? [`Mood: ${moodName}`] : [];
  if (state.source === 'playlist') {
    parts.push(state.playlistName ?? 'Playlist');
    if (state.trackIndex >= 0) parts.push(`track ${state.trackIndex + 1} of ${state.order.length}`);
  } else if (state.source === 'vibe') {
    parts.push(currentVibe ? `Vibe: ${currentVibe}` : 'Vibe');
  } else {
    parts.push(state.loop ? 'Single track' : 'Single track, plays once');
  }
  if (state.pausedAt !== null) parts.push('paused');
  return parts.join(' · ');
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// ============================================
// Now playing
// ============================================

export function NowPlayingCard({ currentVibe, moodName = null }: { currentVibe: string | null; moodName?: string | null }) {
  const { socket } = useWebSocket();
  const state = useAtmosphereStore((s) => s.nowPlaying);
  const clockOffset = useAtmosphereStore((s) => s.clockOffset);
  const durations = useAtmosphereStore((s) => s.durations);
  const listeners = useAtmosphereStore((s) => s.listeners);
  const [now, setNow] = useState(() => Date.now());
  const [volume, setVolume] = useState(state?.volume ?? 0.5);

  useEffect(() => { if (state) setVolume(state.volume); }, [state?.volume]); // eslint-disable-line react-hooks/exhaustive-deps
  const playing = !!state?.assetId && state.pausedAt === null;
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [playing]);

  // The slider tells the table once a value is let go (its native change
  // event), not at every step of a drag.
  const sendVolume = useRef<(v: number) => void>(() => {});
  sendVolume.current = (value) => socket?.emitAtmosphereControl({ action: 'volume', value });
  const slider = useCallback((el: HTMLInputElement | null) => {
    if (!el) return;
    el.addEventListener('change', () => sendVolume.current(parseFloat(el.value)));
  }, []);

  if (!state?.assetId) {
    return (
      <div className={cn('flex items-center gap-u12 rounded-2xl border p-3.5 text-sm text-ink-secondary', LINE)}>
        <Music className="size-5 shrink-0" aria-hidden="true" />
        Nothing is playing. Start a playlist below.
      </div>
    );
  }

  const duration = state.duration ?? durations[state.assetId] ?? null;
  const position = positionSeconds(state, clockOffset, now, duration);
  const share = duration ? Math.min(1, position / duration) : 0;
  const control = (action: 'pause' | 'resume' | 'next' | 'previous') => socket?.emitAtmosphereControl({ action });
  const crossfadeOn = state.crossfadeSeconds > 0;

  return (
    <section
      aria-label="Now playing"
      className="rounded-2xl border border-brand/40 bg-linear-135 from-spirit/30 to-info/20 p-3.5"
    >
      <div className="flex items-center gap-u12">
        <div className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-radial-[at_30%_30%] from-spirit to-charcoal text-paper-white">
          <Music className="size-6" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-[11px] uppercase tracking-[0.06em] text-brand-ink">
            Now playing
            {playing && (
              <span className="flex h-2.5 items-end gap-0.5" aria-hidden="true">
                {[5, 9, 6, 10].map((h, i) => <i key={i} className="block w-[2.5px] rounded-sm bg-brand" style={{ height: h }} />)}
              </span>
            )}
          </p>
          <p className="mt-0.5 truncate text-base font-semibold text-ink">{state.title ?? 'Audio track'}</p>
          <p className="truncate text-xs text-ink-secondary">{sourceLine(state, currentVibe, moodName)}</p>
        </div>
      </div>

      <div
        role="progressbar"
        aria-label="Track position"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration ?? 0)}
        aria-valuenow={Math.round(position)}
        className="mt-3.5 mb-1 h-1 overflow-hidden rounded bg-ink/15"
      >
        <div className="h-full bg-brand" style={{ width: `${share * 100}%` }} />
      </div>
      <div className="flex justify-between text-[11px] tabular-nums text-ink-secondary">
        <span>{formatTime(position)}</span>
        <span>{duration ? formatTime(duration) : '–:––'}</span>
      </div>

      <div className="mt-2 flex items-center gap-2">
        <button type="button" aria-label="Previous track" onClick={() => control('previous')}
          className={cn('touch-hit flex size-10 items-center justify-center rounded-xl border text-ink hover:bg-ink/5', LINE)}>
          <SkipBack className="size-[18px]" aria-hidden="true" />
        </button>
        <button type="button" aria-label={playing ? 'Pause' : 'Play'} onClick={() => control(playing ? 'pause' : 'resume')}
          className="flex size-12 items-center justify-center rounded-full bg-brand text-brand-text hover:bg-brand-hover">
          {playing ? <Pause className="size-5" fill="currentColor" aria-hidden="true" /> : <Play className="size-5" fill="currentColor" aria-hidden="true" />}
        </button>
        <button type="button" aria-label="Next track" onClick={() => control('next')}
          className={cn('touch-hit flex size-10 items-center justify-center rounded-xl border text-ink hover:bg-ink/5', LINE)}>
          <SkipForward className="size-[18px]" aria-hidden="true" />
        </button>
        <span className="flex-1" />
        <Volume2 className="size-[18px] shrink-0 text-ink-secondary" aria-hidden="true" />
        <input
          type="range" min={0} max={1} step={0.05} ref={slider} value={volume}
          onChange={(e) => setVolume(parseFloat(e.target.value))}
          aria-label="Volume for the table"
          className="w-24 accent-ink"
        />
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        <CheckChip
          checked={crossfadeOn}
          onChange={() => socket?.emitAtmosphereControl({ action: 'crossfade', value: crossfadeOn ? 0 : DEFAULT_CROSSFADE })}
          title="Fade each track into the next"
        >
          <Waves className="size-3.5" aria-hidden="true" />
          {crossfadeOn ? `Crossfade ${state.crossfadeSeconds} s` : 'Crossfade'}
        </CheckChip>
        <CheckChip
          checked={state.source === 'playlist' && state.shuffle}
          disabled={state.source !== 'playlist'}
          onChange={(e) => socket?.emitAtmosphereControl({ action: 'shuffle', value: e.target.checked })}
          title={state.source === 'playlist' ? 'Play the playlist in a random order' : 'Shuffle is for playlists'}
        >
          <Shuffle className="size-3.5" aria-hidden="true" />
          Shuffle
        </CheckChip>
      </div>

      {listeners && (
        <p className={cn('mt-3 flex items-center gap-2 border-t pt-2.5 text-xs text-ink-secondary', LINE)}>
          <Users className="size-4 shrink-0" aria-hidden="true" />
          <span>
            <b className="font-semibold text-ink">{listeners.listening} listening</b>
            {listeners.notListening > 0 && ` · ${listeners.notListening} ${listeners.notListening === 1 ? "hasn't" : "haven't"} tapped Sound on yet`}
          </span>
        </p>
      )}
    </section>
  );
}

// ============================================
// Playlists
// ============================================

export function PlaylistLibrary({ campaignId, userId }: { campaignId: string; userId: string | undefined }) {
  const { socket } = useWebSocket();
  const state = useAtmosphereStore((s) => s.nowPlaying);
  const [playlists, setPlaylists] = useState<AtmospherePlaylist[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<AtmospherePlaylist | 'new' | null>(null);
  const [deleting, setDeleting] = useState<AtmospherePlaylist | null>(null);

  const load = useCallback(() => {
    api.listPlaylists(campaignId)
      .then(({ playlists: list }) => {
        setPlaylists(list);
        setError(null);
      })
      .catch(() => setError('Could not load the playlists.'));
  }, [campaignId]);
  useEffect(load, [load]);

  const remove = async () => {
    if (!deleting) return;
    try {
      await api.deletePlaylist(campaignId, deleting.id);
      setDeleting(null);
      load();
    } catch {
      setError('Could not delete the playlist.');
    }
  };

  return (
    <>
      <div className={cn('overflow-hidden rounded-[14px] border', LINE)}>
        {playlists === null && !error && <p className="px-3 py-2.5 text-sm text-ink-secondary">Loading playlists…</p>}
        {playlists?.map((p, i) => {
          const isOn = state?.source === 'playlist' && state.playlistId === p.id;
          const isPlaying = isOn && state?.pausedAt === null;
          const known = p.tracks.every((t) => t.durationSeconds);
          const minutes = Math.round(p.tracks.reduce((sum, t) => sum + (t.durationSeconds ?? 0), 0) / 60);
          const menu: MenuItem[] = [
            { kind: 'command', id: 'edit', label: 'Edit playlist…', icon: Pencil, run: () => setEditing(p) },
            { kind: 'command', id: 'delete', label: 'Delete playlist…', icon: Trash2, tone: 'danger', run: () => setDeleting(p) },
          ];
          return (
            <div key={p.id} className={cn('flex items-center gap-2.5 px-3 py-2.5', i > 0 && `border-t ${LINE}`, isOn && 'bg-brand/8')}>
              <ListMusic className={cn('size-[18px] shrink-0', isOn ? 'text-brand-ink' : 'text-ink-secondary')} aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[0.8125rem] font-semibold text-ink">{p.name}</span>
                <span className="text-xs text-ink-secondary">
                  {plural(p.tracks.length, 'track', 'tracks')}
                  {known && p.tracks.length > 0 && ` · ${minutes} min`}
                </span>
              </span>
              <ScenesMenu label={`More for ${p.name}`} sheetTitle={p.name} title="More for this playlist" items={menu}
                buttonClassName="touch-hit inline-flex size-8 pointer-coarse:size-9 shrink-0 items-center justify-center rounded-[10px] border border-transparent text-ink-muted hover:bg-ink/5 hover:text-ink aria-expanded:border-brand aria-expanded:bg-brand/20 aria-expanded:text-brand-ink">
                <Ellipsis className="size-4 shrink-0 pointer-coarse:size-[18px]" aria-hidden="true" />
              </ScenesMenu>
              <button
                type="button"
                aria-label={isPlaying ? `Pause ${p.name}` : `Play ${p.name}`}
                disabled={p.tracks.length === 0}
                onClick={() => socket?.emitAtmosphereControl(isPlaying ? { action: 'pause' } : isOn ? { action: 'resume' } : { action: 'play', playlistId: p.id })}
                className={cn(
                  'touch-hit flex size-9 shrink-0 items-center justify-center rounded-full disabled:opacity-40',
                  isPlaying ? 'bg-brand text-brand-text' : `border ${LINE} text-ink hover:bg-ink/5`,
                )}
              >
                {isPlaying ? <Pause className="size-3.5" fill="currentColor" aria-hidden="true" /> : <Play className="size-3.5" fill="currentColor" aria-hidden="true" />}
              </button>
            </div>
          );
        })}
        <button
          type="button"
          onClick={() => setEditing('new')}
          className={cn('flex w-full items-center gap-2 px-3 py-[11px] text-[0.8125rem] text-brand-ink hover:bg-brand/5', playlists && playlists.length > 0 && `border-t ${LINE}`)}
        >
          <Plus className="size-4" aria-hidden="true" />
          New playlist from your audio
        </button>
      </div>
      {error && <p className="mt-2 text-sm text-danger-ink">{error}</p>}

      {editing && (
        <PlaylistDialog
          campaignId={campaignId}
          userId={userId}
          playlist={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
        />
      )}
      <ConfirmDialog
        isOpen={deleting !== null}
        title="Delete playlist"
        message={`Delete "${deleting?.name ?? ''}"? Its tracks stay in your audio. If it is playing, the music stops.`}
        confirmLabel="Delete"
        variant="danger"
        onConfirm={remove}
        onCancel={() => setDeleting(null)}
      />
    </>
  );
}

/** A track's length as the browser reads it from the file, or null (iPad Safari reads none ahead). */
function readDuration(assetId: string, timeoutMs = 4000): Promise<number | null> {
  return new Promise((resolve) => {
    const audio = new Audio();
    const done = (value: number | null) => {
      clearTimeout(timer);
      audio.removeAttribute('src');
      audio.load();
      resolve(value);
    };
    const timer = setTimeout(() => done(null), timeoutMs);
    audio.preload = 'metadata';
    audio.addEventListener('loadedmetadata', () => done(Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : null));
    audio.addEventListener('error', () => done(null));
    audio.src = `/api/assets/audio/${assetId}`;
  });
}

interface DialogTrack { assetId: string; name: string; durationSeconds: number | null }

function PlaylistDialog({ campaignId, userId, playlist, onClose, onSaved }: {
  campaignId: string;
  userId: string | undefined;
  playlist: AtmospherePlaylist | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(playlist?.name ?? '');
  const [tracks, setTracks] = useState<DialogTrack[]>(playlist?.tracks.map(({ assetId, name: n, durationSeconds }) => ({ assetId, name: n, durationSeconds })) ?? []);
  const [audio, setAudio] = useState<Asset[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    listEveryAsset({ type: 'AUDIO' })
      .then((assets) => setAudio(settableAudioAssets(assets, userId, campaignId)))
      .catch(() => setError('Could not load your audio.'));
  }, [userId, campaignId]);

  const chosen = new Set(tracks.map((t) => t.assetId));
  const toggle = (asset: Asset) =>
    setTracks((list) => (chosen.has(asset.id) ? list.filter((t) => t.assetId !== asset.id) : [...list, { assetId: asset.id, name: asset.name, durationSeconds: null }]));
  const move = (from: number, to: number) =>
    setTracks((list) => {
      const next = [...list];
      next.splice(to, 0, ...next.splice(from, 1));
      return next;
    });

  const save = async () => {
    if (!name.trim()) { setError('Give the playlist a name.'); return; }
    setSaving(true);
    setError(null);
    try {
      // The lengths, for the list's minutes and for the server to tell a real end from an early one.
      const withLengths = await Promise.all(tracks.map(async (t) => ({ assetId: t.assetId, durationSeconds: t.durationSeconds ?? (await readDuration(t.assetId)) })));
      const body = { name: name.trim(), tracks: withLengths };
      if (playlist) await api.updatePlaylist(campaignId, playlist.id, body);
      else await api.createPlaylist(campaignId, body);
      onSaved();
    } catch (e) {
      const message = (e as { response?: { data?: { message?: string } } }).response?.data?.message;
      setError(message ?? 'Could not save the playlist.');
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={playlist ? 'Edit playlist' : 'New playlist'}
      icon={ListMusic}
      closeDisabled={saving}
      fitViewport
      footer={
        <div className={DIALOG_ACTIONS}>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={save} loading={saving}>{playlist ? 'Save' : 'Create'}</Button>
        </div>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col gap-u16">
        <Field label="Name" required>
          {(props) => <Input {...props} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Crypt" />}
        </Field>

        <div>
          <h3 className="mb-u8 text-sm font-semibold text-ink">In this playlist, in order</h3>
          {tracks.length === 0 && <p className="text-sm text-ink-secondary">Pick tracks from your audio below.</p>}
          <ol className="flex flex-col gap-1">
            {tracks.map((t, i) => (
              <li key={t.assetId} className="flex items-center gap-u8 text-sm">
                <span className="w-5 shrink-0 text-right tabular-nums text-ink-muted">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate">{t.name}</span>
                <IconButton icon={ArrowUp} label={`Move ${t.name} up`} disabled={i === 0} onClick={() => move(i, i - 1)} />
                <IconButton icon={ArrowDown} label={`Move ${t.name} down`} disabled={i === tracks.length - 1} onClick={() => move(i, i + 1)} />
                <IconButton icon={X} tone="danger" label={`Take ${t.name} out`} onClick={() => setTracks((list) => list.filter((x) => x.assetId !== t.assetId))} />
              </li>
            ))}
          </ol>
        </div>

        <div className="min-h-0">
          <h3 className="mb-u8 text-sm font-semibold text-ink">Your audio</h3>
          {audio === null && !error && <p className="text-sm text-ink-secondary">Loading…</p>}
          {audio?.length === 0 && <p className="text-sm text-ink-secondary">No audio yet. Upload tracks in the Library, as Audio.</p>}
          <div className="flex flex-wrap gap-1.5">
            {audio?.map((a) => (
              <CheckChip key={a.id} checked={chosen.has(a.id)} onChange={() => toggle(a)}>{a.name}</CheckChip>
            ))}
          </div>
        </div>
        {error && <p className="text-sm text-danger-ink" role="alert">{error}</p>}
      </div>
    </Modal>
  );
}
