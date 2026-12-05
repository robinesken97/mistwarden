// Added for Mistwarden on 2026-12-05.
// ============================================
// What the table is playing: one state per campaign, kept by the server
// ============================================
//
// Stored as Campaign.vibeSettings.atmosphereAudio, the ambient track's own
// key, extended: every reader of the playing track (the read rule, asset
// usage, export, import, the vibe) keeps reading `assetId` there. The read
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

import type { Server, Socket } from 'socket.io';
import type { Asset } from '@prisma/client';
import { prisma } from '../config/database';
import { readJsonObject } from '../utils/prisma-json';
import { findVibePeriod, normalizeVibeSettings } from '../utils/vibe-presets';
import { vibePeriodAudioAssetId } from '../utils/vibeAudio';
import { canReadAsset } from './permissions';
import { HEX_COLOR_PATTERN } from '../utils/styleAllowlists';
import { ATMOSPHERE_EFFECTS } from './atmosphereAudio';
import { cleanTitle, isVideoId, youtubeEnabled } from './youtube';
import logger from '../utils/logger';

export type NowPlayingSource = 'track' | 'playlist' | 'vibe' | 'youtube';
const SOURCES: readonly NowPlayingSource[] = ['track', 'playlist', 'vibe'];

/** A YouTube video to play, in the shape a queue of mixed sources can keep. */
export interface YouTubeItem { videoId: string; title: string }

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

/** The stored value read as a state; the older {assetId, volume, loop} reads as a single track. */
export function readNowPlaying(raw: unknown): NowPlaying {
  const a = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const videoId = !str(a.assetId) && a.source === 'youtube' && isVideoId(a.videoId) ? a.videoId : null;
  const assetId = videoId ? null : str(a.assetId);
  const version = finite(a.version);
  return {
    version: version !== null && Number.isInteger(version) && version >= 0 ? version : 0,
    assetId,
    title: str(a.title),
    source: videoId ? 'youtube' : assetId ? (SOURCES.includes(a.source as NowPlayingSource) ? (a.source as NowPlayingSource) : 'track') : null,
    videoId,
    playlistId: str(a.playlistId),
    playlistName: str(a.playlistName),
    trackId: str(a.trackId),
    order: Array.isArray(a.order) ? a.order.filter((id): id is string => typeof id === 'string') : [],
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
  };
}

/** Nothing playing, keeping the table's volume, crossfade and version. */
function stopped(cur: NowPlaying, setBy: string | null = cur.setBy): NowPlaying {
  return {
    version: cur.version, assetId: null, title: null, source: null, videoId: null, playlistId: null, playlistName: null,
    trackId: null, order: [], trackIndex: 0, shuffle: false, nextAssetId: null, startedAt: 0, pausedAt: null, duration: null,
    volume: cur.volume, loop: true, crossfadeSeconds: cur.crossfadeSeconds, setBy, mood: cur.mood,
  };
}

interface Loaded {
  state: NowPlaying;
  /** The current vibe period's track, or null. */
  vibeTrackId: string | null;
}

async function load(campaignId: string): Promise<Loaded | null> {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { vibeSettings: true, currentVibe: true } });
  if (!campaign) return null;
  const stored = readNowPlaying(readJsonObject(campaign.vibeSettings)?.atmosphereAudio);
  const period = campaign.currentVibe ? findVibePeriod(normalizeVibeSettings(campaign.vibeSettings), campaign.currentVibe) : null;
  return {
    state: stored.videoId && !youtubeEnabled() ? stopped(stored) : stored,
    vibeTrackId: period ? vibePeriodAudioAssetId(period.audio) : null,
  };
}

/**
 * Write `next` only while the stored version is still `expected`, with the
 * other keys of the column in `also` (a mood's weather) in the same statement.
 */
async function store(campaignId: string, expected: number, next: NowPlaying, also: Record<string, unknown> = {}): Promise<boolean> {
  const written = await prisma.$executeRaw`
    UPDATE "Campaign"
    SET "vibeSettings" = jsonb_set(
          CASE WHEN jsonb_typeof("vibeSettings") = 'object' THEN "vibeSettings" ELSE '{}'::jsonb END,
          '{atmosphereAudio}', ${JSON.stringify(next)}::jsonb, true) || ${JSON.stringify(also)}::jsonb,
        "updatedAt" = NOW()
    WHERE id = ${campaignId}
      AND COALESCE(CASE WHEN jsonb_typeof("vibeSettings"->'atmosphereAudio'->'version') = 'number'
                        THEN ("vibeSettings"->'atmosphereAudio'->>'version')::numeric END, 0) = ${expected}::numeric`;
  return written === 1;
}

/** What every member is sent: the state and the server's clock. */
export function statePayload(state: NowPlaying) {
  return { state, serverNow: Date.now() };
}

/** Whether the state names something to play: a track, or a YouTube video. */
const hasItem = (s: NowPlaying): boolean => !!(s.assetId || s.videoId);

function announce(io: Server, campaignId: string, state: NowPlaying): void {
  const payload = statePayload(state);
  io.to(campaignId).emit('atmosphere.state', payload);
  // The older event, for clients that read only the track (PR-era pill, tools).
  io.to(campaignId).emit('atmosphere.audio.updated', {
    assetId: state.assetId,
    audioUrl: state.assetId ? `/api/assets/audio/${state.assetId}` : null,
    volume: state.volume,
    loop: state.loop,
    setBy: state.setBy,
    timestamp: new Date(payload.serverNow).toISOString(),
  });
}

type Change = (cur: NowPlaying, ctx: { vibeTrackId: string | null; now: number }) => Promise<NowPlaying | null>;

/**
 * Read the state, apply `change`, and store and announce what it returns
 * (null: nothing to do). A clash with another write retries `attempts` times.
 */
async function changeNowPlaying(io: Server, campaignId: string, change: Change, attempts = 3): Promise<NowPlaying | null> {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const loaded = await load(campaignId);
    if (!loaded) return null;
    const next = await change(loaded.state, { vibeTrackId: loaded.vibeTrackId, now: Date.now() });
    if (!next) return null;
    const stored = { ...next, version: loaded.state.version + 1 };
    if (await store(campaignId, loaded.state.version, stored)) {
      announce(io, campaignId, stored);
      return stored;
    }
  }
  return null;
}

/** Send one socket the state as it stands, with the server's clock. */
export async function sendNowPlaying(socket: Pick<Socket, 'emit'>, campaignId: string): Promise<void> {
  const loaded = await load(campaignId);
  if (loaded) socket.emit('atmosphere.state', statePayload(loaded.state));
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

async function playableTitle(campaignId: string, assetId: string, userId: string | null): Promise<string | null> {
  if (!userId) return null;
  const asset = await prisma.asset.findUnique({ where: { id: assetId } });
  return asset && (await mayPlayAsset(campaignId, asset, userId)) ? asset.name : null;
}

// ── Playlists ─────────────────────────────────────────────────────

interface PlayableTrack { id: string; assetId: string; name: string; durationSeconds: number | null }
interface PlayablePlaylist { id: string; name: string; shuffle: boolean; tracks: PlayableTrack[] }

/** A playlist of the campaign with the tracks `userId` may play, in their order. */
async function loadPlaylist(campaignId: string, playlistId: string | null, userId: string | null): Promise<PlayablePlaylist | null> {
  if (!playlistId || !userId) return null;
  // shortcut: campaign playlists only; a user's own (ownerUserId) joins this where once routes make them.
  const playlist = await prisma.atmospherePlaylist.findFirst({
    where: { id: playlistId, campaignId },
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

/** After a one-shot: the vibe's track, looping, or silence. */
async function afterOneShot(cur: NowPlaying, campaignId: string, vibeTrackId: string | null, startedAt: number): Promise<NowPlaying> {
  const title = vibeTrackId ? await playableTitle(campaignId, vibeTrackId, cur.setBy) : null;
  if (!vibeTrackId || title === null) return stopped(cur);
  return {
    ...stopped(cur), assetId: vibeTrackId, title, source: 'vibe', startedAt, loop: true,
  };
}

// ── The actions ───────────────────────────────────────────────────

export type ControlAction = 'pause' | 'resume' | 'next' | 'previous' | 'volume' | 'crossfade' | 'shuffle';

export type ControlOutcome = { ok: true; state: NowPlaying | null } | { ok: false; message: string };

/** Start a playlist from its first track (in its play order). */
export async function playPlaylist(io: Server, campaignId: string, userId: string, playlistId: string): Promise<ControlOutcome> {
  const playlist = await loadPlaylist(campaignId, playlistId, userId);
  if (!playlist) return { ok: false, message: 'Playlist not found' };
  if (playlist.tracks.length === 0) return { ok: false, message: 'This playlist has no track you can play' };
  const state = await changeNowPlaying(io, campaignId, async (cur, { now }) =>
    playlistState({ ...stopped(cur), setBy: userId }, playlist, playOrder(playlist.tracks.map((t) => t.id), playlist.shuffle), 0, now));
  logger.info('atmosphere playlist played', { campaignId, playlistId, userId });
  return { ok: true, state };
}

/** One of the GM's controls; `value` is the volume (0 to 1), crossfade seconds, or shuffle on/off. */
export async function controlNowPlaying(io: Server, campaignId: string, userId: string, action: ControlAction, value?: unknown): Promise<ControlOutcome> {
  if (action === 'volume' && finite(value) === null) return { ok: false, message: 'volume must be a number from 0 to 1' };
  if (action === 'crossfade' && finite(value) === null) return { ok: false, message: `crossfade must be 0 to ${MAX_CROSSFADE_SECONDS} seconds` };
  if (action === 'shuffle' && typeof value !== 'boolean') return { ok: false, message: 'shuffle must be true or false' };

  if (action === 'shuffle') {
    const playing = (await load(campaignId))?.state;
    if (playing?.source !== 'playlist' || !playing.playlistId) return { ok: true, state: null };
    await prisma.atmospherePlaylist.updateMany({ where: { id: playing.playlistId, campaignId }, data: { shuffle: value as boolean } });
    return { ok: true, state: await reorderPlaylist(io, campaignId, playing.playlistId, userId) };
  }

  const state = await changeNowPlaying(io, campaignId, async (cur, { vibeTrackId, now }) => {
    const mine = { ...cur, setBy: userId };
    switch (action) {
      case 'volume':
        return { ...mine, volume: clamp(value as number, 0, 1) };
      case 'crossfade':
        return { ...mine, crossfadeSeconds: clamp(Math.round(value as number), 0, MAX_CROSSFADE_SECONDS) };
      case 'pause':
        return hasItem(cur) && cur.pausedAt === null ? { ...mine, pausedAt: now } : null;
      case 'resume':
        return hasItem(cur) && cur.pausedAt !== null ? { ...mine, startedAt: now - (cur.pausedAt - cur.startedAt), pausedAt: null } : null;
      case 'next':
      case 'previous': {
        if (!hasItem(cur)) return null;
        if (cur.source === 'playlist') {
          const playlist = await loadPlaylist(campaignId, cur.playlistId, userId);
          if (!playlist) return stopped(cur, userId);
          const { order, at } = keptPosition(cur, playlist);
          return playlistState(mine, playlist, order, action === 'next' ? at + 1 : Math.max(at, 0) - 1, now) ?? stopped(cur, userId);
        }
        // A single track or video: "next" ends a one-shot, "previous" starts it again.
        if (action === 'previous') return { ...mine, startedAt: now, pausedAt: null };
        return (cur.source === 'track' || cur.source === 'youtube') && !cur.loop ? afterOneShot(mine, campaignId, vibeTrackId, now) : null;
      }
    }
  });
  return { ok: true, state };
}

/**
 * Rebuild the play order of a playlist that is playing, after its tracks or
 * its shuffle changed: the playing track plays on, first in a shuffled order
 * or where it stands in the list; one taken out plays to its end.
 */
export async function reorderPlaylist(io: Server, campaignId: string, playlistId: string, userId: string): Promise<NowPlaying | null> {
  return changeNowPlaying(io, campaignId, async (cur) => {
    if (cur.source !== 'playlist' || cur.playlistId !== playlistId) return null;
    const playlist = await loadPlaylist(campaignId, playlistId, userId);
    if (!playlist || playlist.tracks.length === 0) return stopped(cur, userId);
    // Replacing the tracks makes new rows, so the playing one is found by its file too.
    const current = playlist.tracks.find((t) => t.id === cur.trackId) ?? playlist.tracks.find((t) => t.assetId === cur.assetId);
    const order = playOrder(playlist.tracks.map((t) => t.id), playlist.shuffle, current?.id ?? null);
    const at = current ? order.indexOf(current.id) : -1;
    const next = playlist.tracks.find((t) => t.id === order[(at + 1) % order.length])!;
    return {
      ...cur, setBy: userId, playlistName: playlist.name, trackId: current?.id ?? cur.trackId,
      order, trackIndex: at, shuffle: playlist.shuffle, nextAssetId: next.assetId,
    };
  });
}

// ── Moods ─────────────────────────────────────────────────────────

/**
 * Put a mood of the campaign in force, in one write: its tint, its weather,
 * and its playlist from the start (one already playing goes on where it is).
 * A mood without a playlist, or with none of its tracks playable, leaves the
 * music as it is. Every member is sent atmosphere.state and the weather.
 */
export async function activateMood(io: Server, campaignId: string, userId: string, moodId: string): Promise<ControlOutcome> {
  const mood = await prisma.atmosphereMood.findFirst({ where: { id: moodId, campaignId } });
  if (!mood) return { ok: false, message: 'Mood not found' };
  const effect = mood.effect && (ATMOSPHERE_EFFECTS as readonly string[]).includes(mood.effect) ? mood.effect : null;
  const playlist = await loadPlaylist(campaignId, mood.playlistId, userId);
  const playable = playlist && playlist.tracks.length > 0 ? playlist : null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const loaded = await load(campaignId);
    if (!loaded) return { ok: false, message: 'Campaign not found' };
    const cur = loaded.state;
    const mine: NowPlaying = { ...cur, setBy: userId, mood: { id: mood.id, hue: mood.hue } };
    const fresh = playable && !(cur.source === 'playlist' && cur.playlistId === playable.id)
      ? playlistState({ ...stopped(mine, userId) }, playable, playOrder(playable.tracks.map((t) => t.id), playable.shuffle), 0, Date.now())
      : null;
    const stored = { ...(fresh ?? mine), version: cur.version + 1 };
    if (await store(campaignId, cur.version, stored, { atmosphereEffect: effect })) {
      announce(io, campaignId, stored);
      io.to(campaignId).emit('atmosphere.effect.updated', { effect, setBy: userId, timestamp: new Date().toISOString() });
      logger.info('atmosphere mood activated', { campaignId, moodId, userId });
      return { ok: true, state: stored };
    }
  }
  return { ok: false, message: 'The table changed meanwhile; try again' };
}

/**
 * The mood in force changed its tint (`hue`) or ended (null). `moodId`
 * limits it to that mood; without it, whichever is in force ends (a vibe
 * switch, which brings its own tint).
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

/**
 * A member's player reached the end of a track. Acted on only when it names
 * the version and track the table is on, the track is playing, and it is not
 * far earlier than the track's known length; never retried, so duplicates
 * and stale reports change nothing. A playlist moves to its next track, a
 * one-shot hands back to the vibe's track. Either starts `crossfade` seconds
 * ago, since the players began fading it in that long before the end.
 */
export async function trackEnded(io: Server, campaignId: string, report: { version: unknown; assetId: unknown; videoId?: unknown }): Promise<NowPlaying | null> {
  return changeNowPlaying(io, campaignId, async (cur, { vibeTrackId, now }) => {
    const named = cur.videoId ? report.videoId === cur.videoId : report.assetId === cur.assetId;
    if (report.version !== cur.version || !named || !hasItem(cur) || cur.pausedAt !== null) return null;
    if (cur.duration !== null && (now - cur.startedAt) / 1000 < cur.duration - EARLY_END_SLACK_SECONDS) return null;
    const startedAt = now - cur.crossfadeSeconds * 1000;
    if (cur.source === 'playlist') {
      const playlist = await loadPlaylist(campaignId, cur.playlistId, cur.setBy);
      if (!playlist) return stopped(cur);
      const { order, at } = keptPosition(cur, playlist);
      return playlistState(cur, playlist, order, at + 1, startedAt) ?? stopped(cur);
    }
    if ((cur.source === 'track' || cur.source === 'youtube') && !cur.loop) return afterOneShot(cur, campaignId, vibeTrackId, startedAt);
    return null;
  }, 1);
}

/**
 * Play a YouTube video for the table, from its start, once; at its end the
 * vibe's track takes over, as after a one-shot. Refused while the instance
 * has YouTube switched off, and for anything but a checked id.
 */
export async function playYouTube(io: Server, campaignId: string, userId: string, item: { videoId: unknown; title: unknown }): Promise<ControlOutcome> {
  if (!youtubeEnabled()) return { ok: false, message: 'YouTube is switched off on this server' };
  if (!isVideoId(item.videoId)) return { ok: false, message: 'That is not a YouTube video id' };
  const video: YouTubeItem = { videoId: item.videoId, title: cleanTitle(item.title) ?? 'YouTube video' };
  const state = await changeNowPlaying(io, campaignId, async (cur, { now }) => youtubeState({ ...stopped(cur, userId) }, video, now));
  logger.info('atmosphere youtube played', { campaignId, videoId: video.videoId, userId });
  return { ok: true, state };
}

/** The state playing `item` from `startedAt`, once (a queue starts its YouTube items with this too). */
export function youtubeState(base: NowPlaying, item: YouTubeItem, startedAt: number): NowPlaying {
  return { ...base, assetId: null, source: 'youtube', videoId: item.videoId, title: item.title, startedAt, pausedAt: null, duration: null, loop: false, nextAssetId: null };
}

/**
 * Play one track for the table (the Atmosphere panel's older control, REST,
 * the tools, and the vibe with source 'vibe'), or stop with null. The same
 * track again keeps its place and only takes the new volume and looping. A
 * non-looping track loads the vibe's track as its next, which plays after it.
 */
export async function setSingleTrack(
  io: Server,
  campaignId: string,
  userId: string,
  track: { assetId: string; title: string } | null,
  opts: { volume: number; loop: boolean; source: 'track' | 'vibe' },
): Promise<NowPlaying | null> {
  return changeNowPlaying(io, campaignId, async (cur, { vibeTrackId, now }) => {
    if (!track) return { ...stopped(cur, userId), volume: opts.volume };
    const loop = opts.source === 'vibe' ? true : opts.loop;
    const nextAssetId = !loop && vibeTrackId && vibeTrackId !== track.assetId ? vibeTrackId : null;
    if (cur.assetId === track.assetId && cur.source !== 'playlist') {
      return { ...cur, setBy: userId, source: opts.source, volume: opts.volume, loop, nextAssetId };
    }
    return {
      ...stopped(cur, userId), assetId: track.assetId, title: track.title, source: opts.source,
      startedAt: now, volume: opts.volume, loop, nextAssetId,
    };
  });
}
