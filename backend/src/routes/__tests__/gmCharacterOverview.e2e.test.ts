/**
 * GM character overview and optional level-up approval enforcement.
 *
 * Covers:
 * - GM-only guard on GET /api/campaigns/:campaignId/characters/overview
 * - GM-only guard on PUT /api/campaigns/:campaignId/characters/:characterId/level-up-approval
 * - Server-side enforcement of Campaign.requireLevelUpApproval on PUT /api/characters/:id
 *   (off by default; blocks unapproved player level-ups when on; allows normal edits;
 *   GM can always level up; applying a level-up clears the per-character approval flag).
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'cozyvtt-gm-overview-'));
process.env.UPLOAD_DIR = path.join(SCRATCH, 'uploads');

import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import {
  prisma,
  createTestUser,
  createTestCampaign,
  cleanupUsers,
  cleanupCampaigns,
  TEST_PASSWORD,
} from '../../__tests__/helpers/db';
import { prepareCampaignExport } from '../../services/campaignExporter';
import { importCampaign } from '../../services/campaignImporter';

const app = createTestApp();

const users: string[] = [];
const campaigns: string[] = [];

function fifthEditionSheet(name: string, cls: string, level: number) {
  return {
    characterName: name,
    class: cls,
    level,
    race: 'Human',
    proficiencyBonus: 2,
    armorClass: 15,
    inspiration: false,
    hp: { current: 24, maximum: 28, temporary: 0 },
    stats: {
      strength: { score: 16, modifier: 3 },
      dexterity: { score: 12, modifier: 1 },
      constitution: { score: 14, modifier: 2 },
      intelligence: { score: 10, modifier: 0 },
      wisdom: { score: 12, modifier: 1 },
      charisma: { score: 10, modifier: 0 },
    },
    skills: {
      acrobatics: { proficient: false, expertise: false, bonus: 1 },
      animalHandling: { proficient: false, expertise: false, bonus: 1 },
      arcana: { proficient: false, expertise: false, bonus: 0 },
      athletics: { proficient: true, expertise: false, bonus: 5 },
      deception: { proficient: false, expertise: false, bonus: 0 },
      history: { proficient: false, expertise: false, bonus: 0 },
      insight: { proficient: false, expertise: false, bonus: 1 },
      intimidation: { proficient: false, expertise: false, bonus: 0 },
      investigation: { proficient: false, expertise: false, bonus: 0 },
      medicine: { proficient: false, expertise: false, bonus: 1 },
      nature: { proficient: false, expertise: false, bonus: 0 },
      perception: { proficient: true, expertise: false, bonus: 3 },
      performance: { proficient: false, expertise: false, bonus: 0 },
      persuasion: { proficient: false, expertise: false, bonus: 0 },
      religion: { proficient: false, expertise: false, bonus: 0 },
      sleightOfHand: { proficient: false, expertise: false, bonus: 1 },
      stealth: { proficient: false, expertise: false, bonus: 1 },
      survival: { proficient: false, expertise: false, bonus: 1 },
    },
    hitDice: [{ class: cls, die: 'd10', maximum: level, remaining: level }],
    conditions: [],
    exhaustionLevel: 0,
  };
}

async function loginAs(email: string): Promise<request.Agent> {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ email, password: TEST_PASSWORD });
  expect(res.status).toBe(200);
  return agent;
}

describe('GM character overview and level-up approval', () => {
  let campaignId: string;
  let otherCampaignId: string;
  let characterId: string;
  let otherCharacterId: string;
  let gmAgent: request.Agent;
  let playerAgent: request.Agent;
  let spectatorAgent: request.Agent;
  let otherGmAgent: request.Agent;
  let gmId: string;

  beforeAll(async () => {
    const gm = await createTestUser({ displayName: 'Overview GM' });
    const player = await createTestUser({ displayName: 'Overview Player' });
    const spectator = await createTestUser({ displayName: 'Overview Spectator' });
    const otherGm = await createTestUser({ displayName: 'Other Campaign GM' });
    users.push(gm.id, player.id, spectator.id, otherGm.id);
    gmId = gm.id;

    const campaign = await createTestCampaign(gm.id, { gameSystem: 'FIFTH_EDITION' });
    const otherCampaign = await createTestCampaign(otherGm.id, { gameSystem: 'FIFTH_EDITION' });
    campaigns.push(campaign.id, otherCampaign.id);
    campaignId = campaign.id;
    otherCampaignId = otherCampaign.id;

    const char = await prisma.character.create({
      data: {
        userId: player.id,
        campaignId,
        gameSystem: 'FIFTH_EDITION',
        name: 'Bram',
        data: fifthEditionSheet('Bram', 'Fighter', 3),
      },
    });
    characterId = char.id;

    const otherChar = await prisma.character.create({
      data: {
        userId: otherGm.id,
        campaignId: otherCampaignId,
        gameSystem: 'FIFTH_EDITION',
        name: 'Lyra',
        data: fifthEditionSheet('Lyra', 'Wizard', 2),
      },
    });
    otherCharacterId = otherChar.id;

    await prisma.campaignMembership.createMany({
      data: [
        { userId: gm.id, campaignId, role: 'GM', characterIds: [] },
        { userId: player.id, campaignId, role: 'PLAYER', characterIds: [characterId] },
        { userId: spectator.id, campaignId, role: 'SPECTATOR', characterIds: [] },
        { userId: otherGm.id, campaignId: otherCampaignId, role: 'GM', characterIds: [otherCharacterId] },
      ],
    });

    gmAgent = await loginAs(gm.email);
    playerAgent = await loginAs(player.email);
    spectatorAgent = await loginAs(spectator.email);
    otherGmAgent = await loginAs(otherGm.email);
  });

  afterAll(async () => {
    await cleanupCampaigns(campaigns);
    await cleanupUsers(users);
    await prisma.$disconnect();
    fs.rmSync(SCRATCH, { recursive: true, force: true });
  });

  describe('GM-only route guards', () => {
    it('rejects unauthenticated, player, spectator, and non-member GM on GET overview', async () => {
      const unauth = await request(app).get(`/api/campaigns/${campaignId}/characters/overview`);
      expect(unauth.status).toBe(401);

      const asPlayer = await playerAgent.get(`/api/campaigns/${campaignId}/characters/overview`);
      expect(asPlayer.status).toBe(403);

      const asSpectator = await spectatorAgent.get(`/api/campaigns/${campaignId}/characters/overview`);
      expect(asSpectator.status).toBe(403);

      const asOtherGm = await otherGmAgent.get(`/api/campaigns/${campaignId}/characters/overview`);
      expect(asOtherGm.status).toBe(403);
    });

    it('returns campaign characters with sheet data and approval flag to the GM', async () => {
      const res = await gmAgent.get(`/api/campaigns/${campaignId}/characters/overview`);
      expect(res.status).toBe(200);
      expect(res.body.characters).toHaveLength(1);
      expect(res.body.characters[0]).toMatchObject({
        id: characterId,
        name: 'Bram',
        gameSystem: 'FIFTH_EDITION',
        levelUpApproved: false,
        owner: { displayName: 'Overview Player', role: 'PLAYER' },
      });
      expect(res.body.characters[0].data).toMatchObject({
        characterName: 'Bram',
        class: 'Fighter',
        level: 3,
      });
    });

    it('rejects non-GM on PUT level-up-approval and 404s for characters outside the campaign', async () => {
      const asPlayer = await playerAgent
        .put(`/api/campaigns/${campaignId}/characters/${characterId}/level-up-approval`)
        .send({ approved: true });
      expect(asPlayer.status).toBe(403);

      const asSpectator = await spectatorAgent
        .put(`/api/campaigns/${campaignId}/characters/${characterId}/level-up-approval`)
        .send({ approved: true });
      expect(asSpectator.status).toBe(403);

      const wrongCampaign = await gmAgent
        .put(`/api/campaigns/${campaignId}/characters/${otherCharacterId}/level-up-approval`)
        .send({ approved: true });
      expect(wrongCampaign.status).toBe(404);
    });
  });

  describe('inspiration as a count (Mistwarden, 2026-12-07)', () => {
    const save = async (agent: request.Agent, inspiration: unknown) => {
      const current = (await agent.get(`/api/characters/${characterId}`)).body.character;
      return agent.put(`/api/characters/${characterId}`).send({ data: { ...current.data, inspiration }, updatedAt: current.updatedAt });
    };

    it('setting off (default): stores a number, clamps any write to 1, GM included', async () => {
      const campaignRes = await gmAgent.get(`/api/campaigns/${campaignId}`);
      expect(campaignRes.body.campaign.inspirationAsPoints).toBe(false);
      expect((await save(playerAgent, true)).body.character.data.inspiration).toBe(1);
      expect((await save(playerAgent, 5)).body.character.data.inspiration).toBe(1);
      expect((await save(gmAgent, 3)).body.character.data.inspiration).toBe(1);
      expect((await save(gmAgent, false)).body.character.data.inspiration).toBe(0);
      expect((await save(gmAgent, 100)).status).toBe(400);
      expect((await save(gmAgent, -1)).status).toBe(400);
    });

    it('setting on: keeps counts 0-99; turned off again, the next write clamps', async () => {
      const on = await gmAgent.put(`/api/campaigns/${campaignId}`).send({ inspirationAsPoints: true });
      expect(on.body.campaign.inspirationAsPoints).toBe(true);
      expect((await save(gmAgent, 3)).body.character.data.inspiration).toBe(3);
      expect((await save(playerAgent, 2)).body.character.data.inspiration).toBe(2);
      expect((await save(gmAgent, true)).body.character.data.inspiration).toBe(1);
      expect((await save(gmAgent, 99)).body.character.data.inspiration).toBe(99);

      await gmAgent.put(`/api/campaigns/${campaignId}`).send({ inspirationAsPoints: false });
      // Stored as it was until the next write.
      expect((await playerAgent.get(`/api/characters/${characterId}`)).body.character.data.inspiration).toBe(99);
      expect((await save(playerAgent, 99)).body.character.data.inspiration).toBe(1);
      await save(gmAgent, 0);
    });

    it('goes with the campaign through export and import', async () => {
      await prisma.campaign.update({ where: { id: campaignId }, data: { inspirationAsPoints: true } });
      const file = path.join(SCRATCH, 'archive.cozyvtt');
      const prepared = await prepareCampaignExport(campaignId, { userId: gmId, isAdmin: false });
      await prepared.writeTo(fs.createWriteStream(file));
      const result = await importCampaign(file, gmId);
      campaigns.push(result.campaignId);
      expect((await prisma.campaign.findUnique({ where: { id: result.campaignId } }))?.inspirationAsPoints).toBe(true);
      await prisma.campaign.update({ where: { id: campaignId }, data: { inspirationAsPoints: false } });
    });
  });

  describe('level-up approval enforcement', () => {
    it('defaults requireLevelUpApproval to false and allows player level-up when off', async () => {
      const campaignRes = await gmAgent.get(`/api/campaigns/${campaignId}`);
      expect(campaignRes.status).toBe(200);
      expect(campaignRes.body.campaign.requireLevelUpApproval).toBe(false);

      const current = (await playerAgent.get(`/api/characters/${characterId}`)).body.character;
      const leveledUp = { ...current.data, level: 4 };
      const res = await playerAgent
        .put(`/api/characters/${characterId}`)
        .send({ data: leveledUp, updatedAt: current.updatedAt });
      expect(res.status).toBe(200);
      expect(res.body.character.data.level).toBe(4);
    });

    it('blocks player level-up when approval is on and missing, while allowing normal edits and GM level-ups', async () => {
      // Turn on requireLevelUpApproval
      const toggleRes = await gmAgent
        .put(`/api/campaigns/${campaignId}`)
        .send({ requireLevelUpApproval: true });
      expect(toggleRes.status).toBe(200);
      expect(toggleRes.body.campaign.requireLevelUpApproval).toBe(true);

      // Player tries to level up without approval -> 403
      const current = (await playerAgent.get(`/api/characters/${characterId}`)).body.character;
      expect(current.levelUpApproved).toBe(false);
      const blocked = await playerAgent
        .put(`/api/characters/${characterId}`)
        .send({ data: { ...current.data, level: 5 }, updatedAt: current.updatedAt });
      expect(blocked.status).toBe(403);
      expect(blocked.body.code).toBe('LEVEL_UP_APPROVAL_REQUIRED');

      // Normal non-level-up edit by player still succeeds
      const normalEdit = await playerAgent
        .put(`/api/characters/${characterId}`)
        .send({
          data: { ...current.data, hp: { ...current.data.hp, current: 20 } },
          updatedAt: current.updatedAt,
        });
      expect(normalEdit.status).toBe(200);
      expect(normalEdit.body.character.data.hp.current).toBe(20);

      // GM can always level up even when approval flag is false
      const gmLevelUp = await gmAgent
        .put(`/api/characters/${characterId}`)
        .send({
          data: { ...normalEdit.body.character.data, level: 5 },
          updatedAt: normalEdit.body.character.updatedAt,
        });
      expect(gmLevelUp.status).toBe(200);
      expect(gmLevelUp.body.character.data.level).toBe(5);
    });

    it('allows player level-up once GM approves and clears the approval flag on apply', async () => {
      // GM approves character
      const approveRes = await gmAgent
        .put(`/api/campaigns/${campaignId}/characters/${characterId}/level-up-approval`)
        .send({ approved: true });
      expect(approveRes.status).toBe(200);
      expect(approveRes.body.character.levelUpApproved).toBe(true);

      // Player applies level-up -> succeeds and clears levelUpApproved
      const loaded = (await playerAgent.get(`/api/characters/${characterId}`)).body.character;
      expect(loaded.levelUpApproved).toBe(true);
      const applied = await playerAgent
        .put(`/api/characters/${characterId}`)
        .send({ data: { ...loaded.data, level: 6 }, updatedAt: loaded.updatedAt });
      expect(applied.status).toBe(200);
      expect(applied.body.character.data.level).toBe(6);
      expect(applied.body.character.levelUpApproved).toBe(false);

      // Subsequent level-up attempt by player is blocked again until re-approved
      const secondAttempt = await playerAgent
        .put(`/api/characters/${characterId}`)
        .send({
          data: { ...applied.body.character.data, level: 7 },
          updatedAt: applied.body.character.updatedAt,
        });
      expect(secondAttempt.status).toBe(403);
      expect(secondAttempt.body.code).toBe('LEVEL_UP_APPROVAL_REQUIRED');
    });
  });

  describe('one approval, one level; no leaving the campaign to dodge it', () => {
    it('rejects a multi-level jump and a classes[] raise without approval', async () => {
      const loaded = (await playerAgent.get(`/api/characters/${characterId}`)).body.character;
      // Unapproved: raising only classes[].level is still a level-up.
      const viaClasses = await playerAgent
        .put(`/api/characters/${characterId}`)
        .send({
          data: { ...loaded.data, classes: [{ name: 'Fighter', level: loaded.data.level + 1 }] },
          updatedAt: loaded.updatedAt,
        });
      expect(viaClasses.status).toBe(403);
      expect(viaClasses.body.code).toBe('LEVEL_UP_APPROVAL_REQUIRED');

      await gmAgent
        .put(`/api/campaigns/${campaignId}/characters/${characterId}/level-up-approval`)
        .send({ approved: true });
      const jump = await playerAgent
        .put(`/api/characters/${characterId}`)
        .send({ data: { ...loaded.data, level: loaded.data.level + 2 }, updatedAt: loaded.updatedAt });
      expect(jump.status).toBe(403);
      expect(jump.body.code).toBe('LEVEL_UP_ONE_LEVEL_ONLY');
      const classesJump = await playerAgent
        .put(`/api/characters/${characterId}`)
        .send({
          data: { ...loaded.data, classes: [{ name: 'Fighter', level: loaded.data.level + 2 }] },
          updatedAt: loaded.updatedAt,
        });
      expect(classesJump.status).toBe(403);
      expect(classesJump.body.code).toBe('LEVEL_UP_ONE_LEVEL_ONLY');

      // The GM is exempt from the one-level cap.
      const fresh = (await gmAgent.get(`/api/characters/${characterId}`)).body.character;
      const gmJump = await gmAgent
        .put(`/api/characters/${characterId}`)
        .send({ data: { ...fresh.data, level: fresh.data.level + 2 }, updatedAt: fresh.updatedAt });
      expect(gmJump.status).toBe(200);
    });

    it('lets only the GM take a character out of an approval-required campaign', async () => {
      const byPlayer = await playerAgent
        .post(`/api/characters/${characterId}/assign`)
        .send({ campaignId: null });
      expect(byPlayer.status).toBe(403);
      expect(byPlayer.body.code).toBe('LEVEL_UP_APPROVAL_LOCKED');
      const stillIn = await prisma.character.findUnique({ where: { id: characterId } });
      expect(stillIn?.campaignId).toBe(campaignId);

      // Assigning into the same campaign it is already in is not blocked.
      const same = await playerAgent
        .post(`/api/characters/${characterId}/assign`)
        .send({ campaignId });
      expect(same.status).toBe(200);

      const byGm = await gmAgent
        .post(`/api/characters/${characterId}/assign`)
        .send({ campaignId: null });
      expect(byGm.status).toBe(200);
    });
  });
});
