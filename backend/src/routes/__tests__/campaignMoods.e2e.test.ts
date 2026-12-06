// Added for Mistwarden on 2026-12-05.
/**
 * A campaign's moods (the GM's alone): the starters come once, a mood names
 * only a playlist of its own campaign, and editing or deleting the mood in
 * force changes the table's tint.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import request from 'supertest';
import { Server } from 'socket.io';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { setSocketInstance } from '../../websocket/utils';
import { activateMood, type NowPlaying } from '../../services/nowPlaying';
import { STARTER_MOODS } from '../../services/starterMoods';

jest.setTimeout(30000);

const app = createTestApp();
const io = new Server();
setSocketInstance(io);

let gmId: string;
let playerId: string;
let campaignId: string;
let otherCampaignId: string;
let gm: ReturnType<typeof request.agent>;
let player: ReturnType<typeof request.agent>;

async function login(email: string) {
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email, password: TEST_PASSWORD })).status).toBe(200);
  return agent;
}

const url = (rest = '') => `/api/campaigns/${campaignId}/moods${rest}`;
const stored = async () =>
  ((await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).vibeSettings as unknown as { atmosphereAudio?: NowPlaying }).atmosphereAudio;

beforeAll(async () => {
  const [d, p] = await Promise.all(['GM', 'Player'].map((n) => createTestUser({ displayName: `Mood ${n}` })));
  gmId = d.id; playerId = p.id;
  campaignId = (await createTestCampaign(gmId, { name: 'Moods' })).id;
  otherCampaignId = (await createTestCampaign(gmId, { name: 'Elsewhere' })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gmId, campaignId, role: 'GM', characterIds: [] },
      { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
    ],
  });
  gm = await login(d.email);
  player = await login(p.email);
});

afterAll(async () => {
  await cleanupCampaigns([campaignId, otherCampaignId]);
  await cleanupUsers([gmId, playerId]);
  await prisma.$disconnect();
});

beforeEach(async () => {
  await prisma.atmosphereMood.deleteMany({ where: { campaignId } });
  await prisma.atmospherePlaylist.deleteMany({ where: { campaignId: { in: [campaignId, otherCampaignId] } } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { vibeSettings: {}, moodsSeeded: false } });
});

describe('the mood routes', () => {
  it('give a campaign the starter moods once, and not again after they are deleted', async () => {
    const [first, second] = await Promise.all([gm.get(url()), gm.get(url())]);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    const listed = (await gm.get(url())).body.moods;
    expect(listed.map((m: { name: string }) => m.name)).toEqual(STARTER_MOODS.map((m) => m.name));
    expect(listed[0]).toMatchObject({ name: 'Crypt', hue: '#3b2a5e', effect: 'mist', playlistId: null });

    for (const m of listed) expect((await gm.delete(url(`/${m.id}`))).status).toBe(204);
    expect((await gm.get(url())).body.moods).toEqual([]);
  });

  it('make, edit and delete a mood, which goes last', async () => {
    await gm.get(url());
    const playlistId = (await prisma.atmospherePlaylist.create({ data: { campaignId, name: 'Rain' } })).id;
    const made = await gm.post(url()).send({ name: ' Sewer ', hue: '#203020', effect: 'rain', playlistId });
    expect(made.status).toBe(201);
    expect(made.body.mood).toMatchObject({ name: 'Sewer', hue: '#203020', effect: 'rain', playlistId });
    const id = made.body.mood.id;

    const patched = await gm.patch(url(`/${id}`)).send({ name: 'Drain', effect: null, playlistId: null });
    expect(patched.status).toBe(200);
    expect(patched.body.mood).toMatchObject({ name: 'Drain', hue: '#203020', effect: null, playlistId: null });
    const names = (await gm.get(url())).body.moods.map((m: { name: string }) => m.name);
    expect(names[names.length - 1]).toBe('Drain');

    expect((await gm.delete(url(`/${id}`))).status).toBe(204);
    expect((await gm.patch(url(`/${id}`)).send({ name: 'Gone' })).status).toBe(404);
  });

  it('refuse a bad colour, an unknown weather and another campaign\'s playlist', async () => {
    const foreign = (await prisma.atmospherePlaylist.create({ data: { campaignId: otherCampaignId, name: 'Theirs' } })).id;
    expect((await gm.post(url()).send({ name: 'A', hue: 'red' })).body.message).toBe('hue must be a colour as #RRGGBB');
    expect((await gm.post(url()).send({ name: 'A', hue: '#112233', effect: 'fire' })).status).toBe(400);
    const res = await gm.post(url()).send({ name: 'A', hue: '#112233', playlistId: foreign });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('The playlist must be one of this campaign or your own');
    expect(await prisma.atmosphereMood.count({ where: { campaignId } })).toBe(0);
  });

  it('are the GM\'s alone', async () => {
    const id = (await gm.post(url()).send({ name: 'Mine', hue: '#112233' })).body.mood.id;
    expect((await player.get(url())).status).toBe(403);
    expect((await player.post(url()).send({ name: 'Mine', hue: '#112233' })).status).toBe(403);
    expect((await player.patch(url(`/${id}`)).send({ name: 'Theirs' })).status).toBe(403);
    expect((await player.delete(url(`/${id}`))).status).toBe(403);
    expect((await prisma.atmosphereMood.findUniqueOrThrow({ where: { id } })).name).toBe('Mine');
  });

  it('retint the table when the mood in force is edited, and end its tint when it is deleted', async () => {
    const id = (await gm.post(url()).send({ name: 'Crypt', hue: '#112233', effect: 'mist' })).body.mood.id;
    await activateMood(io, campaignId, gmId, id);
    expect((await stored())?.mood).toEqual({ id, hue: '#112233' });
    await gm.patch(url(`/${id}`)).send({ hue: '#445566' });
    expect((await stored())?.mood).toEqual({ id, hue: '#445566' });
    await gm.delete(url(`/${id}`));
    expect((await stored())?.mood).toBeNull();
  });

  it('leave a mood without its playlist when the playlist is deleted', async () => {
    const playlistId = (await prisma.atmospherePlaylist.create({ data: { campaignId, name: 'Rain' } })).id;
    const id = (await gm.post(url()).send({ name: 'Storm', hue: '#112233', playlistId })).body.mood.id;
    await gm.delete(`/api/campaigns/${campaignId}/playlists/${playlistId}`);
    expect((await prisma.atmosphereMood.findUniqueOrThrow({ where: { id } })).playlistId).toBeNull();
  });
});
