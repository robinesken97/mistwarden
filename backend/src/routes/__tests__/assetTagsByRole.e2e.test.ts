/**
 * An asset's tags are shown, and searched, by who the viewer is.
 *
 * A ZIP import tags a picture with its folders' names, which the DM wrote for
 * themselves. Every member of a campaign was sent the tags of every asset
 * they may see, and found assets by them. A viewer now has the tags of a
 * GLOBAL asset, of one they uploaded and of one in a campaign they run; an
 * administrator has all of them.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';

type Who = 'dm' | 'player' | 'spectator' | 'admin' | 'borrower';
type AssetKey = 'dms' | 'players' | 'global' | 'drawn' | 'lent';

const app = createTestApp();
const users: string[] = [];
const campaigns: string[] = [];
const ids = {} as Record<Who, string>;
const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
const assets = {} as Record<AssetKey, string>;
let table: string;
/** Only this file's assets hold it: in every name, and as a prefix of the tags. */
const word = `atr${Date.now()}`;
const shared = `${word}-shared`;
const DRAWN = 'mistwarden-drawn-map';

beforeAll(async () => {
  for (const who of ['dm', 'player', 'spectator', 'admin', 'borrower'] as const) {
    const user = await createTestUser({ displayName: `Tags ${who}`, role: who === 'admin' ? 'ADMIN' : 'USER' });
    users.push(user.id);
    ids[who] = user.id;
    agents[who] = request.agent(app);
    await agents[who].post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD }).expect(200);
  }
  table = (await createTestCampaign(ids.dm, { name: 'Tagged Table' })).id;
  // The borrower runs a table of their own, and plays at the DM's.
  const other = (await createTestCampaign(ids.borrower, { name: 'Borrowing Table' })).id;
  campaigns.push(table, other);
  await prisma.campaignMembership.createMany({
    data: [
      { userId: ids.dm, campaignId: table, role: 'GM', characterIds: [] },
      { userId: ids.player, campaignId: table, role: 'PLAYER', characterIds: [] },
      { userId: ids.spectator, campaignId: table, role: 'SPECTATOR', characterIds: [] },
      { userId: ids.borrower, campaignId: table, role: 'PLAYER', characterIds: [] },
      { userId: ids.borrower, campaignId: other, role: 'GM', characterIds: [] },
    ],
  });

  const add = async (key: AssetKey, type: 'MAP' | 'TOKEN', scope: 'GLOBAL' | 'CAMPAIGN' | 'USER', uploadedById: string, tags: string[], fileSize: number) => {
    assets[key] = (await prisma.asset.create({
      data: {
        type, scope, uploadedById, campaignId: scope === 'CAMPAIGN' ? table : null, filename: 'x.png', originalName: 'x.png',
        mimeType: 'image/png', fileSize, filePath: '/nonexistent/x.png', name: `${word} ${key}`, tags,
      },
    })).id;
  };
  await add('dms', 'TOKEN', 'CAMPAIGN', ids.dm, [`${word}-Traitor`, shared], 500);
  await add('players', 'TOKEN', 'CAMPAIGN', ids.player, [`${word}-hero`, shared], 400);
  await add('global', 'TOKEN', 'GLOBAL', ids.admin, [`${word}-Beast`, shared.toUpperCase()], 300);
  await add('drawn', 'MAP', 'CAMPAIGN', ids.dm, [`${word}-cellar`, DRAWN], 200);
  // The DM's own picture, on the borrower's map too.
  await add('lent', 'MAP', 'USER', ids.dm, [`${word}-lent`], 100);

  // The table is on the drawn map, so its picture is one the players may see.
  const url = `/api/assets/maps/${assets.drawn}`;
  const map = await prisma.map.create({
    data: { campaignId: table, name: 'Cellar', imageUrl: url, baseLayerUrl: url, width: 10, height: 10, gridSize: 50, annotations: [], tokens: [] },
  });
  await prisma.campaign.update({ where: { id: table }, data: { currentMapId: map.id } });
  await prisma.campaignMembership.create({ data: { userId: ids.dm, campaignId: other, role: 'PLAYER', characterIds: [] } });
  const lentUrl = `/api/assets/maps/${assets.lent}`;
  await prisma.map.create({
    data: { campaignId: other, name: 'Lent', imageUrl: lentUrl, baseLayerUrl: lentUrl, width: 10, height: 10, gridSize: 50, annotations: [], tokens: [] },
  });
});

afterAll(async () => {
  await prisma.campaign.updateMany({ where: { id: { in: campaigns } }, data: { currentMapId: null } });
  await prisma.asset.deleteMany({ where: { uploadedById: { in: users } } });
  await cleanupCampaigns(campaigns);
  await cleanupUsers(users);
  await prisma.$disconnect();
});

const list = async (who: Who, query: Record<string, string>) => {
  const res = await agents[who].get('/api/assets').query(query);
  expect(res.status).toBe(200);
  return res.body as { assets: Array<{ id: string; name: string; tags: string[] }>; pagination: { total: number; totalPages: number } };
};
const keyOf = (name: string) => name.replace(`${word} `, '');
/** Each asset of this file in the viewer's list, with its tags less this file's prefix. */
const listedTags = async (who: Who, query: Record<string, string> = {}) =>
  Object.fromEntries((await list(who, { search: word, ...query })).assets.map((a) => [keyOf(a.name), a.tags.map((t) => t.toLowerCase().replace(`${word}-`, ''))]));
const found = async (who: Who, search: string, query: Record<string, string> = {}) =>
  (await list(who, { search, ...query })).assets.map((a) => keyOf(a.name)).sort();
const tagsOf = async (who: Who, key: AssetKey) => {
  const res = await agents[who].get(`/api/assets/${assets[key]}`);
  expect(res.status).toBe(200);
  return res.body.asset.tags as string[];
};

const ALL = { dms: ['traitor', 'shared'], players: ['hero', 'shared'], global: ['beast', 'shared'], drawn: ['cellar', DRAWN] };

describe('the list', () => {
  it('gives the DM every tag of their campaign, whoever uploaded the asset', async () => {
    expect(await listedTags('dm')).toEqual({ ...ALL, lent: ['lent'] });
    expect(await listedTags('dm', { campaignId: table })).toEqual({ dms: ALL.dms, players: ALL.players, drawn: ALL.drawn });
  });

  it('gives an administrator every tag', async () => {
    expect(await listedTags('admin')).toEqual({ ...ALL, lent: ['lent'] });
    expect(await listedTags('admin', { campaignId: table })).toEqual({ dms: ALL.dms, players: ALL.players, drawn: ALL.drawn });
  });

  it('gives a player the tags of a global asset and of their own, and an empty list for the DM\'s map', async () => {
    expect(await listedTags('player')).toEqual({ players: ALL.players, global: ALL.global, drawn: [] });
    expect(await listedTags('player', { campaignId: table })).toEqual({ players: ALL.players, drawn: [] });
  });

  it.each(['spectator', 'borrower'] as const)('gives a %s the tags of a global asset alone', async (who) => {
    expect(await listedTags(who)).toEqual({ global: ALL.global, drawn: [] });
  });
});

describe('a single asset', () => {
  it.each(['dm', 'admin'] as const)('has its tags for the %s', async (who) => {
    expect(await tagsOf(who, 'dms')).toEqual([`${word}-Traitor`, shared]);
    expect(await tagsOf(who, 'players')).toEqual([`${word}-hero`, shared]);
  });

  it('has them for a player when it is global or their own', async () => {
    expect(await tagsOf('player', 'global')).toEqual([`${word}-Beast`, shared.toUpperCase()]);
    expect(await tagsOf('player', 'players')).toEqual([`${word}-hero`, shared]);
  });

  it.each(['player', 'spectator', 'borrower'] as const)('is not there for a %s when it is the DM\'s', async (who) => {
    expect((await agents[who].get(`/api/assets/${assets.dms}`)).status).toBe(404);
  });

  it('has an empty list for a DM whose map uses another member\'s personal picture', async () => {
    expect(await tagsOf('borrower', 'lent')).toEqual([]);
    expect(await tagsOf('dm', 'lent')).toEqual([`${word}-lent`]);
  });
});

describe('the search by tag', () => {
  it.each(['dm', 'admin'] as const)('finds every tagged asset for the %s, whatever the case', async (who) => {
    expect(await found(who, `${word}-traitor`)).toEqual(['dms']);
    expect(await found(who, shared)).toEqual(['dms', 'global', 'players']);
  });

  it('finds a global asset and their own for a player', async () => {
    expect(await found('player', `${word}-beast`)).toEqual(['global']);
    expect(await found('player', `${word}-HERO`)).toEqual(['players']);
  });

  it.each(['player', 'spectator', 'borrower'] as const)('finds nothing for a %s by a tag of the DM\'s asset', async (who) => {
    const queries: Array<Record<string, string>> = [{}, { campaignId: table }, { limit: '1' }, { sort: 'name' }];
    for (const query of queries) {
      const answer = await list(who, { search: `${word}-traitor`, ...query });
      expect(answer.assets).toEqual([]);
      expect(answer.pagination).toMatchObject({ total: 0, totalPages: 0 });
    }
  });

  it('leaves an asset out, its count included, when others the player may search share the tag', async () => {
    expect(await found('player', shared)).toEqual(['global', 'players']);
    const page = await list('player', { search: shared, sort: 'size', limit: '1' });
    expect(page.assets.map((a) => keyOf(a.name))).toEqual(['players']);
    expect(page.pagination).toMatchObject({ total: 2, totalPages: 2 });
    expect(await found('spectator', shared)).toEqual(['global']);
  });

  it('still finds the DM\'s map by its name for a player', async () => {
    expect(await found('player', `${word} drawn`)).toEqual(['drawn']);
  });
});

describe('a drawn map', () => {
  it('keeps its mark for the DM, who paints on it, and for an administrator', async () => {
    expect(await tagsOf('dm', 'drawn')).toContain(DRAWN);
    expect(await tagsOf('admin', 'drawn')).toContain(DRAWN);
  });

  it('is still served to a player without it, and not found by it', async () => {
    expect(await tagsOf('player', 'drawn')).toEqual([]);
    expect(await found('player', DRAWN, { campaignId: table })).toEqual([]);
  });
});

describe('moving an asset out of a campaign the mover runs', () => {
  it('answers without the tags once it is at a table where they only play', async () => {
    const moved = await prisma.asset.create({
      data: {
        type: 'TOKEN', scope: 'CAMPAIGN', uploadedById: ids.player, campaignId: table, filename: 'x.png', originalName: 'x.png',
        mimeType: 'image/png', fileSize: 1, filePath: '/nonexistent/x.png', name: 'Moved', tags: ['moved'],
      },
    });
    const res = await agents.dm.patch(`/api/assets/${moved.id}/scope`).send({ scope: 'CAMPAIGN', campaignId: campaigns[1] });
    expect(res.status).toBe(200);
    expect(res.body.asset).toMatchObject({ campaignId: campaigns[1], tags: [] });
  });
});
