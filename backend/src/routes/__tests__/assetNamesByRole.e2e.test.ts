/**
 * A campaign's token pictures and sounds are named to its DM, not to its
 * players and spectators: a list of them says which creatures and scenes are
 * to come. The picture itself is still served to whoever sees it on the map.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';

type Who = 'dm' | 'player' | 'spectator' | 'dmElsewhere' | 'admin';

const app = createTestApp();
const users: string[] = [];
const campaigns: string[] = [];
const ids = {} as Record<Who, string>;
const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
const assets: Record<string, string> = {};
let table: string;
let elsewhere: string;
/** In the name of every asset here. */
const word = `anr${Date.now()}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mistwarden-asset-names-'));

beforeAll(async () => {
  for (const who of ['dm', 'player', 'spectator', 'dmElsewhere', 'admin'] as const) {
    const user = await createTestUser({ displayName: `Names ${who}`, role: who === 'admin' ? 'ADMIN' : 'USER' });
    users.push(user.id);
    ids[who] = user.id;
    agents[who] = request.agent(app);
    await agents[who].post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD }).expect(200);
  }
  table = (await createTestCampaign(ids.dm, { name: 'Names Table' })).id;
  elsewhere = (await createTestCampaign(ids.dmElsewhere, { name: 'Names Elsewhere' })).id;
  campaigns.push(table, elsewhere);
  await prisma.campaignMembership.createMany({
    data: [
      { userId: ids.dm, campaignId: table, role: 'GM', characterIds: [] },
      { userId: ids.player, campaignId: table, role: 'PLAYER', characterIds: [] },
      { userId: ids.spectator, campaignId: table, role: 'SPECTATOR', characterIds: [] },
      { userId: ids.dmElsewhere, campaignId: table, role: 'PLAYER', characterIds: [] },
      { userId: ids.dmElsewhere, campaignId: elsewhere, role: 'GM', characterIds: [] },
    ],
  });
  const add = async (key: string, type: 'TOKEN' | 'AUDIO', by: Who, campaignId: string | null = table) => {
    const filePath = path.join(dir, `${key}.${type === 'AUDIO' ? 'mp3' : 'png'}`);
    fs.writeFileSync(filePath, 'png');
    assets[key] = (await prisma.asset.create({
      data: {
        type, scope: campaignId ? 'CAMPAIGN' : 'USER', uploadedById: ids[by], campaignId, filename: 'x.png', originalName: `${word} ${key}.png`,
        mimeType: 'image/png', fileSize: 3, filePath, name: `${word} ${key}`, description: `${word} notes`, tags: [],
      },
    })).id;
  };
  await add('villain', 'TOKEN', 'dm');
  await add('ambush', 'AUDIO', 'dm');
  await add('hero', 'TOKEN', 'player');
  await add('theme', 'AUDIO', 'player');
  await add('private', 'TOKEN', 'player', null);
  await add('lurker', 'TOKEN', 'dm', null);
  await add('dirge', 'AUDIO', 'dm', null);
  await add('other villain', 'TOKEN', 'dmElsewhere', elsewhere);
  // The DM's personal token stands on the map the table is on, and their personal sound plays there.
  const map = await prisma.map.create({
    data: {
      campaignId: table, name: 'Names Map', width: 10, height: 10, gridSize: 50, imageUrl: '', baseLayerUrl: '', annotations: [],
      tokens: [{ id: 'lurker', name: 'Someone', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, imageUrl: `/api/assets/tokens/${assets.lurker}`, showNameToPlayers: false }],
    },
  });
  await prisma.campaign.update({
    where: { id: table },
    data: { currentMapId: map.id, vibeSettings: { atmosphereAudio: { assetId: assets.dirge, playersSeeTitles: true } } },
  });
});

afterAll(async () => {
  await prisma.asset.deleteMany({ where: { id: { in: Object.values(assets) } } });
  await prisma.campaign.update({ where: { id: table }, data: { currentMapId: null } });
  await cleanupCampaigns(campaigns);
  await cleanupUsers(users);
  await prisma.$disconnect();
  fs.rmSync(dir, { recursive: true, force: true });
});

const listed = async (who: Who, query: Record<string, string> = {}) => {
  const res = await agents[who].get('/api/assets').query({ search: word, ...query }).expect(200);
  const names = (res.body.assets as Array<{ name: string }>).map((a) => a.name.replace(`${word} `, '')).sort();
  expect(res.body.pagination.total).toBe(names.length);
  return names;
};

const OF_THE_TABLE = ['ambush', 'hero', 'theme', 'villain'];
const OF_THE_DM = ['dirge', 'lurker'];

it.each([
  ['player', ['hero', 'theme'], ['hero', 'private', 'theme']],
  ['spectator', [], []],
  ['dmElsewhere', [], ['other villain']],
] as const)('lists to a %s only those they uploaded or whose campaign they run', async (who, atTheTable, everywhere) => {
  expect(await listed(who, { campaignId: table })).toEqual(atTheTable);
  expect(await listed(who)).toEqual(everywhere);
  expect(await listed(who, { usable: 'true', type: 'TOKEN' })).toEqual(everywhere.filter((name) => name !== 'theme'));
  for (const type of ['TOKEN', 'AUDIO']) expect(await listed(who, { type, search: `${word} villain` })).toEqual([]);
});

it('lists them all to the DM and to an administrator', async () => {
  expect(await listed('dm')).toEqual([...OF_THE_TABLE, ...OF_THE_DM].sort());
  expect(await listed('dm', { campaignId: table })).toEqual(OF_THE_TABLE);
  expect(await listed('admin', { campaignId: table })).toEqual(OF_THE_TABLE);
  expect(await listed('admin')).toEqual([...OF_THE_TABLE, ...OF_THE_DM, 'other villain', 'private'].sort());
});

it.each(['player', 'spectator', 'dmElsewhere'] as const)('serves a %s the picture the map shows, without its name', async (who) => {
  await agents[who].get(`/api/assets/tokens/${assets.villain}`).expect(200);
  const framing = await agents[who].get('/api/assets/framing').query({ ids: assets.villain }).expect(200);
  expect(Object.keys(framing.body.framings)).toEqual([assets.villain]);
  const download = await agents[who].get(`/api/assets/${assets.villain}/download`).expect(200);
  expect(download.headers['content-disposition']).toContain('token.png');
  expect(download.headers['content-disposition']).not.toContain(word);
});

it.each(['player', 'spectator', 'dmElsewhere'] as const)('answers a %s who asks for the details of the DM\'s tokens and sounds as for none', async (who) => {
  // All of them are served to this member, on the map or as the music.
  await agents[who].get(`/api/assets/tokens/${assets.lurker}`).expect(200);
  await agents[who].get(`/api/assets/audio/${assets.dirge}`).expect(200);
  const none = await agents[who].get('/api/assets/00000000-0000-4000-8000-000000000000').expect(404);
  for (const key of ['villain', 'ambush', 'lurker', 'dirge']) {
    const details = await agents[who].get(`/api/assets/${assets[key]}`);
    expect([key, details.status, details.body]).toEqual([key, 404, none.body]);
  }
  const download = await agents[who].get(`/api/assets/${assets.lurker}/download`).expect(200);
  expect(download.headers['content-disposition']).not.toContain(word);
});

it('keeps the name in the details for the DM, and for who uploaded it', async () => {
  expect((await agents.dm.get(`/api/assets/${assets.villain}`).expect(200)).body.asset.name).toBe(`${word} villain`);
  expect((await agents.dm.get(`/api/assets/${assets.lurker}`).expect(200)).body.asset.name).toBe(`${word} lurker`);
  expect((await agents.player.get(`/api/assets/${assets.hero}`).expect(200)).body.asset.name).toBe(`${word} hero`);
});

it('lets a player give their character a picture of their own', async () => {
  const tokenImageUrl = `/api/assets/tokens/${assets.hero}`;
  const made = await agents.player.post('/api/characters').send({ name: 'Hero', tokenImageUrl, data: {} });
  expect(made.status).toBe(201);
  expect(made.body.character.tokenImageUrl).toBe(tokenImageUrl);
  await prisma.character.delete({ where: { id: made.body.character.id } });
});
