/**
 * Campaign.trackEncumbrance (Mistwarden, 2026-12-13): off for a new campaign
 * since 2026-12-14 (C-p12), saved by PUT /api/campaigns/:id, read by the sheet with the character's campaign, and
 * carried through an export and an import.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'cozyvtt-encumbrance-'));
process.env.UPLOAD_DIR = path.join(SCRATCH, 'uploads');

import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { prepareCampaignExport } from '../../services/campaignExporter';
import { importCampaign } from '../../services/campaignImporter';

const app = createTestApp();
const users: string[] = [];
const campaigns: string[] = [];

describe('Campaign.trackEncumbrance', () => {
  let gmId: string;
  let campaignId: string;
  let characterId: string;
  let gmAgent: request.Agent;

  beforeAll(async () => {
    const gm = await createTestUser({ displayName: 'Encumbrance DM' });
    users.push(gm.id);
    gmId = gm.id;
    const campaign = await createTestCampaign(gm.id, { gameSystem: 'FIFTH_EDITION' });
    campaigns.push(campaign.id);
    campaignId = campaign.id;
    await prisma.campaignMembership.create({ data: { userId: gm.id, campaignId, role: 'GM', characterIds: [] } });
    const character = await prisma.character.create({
      data: { userId: gm.id, campaignId, gameSystem: 'FIFTH_EDITION', name: 'Bram', data: { characterName: 'Bram' } },
    });
    characterId = character.id;
    gmAgent = request.agent(app);
    expect((await gmAgent.post('/api/auth/login').send({ email: gm.email, password: TEST_PASSWORD })).status).toBe(200);
  });

  afterAll(async () => {
    await cleanupCampaigns(campaigns);
    await cleanupUsers(users);
    await prisma.$disconnect();
    fs.rmSync(SCRATCH, { recursive: true, force: true });
  });

  it('is off for a campaign made by POST /api/campaigns', async () => {
    const made = await gmAgent.post('/api/campaigns').send({ name: 'Light Packs', gameSystem: 'FIFTH_EDITION' });
    expect(made.status).toBe(201);
    const id = made.body.campaign?.id ?? made.body.id;
    campaigns.push(id);
    expect((await gmAgent.get(`/api/campaigns/${id}`)).body.campaign.trackEncumbrance).toBe(false);
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id } })).trackEncumbrance).toBe(false);
  });

  it('is on once the DM turns it on, then reads off on the campaign and on the sheet once turned off', async () => {
    const on = await gmAgent.put(`/api/campaigns/${campaignId}`).send({ trackEncumbrance: true });
    expect(on.status).toBe(200);
    expect((await gmAgent.get(`/api/campaigns/${campaignId}`)).body.campaign.trackEncumbrance).toBe(true);
    expect((await gmAgent.get(`/api/characters/${characterId}`)).body.character.campaign.trackEncumbrance).toBe(true);

    const off = await gmAgent.put(`/api/campaigns/${campaignId}`).send({ trackEncumbrance: false });
    expect(off.status).toBe(200);
    expect(off.body.campaign.trackEncumbrance).toBe(false);
    expect((await gmAgent.get(`/api/campaigns/${campaignId}`)).body.campaign.trackEncumbrance).toBe(false);
    expect((await gmAgent.get(`/api/characters/${characterId}`)).body.character.campaign.trackEncumbrance).toBe(false);
  });

  it('refuses a value that is not true or false', async () => {
    const res = await gmAgent.put(`/api/campaigns/${campaignId}`).send({ trackEncumbrance: 'no' });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('trackEncumbrance must be true or false');
  });

  it('goes with the campaign through export and import', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { trackEncumbrance: false } });
    const file = path.join(SCRATCH, 'archive.cozyvtt');
    const prepared = await prepareCampaignExport(campaignId, { userId: gmId, isAdmin: false });
    await prepared.writeTo(fs.createWriteStream(file));
    const result = await importCampaign(file, gmId);
    campaigns.push(result.campaignId);
    expect((await prisma.campaign.findUnique({ where: { id: result.campaignId } }))?.trackEncumbrance).toBe(false);
  });
});
