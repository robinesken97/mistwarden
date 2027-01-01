/**
 * The pictures of the creature library are not listed to a user who runs no
 * campaign: their names say what a DM may have in store. The picture itself
 * is still served, for the figure the user sees on a map, under no name.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';

type Who = 'dm' | 'dmElsewhere' | 'player' | 'spectator' | 'outsider' | 'admin';

const app = createTestApp();
const users: string[] = [];
const campaigns: string[] = [];
const ids = {} as Record<Who, string>;
const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
const assets: Record<string, string> = {};
const templates: string[] = [];
let table: string;
/** Letters only, so that a number at a name's end is the test's own; in every name of this file. */
const word = `acp${Date.now().toString().replace(/\d/g, (d) => 'abcdefghij'[Number(d)])}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mistwarden-creature-pictures-'));

/** What a user who runs no campaign is listed: the free tokens, the map, and what they uploaded themselves. */
const FREE = ['free', 'homebrew', 'map', 'near'];
const CREATURES = ['bare', 'number 3', 'numbér', 'table', 'table homebrew', 'tagged', 'used'];

beforeAll(async () => {
  for (const who of ['dm', 'dmElsewhere', 'player', 'spectator', 'outsider', 'admin'] as const) {
    const user = await createTestUser({ displayName: `Pictures ${who}`, role: who === 'admin' ? 'ADMIN' : 'USER' });
    users.push(user.id);
    ids[who] = user.id;
    agents[who] = request.agent(app);
    await agents[who].post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD }).expect(200);
  }
  table = (await createTestCampaign(ids.dm, { name: 'Pictures Table' })).id;
  const other = (await createTestCampaign(ids.dmElsewhere, { name: 'Pictures Elsewhere' })).id;
  const practice = (await createTestCampaign(ids.outsider, { name: 'Pictures Practice' })).id;
  campaigns.push(table, other, practice);
  await prisma.campaignMembership.createMany({
    data: [
      { userId: ids.dm, campaignId: table, role: 'GM', characterIds: [] },
      { userId: ids.player, campaignId: table, role: 'PLAYER', characterIds: [] },
      { userId: ids.spectator, campaignId: table, role: 'SPECTATOR', characterIds: [] },
      { userId: ids.dmElsewhere, campaignId: table, role: 'PLAYER', characterIds: [] },
      { userId: ids.dmElsewhere, campaignId: other, role: 'GM', characterIds: [] },
      { userId: ids.outsider, campaignId: practice, role: 'GM', characterIds: [] },
    ],
  });
  // The practice campaign, of which everybody may be the DM, is no campaign they run.
  await prisma.campaign.update({ where: { id: practice }, data: { isPractice: true } });
  const add = async (key: string, data: { tags?: string[]; type?: 'MAP'; scope?: 'CAMPAIGN'; by?: Who } = {}) => {
    const filePath = path.join(dir, `${Object.keys(assets).length}.png`);
    fs.writeFileSync(filePath, 'png');
    assets[key] = (await prisma.asset.create({
      data: {
        type: data.type ?? 'TOKEN', scope: data.scope ?? 'GLOBAL', uploadedById: ids[data.by ?? 'admin'], campaignId: data.scope ? table : null,
        filename: 'x.png', originalName: `${word} ${key}.png`, mimeType: 'image/png', fileSize: 3, filePath, name: `${word} ${key}`, tags: data.tags ?? [],
      },
    })).id;
  };
  await add('used');
  await add('bare');
  await add('table', { scope: 'CAMPAIGN', by: 'dm' });
  await add('numbér');
  await add('number 3');
  await add('tagged', { tags: ['Villains', 'Creature'] });
  await add('free', { tags: ['creatures of old'] });
  await add('near');
  await add('homebrew');
  await add('table homebrew');
  await add('map', { type: 'MAP' });
  await add('own', { by: 'player' });
  const creature = async (name: string, imageUrl: string | null, campaignId: string | null = null) =>
    templates.push((await prisma.creatureTemplate.create({ data: { name: `${word} ${name}`, imageUrl, campaignId, statBlock: {} } })).id);
  await creature('Villain', `/api/assets/tokens/${assets.used}`);
  await creature('Old', assets.bare);
  await creature('Own', `/api/assets/tokens/${assets.own}`);
  await creature('Of the table', `/api/assets/tokens/${assets.table}`, table);
  await creature('Number', null);
  // Another DM's own creature hides no name from who does not play with them.
  await creature('Homebrew', null, other);
  await creature('Table homebrew', null, table);
  await creature('Near relative', 'https://example.org/x.png');
});

afterAll(async () => {
  await prisma.creatureTemplate.deleteMany({ where: { id: { in: templates } } });
  await prisma.asset.deleteMany({ where: { id: { in: Object.values(assets) } } });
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

it.each([['player', ['own', ...FREE]], ['spectator', FREE], ['outsider', [...FREE, 'table homebrew']]] as const)('leaves them out of the list, the search and the count of a %s', async (who, seen) => {
  expect(await listed(who)).toEqual([...seen].sort());
  expect(await listed(who, { type: 'TOKEN', scope: 'GLOBAL', usable: 'true' })).toEqual(seen.filter((name) => name !== 'map').sort());
  const byTag = await agents[who].get('/api/assets').query({ search: 'villains', type: 'TOKEN' }).expect(200);
  expect(byTag.body.assets.map((a: { id: string }) => a.id)).not.toContain(assets.tagged);
});

it('leaves a creature of the table out of its library, for a player', async () => {
  expect(await listed('player', { campaignId: table })).toEqual([]);
  expect(await listed('dm', { campaignId: table })).toEqual(['table']);
});

// The DM of another table is no DM of this one, whose own pictures stay out (assetNamesByRole).
it.each([['dm', CREATURES], ['dmElsewhere', CREATURES.filter((name) => name !== 'table')], ['admin', CREATURES]] as const)('lists them all to a %s', async (who, seen) => {
  expect(await listed(who)).toEqual([...seen, ...FREE, 'own'].sort());
});

it('serves the picture to a player, without its name', async () => {
  await agents.player.get(`/api/assets/tokens/${assets.used}`).expect(200);
  const framing = await agents.player.get('/api/assets/framing').query({ ids: assets.used }).expect(200);
  expect(Object.keys(framing.body.framings)).toEqual([assets.used]);
  const details = await agents.player.get(`/api/assets/${assets.used}`).expect(200);
  expect(details.body.asset).toMatchObject({ id: assets.used, scope: 'GLOBAL', name: 'Token', tags: [] });
  expect(JSON.stringify(details.body)).not.toContain(word);
  const download = await agents.player.get(`/api/assets/${assets.used}/download`).expect(200);
  expect(download.headers['content-disposition']).toContain('token.png');
  expect(download.headers['content-disposition']).not.toContain(word);
});

it('names it to a DM, and a free token to a player', async () => {
  expect((await agents.dmElsewhere.get(`/api/assets/${assets.used}`).expect(200)).body.asset.name).toBe(`${word} used`);
  expect((await agents.player.get(`/api/assets/${assets.free}`).expect(200)).body.asset.name).toBe(`${word} free`);
});
