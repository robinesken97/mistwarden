/**
 * An export's database work does not grow with the files it holds: it asked
 * twice for each, 5758 queries for 2680 files.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'mistwarden-export-queries-'));
process.env.UPLOAD_DIR = path.join(SCRATCH, 'uploads');

import { Client } from 'pg';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';

const app = createTestApp();
let gmId: string;
let campaignId: string;
let agent: ReturnType<typeof request.agent>;

/** A scene whose picture and `tokens` tokens each have a file of their own. */
async function scene(name: string, tokens: number) {
  const ids = Array.from({ length: tokens + 1 }, () => crypto.randomUUID());
  fs.mkdirSync(process.env.UPLOAD_DIR!, { recursive: true });
  for (const id of ids) fs.writeFileSync(path.join(process.env.UPLOAD_DIR!, `${id}.png`), 'x');
  await prisma.asset.createMany({
    data: ids.map((id, i) => ({
      id, type: i === 0 ? 'MAP' as const : 'TOKEN' as const, scope: 'CAMPAIGN' as const, campaignId, uploadedById: gmId, filename: `${id}.png`,
      originalName: `${id}.png`, mimeType: 'image/png', fileSize: 1, filePath: path.join(process.env.UPLOAD_DIR!, `${id}.png`), name,
    })),
  });
  await prisma.map.create({
    data: {
      campaignId, name, imageUrl: `/api/assets/maps/${ids[0]}`, baseLayerUrl: `/api/assets/maps/${ids[0]}`, width: 10, height: 10, gridSize: 50, annotations: [],
      tokens: ids.slice(1).map((id) => ({ id: crypto.randomUUID(), name, x: 0, y: 0, size: 1, type: 'monster', imageUrl: `/api/assets/tokens/${id}` })),
    },
  });
}

const exported = () => agent.get(`/api/campaigns/${campaignId}/export`);

/** How many queries `ask` makes. */
async function queriesOf(ask: () => Promise<unknown>): Promise<number> {
  const query = jest.spyOn(Client.prototype, 'query');
  try {
    await ask();
    return query.mock.calls.length;
  } finally {
    query.mockRestore();
  }
}

beforeAll(async () => {
  const gm = await createTestUser({ displayName: 'Export Queries DM' });
  gmId = gm.id;
  campaignId = (await createTestCampaign(gmId, { name: 'Many Files' })).id;
  await prisma.campaignMembership.create({ data: { userId: gmId, campaignId, role: 'GM', characterIds: [] } });
  agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: gm.email, password: TEST_PASSWORD })).status).toBe(200);
});

afterAll(async () => {
  await prisma.campaign.deleteMany({ where: { ownerId: gmId } });
  await cleanupUsers([gmId]);
  await prisma.$disconnect();
  fs.rmSync(SCRATCH, { recursive: true, force: true });
});

it('asks the database no more often for forty files than for four', async () => {
  await scene('One', 3);
  const few = await queriesOf(exported);
  for (let i = 0; i < 4; i++) await scene(`More ${i}`, 8);
  expect(await queriesOf(exported)).toBe(few);
});
