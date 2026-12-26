/**
 * Experience points for the party (routes/campaignXp.ts): the preview of what
 * creature tokens are worth, and the award to several sheets at once.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import request from 'supertest';
import { randomUUID } from 'crypto';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';

// The broadcast after an award needs a socket server, which this file has not.
jest.mock('../../websocket/utils', () => ({
  ...jest.requireActual('../../websocket/utils'),
  emitCharacterUpdated: jest.fn().mockResolvedValue(undefined),
}));
import { emitCharacterUpdated } from '../../websocket/utils';

const app = createTestApp();
const users: string[] = [];
const campaigns: string[] = [];

const token = (id: string, more: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x: 0, y: 0 }, size: { width: 1, height: 1 }, layer: 'token', visible: true, rotation: 0, conditions: [], metadata: {}, ...more,
});

describe('experience points for the party', () => {
  let campaignId: string;
  let otherCampaignId: string;
  let gmId: string;
  let playerId: string;
  let gm: request.Agent;
  let player: request.Agent;
  let spectator: request.Agent;
  let stranger: request.Agent;
  let bram: string;
  let ida: string;
  let marked: string;
  let unmarked: string;
  let foreign: string;

  const login = async (email: string) => {
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email, password: TEST_PASSWORD })).status).toBe(200);
    return agent;
  };
  const character = async (userId: string, inCampaign: string, name: string, data: Record<string, unknown> = {}, npc: boolean | null = null) =>
    (await prisma.character.create({ data: { userId, campaignId: inCampaign, gameSystem: 'FIFTH_EDITION', name, npc, data: { level: 1, notes: name, ...data } } })).id;
  const dataOf = async (id: string) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as Record<string, unknown>;
  const xpOf = async (id: string) => (await dataOf(id)).experiencePoints;
  const award = (body: Record<string, unknown>, agent: request.Agent = gm, inCampaign = campaignId) =>
    agent.post(`/api/campaigns/${inCampaign}/xp/award`).send({ requestId: randomUUID(), ...body });
  const preview = (body: Record<string, unknown>, agent: request.Agent = gm) => agent.post(`/api/campaigns/${campaignId}/xp/preview`).send(body);

  beforeAll(async () => {
    const [dm, p, s, x] = await Promise.all(['Owner', 'Player', 'Spectator', 'Stranger'].map((n) => createTestUser({ displayName: `XP ${n}` })));
    users.push(dm.id, p.id, s.id, x.id);
    gmId = dm.id;
    playerId = p.id;
    const campaign = await createTestCampaign(dm.id, { gameSystem: 'FIFTH_EDITION' });
    const other = await createTestCampaign(x.id, { gameSystem: 'FIFTH_EDITION' });
    campaigns.push(campaign.id, other.id);
    campaignId = campaign.id;
    otherCampaignId = other.id;
    await prisma.campaignMembership.createMany({
      data: [
        { userId: dm.id, campaignId, role: 'GM', characterIds: [] },
        { userId: p.id, campaignId, role: 'PLAYER', characterIds: [] },
        { userId: s.id, campaignId, role: 'SPECTATOR', characterIds: [] },
        { userId: x.id, campaignId: otherCampaignId, role: 'GM', characterIds: [] },
      ],
    });
    bram = await character(p.id, campaignId, 'Bram');
    ida = await character(p.id, campaignId, 'Ida');
    marked = await character(p.id, campaignId, 'Marked', {}, true);
    unmarked = await character(dm.id, campaignId, 'Unmarked');
    foreign = await character(x.id, otherCampaignId, 'Elsewhere');
    await prisma.map.create({
      data: {
        campaignId, name: 'Cave', imageUrl: '', baseLayerUrl: '', width: 10, height: 10, annotations: [],
        tokens: [
          token('own', { statBlock: { challengeRating: '1', xp: 150 } }),
          token('rated', { statBlock: { challengeRating: '1/4' } }),
          token('blank', { statBlock: {} }),
          token('hero', { characterId: bram }),
        ],
      },
    });
    // One after another: the server limits how many passwords one address may have checked at once.
    gm = await login(dm.email);
    player = await login(p.email);
    spectator = await login(s.email);
    stranger = await login(x.email);
  });

  beforeEach(async () => {
    jest.mocked(emitCharacterUpdated).mockClear();
    await prisma.campaign.update({ where: { id: campaignId }, data: { advancement: 'xp', gameSystem: 'FIFTH_EDITION' } });
    for (const id of [bram, ida, marked, unmarked, foreign]) {
      const data = await dataOf(id);
      await prisma.character.update({ where: { id }, data: { data: { ...data, experiencePoints: 0 } } });
    }
  });

  afterAll(async () => {
    await cleanupCampaigns(campaigns);
    await cleanupUsers(users);
    await prisma.$disconnect();
  });

  it('works out each creature, the sum and the share', async () => {
    const res = await preview({ tokenIds: ['own', 'rated', 'blank', 'hero', 'gone'], characterIds: [bram, ida, marked] });
    expect(res.status).toBe(200);
    expect(res.body.creatures.map((c: { tokenId: string; points: number | null }) => [c.tokenId, c.points]))
      .toEqual([['own', 150], ['rated', 50], ['blank', null], ['hero', null]]);
    expect(res.body).toMatchObject({ unknownTokenIds: ['gone'], sum: 200, unknown: 2, share: { each: 100, rest: 0, characterIds: [bram, ida] } });
    expect(res.body.skipped).toEqual([{ characterId: marked, name: 'Marked', reason: 'An NPC sheet' }]);
    expect((await preview({ tokenIds: ['rated'] })).body.share).toBeNull();
  });

  it('pays a creature once: an award marks its token, and a second one for it is refused', async () => {
    expect((await award({ characterIds: [bram], pointsEach: 150, tokenIds: ['own'] })).status).toBe(200);
    const listed = (await preview({ tokenIds: ['own', 'rated'] })).body.creatures;
    expect(listed.map((c: { awarded?: boolean }) => c.awarded ?? false)).toEqual([true, false]);
    const again = await award({ characterIds: [bram], pointsEach: 200, tokenIds: ['own', 'rated'] });
    expect(again.status).toBe(409);
    expect(await xpOf(bram)).toBe(150);
    expect((await award({ characterIds: [bram], pointsEach: 50, tokenIds: ['rated'] })).status).toBe(200);
    expect(await xpOf(bram)).toBe(200);
  });

  it.each(['player', 'spectator', 'stranger'])('refuses a %s both routes, with no number in the answer', async (who) => {
    const agent = { player, spectator, stranger }[who]!;
    for (const res of [await preview({ tokenIds: ['own'] }, agent), await award({ characterIds: [bram], pointsEach: 10 }, agent)]) {
      expect(res.status).toBe(403);
      expect(JSON.stringify(res.body)).not.toMatch(/points|challenge|150/i);
    }
    expect(await xpOf(bram)).toBe(0);
  });

  it.each([
    [{ advancement: 'milestone' }, /milestone/],
    [{ gameSystem: 'FANTASY_D20' as const }, /5E/],
  ])('refuses a campaign set to %o', async (change, message) => {
    await prisma.campaign.update({ where: { id: campaignId }, data: change });
    for (const res of [await preview({ tokenIds: ['own'] }), await award({ characterIds: [bram], pointsEach: 10 })]) {
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(message);
    }
    expect(await xpOf(bram)).toBe(0);
  });

  it('adds the points to each sheet, keeps the rest of it, and names who reaches the next level', async () => {
    const res = await award({ characterIds: [bram, ida], pointsEach: 300 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ each: 300, rest: 0, skipped: [] });
    expect(res.body.awarded).toEqual(expect.arrayContaining([
      { characterId: bram, name: 'Bram', experiencePoints: 300, reachesLevel: 2 },
      { characterId: ida, name: 'Ida', experiencePoints: 300, reachesLevel: 2 },
    ]));
    expect(await dataOf(bram)).toEqual({ level: 1, notes: 'Bram', experiencePoints: 300 });
    expect(emitCharacterUpdated).toHaveBeenCalledTimes(2);
  });

  it('splits a total among those who take points, and skips the others by name', async () => {
    const res = await award({ characterIds: [bram, ida, marked, unmarked, foreign], total: 101 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ each: 50, rest: 1 });
    expect(res.body.skipped).toHaveLength(3);
    expect(res.body.skipped).toEqual(expect.arrayContaining([
      { characterId: marked, name: 'Marked', reason: 'An NPC sheet' },
      { characterId: unmarked, name: 'Unmarked', reason: 'An NPC sheet' },
      { characterId: foreign, reason: 'Not a character of this campaign' },
    ]));
    expect(await Promise.all([bram, ida, marked, unmarked, foreign].map(xpOf))).toEqual([50, 50, 0, 0, 0]);
  });

  it('refuses where nobody would get a point', async () => {
    expect((await award({ characterIds: [foreign], pointsEach: 5 })).status).toBe(400);
    expect((await award({ characterIds: [bram, ida], total: 1 })).status).toBe(400);
    expect((await award({ characterIds: [bram], pointsEach: 5, total: 5 })).status).toBe(400);
    expect((await award({ characterIds: [bram], pointsEach: 0 })).status).toBe(400);
    expect((await award({ characterIds: [bram] })).status).toBe(400);
    expect(await Promise.all([bram, ida, foreign].map(xpOf))).toEqual([0, 0, 0]);
  });

  it('awards once for one requestId, sent again or twice at once', async () => {
    const body = { requestId: randomUUID(), characterIds: [bram, ida], pointsEach: 100 };
    const [first, second] = await Promise.all([award(body), award(body)]);
    const third = await award(body);
    expect([first.status, second.status, third.status]).toEqual([200, 200, 200]);
    // One of the two is the award; every other answer says that it added nothing.
    const { repeated: _r, ...answer } = first.body;
    for (const r of [second, third]) expect(r.body).toMatchObject(answer);
    expect([first, second].filter((r) => r.body.repeated === undefined)).toHaveLength(1);
    expect([first, second].filter((r) => r.body.repeated === true)).toHaveLength(1);
    expect(third.body.repeated).toBe(true);
    expect(await Promise.all([bram, ida].map(xpOf))).toEqual([100, 100]);
    expect((await award({ ...body, pointsEach: 200 })).status).toBe(409);
    expect(await xpOf(bram)).toBe(100);
  });

  it('forgets a refused request, so it may be sent again', async () => {
    const body = { requestId: randomUUID(), characterIds: [marked], pointsEach: 100 };
    expect((await award(body)).status).toBe(400);
    await prisma.character.update({ where: { id: marked }, data: { npc: false } });
    const sent = await award(body);
    expect(sent.status).toBe(200);
    expect(sent.body).not.toHaveProperty('repeated');
    await prisma.character.update({ where: { id: marked }, data: { npc: true } });
  });

  it('adds both of two awards made at once', async () => {
    const [a, b] = await Promise.all([award({ characterIds: [bram, ida], pointsEach: 10 }), award({ characterIds: [ida, bram], pointsEach: 25 })]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(await Promise.all([bram, ida].map(xpOf))).toEqual([35, 35]);
  });

  it('reads an unmarked sheet by its owner\'s role', async () => {
    const own = await character(playerId, campaignId, 'Fresh');
    const theirs = await character(gmId, campaignId, 'Kept');
    const res = await award({ characterIds: [own, theirs], pointsEach: 5 });
    expect(res.body.awarded.map((a: { characterId: string }) => a.characterId)).toEqual([own]);
    expect(res.body.skipped.map((a: { characterId: string }) => a.characterId)).toEqual([theirs]);
  });
});
