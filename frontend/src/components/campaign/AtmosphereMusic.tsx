// Added for Mistwarden on 2026-12-05.
// ============================================
// The Atmosphere panel's music (GM only): the Now playing card, which works
// the table's player through atmosphere.control, and the playlists, made from
// the audio this GM may open to the table. What plays is the server's
// (stores/atmosphereStore, written by AtmospherePlayer); nothing here plays.
// Where the server has YouTube switched on, the Music section has a second
// tab: a pasted YouTube link, its title, and Play for everyone.
// The queue (QueueList) shows under Now playing for everyone; the GM, and
// players while the GM allows it, add to it with Play next and Add to end.
// ============================================

import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Check, Ellipsis, GripVertical, Library, Link, ListEnd, ListMusic, ListPlus, ListStart, Music, Pause, Square, Pencil, Play, Plus, Repeat, Shuffle, SkipBack, SkipForward, SquarePlay, Trash2, Users, Volume2, Waves, X } from 'lucide-react';
import { useAtmosphereStore } from '@/stores/atmosphereStore';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useCampaign } from '@/contexts/CampaignContext';
import { useServerConfigQuery } from '@/hooks/queries';
import { api } from '@/services/api';
import { tabKeyTarget } from '@/utils/tabKeys';
import { listEveryAsset } from '@/services/assetPages';
import { ownPlaylistAudio, settableAudioAssets } from '@/utils/audioAssets';
import { formatTime, positionSeconds } from '@/utils/nowPlaying';
import { cn } from '@/utils/cn';
import { showRowWhileDraggedByGrip } from '@/utils/rowDrag';
import { Button, CheckChip, Field, IconButton, Input, Modal } from '@/components/ui';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import ScenesMenu from './ScenesMenu';
import type { MenuItem } from '@/components/ui/menu';
import { AssetScope } from '@/types';
import type { Asset, AtmospherePlaylist, AtmosphereQueueItem, NowPlaying } from '@/types';
import { OnOff } from '@/components/ui/SettingsBlocks';
import { SEGMENT_OFF, SEGMENT_ON, SEGMENT_TRACK } from '@/components/ui/ChoiceSegments';
import { BlockHeader } from '@/components/ui/Block';
import { Row, RowGroup } from '@/components/ui/Row';
import OpenRow from '@/components/common/OpenRow';
import { RingSymbol } from '@/components/common/ChangeList';
import { RowMore, useRowMenu } from './panelList';

const DEFAULT_CROSSFADE = 4;
/** How far an arrow key moves the seek bar (s). */
const SEEK_STEP = 5;
const LINE = 'border-hairline';
/** A plain list (style B): no frame, hairlines between rows; pulled out by the rows' 12 px padding, so their text lines up with the headings and a row's fill reaches past it. */
const FLAT_LIST = '-mx-3';

/** The card's second line: where the track comes from, and how far along the list. */
export function sourceLine(state: NowPlaying, moodName: string | null = null): string {
  const parts: string[] = moodName ? [`Mood: ${moodName}`] : [];
  if (state.fromQueue) {
    parts.push(state.source === 'youtube' ? 'Queue · YouTube' : 'Queue');
  } else if (state.source === 'playlist') {
    parts.push(state.playlistName ?? 'Playlist');
    if (state.trackIndex >= 0) parts.push(`track ${state.trackIndex + 1} of ${state.order.length}`);
  } else if (state.source === 'youtube') {
    parts.push('YouTube');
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

/** `readOnly`: a player's card, without the controls. */
export function NowPlayingCard({ moodName = null, readOnly = false }: { moodName?: string | null; readOnly?: boolean }) {
  const { socket } = useWebSocket();
  const state = useAtmosphereStore((s) => s.nowPlaying);
  const clockOffset = useAtmosphereStore((s) => s.clockOffset);
  const durations = useAtmosphereStore((s) => s.durations);
  const listeners = useAtmosphereStore((s) => s.listeners);
  const [now, setNow] = useState(() => Date.now());
  const [volume, setVolume] = useState(state?.volume ?? 0.5);

  useEffect(() => { if (state) setVolume(state.volume); }, [state?.volume]); // eslint-disable-line react-hooks/exhaustive-deps
  const item = state?.assetId ?? state?.videoId ?? null;
  const playing = !!item && state?.pausedAt === null;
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

  // The seek bar, the same way: the time dragged to shows at once and is
  // sent once, when let go; it stays shown until the table's start moves.
  const [seekTarget, setSeekTarget] = useState<number | null>(null);
  useEffect(() => setSeekTarget(null), [state?.startedAt]);
  const sendSeek = useRef<(v: number) => void>(() => {});
  sendSeek.current = (value) => {
    setSeekTarget(value);
    socket?.emitAtmosphereControl({ action: 'seek', value });
  };
  const seekSlider = useCallback((el: HTMLInputElement | null) => {
    if (!el) return;
    el.addEventListener('change', () => sendSeek.current(parseFloat(el.value)));
  }, []);

  if (!state || !item) {
    return (
      <div className={cn('flex items-center gap-u12 rounded-2xl border p-4 text-sm text-ink-secondary', LINE)}>
        <Music className="size-5 shrink-0" aria-hidden="true" />
        {readOnly ? 'Nothing is playing.' : 'Nothing is playing. Start a playlist below.'}
      </div>
    );
  }

  const duration = state.duration ?? durations[item] ?? null;
  const position = seekTarget ?? positionSeconds(state, clockOffset, now, duration);
  const share = duration ? Math.min(1, position / duration) : 0;
  const seekKey = (e: KeyboardEvent<HTMLInputElement>) => {
    const step = { ArrowLeft: -SEEK_STEP, ArrowDown: -SEEK_STEP, ArrowRight: SEEK_STEP, ArrowUp: SEEK_STEP }[e.key];
    if (step === undefined || !duration) return;
    e.preventDefault();
    // A held key repeats ~30 times a second, which would spend the music-control rate limit.
    if (e.repeat) return;
    sendSeek.current(Math.min(duration, Math.max(0, position + step)));
  };
  const control = (action: 'pause' | 'resume' | 'next' | 'previous' | 'stop') => socket?.emitAtmosphereControl({ action });
  const crossfadeOn = state.crossfadeSeconds > 0;

  return (
    <section
      aria-label="Now playing"
      className="rounded-2xl border border-brand/40 bg-linear-135 from-spirit/30 to-info/20 p-4"
    >
      <div className="flex items-center gap-u12">
        <div className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-radial-[at_30%_30%] from-spirit to-charcoal text-paper-white">
          {state.source === 'youtube' ? <SquarePlay className="size-6" aria-hidden="true" /> : <Music className="size-6" aria-hidden="true" />}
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
          <p className="truncate text-xs text-ink-secondary">{sourceLine(state, moodName)}</p>
        </div>
      </div>

      {readOnly || !duration ? (
        <div
          role="progressbar"
          aria-label="Track position"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration ?? 0)}
          aria-valuenow={Math.round(position)}
          className="mt-3 mb-1 h-1 overflow-hidden rounded bg-ink/15"
        >
          <div className="h-full bg-brand" style={{ width: `${share * 100}%` }} />
        </div>
      ) : (
        // The 44 px hit area overlaps the rows above and below; the 4 px track sits where the bar was.
        // The margins are the wrapper's: .card-slider sets its own to 0.
        <div className="relative -mt-1.5 -mb-4">
        <input
          type="range" min={0} max={duration} step={1} ref={seekSlider} value={Math.min(position, duration)}
          onChange={(e) => setSeekTarget(parseFloat(e.target.value))}
          onKeyDown={seekKey}
          aria-label="Seek"
          aria-valuetext={`${formatTime(position)} of ${formatTime(duration)}`}
          className="seek-slider card-slider block h-11 w-full cursor-pointer"
          style={{ '--fill': `${share * 100}%` } as CSSProperties}
        />
        </div>
      )}
      <div className="pointer-events-none flex justify-between text-[11px] tabular-nums text-ink-secondary">
        <span>{formatTime(position)}</span>
        <span>{duration ? formatTime(duration) : '–:––'}</span>
      </div>

      {!readOnly && <>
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
        {/* Undone by playing again, so no confirmation; playlists, moods and the library stay. */}
        <button type="button" onClick={() => control('stop')} title="Stop the music for everyone and empty the queue"
          className={cn('inline-flex min-h-8 pointer-coarse:min-h-11 items-center gap-1.5 rounded-full border px-3 text-[0.8125rem] font-semibold text-ink hover:bg-ink/5', LINE)}>
          <Square className="size-3" fill="currentColor" aria-hidden="true" />
          Stop and clear queue
        </button>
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
      </>}
    </section>
  );
}

// ============================================
// The queue: under Now playing, for everyone
// ============================================

const PILL = 'touch-hit inline-flex h-8 items-center gap-1.5 rounded-full border border-brand px-3 text-[0.8125rem] font-semibold text-brand-ink hover:bg-brand/10 disabled:border-ink/15 disabled:text-ink-secondary disabled:hover:bg-transparent';

/** Play next and Add to end, for one track or video. */
function QueueButtons({ name, onAdd }: { name: string; onAdd: (at: 'next' | 'end') => void }) {
  return (
    <>
      <button type="button" onClick={() => onAdd('next')} aria-label={`Play ${name} next`} className={PILL}>
        <ListStart className="size-3.5" aria-hidden="true" />
        Play next
      </button>
      <button type="button" onClick={() => onAdd('end')} aria-label={`Add ${name} to the end of the queue`} className={PILL}>
        <ListEnd className="size-3.5" aria-hidden="true" />
        Add to end
      </button>
    </>
  );
}

/**
 * What plays next, in order, and the playlist it goes back to. The GM drags
 * an item by its grip (or moves it with the arrow keys) and takes any out;
 * a player takes out their own while the GM lets players add; the GM's chip
 * opens the queue to players. The server checks all of it again.
 */
export function QueueList({ isGM, userId }: { isGM: boolean; userId: string | undefined }) {
  const { socket } = useWebSocket();
  const { campaign } = useCampaign();
  const state = useAtmosphereStore((s) => s.nowPlaying);
  const dragged = useRef<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const hintId = useId();
  const queue: AtmosphereQueueItem[] = state?.queue ?? [];
  const open = !!state?.playersMayQueue;
  // The playlist the table goes back to: kept, or the one playing while items wait for its track to end.
  const backTo = state?.resume
    ? state.resume.playlistName ?? 'the playlist'
    : state?.source === 'playlist' && queue.length > 0 ? state.playlistName ?? 'the playlist' : null;
  // A looping single track never ends, so the queue starts only at Next.
  const holdsQueue = queue.length > 0 && state?.source === 'track' && !!state.assetId && state.loop;
  const nameOf = (id: string | null) => campaign?.memberships?.find((m) => m.userId === id)?.user?.displayName ?? null;
  const move = (itemId: string, toIndex: number) => {
    if (toIndex >= 0 && toIndex < queue.length) socket?.emitAtmosphereQueue({ action: 'move', itemId, toIndex });
  };
  const drop = (target: string) => {
    const from = dragged.current;
    dragged.current = null;
    setOver(null);
    if (from && from !== target) move(from, queue.findIndex((i) => i.id === target));
  };

  return (
    <section aria-label="Queue">
      <div className="group-head-row">
        <BlockHeader tone="sub">Up next</BlockHeader>
        {isGM && (
          <span className="flex items-center gap-3 text-sm text-ink-secondary">
            <span aria-hidden="true">Players may add</span>
            <OnOff label="Players may add" title="Let players add music to the queue" checked={open} onChange={(on) => socket?.emitAtmosphereQueue({ action: 'players', value: on })} />
          </span>
        )}
      </div>
      {isGM && <p id={hintId} className="sr-only">Drag by the grip, or use the arrow keys on it, to change the order.</p>}
      <ol className={FLAT_LIST}>
        {queue.length === 0 && (
          <li className="px-3 py-2.5 text-sm text-ink-secondary">
            {isGM || open ? 'Nothing queued. Play next and Add to end put music here; it plays before the playlist.' : 'Nothing queued.'}
          </li>
        )}
        {queue.map((item, i) => {
          const by = nameOf(item.addedBy);
          const mayRemove = isGM || (open && item.addedBy === userId);
          return (
            <li
              key={item.id}
              onDragStart={isGM ? (e) => { showRowWhileDraggedByGrip(e); dragged.current = item.id; } : undefined}
              onDragOver={isGM ? (e) => { e.preventDefault(); setOver(item.id); } : undefined}
              onDrop={isGM ? () => drop(item.id) : undefined}
              onDragEnd={isGM ? () => { dragged.current = null; setOver(null); } : undefined}
              className={cn('flex items-center gap-2.5 px-3 py-2', i > 0 && `border-t ${LINE}`, over === item.id && 'bg-brand/8')}
            >
              {isGM && (
                <button
                  type="button"
                  data-drag-grip
                  draggable
                  aria-label={`Move ${item.title}`}
                  aria-describedby={hintId}
                  onKeyDown={(e) => {
                    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                    e.preventDefault();
                    e.stopPropagation();
                    move(item.id, i + (e.key === 'ArrowUp' ? -1 : 1));
                  }}
                  className="touch-target -ml-1 inline-flex shrink-0 cursor-grab items-center justify-center rounded-sm text-ink-muted hover:text-ink active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-brand"
                >
                  <GripVertical className="size-4" aria-hidden="true" />
                </button>
              )}
              {item.videoId
                ? <SquarePlay className="size-[18px] shrink-0 text-ink-secondary" aria-hidden="true" />
                : <Music className="size-[18px] shrink-0 text-ink-secondary" aria-hidden="true" />}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[0.8125rem] font-semibold text-ink">{item.title}</span>
                <span className="block truncate text-xs text-ink-secondary">
                  {[item.videoId ? 'YouTube' : 'Audio', by && `added by ${by}`].filter(Boolean).join(' · ')}
                </span>
              </span>
              {mayRemove && (
                <IconButton icon={X} tone="danger" label={`Take ${item.title} out of the queue`} onClick={() => socket?.emitAtmosphereQueue({ action: 'remove', itemId: item.id })} />
              )}
            </li>
          );
        })}
      </ol>
      {holdsQueue && (
        <p className="mt-2 flex items-center gap-2 text-xs text-ink-secondary">
          <Repeat className="size-3.5 shrink-0" aria-hidden="true" />
          Waits for Next: the track loops.
        </p>
      )}
      {backTo && (
        <p className="mt-2 flex items-center gap-2 text-xs text-ink-secondary">
          <ListMusic className="size-3.5 shrink-0" aria-hidden="true" />
          Then back to {backTo}{state?.resume ? ', where it left off' : ''}
        </p>
      )}
    </section>
  );
}

/** A row that opens the list of audio this user may play, each with Play next and Add to end. */
function QueueFromAudio({ campaignId, userId, isGM, className }: { campaignId: string; userId: string | undefined; isGM: boolean; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={cn('flex w-full items-center gap-2 px-3 py-3 text-[0.8125rem] text-brand-ink hover:bg-brand/5', className)}>
        <ListPlus className="size-4" aria-hidden="true" />
        Queue a track from your audio
      </button>
      {open && <QueueAudioDialog campaignId={campaignId} userId={userId} isGM={isGM} onClose={() => setOpen(false)} />}
    </>
  );
}

function QueueAudioDialog({ campaignId, userId, isGM, onClose }: { campaignId: string; userId: string | undefined; isGM: boolean; onClose: () => void }) {
  const { socket, status } = useWebSocket();
  const sent = useRef(false);
  const [audio, setAudio] = useState<Asset[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<ReadonlySet<string>>(() => new Set());
  /** What Done sends, in the order it was pressed; Cancel and the X send nothing (Robin 19.12.). */
  const [queued, setQueued] = useState<ReadonlyArray<{ assetId: string; at: 'next' | 'end' }>>([]);

  useEffect(() => {
    listEveryAsset({ type: 'AUDIO' })
      // A player may queue only what they may read: the server's own tracks and their own uploads.
      .then((assets) => setAudio(settableAudioAssets(assets, userId, campaignId).filter((a) => isGM || a.scope === AssetScope.GLOBAL || a.uploadedById === userId)))
      .catch(() => setError('Could not load your audio.'));
  }, [userId, campaignId, isGM]);

  const add = (asset: Asset, at: 'next' | 'end') => {
    setQueued((q) => [...q, { assetId: asset.id, at }]);
    setAdded((s) => new Set(s).add(asset.id));
  };
  const done = () => {
    if (sent.current) return;
    if (!socket || status !== 'connected') { setError('Not connected to the table. Your choice is kept, try Done again once it is back.'); return; }
    sent.current = true;
    for (const { assetId, at } of queued) socket?.emitAtmosphereQueue({ action: 'add', assetId, at });
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Add to the queue"
      icon={ListPlus}
      fitViewport
      footer={<>
        <Button variant="soft" onClick={onClose}>Cancel</Button>
        <Button variant="soft-accent" onClick={done}>Done</Button>
      </>}
    >
      {/* The body scrolls, so a long list never runs under the footer. */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {audio === null && !error && <p className="text-sm text-ink-secondary">Loading…</p>}
        {audio?.length === 0 && <p className="text-sm text-ink-secondary">No audio yet. Upload tracks in the Library, as Audio.</p>}
        {audio && audio.length > 0 && (
          <ul className={FLAT_LIST}>
            {audio.map((a, i) => (
              // Icon column + text column: the full name, then the buttons under it where the row runs out (always on a phone).
              <li key={a.id} className={cn('grid grid-cols-[18px_minmax(0,1fr)] items-start gap-x-2.5 px-3 py-2.5', i > 0 && `border-t ${LINE}`)}>
                <Music className="mt-px size-[18px] text-ink-secondary" aria-hidden="true" />
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
                  <span className="flex min-w-[9rem] flex-1 items-start gap-1.5 break-words text-[0.8125rem] font-semibold leading-5 text-ink max-sm:basis-full">
                    <span className="min-w-0 flex-1">{a.name}</span>
                    {added.has(a.id) && <Check className="size-4 shrink-0 text-brand-ink" aria-label="Added" />}
                  </span>
                  <span className="flex gap-1.5"><QueueButtons name={a.name} onAdd={(at) => add(a, at)} /></span>
                </div>
              </li>
            ))}
          </ul>
        )}
        {error && <p className="text-sm text-danger-ink" role="alert">{error}</p>}
      </div>
    </Modal>
  );
}

// ============================================
// The Music section: the playlists, and YouTube where the server allows it
// ============================================

type MusicSource = 'library' | 'youtube';
const SOURCES: ReadonlyArray<{ id: MusicSource; label: string; icon: typeof Library }> = [
  { id: 'library', label: 'Library', icon: Library },
  { id: 'youtube', label: 'YouTube', icon: SquarePlay },
];

/** `forPlayer`: a player adding to the queue, with their audio in place of the playlists. */
export function MusicSources({ campaignId, userId, forPlayer = false }: { campaignId: string; userId: string | undefined; forPlayer?: boolean }) {
  const { data: config } = useServerConfigQuery();
  const [source, setSource] = useState<MusicSource>('library');
  const id = useId();
  const library = forPlayer
    ? <div className={FLAT_LIST}><QueueFromAudio campaignId={campaignId} userId={userId} isGM={false} /></div>
    : <PlaylistLibrary campaignId={campaignId} userId={userId} />;
  if (!config?.youtube?.enabled) return library;

  const choose = (next: MusicSource) => {
    setSource(next);
    requestAnimationFrame(() => document.getElementById(`${id}-${next}`)?.focus());
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = tabKeyTarget(e.key, SOURCES.findIndex((x) => x.id === source), SOURCES.length);
    if (next === null) return;
    e.preventDefault();
    choose(SOURCES[next].id);
  };

  return (
    <>
      <div role="tablist" aria-label="Music source" onKeyDown={onKeyDown} className={cn('mb-3 grid grid-cols-2', SEGMENT_TRACK)}>
        {SOURCES.map(({ id: tab, label, icon: Icon }) => {
          const on = tab === source;
          return (
            <button
              key={tab}
              id={`${id}-${tab}`}
              type="button"
              role="tab"
              aria-selected={on}
              aria-controls={`${id}-panel`}
              tabIndex={on ? 0 : -1}
              onClick={() => choose(tab)}
              className={cn(
                'flex h-9 pointer-coarse:h-11 items-center justify-center gap-2 rounded-lg px-3 text-sm pointer-coarse:text-[1rem] whitespace-nowrap transition-[color,background-color,box-shadow]',
                'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand',
                on ? SEGMENT_ON : SEGMENT_OFF,
              )}
            >
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              {label}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${source}`}>
        {source === 'library' ? library : <YouTubeAdd campaignId={campaignId} forPlayer={forPlayer} />}
      </div>
    </>
  );
}

/** A pasted link: the server reads it for the video and its title; the GM then plays it for everyone, or it goes in the queue. */
function YouTubeAdd({ campaignId, forPlayer }: { campaignId: string; forPlayer: boolean }) {
  const { socket } = useWebSocket();
  const state = useAtmosphereStore((s) => s.nowPlaying);
  const [link, setLink] = useState('');
  const [found, setFound] = useState<{ videoId: string; title: string | null } | null>(null);
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!link.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const answer = await api.lookupYouTube(campaignId, link.trim());
      setFound(answer);
      setTitle(answer.title ?? '');
    } catch (err) {
      setFound(null);
      setError((err as { response?: { data?: { message?: string } } }).response?.data?.message ?? 'Could not read the link.');
    } finally {
      setBusy(false);
    }
  };

  const playing = !!found && state?.source === 'youtube' && state.videoId === found.videoId && state.pausedAt === null;
  const play = () => {
    if (!found) return;
    socket?.emitAtmosphereControl({ action: 'youtube', videoId: found.videoId, title: title.trim() || 'YouTube video' });
  };
  const queue = (at: 'next' | 'end') => {
    if (!found) return;
    socket?.emitAtmosphereQueue({ action: 'add', videoId: found.videoId, title: title.trim() || 'YouTube video', at });
    setFound(null);
    setLink('');
  };

  return (
    <div className="space-y-3">
      <form onSubmit={add} className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Link className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
          <Input
            aria-label="YouTube link"
            placeholder="youtube.com/watch?v=..."
            inputMode="url"
            autoComplete="off"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            className="h-11 pl-9"
          />
        </div>
        <Button type="submit" loading={busy} disabled={!link.trim()} className="h-11 shrink-0">Add</Button>
      </form>
      {error && <p role="alert" className="text-sm text-danger-ink">{error}</p>}

      {found && (
        <div className={cn('flex gap-3 rounded-2xl border p-3', LINE)}>
          <div className="flex h-[62px] w-[110px] shrink-0 items-center justify-center rounded-lg bg-linear-135 from-ink/5 to-brand/30 text-ink">
            <SquarePlay className="size-7" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            {found.title !== null ? (
              <p className="truncate text-[1rem] font-semibold text-ink">{found.title}</p>
            ) : (
              <Input aria-label="Title" placeholder="Title (YouTube could not be asked)" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} className="h-9" />
            )}
            <p className="mt-0.5 truncate text-xs text-ink-secondary">Pasted link · plays for everyone</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {!forPlayer && (
                <button type="button" onClick={play} disabled={playing} className={PILL}>
                  <Play className="size-3.5" fill="currentColor" aria-hidden="true" />
                  {playing ? 'Playing for everyone' : 'Play for everyone'}
                </button>
              )}
              <QueueButtons name={title.trim() || found.title || 'the video'} onAdd={queue} />
            </div>
          </div>
        </div>
      )}

      <p className="text-xs text-ink-secondary">
        YouTube shows a small player on every screen while it plays, as YouTube requires; it may show ads. Your own audio has neither.
      </p>
    </div>
  );
}

// ============================================
// Playlists
// ============================================

/** The kinds of playlist: the campaign's, and the GM's own, which plays in every campaign they run (Mistwarden). */
type PlaylistKind = 'campaign' | 'own';

/** One playlist as a row: its name, tracks and minutes, its menu, and `action` (the panel's play button). */
/** A playlist's length in minutes, or null when it is empty or a track's length is unknown. */
function playlistMinutes(p: AtmospherePlaylist): number | null {
  if (p.tracks.length === 0 || !p.tracks.every((t) => t.durationSeconds)) return null;
  return Math.round(p.tracks.reduce((sum, t) => sum + (t.durationSeconds ?? 0), 0) / 60);
}

function PlaylistRow({ playlist: p, first, isOn = false, menu, children }: {
  playlist: AtmospherePlaylist;
  first: boolean;
  isOn?: boolean;
  menu: MenuItem[];
  children?: ReactNode;
}) {
  const minutes = playlistMinutes(p);
  return (
    <div className={cn('flex items-center gap-2.5 px-3 py-2.5', !first && `border-t ${LINE}`, isOn && 'bg-brand/8')}>
      <ListMusic className={cn('size-[18px] shrink-0', isOn ? 'text-brand-ink' : 'text-ink-secondary')} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[0.8125rem] font-semibold text-ink">{p.name}</span>
        <span className="text-xs text-ink-secondary">
          {plural(p.tracks.length, 'track', 'tracks')}
          {minutes !== null && ` · ${minutes} min`}
        </span>
      </span>
      <ScenesMenu label={`More for ${p.name}`} sheetTitle={p.name} title="More for this playlist" items={menu}
        buttonClassName="touch-hit inline-flex size-8 pointer-coarse:size-9 shrink-0 items-center justify-center rounded-[10px] border border-transparent text-ink-muted hover:bg-ink/5 hover:text-ink aria-expanded:border-brand aria-expanded:bg-brand/20 aria-expanded:text-brand-ink">
        <Ellipsis className="size-4 shrink-0 pointer-coarse:size-[18px]" aria-hidden="true" />
      </ScenesMenu>
      {children}
    </div>
  );
}

/**
 * Editing and deleting playlists of one kind: the dialog and the confirm.
 * `campaignId` null: the user's own (the Dashboard, or the panel's "Yours" list).
 */
function usePlaylistEditing(campaignId: string | null, userId: string | undefined, reload: () => void) {
  const [editing, setEditing] = useState<AtmospherePlaylist | 'new' | null>(null);
  const [deleting, setDeleting] = useState<AtmospherePlaylist | null>(null);
  const [error, setError] = useState<string | null>(null);
  const remove = async () => {
    if (!deleting) return;
    try {
      if (campaignId) await api.deletePlaylist(campaignId, deleting.id);
      else await api.deleteOwnPlaylist(deleting.id);
      setDeleting(null);
      reload();
    } catch {
      setError('Could not delete the playlist.');
    }
  };
  const menuFor = (p: AtmospherePlaylist): MenuItem[] => [
    { kind: 'command', id: 'edit', label: 'Edit playlist…', icon: Pencil, run: () => setEditing(p) },
    { kind: 'command', id: 'delete', label: 'Delete playlist…', icon: Trash2, tone: 'danger', run: () => setDeleting(p) },
  ];
  const dialogs = (
    <>
      {editing && (
        <PlaylistDialog
          campaignId={campaignId}
          userId={userId}
          playlist={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); reload(); }}
        />
      )}
      <ConfirmDialog
        isOpen={deleting !== null}
        title="Delete playlist"
        message={campaignId
          ? `Delete "${deleting?.name ?? ''}"? Its tracks stay in your audio. If it is playing, the music stops.`
          : `Delete "${deleting?.name ?? ''}" from every campaign? Its tracks stay in your audio. Where it is playing, the music stops.`}
        confirmLabel="Delete"
        variant="danger"
        onConfirm={remove}
        onCancel={() => setDeleting(null)}
      />
    </>
  );
  return { menuFor, newPlaylist: () => setEditing('new'), dialogs, error, setError };
}

/** The user's own playlists, in their order, or null while loading; `error` when they could not be read. */
function useOwnPlaylists() {
  const [playlists, setPlaylists] = useState<AtmospherePlaylist[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api.listOwnPlaylists()
      .then(({ playlists: list }) => { setPlaylists(list); setError(null); })
      .catch(() => setError('Could not load your playlists.'));
  }, []);
  useEffect(load, [load]);
  return { playlists, error, load };
}

export function PlaylistLibrary({ campaignId, userId }: { campaignId: string; userId: string | undefined }) {
  const { socket } = useWebSocket();
  const state = useAtmosphereStore((s) => s.nowPlaying);
  const [playlists, setPlaylists] = useState<AtmospherePlaylist[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const own = useOwnPlaylists();

  const load = useCallback(() => {
    api.listPlaylists(campaignId)
      .then(({ playlists: list }) => {
        setPlaylists(list);
        setLoadError(null);
      })
      .catch(() => setLoadError('Could not load the playlists.'));
  }, [campaignId]);
  useEffect(load, [load]);
  const campaignEditing = usePlaylistEditing(campaignId, userId, load);
  const ownEditing = usePlaylistEditing(null, userId, own.load);
  const kinds: Record<PlaylistKind, typeof campaignEditing> = { campaign: campaignEditing, own: ownEditing };
  const error = loadError ?? own.error ?? kinds.campaign.error ?? kinds.own.error;

  const row = (p: AtmospherePlaylist, i: number, kind: PlaylistKind) => {
    const isOn = state?.source === 'playlist' && state.playlistId === p.id;
    const isPlaying = isOn && state?.pausedAt === null;
    return (
      <PlaylistRow key={p.id} playlist={p} first={i === 0} isOn={isOn} menu={kinds[kind].menuFor(p)}>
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
      </PlaylistRow>
    );
  };

  return (
    <>
      <div className={FLAT_LIST}>
        {playlists === null && !loadError && <p className="px-3 py-2.5 text-sm text-ink-secondary">Loading playlists…</p>}
        {playlists?.map((p, i) => row(p, i, 'campaign'))}
        <button
          type="button"
          onClick={kinds.campaign.newPlaylist}
          className={cn('flex w-full items-center gap-2 px-3 py-3 text-[0.8125rem] text-brand-ink hover:bg-brand/5', playlists && playlists.length > 0 && `border-t ${LINE}`)}
        >
          <Plus className="size-4" aria-hidden="true" />
          New playlist from your audio
        </button>
        <QueueFromAudio campaignId={campaignId} userId={userId} isGM className={`border-t ${LINE}`} />
      </div>
      {own.playlists && own.playlists.length > 0 && (
        <section aria-label="Your own playlists" className="mt-4">
          <BlockHeader as="h4" tone="sub">Yours, in every campaign</BlockHeader>
          <div className={FLAT_LIST}>
            {own.playlists.map((p, i) => row(p, i, 'own'))}
          </div>
        </section>
      )}
      {error && <p className="mt-2 text-sm text-danger-ink">{error}</p>}
      {kinds.campaign.dialogs}
      {kinds.own.dialogs}
    </>
  );
}

/**
 * The Dashboard's list of the user's own playlists: made from their own
 * audio and the server's, played from the Atmosphere panel of any campaign
 * they run. No preview here; the table plays them.
 */
export function OwnPlaylists({ userId }: { userId: string | undefined }) {
  const own = useOwnPlaylists();
  const editing = usePlaylistEditing(null, userId, own.load);
  const { menu, setMenu, toggleMenu, handlers } = useRowMenu(true);
  const opened = own.playlists?.find((p) => p.id === menu?.key);
  const error = own.error ?? editing.error;
  return (
    <>
      <RowGroup title="Your playlists" icon={ListMusic} headAs="h2" note="Yours, in every campaign you run as DM." {...handlers}>
        {own.playlists === null && !own.error && <p className="text-sm text-ink-muted">Loading playlists</p>}
        {own.playlists?.map((p) => (
          <Row
            key={p.id}
            data-menu={p.id}
            lead={<RingSymbol grey><ListMusic /></RingSymbol>}
            title={p.name}
            line={<span className="library-row-parts"><span>{plural(p.tracks.length, 'track', 'tracks')}</span>{playlistMinutes(p) !== null && <span>{playlistMinutes(p)} min</span>}</span>}
            trailing={<span className="-my-2 -mr-3.5 flex"><RowMore name={p.name} menuKey={p.id} open={menu?.key === p.id} onPress={toggleMenu} /></span>}
          />
        ))}
        <OpenRow lead={<RingSymbol><Plus /></RingSymbol>} title="New playlist from your audio" label="New playlist from your audio" onOpen={editing.newPlaylist} />
      </RowGroup>
      {error && <p role="alert" className="mt-2 text-sm text-danger-ink">{error}</p>}
      {menu && opened && (
        <ScenesMenu key={`${menu.key}:${menu.rect.left}:${menu.rect.top}`} label={`More for ${opened.name}`} sheetTitle={opened.name} asPanel items={editing.menuFor(opened)} opened={menu} align={menu.align} onClose={() => setMenu(null)} />
      )}
      {editing.dialogs}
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
  /** Null: one of the user's own, of their own audio and the server's. */
  campaignId: string | null;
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
      .then((assets) => setAudio(campaignId ? settableAudioAssets(assets, userId, campaignId) : ownPlaylistAudio(assets, userId)))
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
      if (campaignId === null) await (playlist ? api.updateOwnPlaylist(playlist.id, body) : api.createOwnPlaylist(body));
      else if (playlist) await api.updatePlaylist(campaignId, playlist.id, body);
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
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={save} loading={saving}>{playlist ? 'Save' : 'Create'}</Button>
        </>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col gap-u16 overflow-y-auto">
        <Field label="Name" required>
          {(props) => <Input {...props} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Crypt" />}
        </Field>

        <div>
          <BlockHeader tone="sub">In this playlist, in order</BlockHeader>
          {tracks.length === 0 && <p className="text-sm text-ink-secondary">Pick tracks from your audio below.</p>}
          <ol className="flex flex-col gap-1">
            {tracks.map((t, i) => (
              // Number column + text column: the full name, the buttons under it where the row runs out (always on a phone).
              <li key={t.assetId} className="grid grid-cols-[1.25rem_minmax(0,1fr)] items-center gap-x-u8 text-sm">
                <span className="self-start pt-0.5 text-right tabular-nums text-ink-muted">{i + 1}</span>
                <div className="flex flex-wrap items-center gap-x-u8">
                  <span className="min-w-[9rem] flex-1 break-words max-sm:basis-full">{t.name}</span>
                  <span className="flex">
                    <IconButton icon={ArrowUp} label={`Move ${t.name} up`} disabled={i === 0} onClick={() => move(i, i - 1)} />
                    <IconButton icon={ArrowDown} label={`Move ${t.name} down`} disabled={i === tracks.length - 1} onClick={() => move(i, i + 1)} />
                    <IconButton icon={X} tone="danger" label={`Take ${t.name} out`} onClick={() => setTracks((list) => list.filter((x) => x.assetId !== t.assetId))} />
                  </span>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <div className="min-h-0">
          <BlockHeader tone="sub">Your audio</BlockHeader>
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
