// Added for Mistwarden on 2027-01-02.
/**
 * An effect's source may not name a placed area or a made item (rules/effects/model.ts RESERVED_SOURCES): only the server writes
 * such an id. A library item, a mapping and `effect.apply` with one are refused; a sheet, which may hold one from before, is
 * saved, created and imported without it.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupCampaigns, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { GameSystem } from '../../game-systems';
import { toJson } from '../../utils/prisma-json';
import { EffectApplySchema } from '../../validators/effects';
import { featureMappingSchema } from '../../validators/featureMappings';
import { getBlankCharacterTemplate } from '../../validators/game-systems';

jest.setTimeout(60000);

const app = createTestApp();
type Agent = ReturnType<typeof request.agent>;
const IDS = ['named:placed:an-area', 'named:made:an-item'];
let users: Array<{ id: string; email: string }>;
let campaignId: string, heroId: string;
let gm: Agent, player: Agent;
const effect = (id: string) => ({ name: 'Test Claim', source: { kind: 'feature', name: 'Test Claim', id }, modifiers: [{ kind: 'bonus', target: 'ac', amount: 1 }], onEnd: { name: 'Test After', source: { kind: 'feature', name: 'Test After', id }, modifiers: [] } });
/** One in a feature, one in an item that is carried. */
const sheet = (id?: string) => ({
  ...(getBlankCharacterTemplate(GameSystem.FIFTH_EDITION) as object), characterName: 'Vela', hp: { current: 20, maximum: 20, temporary: 0 },
  ...(id && { featuresAndTraits: [{ name: 'Test Claim', description: '', effects: [effect(id)] }], inventory: [{ name: 'Test Charm', quantity: 1, effects: [effect(id)] }] }),
});
const stored = async (id = heroId) => JSON.stringify((await prisma.character.findUniqueOrThrow({ where: { id } })).data);

beforeAll(async () => {
  const stamp = randomUUID().slice(0, 8);
  users = await Promise.all(['gm', 'player'].map((who) => createTestUser({ email: `reserved-${who}-${stamp}@test.mistwarden.local` })));
  campaignId = (await createTestCampaign(users[0].id, { name: `Reserved ${stamp}`, gameSystem: GameSystem.FIFTH_EDITION })).id;
  heroId = (await prisma.character.create({ data: { userId: users[1].id, campaignId, name: 'Vela', gameSystem: 'FIFTH_EDITION', data: toJson(sheet()) } })).id;
  await prisma.campaignMembership.deleteMany({ where: { campaignId } });
  await prisma.campaignMembership.createMany({ data: [{ userId: users[0].id, campaignId, role: 'GM', characterIds: [] }, { userId: users[1].id, campaignId, role: 'PLAYER', characterIds: [heroId] }] });
  [gm, player] = [request.agent(app), request.agent(app)];
  for (const [i, agent] of [gm, player].entries()) expect((await agent.post('/api/auth/login').send({ email: users[i].email, password: TEST_PASSWORD })).status).toBe(200);
});
afterAll(async () => {
  await prisma.itemTemplate.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await cleanupCampaigns([campaignId]);
  await cleanupUsers(users.map((u) => u.id));
});

describe.each(IDS)('the source %s', (id) => {
  it('is left off a player\'s sheet and an item on it, and the rest of both is kept', async () => {
    expect((await player.put(`/api/characters/${heroId}`).send({ data: sheet(id) })).status).toBe(200);
    expect(await stored()).not.toContain(id);
    expect((await stored()).match(/Test Claim/g)!.length).toBeGreaterThan(2);
  });

  it('does not keep a stored sheet that has it from loading and saving', async () => {
    await prisma.character.update({ where: { id: heroId }, data: { data: toJson(sheet(id)) } });
    const { body, status } = await player.get(`/api/characters/${heroId}`);
    expect(status).toBe(200);
    expect((await player.put(`/api/characters/${heroId}`).send({ data: (body.character ?? body).data })).status).toBe(200);
    expect(await stored()).not.toContain(id);
  });

  it('is left off a character that is imported', async () => {
    const made = await player.post('/api/characters').send({ name: 'Nim', gameSystem: 'FIFTH_EDITION', data: sheet(id) });
    expect(made.status).toBe(201);
    expect(await stored((made.body.character ?? made.body).id)).not.toContain(id);
  });

  it('is refused on an item of the library, in a mapping and as an effect is applied', async () => {
    const item = (effects: unknown[]) => gm.post(`/api/campaigns/${campaignId}/items`).send({ name: `Test Charm ${randomUUID()}`, kind: 'wondrous', gameSystem: 'FIFTH_EDITION', effects });
    const plain = { ...effect(id), source: { kind: 'item', name: 'Test Charm' }, onEnd: undefined };
    expect((await item([plain])).status).toBe(201);
    expect((await item([plain, effect(id)])).status).toBe(400);
    expect(featureMappingSchema.safeParse({ effects: [plain] }).success).toBe(true);
    expect(featureMappingSchema.safeParse({ effects: [effect(id)] }).success).toBe(false);
    expect(EffectApplySchema.safeParse({ targets: [{ characterId: heroId }], effect: plain }).success).toBe(true);
    expect(EffectApplySchema.safeParse({ targets: [{ characterId: heroId }], effect: { ...effect(id), onEnd: undefined } }).success).toBe(false);
  });
});
