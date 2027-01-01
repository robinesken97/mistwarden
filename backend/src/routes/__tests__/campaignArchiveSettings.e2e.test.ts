// Added for Mistwarden on 2027-01-01.
/**
 * The settings a campaign archive carries besides the table rules: automation,
 * the ability score methods, the chat cooldown and the AI permissions. An
 * archive from before they were carried still imports, each at its default.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { writeZip } from '../../__tests__/helpers/zipFixtures';
import { importCampaign } from '../../services/campaignImporter';

const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'archive-settings-'));
const app = createTestApp();
let gmId: string;
let gm: ReturnType<typeof request.agent>;

const SETTINGS = {
  automation: { attackDamage: 'manual', concentration: 'suggest', dice: 'table', reactionTimeout: '30s', playerResults: 'apply' },
  abilityMethods: ['pointBuy', 'standard'],
  chatCooldownEnabled: true,
  chatCooldownSeconds: 42,
  playersMayUseAi: true,
  aiDraftsPerDay: 3,
};
const DEFAULTS = {
  automation: {}, abilityMethods: ['standard', 'pointBuy', 'roll', 'manual'], chatCooldownEnabled: false, chatCooldownSeconds: 5, playersMayUseAi: false, aiDraftsPerDay: 10,
};

/** An archive holding nothing but these settings. */
async function archive(name: string, settings: object): Promise<string> {
  const file = path.join(SCRATCH, `${name}.mistwarden`);
  await writeZip(file, [
    { name: 'manifest.json', data: JSON.stringify({
      formatVersion: 1, exportedAt: '2026-12-20T12:00:00.000Z', exportedFrom: 'Mistwarden v2.0.0', campaignName: name, gameSystem: 'FIFTH_EDITION',
      mapCount: 0, tokenCount: 0, creatureCount: 0, tokenTemplateCount: 0, assetCount: 0, includesAudio: false, totalSizeBytes: 0,
    }) },
    { name: 'campaign.json', data: JSON.stringify({ name, description: '', gameSystem: 'FIFTH_EDITION', ...settings }) },
  ]);
  return file;
}
const imported = async (file: string) => prisma.campaign.findUniqueOrThrow({ where: { id: (await importCampaign(file, gmId)).campaignId } });

beforeAll(async () => {
  const user = await createTestUser({ displayName: 'Archive GM' });
  gmId = user.id;
  gm = request.agent(app);
  expect((await gm.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
});

afterAll(async () => {
  await prisma.campaign.deleteMany({ where: { ownerId: gmId } });
  await cleanupUsers([gmId]);
  await prisma.$disconnect();
  fs.rmSync(SCRATCH, { recursive: true, force: true });
});

it('comes back with every one of them as it was exported', async () => {
  const source = await createTestCampaign(gmId, { name: 'Settings source' });
  await prisma.campaignMembership.create({ data: { userId: gmId, campaignId: source.id, role: 'GM', characterIds: [] } });
  await prisma.campaign.update({ where: { id: source.id }, data: SETTINGS });
  const res = await gm.get(`/api/campaigns/${source.id}/export`).buffer(true).parse((r, done) => {
    const chunks: Buffer[] = [];
    r.on('data', (c: Buffer) => chunks.push(c));
    r.on('end', () => done(null, Buffer.concat(chunks)));
  });
  expect(res.status).toBe(200);
  const file = path.join(SCRATCH, 'round-trip.mistwarden');
  fs.writeFileSync(file, res.body as Buffer);
  expect(await imported(file)).toMatchObject(SETTINGS);
});

it('from before they were carried imports with each at its default, and creatures at one square as before', async () => {
  expect(await imported(await archive('Older', {}))).toMatchObject({ ...DEFAULTS, useCreatureSize: false });
});

it('with a value this version does not know drops that one alone', async () => {
  const file = await archive('Newer', {
    automation: { attackDamage: 'suggest', dice: 'cloud', telepathy: 'auto' }, abilityMethods: ['bribery'],
    chatCooldownEnabled: 'yes', chatCooldownSeconds: 9000, playersMayUseAi: 1, aiDraftsPerDay: 7,
  });
  expect(await imported(file)).toMatchObject({ ...DEFAULTS, automation: { attackDamage: 'suggest' }, aiDraftsPerDay: 7 });
});
