// Added for Mistwarden on 2026-12-05.
// ============================================
// YouTube as a music source for the table: off unless the instance sets
// YOUTUBE_ENABLED=true. A video is known by its id alone; a pasted link is
// read for the id and nothing else, and the title comes from YouTube's
// oEmbed endpoint, asked from here with a timeout, or from the GM as text.
// ============================================

/** Read at each call, so the setting can be flipped in tests. */
export const youtubeEnabled = (): boolean => process.env.YOUTUBE_ENABLED?.trim().toLowerCase() === 'true';

/** What the page's security policy adds while it is on: the IFrame API's script, and the player's frame. */
export const YOUTUBE_SCRIPT_ORIGIN = 'https://www.youtube.com';
export const YOUTUBE_FRAME_ORIGIN = 'https://www.youtube-nocookie.com';

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
/** An embed address for a playlist, which has the shape of an id. */
const NOT_A_VIDEO = new Set(['videoseries']);
const VIDEO_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com']);
const SHORT_HOSTS = new Set(['youtu.be', 'www.youtu.be']);
export const MAX_TITLE_LENGTH = 200;

export const isVideoId = (value: unknown): value is string =>
  typeof value === 'string' && VIDEO_ID.test(value) && !NOT_A_VIDEO.has(value);

/**
 * The video id in what the GM pasted: an id, or a watch, youtu.be, shorts or
 * embed link. A watch link's playlist is ignored (the one video plays); a
 * playlist link, a channel and any other address give null.
 */
export function parseVideoId(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const text = input.trim();
  if (text.length === 0 || text.length > 500) return null;
  if (isVideoId(text)) return text;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split('/').filter(Boolean);
  let id: string | null = null;
  if (SHORT_HOSTS.has(host)) id = parts.length === 1 ? parts[0] : null;
  else if (VIDEO_HOSTS.has(host)) {
    if (parts.length === 1 && parts[0] === 'watch') id = url.searchParams.get('v');
    else if (parts.length === 2 && (parts[0] === 'shorts' || parts[0] === 'embed')) id = parts[1];
  }
  return isVideoId(id) ? id : null;
}

/** A title as plain text on one line, at most MAX_TITLE_LENGTH characters; null when nothing is left. */
export function cleanTitle(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const text = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE_LENGTH).trim();
  return text || null;
}

export type TitleLookup = { title: string | null } | { refused: true };

/**
 * Ask YouTube's oEmbed endpoint for the video's title. The address is built
 * from the checked id alone. `refused` when YouTube says the video does not
 * exist or may not be embedded; a null title when it could not be asked
 * (offline, slow, unexpected answer), so the GM types one.
 */
export async function lookupVideoTitle(videoId: string, timeoutMs = 4000, fetchImpl: typeof fetch = fetch): Promise<TitleLookup> {
  if (!isVideoId(videoId)) return { refused: true };
  const watch = `https://www.youtube.com/watch?v=${videoId}`;
  try {
    const res = await fetchImpl(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watch)}`, {
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'error',
    });
    if (res.status === 401 || res.status === 403 || res.status === 404) return { refused: true };
    if (!res.ok) return { title: null };
    const body: unknown = await res.json();
    return { title: cleanTitle(body && typeof body === 'object' ? (body as Record<string, unknown>).title : null) };
  } catch {
    return { title: null };
  }
}
