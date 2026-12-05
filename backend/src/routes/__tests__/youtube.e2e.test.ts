// Added for Mistwarden on 2026-12-05.
/**
 * YouTube, switched on and off for the instance (YOUTUBE_ENABLED): the GM's
 * link lookup, the public config the page reads, and the security policy,
 * which names YouTube only while it is on.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';

jest.setTimeout(30000);

const ID = 'Ab3_-xYz012';
const was = process.env.YOUTUBE_ENABLED;
const app = createTestApp();
let campaignId: string;
let gmId: string;
let playerId: string;
let gm: ReturnType<typeof request.agent>;
let player: ReturnType<typeof request.agent>;
let fetchSpy: jest.SpyInstance;

async function login(email: string) {
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email, password: TEST_PASSWORD })).status).toBe(200);
  return agent;
}

const lookup = (agent: ReturnType<typeof request.agent>, url: unknown) =>
  agent.post(`/api/campaigns/${campaignId}/youtube/lookup`).send({ url });

beforeAll(async () => {
  const [d, p] = await Promise.all(['GM', 'Player'].map((n) => createTestUser({ displayName: `YouTube ${n}` })));
  gmId = d.id; playerId = p.id;
  campaignId = (await createTestCampaign(gmId, { name: 'YouTube' })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gmId, campaignId, role: 'GM', characterIds: [] },
      { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
    ],
  });
  gm = await login(d.email);
  player = await login(p.email);
});

beforeEach(() => {
  process.env.YOUTUBE_ENABLED = 'true';
  // The suite never asks YouTube itself.
  fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue(new Response(JSON.stringify({ title: 'Night\nRain' }), { status: 200 }));
});

afterEach(() => fetchSpy.mockRestore());

afterAll(async () => {
  if (was === undefined) delete process.env.YOUTUBE_ENABLED; else process.env.YOUTUBE_ENABLED = was;
  await cleanupCampaigns([campaignId]);
  await cleanupUsers([gmId, playerId]);
  await prisma.$disconnect();
});

describe('POST /api/campaigns/:campaignId/youtube/lookup', () => {
  it('reads a pasted link for the id and the title, as plain text', async () => {
    const res = await lookup(gm, `https://youtu.be/${ID}?si=share`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ videoId: ID, title: 'Night Rain' });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0][0])).toMatch(/^https:\/\/www\.youtube\.com\/oembed\?/);
  });

  it('answers a null title when YouTube cannot be asked, so the GM types one', async () => {
    fetchSpy.mockRejectedValue(new TypeError('fetch failed'));
    const res = await lookup(gm, ID);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ videoId: ID, title: null });
  });

  it('refuses a video YouTube will not embed', async () => {
    fetchSpy.mockResolvedValue(new Response('Unauthorized', { status: 401 }));
    expect((await lookup(gm, ID)).status).toBe(422);
  });

  it('refuses a playlist, another site and what is not a link, without asking YouTube', async () => {
    for (const url of ['https://www.youtube.com/playlist?list=PLabcdefghijk', `https://evil.example/watch?v=${ID}`, 'hello', 42, undefined]) {
      expect((await lookup(gm, url)).status).toBe(400);
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('is the GM’s alone, until the GM lets players add to the queue', async () => {
    expect((await lookup(player, ID)).status).toBe(403);
    expect(fetchSpy).not.toHaveBeenCalled();
    await prisma.campaign.update({ where: { id: campaignId }, data: { vibeSettings: { atmosphereAudio: { playersMayQueue: true } } } });
    try {
      expect((await lookup(player, ID)).body).toEqual({ videoId: ID, title: 'Night Rain' });
    } finally {
      await prisma.campaign.update({ where: { id: campaignId }, data: { vibeSettings: {} } });
    }
  });

  it('is not there while YouTube is switched off, for a player the GM lets add either', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { vibeSettings: { atmosphereAudio: { playersMayQueue: true } } } });
    process.env.YOUTUBE_ENABLED = 'false';
    expect((await lookup(player, ID)).status).toBe(404);
    await prisma.campaign.update({ where: { id: campaignId }, data: { vibeSettings: {} } });
    expect((await lookup(gm, ID)).status).toBe(404);
    delete process.env.YOUTUBE_ENABLED;
    expect((await lookup(gm, ID)).status).toBe(404);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('GET /api/config', () => {
  it('says whether YouTube is on', async () => {
    expect((await request(app).get('/api/config')).body.youtube).toEqual({ enabled: true });
    process.env.YOUTUBE_ENABLED = '';
    expect((await request(app).get('/api/config')).body.youtube).toEqual({ enabled: false });
  });
});

describe('the security policy', () => {
  /** The policy of an app built with YOUTUBE_ENABLED as given, by directive. */
  async function policy(setting: string | undefined): Promise<Record<string, string[]>> {
    if (setting === undefined) delete process.env.YOUTUBE_ENABLED; else process.env.YOUTUBE_ENABLED = setting;
    const header = (await request(createTestApp()).get('/api/config')).headers['content-security-policy'];
    return Object.fromEntries(header.split(';').map((d: string) => d.trim().split(/\s+/)).map(([name, ...rest]: string[]) => [name, rest]));
  }

  it('names no YouTube origin while it is off', async () => {
    for (const setting of [undefined, 'false', 'yes']) {
      const csp = await policy(setting);
      expect(csp['script-src']).toEqual(["'self'"]);
      expect(csp['frame-src']).toBeUndefined();
      expect(JSON.stringify(csp)).not.toMatch(/youtube/);
    }
  });

  it('allows the player’s script and its frame, and nothing else of YouTube’s, while it is on', async () => {
    const csp = await policy('true');
    expect(csp['script-src']).toEqual(["'self'", 'https://www.youtube.com']);
    expect(csp['frame-src']).toEqual(["'self'", 'https://www.youtube-nocookie.com']);
    const youtube = Object.entries(csp).filter(([, sources]) => sources.some((s) => /youtube/.test(s))).map(([name]) => name);
    expect(youtube.sort()).toEqual(['frame-src', 'script-src']);
  });
});
