// Added for Mistwarden on 2026-12-05.
/**
 * A pasted YouTube link is read for one video's id and nothing else, and its
 * title is plain text from YouTube's oEmbed endpoint, or none.
 */

import { cleanTitle, isVideoId, lookupVideoTitle, parseVideoId } from '../youtube';

const ID = 'Ab3_-xYz012';

describe('parseVideoId', () => {
  it.each([
    [ID],
    [`https://www.youtube.com/watch?v=${ID}`],
    [`http://youtube.com/watch?v=${ID}&t=42s`],
    [`www.youtube.com/watch?v=${ID}`],
    [`https://m.youtube.com/watch?feature=share&v=${ID}`],
    [`https://music.youtube.com/watch?v=${ID}`],
    [`https://youtu.be/${ID}`],
    [`https://youtu.be/${ID}?si=abc&t=10`],
    [`https://www.youtube.com/shorts/${ID}`],
    [`https://www.youtube.com/embed/${ID}?start=5`],
    [`https://www.youtube-nocookie.com/embed/${ID}`],
    // The one video of a watch link in a playlist; the playlist is not played.
    [`https://www.youtube.com/watch?v=${ID}&list=PLabcdefghijklmnop&index=2`],
    [`  https://youtu.be/${ID}  `],
  ])('reads the id from %s', (input) => {
    expect(parseVideoId(input)).toBe(ID);
  });

  it.each([
    [''],
    ['Ab3_-xYz01'], // ten characters
    ['Ab3_-xYz0123'], // twelve
    ['Ab3_-xYz01!'],
    ['https://www.youtube.com/playlist?list=PLabcdefghijklmnop'],
    ['https://www.youtube.com/embed/videoseries?list=PLabcdefghijklmnop'],
    ['videoseries'],
    ['https://www.youtube.com/@SomeChannel'],
    ['https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv'],
    [`https://www.youtube.com/watch?v=${ID}x`],
    [`https://www.youtube.com/watch/${ID}`],
    [`https://www.youtube.com/shorts/${ID}/extra`],
    [`https://youtube.com.evil.example/watch?v=${ID}`],
    [`https://evil.example/watch?v=${ID}`],
    [`https://evil.example/?u=https://youtu.be/${ID}`],
    [`https://user:pw@www.youtube.com/watch?v=${ID}`],
    [`https://www.youtube.com:8443/watch?v=${ID}`],
    [`javascript:alert(1)//${ID}`],
    [`ftp://youtu.be/${ID}`],
    [`https://youtu.be/${ID}/more`],
    [`<a href="https://youtu.be/${ID}">x</a>`],
    [`https://www.youtube.com/watch?v=${ID}`.padEnd(600, 'x')],
  ])('refuses %s', (input) => {
    expect(parseVideoId(input)).toBeNull();
  });

  it('refuses what is not text', () => {
    for (const value of [null, undefined, 42, { v: ID }, [ID]]) expect(parseVideoId(value)).toBeNull();
  });

  it('isVideoId takes exactly eleven of A-Z a-z 0-9 _ -', () => {
    expect(isVideoId(ID)).toBe(true);
    expect(isVideoId('Ab3 -xYz012')).toBe(false);
    expect(isVideoId(`${ID}\n`)).toBe(false);
  });
});

describe('cleanTitle', () => {
  it('keeps plain text on one line, at most 200 characters', () => {
    expect(cleanTitle('  Dark\nAmbience\t·  3 hours ')).toBe('Dark Ambience · 3 hours');
    expect(cleanTitle('x'.repeat(300))).toHaveLength(200);
    expect(cleanTitle('<b>Bold</b>')).toBe('<b>Bold</b>'); // shown as text, never as markup
    expect(cleanTitle('   ')).toBeNull();
    expect(cleanTitle(7)).toBeNull();
  });
});

describe('lookupVideoTitle', () => {
  const answer = (status: number, body: unknown = {}) =>
    jest.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch;

  it('asks oEmbed for the checked id only, and gives the title as plain text', async () => {
    const fetchImpl = answer(200, { title: ' Night\nRain ', html: '<iframe src="https://evil.example"></iframe>' });
    expect(await lookupVideoTitle(ID, 1000, fetchImpl)).toEqual({ title: 'Night Rain' });
    const [url, init] = (fetchImpl as unknown as jest.Mock).mock.calls[0];
    expect(url).toBe(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${ID}`)}`);
    expect(init).toMatchObject({ redirect: 'error' });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('is refused for a video that does not exist or may not be embedded', async () => {
    for (const status of [401, 403, 404]) expect(await lookupVideoTitle(ID, 1000, answer(status))).toEqual({ refused: true });
  });

  it('gives no title when YouTube cannot be asked, answers oddly, or is slow', async () => {
    expect(await lookupVideoTitle(ID, 1000, answer(500))).toEqual({ title: null });
    expect(await lookupVideoTitle(ID, 1000, answer(200, { title: 42 }))).toEqual({ title: null });
    const offline = jest.fn(async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch;
    expect(await lookupVideoTitle(ID, 1000, offline)).toEqual({ title: null });
    const slow = ((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
    })) as unknown as typeof fetch;
    const started = Date.now();
    expect(await lookupVideoTitle(ID, 50, slow)).toEqual({ title: null });
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('asks nothing for what is not an id', async () => {
    const fetchImpl = answer(200, { title: 'x' });
    expect(await lookupVideoTitle('../oembed?x', 1000, fetchImpl)).toEqual({ refused: true });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
