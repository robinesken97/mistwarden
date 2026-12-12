// Added for Mistwarden on 2026-12-12.
/**
 * POST /api/characters/:id/feature-sync (services/featureMappings.ts): who may
 * re-sync a character's features (its owner, its campaign's GM; another
 * player and a spectator are told it is not there), that a dry run writes
 * nothing, that a run writes what it reported and a second run finds nothing
 * more, and that a character without a campaign works for its owner.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { GameSystem } from '@prisma/client';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { getBlankTemplate } from '../../utils/character-templates';
import { toJson } from '../../utils/prisma-json';

const app = createTestApp();
const blank = () => getBlankTemplate(GameSystem.FIFTH_EDITION).data as Record<string, unknown>;

/** A rogue with Sneak Attack from the class (an SRD mapping: a rider), a rider set by hand, a name nobody maps, and a Ring of Protection beside a typed Other. */
const rogueSheet = () => ({
  ...blank(),
  characterName: 'Vex',
  classes: [{ name: 'Rogue', level: 3 }],
  featuresAndTraits: [
    { name: 'Sneak Attack (2d6)', description: '', origin: { kind: 'class', owner: 'Rogue', level: 1 } },
    { name: 'Cunning Action', description: '', origin: { kind: 'class', owner: 'Rogue', level: 2 } },
    { name: 'Lantern Knack', description: '', rider: { bonus: 2 } },
  ],
  inventory: [{ name: 'Ring of Protection', quantity: 1, equipped: true }],
  savingThrows: { ...(blank().savingThrows as object), dexterity: { proficient: true, otherBonus: 1 } },
});

type Who = { id: string; agent: request.Agent };
const users: string[] = [];
const campaigns: string[] = [];
let gm: Who;
let owner: Who;
let otherPlayer: Who;
let spectator: Who;
let rogueId: string;
let soloId: string;

async function signedIn(displayName: string): Promise<Who> {
  const user = await createTestUser({ displayName });
  users.push(user.id);
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return { id: user.id, agent };
}

const sync = (who: Who, id: string, body: object = {}) => who.agent.post(`/api/characters/${id}/feature-sync`).send(body);
const stored = async (id: string) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data;

beforeAll(async () => {
  [gm, owner, otherPlayer, spectator] = [await signedIn('Sync GM'), await signedIn('Sync owner'), await signedIn('Sync other'), await signedIn('Sync watcher')];
  const campaign = await createTestCampaign(gm.id, { gameSystem: 'FIFTH_EDITION' });
  campaigns.push(campaign.id);
  rogueId = (await prisma.character.create({ data: { userId: owner.id, campaignId: campaign.id, name: 'Vex', gameSystem: 'FIFTH_EDITION', data: toJson(rogueSheet()) } })).id;
  soloId = (await prisma.character.create({ data: { userId: owner.id, name: 'Solo', gameSystem: 'FIFTH_EDITION', data: toJson(rogueSheet()) } })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gm.id, campaignId: campaign.id, role: 'GM', characterIds: [] },
      { userId: owner.id, campaignId: campaign.id, role: 'PLAYER', characterIds: [rogueId] },
      { userId: otherPlayer.id, campaignId: campaign.id, role: 'PLAYER', characterIds: [] },
      { userId: spectator.id, campaignId: campaign.id, role: 'SPECTATOR', characterIds: [] },
    ],
  });
});

beforeEach(async () => {
  await prisma.character.updateMany({ where: { id: { in: [rogueId, soloId] } }, data: { data: toJson(rogueSheet()) } });
});

afterAll(async () => {
  await prisma.character.deleteMany({ where: { id: { in: [rogueId, soloId] } } });
  await cleanupCampaigns(campaigns);
  await cleanupUsers(users);
  await prisma.$disconnect();
});

describe('who may', () => {
  it('turns away another player and a spectator as if it were not there, and a caller not signed in', async () => {
    expect((await sync(otherPlayer, rogueId)).status).toBe(404);
    expect((await sync(spectator, rogueId)).status).toBe(404);
    expect((await sync(otherPlayer, soloId)).status).toBe(404);
    expect((await sync(gm, soloId)).status).toBe(404);
    expect((await request(app).post(`/api/characters/${rogueId}/feature-sync`).send({})).status).toBe(401);
    expect((await sync(owner, rogueId, { dryRun: 'yes' })).status).toBe(400);
  });

  it('lets the GM run it', async () => {
    const res = await sync(gm, rogueId);
    expect(res.status).toBe(200);
    expect(res.body.changes.map((c: { key: string }) => c.key)).toEqual(['rider']);
  });
});

describe('a run', () => {
  it('as a dry run reports and writes nothing', async () => {
    const before = await stored(rogueId);
    const res = await sync(owner, rogueId, { dryRun: true });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ dryRun: true, changes: [{ index: 0, feature: 'Sneak Attack (2d6)', key: 'rider' }] });
    expect(res.body.character).toBeUndefined();
    // The ring's term meets the typed Other of the Dexterity save.
    expect(res.body.otherConflicts).toEqual([{ kind: 'save', key: 'dexterity', other: 1, effects: ['Ring of Protection'] }]);
    // No library holds "Lantern Knack": listed, left alone.
    expect(res.body.unmapped).toEqual([{ index: 2, feature: 'Lantern Knack', reason: 'none', candidates: [] }]);
    expect(await stored(rogueId)).toEqual(before);
  });

  it('writes what it reported, keeps the hand-set block, and a second run finds nothing', async () => {
    const res = await sync(owner, rogueId);
    expect(res.status).toBe(200);
    const features = (await stored(rogueId) as { featuresAndTraits: Array<Record<string, unknown>> }).featuresAndTraits;
    expect(features[0]).toMatchObject({ rider: { dice: { count: { class: 'rogue', divideUp: 2 }, sides: 6 }, oncePer: 'turn' }, blocksMode: { rider: 'computed' } });
    expect(features[2]).toEqual(rogueSheet().featuresAndTraits[2]);
    expect(res.body.character.data.featuresAndTraits[0].rider).toBeDefined();
    const again = await sync(owner, rogueId);
    expect(again.body.changes).toEqual([]);
  });

  it('works for its owner on a character without a campaign', async () => {
    expect((await sync(owner, soloId)).body.changes).toHaveLength(1);
    expect((await sync(owner, soloId)).body.changes).toHaveLength(0);
  });
});
