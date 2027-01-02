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
import { Check, GripVertical, Library, ListMusic, ListPlus, Music, Pause, Pencil, Play, Plus, SkipBack, SkipForward, SquarePlay, Trash2, Volume2, Ellipsis, X } from 'lucide-react';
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
import { Button, Field, IconButton, Input, Modal } from '@/components/ui';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import ScenesMenu from './ScenesMenu';
import type { MenuItem } from '@/components/ui/menu';
import { AssetScope } from '@/types';
import type { Asset, AtmospherePlaylist, AtmosphereQueueItem, NowPlaying } from '@/types';
import { OnOff } from '@/components/ui/SettingsBlocks';
import { SEGMENT_OFF, SEGMENT_ON, SEGMENT_TRACK } from '@/components/ui/ChoiceSegments';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { Row, RowGroup } from '@/components/ui/Row';
import OpenRow from '@/components/common/OpenRow';
import { RingSymbol } from '@/components/common/ChangeList';
import { RowMore, useRowMenu } from './panelList';
import { useUnsaved } from '@/components/common/useUnsaved';

const DEFAULT_CROSSFADE = 4;
/** How far an arrow key moves the seek bar (s). */
const SEEK_STEP = 5;
/** A group's lead or empty line, centred under its head as the sketch has it. */
export const NOTE_CENTRED = '[&_.group-note]:text-center';

/** What a player reads for a track of the DM's whose title is kept from players. */
const FROM_THE_DM = 'Music from the DM';

/** The row's second line in parts, a short hairline between them. */
export const parts = (list: ReadonlyArray<string | false | null | undefined>) => (
  <span className="library-row-parts">{list.filter(Boolean).map((p) => <span key={p as string}>{p}</span>)}</span>
);

/** The track's second line: where it comes from, and how far along the list. */
export function sourceParts(state: NowPlaying, moodName: string | null = null): string[] {
  const list: string[] = moodName ? [`Mood: ${moodName}`] : [];
  if (state.fromQueue) {
    list.push('Queue', ...(state.source === 'youtube' ? ['YouTube'] : []));
  } else if (state.source === 'playlist') {
    const name = state.playlistName ?? 'Playlist';
    list.push(state.trackIndex >= 0 ? `${name}, ${state.trackIndex + 1} of ${state.order.length}` : name);
  } else if (state.source === 'youtube') {
    list.push('YouTube');
  } else {
    list.push(state.loop ? 'Single track' : 'Single track, plays once');
  }
  if (state.pausedAt !== null) list.push('Paused');
  return list;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The playing ring's mark. */
const EQ = (
  <span className="flex h-3.5 items-end gap-0.5">
    {[8, 14, 11].map((h) => <i key={h} className="block w-[0.1875rem] rounded-[1px] bg-current" style={{ height: h }} />)}
  </span>
);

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
      <RowGroup title="Now playing" className={NOTE_CENTRED} note={readOnly ? 'Nothing is playing.' : 'Nothing is playing. Start a playlist below.'}>
        {null}
      </RowGroup>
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
  const control = (action: 'previous' | 'pause' | 'resume' | 'next' | 'stop') => socket?.emitAtmosphereControl({ action });
  const crossfadeOn = state.crossfadeSeconds > 0;
  const shuffles = state.source === 'playlist';
  const menu: MenuItem[] = [
    { kind: 'command', id: 'shuffle', label: 'Shuffle', checked: shuffles && state.shuffle, disabled: !shuffles, run: () => socket?.emitAtmosphereControl({ action: 'shuffle', value: !state.shuffle }) },
    { kind: 'command', id: 'crossfade', label: crossfadeOn ? `Crossfade ${state.crossfadeSeconds} s` : 'Crossfade', checked: crossfadeOn, run: () => socket?.emitAtmosphereControl({ action: 'crossfade', value: crossfadeOn ? 0 : DEFAULT_CROSSFADE }) },
    { kind: 'separator', id: 'sep' },
    // Undone by playing again, so no confirmation; playlists, moods and the library stay.
    { kind: 'command', id: 'stop', label: 'Stop and clear queue', tone: 'danger', run: () => control('stop') },
  ];

  return (
    <RowGroup title="Now playing">
      <Row
        lead={<RingSymbol ring="border-brand text-brand-ink">{playing ? EQ : <Music />}</RingSymbol>}
        title={state.title ?? (readOnly && !state.playersSeeTitles ? FROM_THE_DM : 'Audio track')}
        line={parts(sourceParts(state, moodName))}
      />

      {readOnly || !duration ? (
        <div
          role="progressbar"
          aria-label="Track position"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration ?? 0)}
          aria-valuenow={Math.round(position)}
          className="mt-1 h-1 overflow-hidden rounded-sm bg-ink/15"
        >
          <div className="h-full bg-brand" style={{ width: `${share * 100}%` }} />
        </div>
      ) : (
        // The 44 px hit area overlaps the rows above and below; the 4 px track sits where the bar was.
        // The margins are the wrapper's: .card-slider sets its own to 0.
        <div className="relative -mt-4 -mb-5">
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
      <div className="pointer-events-none mt-u12 flex justify-between text-sm tabular-nums text-ink-muted">
        <span className="[text-box:trim-both_cap_alphabetic]">{formatTime(position)}</span>
        <span className="[text-box:trim-both_cap_alphabetic]">{duration ? formatTime(duration) : '–:––'}</span>
      </div>

      {!readOnly && <>
        <div className="mt-u12 flex items-center gap-u8">
          <Button variant="soft" className="w-11 px-0!" aria-label="Previous track" title="Previous track." onClick={() => control('previous')}>
            <SkipBack className="size-[18px]" aria-hidden="true" />
          </Button>
          <Button variant="soft-accent" className="w-14 px-0!" aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause.' : 'Play.'} onClick={() => control(playing ? 'pause' : 'resume')}>
            {playing ? <Pause className="size-[18px]" fill="currentColor" aria-hidden="true" /> : <Play className="size-[18px]" fill="currentColor" aria-hidden="true" />}
          </Button>
          <Button variant="soft" className="w-11 px-0!" aria-label="Next track" title="Next track." onClick={() => control('next')}>
            <SkipForward className="size-[18px]" aria-hidden="true" />
          </Button>
          <span className="flex min-w-0 flex-1 items-center gap-u12 px-1">
            <Volume2 className="size-[18px] shrink-0 text-ink-secondary" aria-hidden="true" />
            <input
              type="range" min={0} max={1} step={0.05} ref={slider} value={volume}
              onChange={(e) => setVolume(parseFloat(e.target.value))}
              aria-label="Volume for the table"
              className="seek-slider card-slider block h-11 min-w-0 flex-1 cursor-pointer"
              style={{ '--fill': `${volume * 100}%` } as CSSProperties}
            />
          </span>
          <ScenesMenu label="More for the music" sheetTitle="Music" title="More for the music" items={menu}
            buttonClassName="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-fill text-ink hover:bg-fill-on aria-expanded:bg-fill-on focus-visible:outline-2 focus-visible:outline-brand">
            <Ellipsis className="size-[18px]" aria-hidden="true" />
          </ScenesMenu>
        </div>
        {listeners && (
          <p className="mt-u16 text-center text-sm text-ink-muted [text-box:trim-both_cap_alphabetic]">
            <b className="font-semibold text-ink">{listeners.listening} listening.</b>
            {listeners.notListening > 0 && ` ${listeners.notListening} ${listeners.notListening === 1 ? 'has' : 'have'} not tapped Sound on yet.`}
          </p>
        )}
      </>}
    </RowGroup>
  );
}

// ============================================
// The queue: under Now playing, for everyone
// ============================================

/**
 * What plays next, in order, and the playlist it goes back to. The GM drags
 * an item by its grip (or moves it with the arrow keys) and takes any out;
 * a player takes out their own while the GM lets players add; the GM's switch
 * opens the queue to players, and a second one shows them the titles. The server checks all of it again.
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
  const note = [
    queue.length === 0 && (isGM || open ? 'Nothing queued. "Play next" and "Add to end" put music here. It plays before the playlist.' : 'Nothing queued.'),
    holdsQueue && 'Waits for Next: the track loops.',
    backTo && `Then back to ${backTo}${state?.resume ? ', where it left off' : ''}.`,
  ].filter(Boolean).join(' ');

  return (
    <RowGroup title="Up next" count={queue.length || undefined} note={note || undefined} className={NOTE_CENTRED}>
      {queue.length > 0 && (
        <ol aria-label="Queue">
          {queue.map((item, i) => {
            const by = nameOf(item.addedBy);
            const title = item.title ?? FROM_THE_DM;
            const mayRemove = isGM || (open && item.addedBy === userId);
            const ring = <RingSymbol>{item.videoId ? <SquarePlay /> : <Music />}</RingSymbol>;
            return (
              <Row
                key={item.id}
                as="li"
                grip={isGM}
                onDragStart={isGM ? (e) => { showRowWhileDraggedByGrip(e); dragged.current = item.id; } : undefined}
                onDragOver={isGM ? (e) => { e.preventDefault(); setOver(item.id); } : undefined}
                onDrop={isGM ? () => drop(item.id) : undefined}
                onDragEnd={isGM ? () => { dragged.current = null; setOver(null); } : undefined}
                fill={over === item.id ? 'before:bg-brand/8' : undefined}
                lead={isGM ? (
                  <span className="flex items-center gap-3">
                    <Grip name={title} hintId={hintId} onStep={(step) => move(item.id, i + step)} />
                    {ring}
                  </span>
                ) : ring}
                title={title}
                // Without its title an item of the DM's does not say what it is either.
                line={parts([item.title !== null && (item.videoId ? 'YouTube' : 'Audio'), by && `Added by ${by}`])}
                trailing={mayRemove ? <span className="-my-2 -mr-2 flex"><IconButton ghost icon={X} label={`Take ${title} out of the queue`} onClick={() => socket?.emitAtmosphereQueue({ action: 'remove', itemId: item.id })} /></span> : undefined}
              />
            );
          })}
        </ol>
      )}
      {isGM && <p id={hintId} className="sr-only">Drag by the grip, or use the arrow keys on it, to change the order.</p>}
      {isGM && (
        <Row
          className={queue.length > 0 ? 'border-t border-hairline' : undefined}
          title="Players may add"
          line="Players can put music in the queue."
          trailing={<OnOff label="Players may add" title="Let players add music to the queue" checked={open} onChange={(on) => socket?.emitAtmosphereQueue({ action: 'players', value: on })} />}
        />
      )}
      {isGM && (
        <Row
          title="Players see titles"
          line="YouTube videos always show their own title."
          trailing={<OnOff label="Players see titles" title="Let players read the titles of your music" checked={!!state?.playersSeeTitles} onChange={(on) => socket?.emitAtmosphereQueue({ action: 'titles', value: on })} />}
        />
      )}
    </RowGroup>
  );
}

/** The drag handle of an ordered row, which the arrow keys move as well. */
function Grip({ name, hintId, onStep }: { name: string; hintId: string; onStep: (step: -1 | 1) => void }) {
  return (
    <button
      type="button"
      data-drag-grip
      draggable
      aria-label={`Move ${name}`}
      aria-describedby={hintId}
      title="Drag to reorder."
      onKeyDown={(e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        e.stopPropagation();
        onStep(e.key === 'ArrowUp' ? -1 : 1);
      }}
      className="touch-target -ml-1 inline-flex shrink-0 cursor-grab items-center justify-center rounded-sm text-ink-muted hover:text-ink active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-brand"
    >
      <GripVertical className="size-4" aria-hidden="true" />
    </button>
  );
}

/** A row that opens the list of audio this user may play. */
function QueueFromAudio({ campaignId, userId, isGM }: { campaignId: string; userId: string | undefined; isGM: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <OpenRow lead={<RingSymbol className="border-dashed"><ListPlus /></RingSymbol>} title="Queue a track from your audio" label="Queue a track from your audio" onOpen={() => setOpen(true)} />
      {open && <QueueAudioDialog campaignId={campaignId} userId={userId} isGM={isGM} onClose={() => setOpen(false)} />}
    </>
  );
}

/** A track of one's own audio as a row that is pressed on and off. */
function PickRow({ name, label, on, onToggle }: { name: string; label: string; on: boolean; onToggle: () => void }) {
  return (
    <Row
      as="button"
      aria-label={label}
      aria-pressed={on}
      onClick={onToggle}
      className="w-full text-left"
      fill="hover:before:bg-ink/[.06]"
      lead={<RingSymbol><Music /></RingSymbol>}
      title={name}
      trailing={<span className={cn('flex size-6 items-center justify-center', on ? 'text-brand-ink' : 'text-ink-muted')} aria-hidden="true">{on ? <Check className="size-5" /> : <Plus className="size-5" />}</span>}
    />
  );
}

function QueueAudioDialog({ campaignId, userId, isGM, onClose }: { campaignId: string; userId: string | undefined; isGM: boolean; onClose: () => void }) {
  const { socket, status } = useWebSocket();
  const sent = useRef(false);
  const [audio, setAudio] = useState<Asset[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [at, setAt] = useState<'end' | 'next'>('end');
  /** What Done sends, in the order it was pressed; Cancel and the X send nothing (Robin 19.12.). */
  const [queued, setQueued] = useState<ReadonlyArray<{ assetId: string; at: 'next' | 'end' }>>([]);

  useEffect(() => {
    listEveryAsset({ type: 'AUDIO' })
      // A player may queue only what they may read: the server's own tracks and their own uploads.
      .then((assets) => setAudio(settableAudioAssets(assets, userId, campaignId).filter((a) => isGM || a.scope === AssetScope.GLOBAL || a.uploadedById === userId)))
      .catch(() => setError('Could not load your audio.'));
  }, [userId, campaignId, isGM]);

  // A track chosen for the other place as well stays chosen there: it is queued twice, as with the two buttons before.
  const picked = (assetId: string) => queued.some((x) => x.assetId === assetId && x.at === at);
  const toggle = (assetId: string) => setQueued((q) => (picked(assetId) ? q.filter((x) => x.assetId !== assetId || x.at !== at) : [...q, { assetId, at }]));
  const done = () => {
    if (sent.current) return;
    if (!socket || status !== 'connected') { setError('Not connected to the table. Your choice is kept, try Done again once it is back.'); return; }
    sent.current = true;
    for (const { assetId, at: place } of queued) socket?.emitAtmosphereQueue({ action: 'add', assetId, at: place });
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
        <ChoiceSegments label="Where in the queue" hideLabel value={at} onChange={setAt} options={[['end', 'Add to end'], ['next', 'Play next']]} />
        {audio === null && !error && <p className="mt-u16 text-sm text-ink-muted">Loading audio</p>}
        {audio?.length === 0 && <p className="mt-u16 text-sm text-ink-muted">No audio yet. Upload tracks in the Library, as Audio.</p>}
        {audio && audio.length > 0 && (
          <RowGroup title="Your audio" count={audio.length}>
            {audio.map((a) => (
              <PickRow key={a.id} name={a.name} on={picked(a.id)} onToggle={() => toggle(a.id)}
                label={at === 'end' ? `Add ${a.name} to the end of the queue` : `Play ${a.name} next`} />
            ))}
          </RowGroup>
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
  const add = <QueueFromAudio campaignId={campaignId} userId={userId} isGM={false} />;
  if (!config?.youtube?.enabled) {
    return forPlayer ? <RowGroup title="Add to the queue">{add}</RowGroup> : <PlaylistLibrary campaignId={campaignId} userId={userId} />;
  }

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
      <RowGroup title={forPlayer ? 'Add to the queue' : 'Music'}>
        <div data-box="" role="tablist" aria-label="Music source" onKeyDown={onKeyDown} className={cn('grid grid-cols-2', SEGMENT_TRACK)}>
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
                <Icon className="size-[18px] shrink-0" aria-hidden="true" />
                {label}
              </button>
            );
          })}
        </div>
      </RowGroup>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${source}`}>
        {source === 'youtube' ? <YouTubeAdd campaignId={campaignId} forPlayer={forPlayer} /> : forPlayer ? add : <PlaylistLibrary campaignId={campaignId} userId={userId} />}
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
  const name = title.trim() || found?.title || 'the video';

  return (
    <div className="mt-u12 flex flex-col gap-u12">
      <p className="text-center text-sm text-ink-muted">YouTube shows a small player on every screen while it plays, as YouTube requires. It may show ads. Your own audio has neither.</p>
      <form onSubmit={add} className="flex gap-u8">
        <Input
          aria-label="YouTube link"
          placeholder="A YouTube link"
          inputMode="url"
          autoComplete="off"
          value={link}
          onChange={(e) => { setLink(e.target.value); setFound(null); }}
          className="h-11 min-w-0 flex-1"
        />
        {!!link.trim() && !found && <Button type="submit" variant="soft" loading={busy} className="shrink-0">Add</Button>}
      </form>
      {error && <p role="alert" className="text-sm text-danger-ink">{error}</p>}

      {found && (
        <div className="mt-u4 flex flex-col gap-u16">
          <div className="flex flex-col gap-u12">
            {found.title !== null ? (
              <p className="font-bold text-ink">{found.title}</p>
            ) : (
              <Input aria-label="Title" placeholder="Title (YouTube could not be asked)" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} className="h-11" />
            )}
            <p className="text-sm text-ink-muted">{parts(['Pasted link', forPlayer && 'Plays for everyone'])}</p>
          </div>
          <div className="flex gap-u8">
            {forPlayer ? (
              <>
                <Button variant="soft-accent" className="flex-1" aria-label={`Add ${name} to the end of the queue`} onClick={() => queue('end')}>Add to end</Button>
                <Button variant="soft" className="flex-1" aria-label={`Play ${name} next`} onClick={() => queue('next')}>Play next</Button>
              </>
            ) : (
              <>
                <Button variant="soft-accent" className="flex-1" onClick={play} disabled={playing}>{playing ? 'Playing for everyone' : 'Play for everyone'}</Button>
                <ScenesMenu label="More for this link" sheetTitle={name} title="More for this link" items={[
                  { kind: 'command', id: 'next', label: 'Play next', run: () => queue('next') },
                  { kind: 'command', id: 'end', label: 'Add to end', run: () => queue('end') },
                ]} buttonClassName="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-fill text-ink hover:bg-fill-on aria-expanded:bg-fill-on focus-visible:outline-2 focus-visible:outline-brand">
                  <Ellipsis className="size-[18px]" aria-hidden="true" />
                </ScenesMenu>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================
// Playlists
// ============================================

/** A playlist's length in minutes, or null when it is empty or a track's length is unknown. */
function playlistMinutes(p: AtmospherePlaylist): number | null {
  if (p.tracks.length === 0 || !p.tracks.every((t) => t.durationSeconds)) return null;
  return Math.round(p.tracks.reduce((sum, t) => sum + (t.durationSeconds ?? 0), 0) / 60);
}

/** One playlist as a row: its name, tracks and minutes, "..." and, in the panel, the play button. */
function PlaylistRow({ playlist: p, isOn = false, menuOpen, onMenu, children }: {
  playlist: AtmospherePlaylist;
  isOn?: boolean;
  menuOpen: boolean;
  onMenu: Parameters<typeof RowMore>[0]['onPress'];
  children?: ReactNode;
}) {
  const minutes = playlistMinutes(p);
  return (
    <Row
      data-menu={p.id}
      lead={<RingSymbol ring={isOn ? 'border-brand text-brand-ink' : undefined}><ListMusic /></RingSymbol>}
      title={p.name}
      line={parts([plural(p.tracks.length, 'track', 'tracks'), minutes !== null && `${minutes} min`])}
      trailing={<span className="-my-2 -mr-3.5 flex items-center">{children}<RowMore name={p.name} menuKey={p.id} open={menuOpen} onPress={onMenu} /></span>}
    />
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
    { kind: 'command', id: 'edit', label: 'Edit playlist', icon: Pencil, run: () => setEditing(p) },
    { kind: 'command', id: 'delete', label: 'Delete playlist', icon: Trash2, tone: 'danger', run: () => setDeleting(p) },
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
        icon={Trash2}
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
  const { menu, setMenu, toggleMenu, handlers } = useRowMenu(true);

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
  const error = loadError ?? own.error ?? campaignEditing.error ?? ownEditing.error;
  const openedOwn = own.playlists?.find((p) => p.id === menu?.key);
  const opened = openedOwn ?? playlists?.find((p) => p.id === menu?.key);

  const row = (p: AtmospherePlaylist) => {
    const isOn = state?.source === 'playlist' && state.playlistId === p.id;
    const isPlaying = isOn && state?.pausedAt === null;
    return (
      <PlaylistRow key={p.id} playlist={p} isOn={isOn} menuOpen={menu?.key === p.id} onMenu={toggleMenu}>
        <button
          type="button"
          aria-label={isPlaying ? `Pause ${p.name}` : `Play ${p.name}`}
          title={isPlaying ? `Pause ${p.name}.` : `Play ${p.name}.`}
          disabled={p.tracks.length === 0}
          onClick={() => socket?.emitAtmosphereControl(isPlaying ? { action: 'pause' } : isOn ? { action: 'resume' } : { action: 'play', playlistId: p.id })}
          className={cn('inline-flex size-11 shrink-0 items-center justify-center rounded-xl hover:bg-ink/[.08] disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-brand', isPlaying ? 'text-brand-ink' : 'text-ink-muted hover:text-ink')}
        >
          {isPlaying ? <Pause className="size-[18px]" aria-hidden="true" /> : <Play className="size-[18px]" aria-hidden="true" />}
        </button>
      </PlaylistRow>
    );
  };

  return (
    <>
      <RowGroup title="In this campaign" {...handlers}>
        {playlists === null && !loadError && <p className="text-sm text-ink-muted">Loading playlists</p>}
        {playlists?.map(row)}
        <OpenRow lead={<RingSymbol className="border-dashed"><Plus /></RingSymbol>} title="New playlist from your audio" label="New playlist from your audio" onOpen={campaignEditing.newPlaylist} />
        <QueueFromAudio campaignId={campaignId} userId={userId} isGM />
      </RowGroup>
      {own.playlists && own.playlists.length > 0 && (
        <RowGroup title="Yours, in every campaign" {...handlers}>
          {own.playlists.map(row)}
        </RowGroup>
      )}
      {error && <p role="alert" className="mt-u8 text-sm text-danger-ink">{error}</p>}
      {menu && opened && (
        <ScenesMenu key={`${menu.key}:${menu.rect.left}:${menu.rect.top}`} label={`More for ${opened.name}`} sheetTitle={opened.name} asPanel items={(openedOwn ? ownEditing : campaignEditing).menuFor(opened)} opened={menu} align={menu.align} onClose={() => setMenu(null)} />
      )}
      {campaignEditing.dialogs}
      {ownEditing.dialogs}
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
            line={parts([plural(p.tracks.length, 'track', 'tracks'), playlistMinutes(p) !== null && `${playlistMinutes(p)} min`])}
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
  const move = (from: number, to: number) => {
    if (to < 0 || to >= tracks.length) return;
    setTracks((list) => {
      const next = [...list];
      next.splice(to, 0, ...next.splice(from, 1));
      return next;
    });
  };
  const values = JSON.stringify([name, tracks.map((t) => t.assetId)]);
  const [opened] = useState(values);
  const unsaved = useUnsaved(values !== opened, onClose, { busy: saving });
  const hintId = useId();
  const dragged = useRef<number | null>(null);
  const [over, setOver] = useState<number | null>(null);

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
    <Modal mid
      open
      onClose={unsaved.close}
      title={playlist ? 'Edit playlist' : 'New playlist'}
      icon={ListMusic}
      closeDisabled={saving}
      fitViewport
      footer={
        <>
          <Button variant="soft" onClick={unsaved.close} disabled={saving}>Cancel</Button>
          <Button variant="soft-accent" onClick={save} loading={saving} disabled={!playlist && !name.trim() && tracks.length === 0}>{playlist ? 'Save' : 'Create'}</Button>
        </>
      }
    >
      {unsaved.dialog}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <Field label="Name" required>
          {(props) => <Input {...props} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Name of the playlist" />}
        </Field>

        <RowGroup title="In this playlist" count={tracks.length || undefined} className={NOTE_CENTRED}
          note={tracks.length === 0 ? 'Pick tracks from your audio below.' : 'In this order. Drag to change it.'}>
          <p id={hintId} className="sr-only">Drag by the grip, or use the arrow keys on it, to change the order.</p>
          {tracks.length > 0 && (
            <ol>
              {tracks.map((t, i) => (
                <Row
                  key={t.assetId}
                  as="li"
                  grip
                  onDragStart={(e) => { showRowWhileDraggedByGrip(e); dragged.current = i; }}
                  onDragOver={(e) => { e.preventDefault(); setOver(i); }}
                  onDrop={() => { if (dragged.current !== null) move(dragged.current, i); dragged.current = null; setOver(null); }}
                  onDragEnd={() => { dragged.current = null; setOver(null); }}
                  fill={over === i ? 'before:bg-brand/8' : undefined}
                  lead={(
                    <span className="flex items-center gap-3">
                      <Grip name={t.name} hintId={hintId} onStep={(step) => move(i, i + step)} />
                      <RingSymbol><Music /></RingSymbol>
                    </span>
                  )}
                  title={t.name}
                  line={t.durationSeconds ? formatTime(t.durationSeconds) : undefined}
                  trailing={<span className="-my-2 -mr-2 flex"><IconButton ghost icon={X} label={`Take ${t.name} out of the playlist`} onClick={() => setTracks((list) => list.filter((x) => x.assetId !== t.assetId))} /></span>}
                />
              ))}
            </ol>
          )}
        </RowGroup>

        <RowGroup title="Your audio" count={audio?.length || undefined}>
          {audio === null && !error && <p className="text-sm text-ink-muted">Loading audio</p>}
          {audio?.length === 0 && <p className="text-sm text-ink-muted">No audio yet. Upload tracks in the Library, as Audio.</p>}
          {audio?.map((a) => <PickRow key={a.id} name={a.name} label={a.name} on={chosen.has(a.id)} onToggle={() => toggle(a)} />)}
        </RowGroup>
        {error && <p className="text-sm text-danger-ink" role="alert">{error}</p>}
      </div>
    </Modal>
  );
}
