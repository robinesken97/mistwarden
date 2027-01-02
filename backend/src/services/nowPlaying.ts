// Added for Mistwarden on 2026-12-05.
// ============================================
// What the table is playing: one state per campaign, kept by the server
// ============================================
//
// Stored as Campaign.vibeSettings.atmosphereAudio, the ambient track's own
// key, extended: every reader of the playing track (the read rule, asset
// usage, export, import) keeps reading `assetId` there. The read
// rule also opens `nextAssetId`, so a player's browser may load the next
// track ahead for the crossfade, and nothing else.
//
// Each change is a compare-and-set on `version`: a GM's action retries on a
// clash, so the last one wins; a member's "track ended" report does not, so
// of several reports for one track only the first moves the table on, and a
// report for a version that has passed is ignored. Clients place themselves
// by `startedAt`, the server's clock, using the `serverNow` sent with the
// state, so a device's own clock does not matter.
//
// A YouTube video (source 'youtube', services/youtube.ts) plays in the same
// state with `videoId` set and `assetId` null: it names no file of this
// instance, so nothing above opens to anyone for it. While the instance has
// YouTube switched off, a stored video reads as nothing playing.
//
// The queue (Mistwarden): items to play before the playlist, each a track
// of this instance or a YouTube video, kept in the same state. Only the head
// item's file is named in `nextAssetId`, so the read rule opens the playing
// item and the next one and nothing further down; members are sent the
// queue without any asset ids, and without the titles of the GM's music unless
// the GM shows them (publicState). When the first queue item, a
// one-shot or a video takes over from a playlist, the playlist's place is
// kept in `resume`, and the table goes back there once nothing is left.
//
// A playlist belongs to a campaign or to a user (ownerUserId, Mistwarden):
// a user's own plays by reference in any campaign where its owner is the GM,
// and only for them (loadPlaylist), so every start path checks both.

import { randomUUID } from 'crypto';
import type { Server, Socket } from 'socket.io';
import type { Asset } from '@prisma/client';
import { prisma } from '../config/database';
import { readJsonObject } from '../utils/prisma-json';
import { canReadAsset } from './permissions';
import { HEX_COLOR_PATTERN } from '../utils/styleAllowlists';
import { WEATHER_NAMES } from '../utils/weather';
import { setSceneWeather } from './sceneWeather';
import { cleanTitle, isVideoId, youtubeEnabled } from './youtube';
import { RateLimiter } from '../websocket/shared';
import { bestEffort, campaignSockets } from '../websocket/utils';
import logger from '../utils/logger';

// 'vibe': a period's track, from before periods stopped playing music; kept so a stored state still reads.
export type NowPlayingSource = 'track' | 'playlist' | 'vibe' | 'youtube';
const SOURCES: readonly NowPlayingSource[] = ['track', 'playlist', 'vibe'];

/** A YouTube video to play, in the shape a queue of mixed sources can keep. */
export interface YouTubeItem { videoId: string; title: string }

/**
 * One item of the queue: a track (`assetId`) or a YouTube video (`videoId`), and who added it. `byPlayer`: a player
 * did, as their role was then, so its title is no secret of the GM's.
 */
export interface QueueItem { id: string; assetId: string | null; videoId: string | null; title: string; addedBy: string | null; byPlayer: boolean }

/** Where a playlist was when the queue, a one-shot or a video took over, and whose it was. */
export interface ResumePoint {
  playlistId: string;
  playlistName: string | null;
  trackId: string | null;
  order: string[];
  /** Seconds into the track. */
  offset: number;
  /** Who played it: the playlist is loaded as them again (mayPlayAsset). */
  setBy: string | null;
}

/** The longest the queue gets, and how many items one player may have in it. */
export const MAX_QUEUE = 50;
export const MAX_QUEUE_PER_PLAYER = 5;
/** A player's YouTube title is cut to this many characters. */
export const MAX_PLAYER_TITLE = 120;

export interface NowPlaying {
  version: number;
  /** The track playing (or paused); null when nothing is. */
  assetId: string | null;
  title: string | null;
  source: NowPlayingSource | null;
  /** The YouTube video playing (source 'youtube'); null otherwise. */
  videoId: string | null;
  playlistId: string | null;
  playlistName: string | null;
  /** The playlist track row playing, and the rows in play order (ids only, never asset ids). */
  trackId: string | null;
  order: string[];
  /** Where `trackId` is in `order`; -1 once it was taken out of the playlist. */
  trackIndex: number;
  /** The playlist plays in a shuffled order. */
  shuffle: boolean;
  /** The track after this one, which members may load ahead. */
  nextAssetId: string | null;
  /** Server time (ms) at which the track's start was, or would have been. */
  startedAt: number;
  /** Server time (ms) it was paused at; null while it plays. */
  pausedAt: number | null;
  /** Seconds, when known (a playlist track's, read by the GM's browser). */
  duration: number | null;
  volume: number;
  loop: boolean;
  crossfadeSeconds: number;
  setBy: string | null;
  /** The mood in force (its id and the map's tint), or none; its name stays with the GM. */
  mood: { id: string; hue: string } | null;
  /** What plays next, before the playlist (Mistwarden). */
  queue: QueueItem[];
  /** The item playing came from the queue. */
  fromQueue: boolean;
  /** The playlist to go back to once the queue is empty, or none. */
  resume: ResumePoint | null;
  /** The GM lets players add to the queue (off by default). */
  playersMayQueue: boolean;
  /** Members read the titles of what the GM plays and queues (off by default; publicState). */
  playersSeeTitles: boolean;
  /** The item playing was added to the queue by a player. Kept on the server. */
  byPlayer: boolean;
  /**
   * The version the item playing started at. A page's "track ended" from
   * then on counts, so an add or a move stored meanwhile does not lose it;
   * one from an earlier item does not.
   */
  playSince: number;
}

export const DEFAULT_CROSSFADE_SECONDS = 4;
export const MAX_CROSSFADE_SECONDS = 12;
/** How much earlier than its known duration a "track ended" may come (seek slack, a late tab). */
const EARLY_END_SLACK_SECONDS = 10;

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const finite = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function readMood(v: unknown): NowPlaying['mood'] {
  const m = v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  return m && typeof m.id === 'string' && typeof m.hue === 'string' && HEX_COLOR_PATTERN.test(m.hue) ? { id: m.id, hue: m.hue } : null;
}

const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((id): id is string => typeof id === 'string') : []);
const record = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

function readQueue(v: unknown): QueueItem[] {
  if (!Array.isArray(v)) return [];
  const items: QueueItem[] = [];
  for (const raw of v.slice(0, MAX_QUEUE)) {
    const x = record(raw);
    const id = str(x?.id);
    const videoId = isVideoId(x?.videoId) ? x.videoId : null;
    const assetId = videoId ? null : str(x?.assetId);
    if (!x || !id || !(assetId || videoId)) continue;
    items.push({ id, assetId, videoId, title: cleanTitle(x.title) ?? (videoId ? 'YouTube video' : 'Audio track'), addedBy: str(x.addedBy), byPlayer: x.byPlayer === true });
  }
  return items;
}

function readResume(v: unknown): ResumePoint | null {
  const r = record(v);
  const playlistId = str(r?.playlistId);
  if (!r || !playlistId) return null;
  return {
    playlistId, playlistName: str(r.playlistName), trackId: str(r.trackId), order: ids(r.order),
    offset: Math.max(0, finite(r.offset) ?? 0), setBy: str(r.setBy),
  };
}

/** The stored value read as a state; the older {assetId, volume, loop} reads as a single track. */
export function readNowPlaying(raw: unknown): NowPlaying {
  const a = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const videoId = !str(a.assetId) && a.source === 'youtube' && isVideoId(a.videoId) ? a.videoId : null;
  const assetId = videoId ? null : str(a.assetId);
  const read = finite(a.version);
  const version = read !== null && Number.isInteger(read) && read >= 0 ? read : 0;
  return {
    version,
    assetId,
    title: str(a.title),
    source: videoId ? 'youtube' : assetId ? (SOURCES.includes(a.source as NowPlayingSource) ? (a.source as NowPlayingSource) : 'track') : null,
    videoId,
    playlistId: str(a.playlistId),
    playlistName: str(a.playlistName),
    trackId: str(a.trackId),
    order: ids(a.order),
    trackIndex: Number.isInteger(a.trackIndex) ? (a.trackIndex as number) : 0,
    shuffle: a.shuffle === true,
    nextAssetId: str(a.nextAssetId),
    startedAt: finite(a.startedAt) ?? 0,
    pausedAt: finite(a.pausedAt),
    duration: (finite(a.duration) ?? 0) > 0 ? (a.duration as number) : null,
    volume: clamp(finite(a.volume) ?? 0.5, 0, 1),
    loop: a.loop !== false,
    crossfadeSeconds: clamp(Math.round(finite(a.crossfadeSeconds) ?? DEFAULT_CROSSFADE_SECONDS), 0, MAX_CROSSFADE_SECONDS),
    setBy: str(a.setBy),
    mood: readMood(a.mood),
    queue: readQueue(a.queue),
    fromQueue: a.fromQueue === true && !!(assetId || videoId),
    resume: readResume(a.resume),
    playersMayQueue: a.playersMayQueue === true,
    playersSeeTitles: a.playersSeeTitles === true,
    byPlayer: a.byPlayer === true,
    // State stored before playSince: only the current version counts, as it did.
    playSince: finite(a.playSince) ?? version,
  };
}

/** Nothing playing, keeping the table's volume, crossfade, version, mood, queue and the players' switches; the resume point goes. */
function stopped(cur: NowPlaying, setBy: string | null = cur.setBy): NowPlaying {
  return {
    version: cur.version, assetId: null, title: null, source: null, videoId: null, playlistId: null, playlistName: null,
    trackId: null, order: [], trackIndex: 0, shuffle: false, nextAssetId: null, startedAt: 0, pausedAt: null, duration: null,
    volume: cur.volume, loop: true, crossfadeSeconds: cur.crossfadeSeconds, setBy, mood: cur.mood,
    queue: cur.queue, fromQueue: false, resume: null, playersMayQueue: cur.playersMayQueue,
    playersSeeTitles: cur.playersSeeTitles, byPlayer: false, playSince: cur.playSince,
  };
}

/**
 * The next file members may load ahead: the queue's head (none for a
 * video), else the playlist's own next track; nothing before a hand-back to
 * a playlist, which starts mid-track.
 */
function withNext(s: NowPlaying): NowPlaying {
  if (s.queue.length > 0) return { ...s, nextAssetId: s.queue[0].assetId };
  return s.source === 'playlist' ? s : { ...s, nextAssetId: null };
}

interface Loaded {
  state: NowPlaying;
}

async function load(campaignId: string): Promise<Loaded | null> {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { vibeSettings: true } });
  if (!campaign) return null;
  const read = readNowPlaying(readJsonObject(campaign.vibeSettings)?.atmosphereAudio);
  const stored = youtubeEnabled() ? read : { ...read, queue: read.queue.filter((i) => !i.videoId) };
  return { state: stored.videoId && !youtubeEnabled() ? stopped(stored) : stored };
}

/**
 * Write `next` only while the stored version is still `expected`, with the
 * other keys of the column in `also` (a mood's weather) in the same statement.
 */
async function store(campaignId: string, expected: number, next: NowPlaying): Promise<boolean> {
  const written = await prisma.$executeRaw`
    UPDATE "Campaign"
    SET "vibeSettings" = jsonb_set(
          CASE WHEN jsonb_typeof("vibeSettings") = 'object' THEN "vibeSettings" ELSE '{}'::jsonb END,
          '{atmosphereAudio}', ${JSON.stringify(next)}::jsonb, true),
        "updatedAt" = NOW()
    WHERE id = ${campaignId}
      AND COALESCE(CASE WHEN jsonb_typeof("vibeSettings"->'atmosphereAudio'->'version') = 'number'
                        THEN ("vibeSettings"->'atmosphereAudio'->>'version')::numeric END, 0) = ${expected}::numeric`;
  return written === 1;
}

/**
 * The state as a member sees it: the queue and the resume point without file ids. While the GM's switch
 * (`playersSeeTitles`) is off, everyone else is sent no title of what the GM plays or has queued, nor the playlist's
 * name; a queued video of the GM's goes without its id too, which would name it. What players added stays readable.
 */
export function publicState(state: NowPlaying, isGM: boolean) {
  const { byPlayer, ...sent } = state;
  const hidden = !isGM && !state.playersSeeTitles;
  return {
    ...sent,
    title: hidden && !byPlayer ? null : state.title,
    playlistName: hidden ? null : state.playlistName,
    queue: state.queue.map((i) => ({
      id: i.id, addedBy: i.addedBy, ...(hidden && !i.byPlayer ? { videoId: null, title: null } : { videoId: i.videoId, title: i.title }),
    })),
    resume: state.resume && { playlistId: state.resume.playlistId, playlistName: hidden ? null : state.resume.playlistName },
  };
}

/** What a member is sent: the state as they see it and the server's clock. */
export function statePayload(state: NowPlaying, isGM: boolean) {
  return { state: publicState(state, isGM), serverNow: Date.now() };
}

/** A campaign's vibe settings as this member is sent them: the GM's as stored, anyone else's with the music as publicState has it. */
export function vibeSettingsFor<T>(vibeSettings: T, isGM: boolean): T {
  const settings = record(vibeSettings);
  if (isGM || !settings || !record(settings.atmosphereAudio)) return vibeSettings;
  return { ...settings, atmosphereAudio: publicState(readNowPlaying(settings.atmosphereAudio), false) } as T;
}

/** Run `send` for every socket of the campaign, with whether it is the GM's: what is sent differs by role. */
export async function sendByRole(io: Server, campaignId: string, send: (socket: Pick<Socket, 'emit'>, isGM: boolean) => void): Promise<void> {
  for (const s of await campaignSockets(io, campaignId)) send(s as unknown as Pick<Socket, 'emit'>, (s as unknown as { role?: string }).role === 'GM');
}

/**
 * Whether this audio file's name is kept from the reader: a campaign where they are not the GM plays it, or has it
 * next, by the GM's choice and with the titles switched off. Never the uploader's own, nor an admin's.
 */
export async function trackNameHidden(asset: Pick<Asset, 'id' | 'type' | 'uploadedById'>, userId: string, isAdmin: boolean): Promise<boolean> {
  if (asset.type !== 'AUDIO' || isAdmin || asset.uploadedById === userId) return false;
  return (await playedForMember(asset.id, userId)).some((c) => c.nameHidden);
}

/** The campaigns where this user is a member and no GM that play this audio file or have it next, and whether its name is kept from them there. */
async function playedForMember(assetId: string, userId: string): Promise<Array<{ id: string; nameHidden: boolean }>> {
  const campaigns = await prisma.campaign.findMany({
    where: {
      memberships: { some: { userId, role: { not: 'GM' } } },
      OR: ['assetId', 'nextAssetId'].map((key) => ({ vibeSettings: { path: ['atmosphereAudio', key], equals: assetId } })),
    },
    select: { id: true, vibeSettings: true },
  });
  return campaigns.map((c) => {
    const s = readNowPlaying(readJsonObject(c.vibeSettings)?.atmosphereAudio);
    const nameHidden = !s.playersSeeTitles
      && ((s.assetId === assetId && !s.byPlayer) || (s.nextAssetId === assetId && !(s.queue[0]?.assetId === assetId && s.queue[0].byPlayer)));
    return { id: c.id, nameHidden };
  });
}

/** Whether the state names something to play: a track, or a YouTube video. */
const hasItem = (s: NowPlaying): boolean => !!(s.assetId || s.videoId);

async function announce(io: Server, campaignId: string, state: NowPlaying): Promise<void> {
  await bestEffort('atmosphere.state', () => sendByRole(io, campaignId, (s, isGM) => s.emit('atmosphere.state', statePayload(state, isGM))));
  // The older event, for clients that read only the track (PR-era pill, tools).
  io.to(campaignId).emit('atmosphere.audio.updated', {
    assetId: state.assetId,
    audioUrl: state.assetId ? `/api/assets/audio/${state.assetId}` : null,
    volume: state.volume,
    loop: state.loop,
    setBy: state.setBy,
    timestamp: new Date().toISOString(),
  });
}

type Change = (cur: NowPlaying, ctx: { now: number }) => Promise<NowPlaying | null>;

/** A change that lost every try to other writes: not "nothing to do", which is null. */
export class TableBusyError extends Error {
  constructor(campaignId: string, attempts: number) {
    super('The table changed meanwhile; try again');
    logger.warn('atmosphere change gave up after clashing writes', { campaignId, attempts });
  }
}

/** `next` as stored after `cur`: its next file, the version after, and playSince moved when an item starts anew. */
function nextVersion(cur: NowPlaying, next: NowPlaying): NowPlaying {
  const version = cur.version + 1;
  const same = next.assetId === cur.assetId && next.videoId === cur.videoId;
  // Volume, the queue, a pause, a resume: the same item plays on.
  const samePlay = same && (next.startedAt === cur.startedAt || (cur.pausedAt !== null && next.pausedAt === null && next.trackId === cur.trackId));
  return { ...withNext(next), version, playSince: samePlay ? cur.playSince : version };
}

/**
 * Read the state, apply `change`, and store and announce what it returns
 * (null: nothing to do). A clash with another write retries `attempts` times,
 * then throws TableBusyError.
 */
async function changeNowPlaying(io: Server, campaignId: string, change: Change, attempts = 3): Promise<NowPlaying | null> {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const loaded = await load(campaignId);
    if (!loaded) return null;
    const next = await change(loaded.state, { now: Date.now() });
    if (!next) return null;
    const stored = nextVersion(loaded.state, next);
    if (await store(campaignId, loaded.state.version, stored)) {
      await announce(io, campaignId, stored);
      return stored;
    }
  }
  throw new TableBusyError(campaignId, attempts);
}

/** A change answered as an outcome: one that ran out of tries is refused, not reported as done. */
async function outcome(change: Promise<NowPlaying | null>): Promise<ControlOutcome> {
  try {
    return { ok: true, state: await change };
  } catch (error) {
    if (error instanceof TableBusyError) return refuse(error.message);
    throw error;
  }
}

/** The state as it stands, as the GM sees it (for REST and the tools). */
export async function readTableMusic(campaignId: string) {
  const loaded = await load(campaignId);
  return loaded && publicState(loaded.state, true);
}

/** Send one socket the state as it stands, as its member sees it, with the server's clock. */
export async function sendNowPlaying(socket: Pick<Socket, 'emit'> & { role?: string }, campaignId: string): Promise<void> {
  const loaded = await load(campaignId);
  if (loaded) socket.emit('atmosphere.state', statePayload(loaded.state, socket.role === 'GM'));
}

type AssetFacts = Pick<Asset, 'id' | 'name' | 'type' | 'scope' | 'uploadedById' | 'campaignId'>;

/**
 * Whether `userId` may play this asset for the campaign's table: an audio
 * asset of this campaign or none, that they may read. Never as an admin:
 * playing it opens it to everyone at the table.
 */
export async function mayPlayAsset(campaignId: string, asset: AssetFacts | null, userId: string): Promise<boolean> {
  return !!asset
    && asset.type === 'AUDIO'
    && !(asset.scope === 'CAMPAIGN' && asset.campaignId !== campaignId)
    && (await canReadAsset(asset, userId, false));
}

/**
 * Whether `userId` may put this track on, in the queue or in a playlist: one they may play, whose name is not kept from
 * them. Stored there it is named as theirs, which would tell a player the title of what their DM plays, here or, for
 * someone who runs this campaign, at a table where they are a player. The server library names its tracks to everyone, so
 * a GM keeps the use of them whatever another table plays.
 */
export async function mayAddTrack(campaignId: string, asset: AssetFacts | null, userId: string, isGM: boolean): Promise<boolean> {
  if (!asset) return false;
  // The campaign's own sound is its GM's to read, and a player's while it is on or next (canReadAsset): the campaigns that play it say both.
  if (asset.type === 'AUDIO' && asset.scope === 'CAMPAIGN' && asset.campaignId === campaignId && asset.uploadedById !== userId) {
    const played = await playedForMember(asset.id, userId);
    return (isGM || played.some((c) => c.id === campaignId)) && !played.some((c) => c.nameHidden);
  }
  if (!(await mayPlayAsset(campaignId, asset, userId))) return false;
  return (isGM && asset.scope === 'GLOBAL') || !(await trackNameHidden(asset, userId, false));
}

// ── Playlists ─────────────────────────────────────────────────────

interface PlayableTrack { id: string; assetId: string; name: string; durationSeconds: number | null }
interface PlayablePlaylist { id: string; name: string; shuffle: boolean; tracks: PlayableTrack[] }

/**
 * A playlist of the campaign, or `userId`'s own while they are the
 * campaign's GM, with the tracks they may play, in their order.
 */
async function loadPlaylist(campaignId: string, playlistId: string | null, userId: string | null): Promise<PlayablePlaylist | null> {
  if (!playlistId || !userId) return null;
  const playlist = await prisma.atmospherePlaylist.findFirst({
    where: {
      id: playlistId,
      OR: [{ campaignId }, { ownerUserId: userId, ownerUser: { campaignMemberships: { some: { campaignId, role: 'GM' } } } }],
    },
    include: { tracks: { orderBy: [{ position: 'asc' }, { id: 'asc' }], include: { asset: true } } },
  });
  if (!playlist) return null;
  const tracks: PlayableTrack[] = [];
  for (const t of playlist.tracks) {
    if (await mayPlayAsset(campaignId, t.asset, userId)) {
      tracks.push({ id: t.id, assetId: t.assetId, name: t.asset.name, durationSeconds: t.durationSeconds });
    }
  }
  return { id: playlist.id, name: playlist.name, shuffle: playlist.shuffle, tracks };
}

/** The play order: the playlist's, or shuffled with `first` kept first. */
export function playOrder(trackIds: string[], shuffle: boolean, first: string | null = null, random = Math.random): string[] {
  if (!shuffle) return [...trackIds];
  const order = [...trackIds];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const at = first ? order.indexOf(first) : -1;
  if (at > 0) order.unshift(...order.splice(at, 1));
  return order;
}

/**
 * The state playing `order[index]` of the playlist (wrapping round), from
 * `startedAt`. Rows no longer in the playlist are left out of the order.
 * Null when nothing in it can be played.
 */
function playlistState(base: NowPlaying, playlist: PlayablePlaylist, order: string[], index: number, startedAt: number): NowPlaying | null {
  const byId = new Map(playlist.tracks.map((t) => [t.id, t]));
  const kept = order.filter((id) => byId.has(id));
  if (kept.length === 0) return null;
  const i = ((index % kept.length) + kept.length) % kept.length;
  const track = byId.get(kept[i])!;
  const next = byId.get(kept[(i + 1) % kept.length])!;
  return {
    ...base,
    assetId: track.assetId,
    title: track.name,
    source: 'playlist',
    videoId: null,
    playlistId: playlist.id,
    playlistName: playlist.name,
    trackId: track.id,
    order: kept,
    trackIndex: i,
    shuffle: playlist.shuffle,
    nextAssetId: next.assetId,
    startedAt,
    pausedAt: null,
    duration: track.durationSeconds,
    loop: false,
  };
}

/** The playlist's order with the rows gone from it dropped, and where the playing row is in it. */
function keptPosition(cur: NowPlaying, playlist: PlayablePlaylist): { order: string[]; at: number } {
  const ids = new Set(playlist.tracks.map((t) => t.id));
  const order = cur.order.filter((id) => ids.has(id));
  for (const t of playlist.tracks) if (!order.includes(t.id)) order.push(t.id);
  return { order, at: cur.trackId ? order.indexOf(cur.trackId) : -1 };
}

// ── The queue and the hand-back ───────────────────────────────────

/** The place to come back to when something takes over from `cur`: the playlist playing (as of `at`), or the one already kept. */
function resumeFrom(cur: NowPlaying, at: number): ResumePoint | null {
  if (cur.source !== 'playlist' || !cur.playlistId || !hasItem(cur)) return cur.resume;
  return {
    playlistId: cur.playlistId, playlistName: cur.playlistName, trackId: cur.trackId, order: cur.order,
    offset: Math.max(0, ((cur.pausedAt ?? at) - cur.startedAt) / 1000), setBy: cur.setBy,
  };
}

/** The state playing a queue item from `startedAt`, with `rest` left in the queue. */
function queueState(base: NowPlaying, item: QueueItem, rest: QueueItem[], startedAt: number): NowPlaying {
  const playing = item.videoId
    ? youtubeState(base, { videoId: item.videoId, title: item.title }, startedAt)
    : { ...base, assetId: item.assetId, title: item.title, source: 'track' as const, videoId: null, startedAt, pausedAt: null, duration: null, loop: false };
  return { ...playing, queue: rest, fromQueue: true, byPlayer: item.byPlayer, setBy: item.addedBy ?? base.setBy };
}

/** The first item of the queue that can still be played (its file still there and readable by whoever added it), and what follows it. */
async function nextPlayable(campaignId: string, queue: QueueItem[]): Promise<{ item: QueueItem; rest: QueueItem[] } | null> {
  for (let i = 0; i < queue.length; i++) {
    const item = queue[i];
    const ok = item.videoId
      ? youtubeEnabled()
      : !!item.addedBy && (await mayPlayAsset(campaignId, await prisma.asset.findUnique({ where: { id: item.assetId! } }), item.addedBy));
    if (ok) return { item, rest: queue.slice(i + 1) };
  }
  return null;
}

/** The kept playlist again, at its track and offset; null when it or every track of it is gone. */
async function resumed(campaignId: string, cur: NowPlaying, resume: ResumePoint, now: number): Promise<NowPlaying | null> {
  const playlist = await loadPlaylist(campaignId, resume.playlistId, resume.setBy);
  if (!playlist) return null;
  const { order, at } = keptPosition({ ...cur, order: resume.order, trackId: resume.trackId }, playlist);
  const offset = at >= 0 ? resume.offset : 0;
  return playlistState({ ...stopped(cur), setBy: resume.setBy }, playlist, order, Math.max(at, 0), now - offset * 1000);
}

/**
 * What plays after the current item: the queue's next item, else the
 * playlist kept in `resume`, else quiet. A playlist that is playing goes on
 * to its next track unless the queue has something, which then plays first
 * and the playlist resumes at that next track. `ended`: the item played to
 * its end, so the next one began fading in a crossfade ago, if it was the
 * one members loaded ahead.
 */
async function advance(campaignId: string, cur: NowPlaying, now: number, by: string | null, ended: boolean): Promise<NowPlaying> {
  const startFor = (assetId: string | null) => (ended && assetId && assetId === cur.nextAssetId ? now - cur.crossfadeSeconds * 1000 : now);
  let resume = cur.resume;
  if (cur.source === 'playlist') {
    const playlist = await loadPlaylist(campaignId, cur.playlistId, by);
    let following: NowPlaying | null = null;
    if (playlist) {
      const { order, at } = keptPosition(cur, playlist);
      following = playlistState({ ...cur, setBy: by }, playlist, order, at + 1, now);
    }
    if (cur.queue.length === 0) return following ? { ...following, startedAt: startFor(following.assetId) } : stopped(cur, by);
    resume = following && resumeFrom(following, following.startedAt);
  }
  const next = await nextPlayable(campaignId, cur.queue);
  if (next) return queueState({ ...stopped(cur, by), resume }, next.item, next.rest, startFor(next.item.assetId));
  const back = resume && (await resumed(campaignId, { ...cur, queue: [] }, resume, now));
  return back ?? stopped({ ...cur, queue: [] }, by);
}

export type QueueRequest =
  | { action: 'add'; assetId?: unknown; videoId?: unknown; title?: unknown; at?: unknown }
  | { action: 'remove'; itemId?: unknown }
  | { action: 'move'; itemId?: unknown; toIndex?: unknown }
  | { action: 'players' | 'titles'; value?: unknown };

/** Players' queue adds, per user: a few a minute (the GM's are not counted). */
const playerAdds = new RateLimiter();
const PLAYER_ADDS_PER_MINUTE = 6;

const refuse = (message: string): ControlOutcome => ({ ok: false, message });

/**
 * Tries for a queue write that clashes with others: every round one writer
 * wins, so a GM taking several items out in quick taps and players adding at
 * once all land.
 */
const QUEUE_ATTEMPTS = 10;

/**
 * Work the queue: add (anyone the switch allows), remove (the GM any item, a
 * player their own while the switch is on), move and the
 * switches, players may add and players see titles (the GM).
 * An add while nothing plays starts the item at once; otherwise it waits
 * for the end of what plays (or Next), and a playlist goes on at its next
 * track once the queue is empty.
 */
export async function changeQueue(io: Server, campaignId: string, userId: string, isGM: boolean, req: QueueRequest): Promise<ControlOutcome> {
  const current = (await load(campaignId))?.state;
  if (!current) return refuse('Campaign not found');
  const closed = !isGM && !current.playersMayQueue;

  if (req.action === 'players' || req.action === 'titles') {
    if (!isGM) return refuse(req.action === 'players' ? 'Only the DM can open the queue to players' : 'Only the DM can show players the titles');
    if (typeof req.value !== 'boolean') return refuse('value must be true or false');
    const value = req.value;
    const key = req.action === 'players' ? 'playersMayQueue' : 'playersSeeTitles';
    return outcome(changeNowPlaying(io, campaignId, async (cur) => (cur[key] === value ? null : { ...cur, [key]: value }), QUEUE_ATTEMPTS));
  }

  if (req.action === 'move') {
    if (!isGM) return refuse('Only the DM can reorder the queue');
    const { itemId, toIndex } = req;
    if (typeof itemId !== 'string' || !Number.isInteger(toIndex)) return refuse('itemId and toIndex are required');
    return outcome(changeNowPlaying(io, campaignId, async (cur) => {
      const from = cur.queue.findIndex((i) => i.id === itemId);
      const to = clamp(toIndex as number, 0, cur.queue.length - 1);
      if (from === -1 || from === to) return null;
      const queue = [...cur.queue];
      queue.splice(to, 0, ...queue.splice(from, 1));
      return { ...cur, queue };
    }, QUEUE_ATTEMPTS));
  }

  if (req.action === 'remove') {
    if (closed) return refuse('The DM has not opened the queue to players');
    const { itemId } = req;
    if (typeof itemId !== 'string') return refuse('itemId is required');
    const item = current.queue.find((i) => i.id === itemId);
    if (!item) return { ok: true, state: null };
    if (!isGM && item.addedBy !== userId) return refuse('You can only take out what you added');
    return outcome(changeNowPlaying(io, campaignId, async (cur) => {
      if (!cur.queue.some((i) => i.id === itemId)) return null;
      const queue = cur.queue.filter((i) => i.id !== itemId);
      // The playlist's own next track is members' to load ahead again.
      if (queue.length === 0 && cur.source === 'playlist') {
        const playlist = await loadPlaylist(campaignId, cur.playlistId, cur.setBy);
        const { order, at } = playlist ? keptPosition(cur, playlist) : { order: [], at: -1 };
        const following = playlist && playlistState(cur, playlist, order, at + 1, cur.startedAt);
        return { ...cur, queue, nextAssetId: following?.assetId ?? null };
      }
      return { ...cur, queue };
    }, QUEUE_ATTEMPTS));
  }

  if (req.action !== 'add') return refuse('Unknown queue action');
  if (closed) return refuse('The DM has not opened the queue to players');
  if (req.at !== undefined && req.at !== 'next' && req.at !== 'end') return refuse("at must be 'next' or 'end'");
  let item: QueueItem;
  if (req.videoId !== undefined) {
    if (!youtubeEnabled()) return refuse('YouTube is switched off on this server');
    if (!isVideoId(req.videoId)) return refuse('That is not a YouTube video id');
    const title = cleanTitle(req.title);
    item = { id: randomUUID(), assetId: null, videoId: req.videoId, title: (isGM ? title : title?.slice(0, MAX_PLAYER_TITLE).trim()) || 'YouTube video', addedBy: userId, byPlayer: !isGM };
  } else {
    const asset = typeof req.assetId === 'string' ? await prisma.asset.findUnique({ where: { id: req.assetId } }).catch(() => null) : null;
    if (!(await mayAddTrack(campaignId, asset, userId, isGM))) return refuse('Audio asset not found');
    item = { id: randomUUID(), assetId: asset!.id, videoId: null, title: asset!.name, addedBy: userId, byPlayer: !isGM };
  }
  if (current.queue.length >= MAX_QUEUE) return refuse(`The queue holds at most ${MAX_QUEUE} items`);
  if (!isGM && current.queue.filter((i) => i.addedBy === userId).length >= MAX_QUEUE_PER_PLAYER) {
    return refuse(`You can have at most ${MAX_QUEUE_PER_PLAYER} items in the queue`);
  }
  if (!isGM && !playerAdds.check(`${campaignId}:${userId}`, PLAYER_ADDS_PER_MINUTE, 60_000)) {
    return refuse('You are adding too fast. Wait a minute, then try again.');
  }

  const added = await outcome(changeNowPlaying(io, campaignId, async (cur, { now }) => {
    if (cur.queue.length >= MAX_QUEUE) return null;
    if (!isGM && cur.queue.filter((i) => i.addedBy === userId).length >= MAX_QUEUE_PER_PLAYER) return null;
    const queue = req.at === 'next' ? [item, ...cur.queue] : [...cur.queue, item];
    // Nothing cuts what plays: the queue follows at its end (or at Next).
    if (hasItem(cur)) return { ...cur, queue };
    return queueState(stopped(cur), queue[0], queue.slice(1), now);
  }, QUEUE_ATTEMPTS));
  if (!added.ok) return added;
  if (!added.state) return refuse('The queue changed meanwhile; try again');
  logger.info('atmosphere queue add', { campaignId, userId, kind: item.videoId ? 'youtube' : 'audio' });
  return added;
}

// ── The actions ───────────────────────────────────────────────────

export type ControlAction = 'pause' | 'resume' | 'next' | 'previous' | 'volume' | 'crossfade' | 'shuffle' | 'stop' | 'seek';

/** `notice`: done, with something the GM should know (a mood whose music was not theirs to play). */
export type ControlOutcome = { ok: true; state: NowPlaying | null; notice?: string } | { ok: false; message: string };

/** Start a playlist from its first track (in its play order). */
export async function playPlaylist(io: Server, campaignId: string, userId: string, playlistId: string): Promise<ControlOutcome> {
  const playlist = await loadPlaylist(campaignId, playlistId, userId);
  if (!playlist) return { ok: false, message: 'Playlist not found' };
  if (playlist.tracks.length === 0) return { ok: false, message: 'This playlist has no track you can play' };
  const played = await outcome(changeNowPlaying(io, campaignId, async (cur, { now }) =>
    playlistState({ ...stopped(cur), setBy: userId }, playlist, playOrder(playlist.tracks.map((t) => t.id), playlist.shuffle), 0, now)));
  logger.info('atmosphere playlist played', { campaignId, playlistId, userId });
  return played;
}

/** One of the GM's controls; `value` is the volume (0 to 1), crossfade seconds, shuffle on/off, or seconds to seek to. */
export async function controlNowPlaying(io: Server, campaignId: string, userId: string, action: ControlAction, value?: unknown): Promise<ControlOutcome> {
  if (action === 'volume' && finite(value) === null) return { ok: false, message: 'volume must be a number from 0 to 1' };
  if (action === 'crossfade' && finite(value) === null) return { ok: false, message: `crossfade must be 0 to ${MAX_CROSSFADE_SECONDS} seconds` };
  if (action === 'shuffle' && typeof value !== 'boolean') return { ok: false, message: 'shuffle must be true or false' };
  if (action === 'seek' && finite(value) === null) return { ok: false, message: 'seek must be a number of seconds' };

  if (action === 'shuffle') {
    const playing = (await load(campaignId))?.state;
    if (playing?.source !== 'playlist' || !playing.playlistId) return { ok: true, state: null };
    // The campaign's playlist, or the GM's own, which other campaigns may be playing too.
    const { count } = await prisma.atmospherePlaylist.updateMany({
      where: { id: playing.playlistId, OR: [{ campaignId }, { ownerUserId: userId }] },
      data: { shuffle: value as boolean },
    });
    // Left playing by a GM handover: another GM's own, theirs to change.
    if (count === 0) return { ok: false, message: 'This playlist is another DM\'s own; only they can turn its shuffle on or off' };
    const here = await outcome(reorderPlaylist(io, campaignId, playing.playlistId, userId));
    await playlistChanged(io, playing.playlistId, userId, campaignId);
    return here;
  }

  return outcome(changeNowPlaying(io, campaignId, async (cur, { now }) => {
    const mine = { ...cur, setBy: userId };
    switch (action) {
      case 'volume':
        return { ...mine, volume: clamp(value as number, 0, 1) };
      case 'crossfade':
        return { ...mine, crossfadeSeconds: clamp(Math.round(value as number), 0, MAX_CROSSFADE_SECONDS) };
      case 'pause':
        return hasItem(cur) && cur.pausedAt === null ? { ...mine, pausedAt: now } : null;
      case 'seek': {
        // The same item from another point: playing or paused, it stays so; a new
        // startedAt also moves playSince, so an "ended" sent before the seek is ignored.
        if (!hasItem(cur)) return null;
        const at = clamp(value as number, 0, cur.duration ?? Infinity);
        return { ...mine, startedAt: (cur.pausedAt ?? now) - at * 1000 };
      }
      case 'resume':
        return hasItem(cur) && cur.pausedAt !== null ? { ...mine, startedAt: now - (cur.pausedAt - cur.startedAt), pausedAt: null } : null;
      case 'next':
        // Nothing playing with a queue waiting (after a stop): the queue starts.
        if (!hasItem(cur)) return cur.queue.length > 0 ? advance(campaignId, cur, now, userId, false) : null;
        // A looping track with nothing after it plays on, as before the queue.
        if (cur.source !== 'playlist' && cur.loop && cur.queue.length === 0 && !cur.resume) return null;
        return advance(campaignId, mine, now, userId, false);
      case 'previous': {
        if (!hasItem(cur)) return null;
        if (cur.source === 'playlist') {
          const playlist = await loadPlaylist(campaignId, cur.playlistId, userId);
          if (!playlist) return stopped(cur, userId);
          const { order, at } = keptPosition(cur, playlist);
          return playlistState(mine, playlist, order, Math.max(at, 0) - 1, now) ?? stopped(cur, userId);
        }
        // A single track or video starts again.
        return { ...mine, startedAt: now, pausedAt: null };
      }
      case 'stop':
        // Stop and clear the queue: quiet as after a deleted playlist, with
        // nothing waiting; the mood, volume and the players' switches stay.
        return hasItem(cur) || cur.queue.length > 0 ? { ...stopped(cur, userId), queue: [] } : null;
    }
  }));
}

/**
 * Rebuild the play order of a playlist that is playing, after its tracks or
 * its shuffle changed: the playing track plays on, first in a shuffled order
 * or where it stands in the list; one taken out plays to its end. `userId`
 * null: as whoever played it (an asset deleted by someone else).
 */
export async function reorderPlaylist(io: Server, campaignId: string, playlistId: string, userId: string | null): Promise<NowPlaying | null> {
  return changeNowPlaying(io, campaignId, async (cur) => {
    if (cur.source !== 'playlist' || cur.playlistId !== playlistId) return null;
    const by = userId ?? cur.setBy;
    const playlist = await loadPlaylist(campaignId, playlistId, by);
    if (!playlist || playlist.tracks.length === 0) return stopped(cur, by);
    // Replacing the tracks makes new rows, so the playing one is found by its file too.
    const current = playlist.tracks.find((t) => t.id === cur.trackId) ?? playlist.tracks.find((t) => t.assetId === cur.assetId);
    const order = playOrder(playlist.tracks.map((t) => t.id), playlist.shuffle, current?.id ?? null);
    const at = current ? order.indexOf(current.id) : -1;
    const next = playlist.tracks.find((t) => t.id === order[(at + 1) % order.length])!;
    return {
      ...cur, setBy: by, playlistName: playlist.name, trackId: current?.id ?? cur.trackId,
      order, trackIndex: at, shuffle: playlist.shuffle, nextAssetId: next.assetId,
    };
  });
}

// ── Moods ─────────────────────────────────────────────────────────

/**
 * Put a mood of the campaign in force: its tint, its weather on the scene the
 * table is on, and its playlist from the start (one already playing goes on where it is).
 * A mood without a playlist, or with none of its tracks playable, leaves the
 * music as it is. Every member is sent atmosphere.state and the weather.
 */
export async function activateMood(io: Server, campaignId: string, userId: string, moodId: string): Promise<ControlOutcome> {
  const mood = await prisma.atmosphereMood.findFirst({ where: { id: moodId, campaignId } });
  if (!mood) return { ok: false, message: 'Mood not found' };
  const effect = WEATHER_NAMES.find((name) => name === mood.effect) ?? null;
  const playlist = await loadPlaylist(campaignId, mood.playlistId, userId);
  const playable = playlist && playlist.tracks.length > 0 ? playlist : null;
  // A user's own playlist plays only for them (a GM since handed over, or a second GM from an older version).
  const notTheirs = !playlist && !!mood.playlistId
    && !!(await prisma.atmospherePlaylist.findFirst({ where: { id: mood.playlistId, ownerUserId: { not: null } }, select: { id: true } }));
  const notices = notTheirs ? [`${mood.name} is in force without its music: its playlist is another DM's own.`] : [];
  for (let attempt = 0; attempt < 3; attempt++) {
    const loaded = await load(campaignId);
    if (!loaded) return { ok: false, message: 'Campaign not found' };
    const cur = loaded.state;
    const mine: NowPlaying = { ...cur, setBy: userId, mood: { id: mood.id, hue: mood.hue } };
    // Its playlist playing, or kept to come back to after the queue, goes on as it is.
    const fresh = playable && !(cur.source === 'playlist' && cur.playlistId === playable.id) && cur.resume?.playlistId !== playable.id
      ? playlistState({ ...stopped(mine, userId) }, playable, playOrder(playable.tracks.map((t) => t.id), playable.shuffle), 0, Date.now())
      : null;
    const stored = nextVersion(cur, fresh ?? mine);
    if (await store(campaignId, cur.version, stored)) {
      await announce(io, campaignId, stored);
      try {
        // Two moods at once: the weather is the one's whose tint and music are in force, whichever gets the map's turn last.
        const set = await setSceneWeather(io, campaignId, effect, async () => {
          const inForce = (await load(campaignId))?.state.mood;
          return !!inForce && inForce.id !== mood.id;
        });
        if (!set && effect) notices.push(`${mood.name} is in force without its weather: show a scene to the table first.`);
      } catch (err) {
        logger.warn('the weather of a mood failed; the mood stands', { err, campaignId, moodId });
        notices.push(`${mood.name} is in force, but its weather could not be set. Choose the weather by hand.`);
      }
      logger.info('atmosphere mood activated', { campaignId, moodId, userId });
      return { ok: true, state: stored, ...(notices.length > 0 && { notice: notices.join(' ') }) };
    }
  }
  return { ok: false, message: 'The table changed meanwhile; try again' };
}

/**
 * The mood in force changed its tint (`hue`) or ended (null). `moodId`
 * limits it to that mood; without it, whichever is in force ends (the GM's
 * "end mood" control).
 */
export async function retintMood(io: Server, campaignId: string, userId: string, moodId: string | null, hue: string | null): Promise<NowPlaying | null> {
  return changeNowPlaying(io, campaignId, async (cur) => {
    if (!cur.mood || (moodId !== null && cur.mood.id !== moodId)) return null;
    if (hue === cur.mood.hue) return null;
    return { ...cur, setBy: userId, mood: hue ? { id: cur.mood.id, hue } : null };
  });
}

/** A playlist was deleted: if it was playing, the table goes quiet. */
export async function playlistDeleted(io: Server, campaignId: string, playlistId: string, userId: string): Promise<void> {
  await changeNowPlaying(io, campaignId, async (cur) =>
    cur.source === 'playlist' && cur.playlistId === playlistId ? stopped(cur, userId) : null);
}

/** The campaigns playing this playlist now (a user's own may play in several). */
export async function campaignsPlaying(playlistId: string): Promise<string[]> {
  const found = await prisma.campaign.findMany({
    where: { vibeSettings: { path: ['atmosphereAudio', 'playlistId'], equals: playlistId } },
    select: { id: true },
  });
  return found.map((c) => c.id);
}

/**
 * Run `each` for every campaign playing the playlist (but `except`), as a
 * change made outside any one campaign (the Dashboard, the Library) does:
 * one that keeps clashing is logged and the others still go.
 */
async function everywherePlaying(playlistId: string, except: string | null, each: (campaignId: string) => Promise<unknown>): Promise<void> {
  for (const campaignId of await campaignsPlaying(playlistId)) {
    if (campaignId === except) continue;
    await each(campaignId).catch((error) => {
      if (!(error instanceof TableBusyError)) logger.error('atmosphere playlist change not applied', { err: error, campaignId, playlistId });
    });
  }
}

/** A playlist's tracks or shuffle changed: every campaign playing it takes the new order (`userId` null: as whoever played it). */
export function playlistChanged(io: Server, playlistId: string, userId: string | null, except: string | null = null): Promise<void> {
  return everywherePlaying(playlistId, except, (campaignId) => reorderPlaylist(io, campaignId, playlistId, userId));
}

/** A playlist was deleted: every campaign playing it goes quiet. */
export function playlistDeletedEverywhere(io: Server, playlistId: string, userId: string): Promise<void> {
  return everywherePlaying(playlistId, null, (campaignId) => playlistDeleted(io, campaignId, playlistId, userId));
}

/**
 * A member's player reached the end of a track. Acted on only when it names
 * the track the table is on, at a version since that play began (playSince:
 * an add or a move meanwhile does not lose it), the track is playing, and it
 * is not far earlier than the track's known length. The first report moves
 * the table on, which starts a new play, so duplicates and stale reports,
 * retried or not, change nothing. What plays next is advance()'s: the
 * queue first, then a playlist's next track or the playlist kept to come
 * back to, starting `crossfade` seconds ago where the players began fading
 * it in that long before the end; else quiet.
 */
export async function trackEnded(io: Server, campaignId: string, report: { version: unknown; assetId: unknown; videoId?: unknown }): Promise<NowPlaying | null> {
  return changeNowPlaying(io, campaignId, async (cur, { now }) => {
    const named = cur.videoId ? report.videoId === cur.videoId : report.assetId === cur.assetId;
    const ofThisPlay = typeof report.version === 'number' && report.version >= cur.playSince && report.version <= cur.version;
    if (!ofThisPlay || !named || !hasItem(cur) || cur.pausedAt !== null) return null;
    if (cur.duration !== null && (now - cur.startedAt) / 1000 < cur.duration - EARLY_END_SLACK_SECONDS) return null;
    if (cur.source === 'playlist' || ((cur.source === 'track' || cur.source === 'youtube') && !cur.loop)) {
      return advance(campaignId, cur, now, cur.setBy, true);
    }
    return null;
  }, 3);
}

/**
 * Play a YouTube video for the table, from its start, once; at its end the
 * queue plays, or the playlist it took over from resumes, or the table goes quiet. Refused while the instance
 * has YouTube switched off, and for anything but a checked id.
 */
export async function playYouTube(io: Server, campaignId: string, userId: string, item: { videoId: unknown; title: unknown }): Promise<ControlOutcome> {
  if (!youtubeEnabled()) return { ok: false, message: 'YouTube is switched off on this server' };
  if (!isVideoId(item.videoId)) return { ok: false, message: 'That is not a YouTube video id' };
  const video: YouTubeItem = { videoId: item.videoId, title: cleanTitle(item.title) ?? 'YouTube video' };
  const played = await outcome(changeNowPlaying(io, campaignId, async (cur, { now }) =>
    youtubeState({ ...stopped(cur, userId), resume: resumeFrom(cur, now) }, video, now)));
  logger.info('atmosphere youtube played', { campaignId, videoId: video.videoId, userId });
  return played;
}

/** The state playing `item` from `startedAt`, once (a queue starts its YouTube items with this too). */
export function youtubeState(base: NowPlaying, item: YouTubeItem, startedAt: number): NowPlaying {
  return { ...base, assetId: null, source: 'youtube', videoId: item.videoId, title: item.title, startedAt, pausedAt: null, duration: null, loop: false, nextAssetId: null };
}

/**
 * Play one track for the table (the Atmosphere panel's older control, REST,
 * the tools), or stop with null. The same track again keeps its place and
 * only takes the new volume and looping.
 */
export async function setSingleTrack(
  io: Server,
  campaignId: string,
  userId: string,
  track: { assetId: string; title: string } | null,
  opts: { volume: number; loop: boolean },
): Promise<NowPlaying | null> {
  return changeNowPlaying(io, campaignId, async (cur, { now }) => {
    if (!track) return { ...stopped(cur, userId), volume: opts.volume };
    const { loop } = opts;
    if (cur.assetId === track.assetId && cur.source !== 'playlist') {
      return { ...cur, setBy: userId, source: 'track', volume: opts.volume, loop, nextAssetId: null };
    }
    return {
      ...stopped(cur, userId), resume: resumeFrom(cur, now), assetId: track.assetId, title: track.title, source: 'track',
      startedAt: now, volume: opts.volume, loop, nextAssetId: null,
    };
  });
}
