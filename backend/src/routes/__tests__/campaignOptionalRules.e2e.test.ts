/**
 * Campaign.optionalRules (Mistwarden, 2026-12-14): every rule at its default for a new campaign (cover, feats and
 * multiclassing on, flanking off), saved by PUT /api/campaigns/:id merged into what is stored, read by the sheet with
 * the character's campaign, sent to the table, and carried through an export and an import.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'cozyvtt-optional-rules-'));
process.env.UPLOAD_DIR = path.join(SCRATCH, 'uploads');

import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { prepareCampaignExport } from '../../services/campaignExporter';
import { importCampaign } from '../../services/campaignImporter';
import { optionalRulesOf } from '../../utils/rules/optionalRules';

const app = createTestApp();
const users: string[] = [];
const campaigns: string[] = [];

describe('Campaign.optionalRules', () => {
  let gmId: string;
  let campaignId: string;
  let characterId: string;
  let gmAgent: request.Agent;

  beforeAll(async () => {
    const gm = await createTestUser({ displayName: 'Optional Rules DM' });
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

  it('reads every rule at its default for a campaign made by POST /api/campaigns', async () => {
    const made = await gmAgent.post('/api/campaigns').send({ name: 'Open Field', gameSystem: 'FIFTH_EDITION' });
    expect(made.status).toBe(201);
    const id = made.body.campaign?.id ?? made.body.id;
    campaigns.push(id);
    const stored = (await gmAgent.get(`/api/campaigns/${id}`)).body.campaign.optionalRules;
    expect(stored).toEqual({});
    expect(optionalRulesOf(stored)).toEqual({ cover: false, flanking: false, feats: true, multiclassing: true, optionalFeatures: false });
  });

  it('merges a saved rule into what is stored, and the sheet reads it with the character\'s campaign', async () => {
    const off = await gmAgent.put(`/api/campaigns/${campaignId}`).send({ optionalRules: { cover: false } });
    expect(off.status).toBe(200);
    const on = await gmAgent.put(`/api/campaigns/${campaignId}`).send({ optionalRules: { flanking: true } });
    expect(on.status).toBe(200);
    expect(on.body.campaign.optionalRules).toEqual({ cover: false, flanking: true });
    expect((await gmAgent.get(`/api/campaigns/${campaignId}`)).body.campaign.optionalRules).toEqual({ cover: false, flanking: true });
    expect((await gmAgent.get(`/api/characters/${characterId}`)).body.character.campaign.optionalRules).toEqual({ cover: false, flanking: true });
  });

  it('refuses a rule it does not know and a value that is not true or false', async () => {
    const unknown = await gmAgent.put(`/api/campaigns/${campaignId}`).send({ optionalRules: { facing: true } });
    expect(unknown.status).toBe(400);
    const bad = await gmAgent.put(`/api/campaigns/${campaignId}`).send({ optionalRules: { cover: 'no' } });
    expect(bad.status).toBe(400);
    expect(bad.body.message).toBe('optionalRules.cover must be true or false');
  });

  it('goes with the campaign through export and import', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { optionalRules: { cover: false, multiclassing: false } } });
    const file = path.join(SCRATCH, 'archive.cozyvtt');
    const prepared = await prepareCampaignExport(campaignId, { userId: gmId, isAdmin: false });
    await prepared.writeTo(fs.createWriteStream(file));
    const result = await importCampaign(file, gmId);
    campaigns.push(result.campaignId);
    expect((await prisma.campaign.findUnique({ where: { id: result.campaignId } }))?.optionalRules).toEqual({ cover: false, multiclassing: false });
  });
});
