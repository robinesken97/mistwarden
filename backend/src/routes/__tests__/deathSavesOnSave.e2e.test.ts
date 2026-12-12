/**
 * A whole-sheet save (the editor, update_character) that heals a 5E character
 * from 0 hit points resets its death saves, as the campaign's `deathSaves`
 * mode says (Mistwarden, 2026-12-12). A save that sets the counters itself
 * is kept as sent.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupCampaigns, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { getBlankCharacterTemplate } from '../../validators/game-systems';
import { GameSystem } from '../../game-systems';
import { toJson } from '../../utils/prisma-json';
import { clearState, deathSaveRolledNow, setState } from '../../websocket/initiativeState';

jest.setTimeout(30000);

const app = createTestApp();
let gmId: string;
let campaignId: string;
let characterId: string;
let gm: ReturnType<typeof request.agent>;

type Saves = { successes: number; failures: number };
const blank = getBlankCharacterTemplate(GameSystem.FIFTH_EDITION) as Record<string, unknown>;
const sheet = (current: number, deathSaves: Saves) => ({ ...blank, hp: { current, maximum: 20, temporary: 0 }, deathSaves });
const saves = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).data as unknown as { deathSaves: Saves }).deathSaves;

beforeAll(async () => {
  const stamp = randomUUID().slice(0, 8);
  const user = await createTestUser({ email: `deathsave-put-${stamp}@test.mistwarden.local`, displayName: 'GM' });
  gmId = user.id;
  campaignId = (await createTestCampaign(gmId, { name: `Death saves on save ${stamp}` })).id;
  await prisma.campaignMembership.create({ data: { userId: gmId, campaignId, role: 'GM', characterIds: [] } });
  characterId = (await prisma.character.create({
    data: { userId: gmId, campaignId, name: 'Liora', gameSystem: 'FIFTH_EDITION', data: toJson(sheet(0, { successes: 2, failures: 2 })) },
  })).id;
  gm = request.agent(app);
  expect((await gm.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
});

beforeEach(async () => {
  await prisma.character.update({ where: { id: characterId }, data: { data: toJson(sheet(0, { successes: 2, failures: 2 })) } });
});

afterAll(async () => {
  await prisma.character.deleteMany({ where: { id: characterId } });
  await cleanupCampaigns([campaignId]);
  await cleanupUsers([gmId]);
});

const put = (data: unknown) => gm.put(`/api/characters/${characterId}`).send({ data });

it('resets them when the save heals from 0 and leaves them as stored (auto, the default)', async () => {
  expect((await put(sheet(6, { successes: 2, failures: 2 }))).status).toBe(200);
  expect(await saves()).toEqual({ successes: 0, failures: 0 });
});

it('keeps counters the save sets itself', async () => {
  expect((await put(sheet(6, { successes: 1, failures: 0 }))).status).toBe(200);
  expect(await saves()).toEqual({ successes: 1, failures: 0 });
});

it('leaves them in suggest and manual mode', async () => {
  for (const mode of ['suggest', 'manual'] as const) {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { deathSaves: mode } } });
    await prisma.character.update({ where: { id: characterId }, data: { data: toJson(sheet(0, { successes: 2, failures: 2 })) } });
    expect((await put(sheet(6, { successes: 2, failures: 2 }))).status).toBe(200);
    expect(await saves()).toEqual({ successes: 2, failures: 2 });
  }
  await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } });
});

it('marks the turn\'s death save as made when a pip is added on the character\'s own turn, and not off it', async () => {
  const entry = (tokenId: string, id: string | null) => ({ tokenId, mapId: 'm', name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'player' as const, disposition: null, characterId: id });
  try {
    await prisma.character.update({ where: { id: characterId }, data: { data: toJson(sheet(0, { successes: 0, failures: 0 })) } });
    setState(campaignId, { active: true, round: 1, currentTokenId: 'g', combatants: [entry('g', null), entry('l', characterId)] });
    expect((await put(sheet(0, { successes: 0, failures: 1 }))).status).toBe(200);
    expect(deathSaveRolledNow(campaignId)).toBe(false);
    setState(campaignId, { active: true, round: 1, currentTokenId: 'l', combatants: [entry('g', null), entry('l', characterId)] });
    expect((await put(sheet(0, { successes: 1, failures: 1 }))).status).toBe(200);
    expect(deathSaveRolledNow(campaignId)).toBe(true);
  } finally {
    clearState(campaignId);
  }
});

describe('attunement on a save', () => {
  const ringed = (n: number) => ({ ...sheet(5, { successes: 0, failures: 0 }), inventory: Array.from({ length: n }, (_, i) => ({ name: `Ring ${i}`, requiresAttunement: true, attuned: true })) });

  it('refuses a save that attunes a fourth item, and stores nothing', async () => {
    await prisma.character.update({ where: { id: characterId }, data: { data: toJson(ringed(3)) } });
    const res = await put(ringed(4));
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/^At most 3 items can be attuned at once/);
  });

  it('still saves hit points and pips on a sheet already past it', async () => {
    await prisma.character.update({ where: { id: characterId }, data: { data: toJson(ringed(4)) } });
    expect((await put({ ...ringed(4), hp: { current: 2, maximum: 20, temporary: 0 }, deathSaves: { successes: 1, failures: 0 } })).status).toBe(200);
    expect((await put(ringed(5))).status).toBe(400);
  });
});
