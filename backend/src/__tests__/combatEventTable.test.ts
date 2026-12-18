// Added for Mistwarden on 2026-12-18.
/**
 * The table combat events are kept in (services/combatEvents.ts), the roll's link to its event, and the campaign
 * switch that lets players see targets' numbers. An event goes with its campaign; a roll stays when its event is
 * deleted, with no event. Every campaign, those that existed before the column included, keeps targets' numbers from
 * players until its GM says otherwise. The migration only adds.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import path from 'path';
import { prisma, createTestUser, createTestCampaign, cleanupUsers } from './helpers/db';

const MIGRATIONS = path.resolve(__dirname, '../../prisma/migrations');
const MIGRATION = fs.readdirSync(MIGRATIONS).find((name) => name.endsWith('_combat_events'));

const userIds: string[] = [];

afterAll(async () => {
  await prisma.campaign.deleteMany({ where: { ownerId: { in: userIds } } });
  await cleanupUsers(userIds);
  await prisma.$disconnect();
});

async function campaign() {
  const owner = await createTestUser({ displayName: 'Combat DM' });
  userIds.push(owner.id);
  return { owner, campaign: await createTestCampaign(owner.id, { name: 'Combat table' }) };
}

const event = (campaignId: string) => prisma.combatEvent.create({ data: { campaignId, data: { kind: 'attack' }, groupId: 'g1' } });
const roll = (campaignId: string, userId: string, combatEventId: string) =>
  prisma.diceRoll.create({ data: { campaignId, userId, expression: '1d20+5', result: 17, breakdown: {}, combatEventId } });

describe('the CombatEvent table', () => {
  it('keeps an event with its defaults, and a roll linked to it', async () => {
    const { owner, campaign: c } = await campaign();
    const e = await event(c.id);
    expect(e).toMatchObject({ secret: false, groupId: 'g1', data: { kind: 'attack' } });
    expect(e.createdAt).toBeInstanceOf(Date);
    const r = await roll(c.id, owner.id, e.id);
    expect(r.combatEventId).toBe(e.id);
    expect((await prisma.combatEvent.findUniqueOrThrow({ where: { id: e.id }, include: { rolls: true } })).rolls.map((x) => x.id)).toEqual([r.id]);
  });

  it('keeps a roll whose event is deleted, with no event', async () => {
    const { owner, campaign: c } = await campaign();
    const e = await event(c.id);
    const r = await roll(c.id, owner.id, e.id);
    await prisma.combatEvent.delete({ where: { id: e.id } });
    expect((await prisma.diceRoll.findUniqueOrThrow({ where: { id: r.id } })).combatEventId).toBeNull();
  });

  it('loses a campaign\'s events with the campaign', async () => {
    const { campaign: c } = await campaign();
    const e = await event(c.id);
    await prisma.campaign.delete({ where: { id: c.id } });
    expect(await prisma.combatEvent.findUnique({ where: { id: e.id } })).toBeNull();
  });

  it('keeps every roll made before it with no event', async () => {
    const { owner, campaign: c } = await campaign();
    const r = await prisma.diceRoll.create({ data: { campaignId: c.id, userId: owner.id, expression: '1d6', result: 3, breakdown: {} } });
    expect(r.combatEventId).toBeNull();
  });
});

describe('Players see target numbers', () => {
  it('is off for a campaign made without it', async () => {
    expect((await campaign()).campaign.playersSeeTargetNumbers).toBe(false);
  });
});

describe('the combat_events migration', () => {
  const sql = MIGRATION ? fs.readFileSync(path.join(MIGRATIONS, MIGRATION, 'migration.sql'), 'utf8') : '';

  it('exists, after the migrations of the same day it was ordered behind', () => {
    expect(MIGRATION).toBeDefined();
    expect(MIGRATION! > '20261218090000').toBe(true);
  });

  it('only adds: it drops, renames, retypes and deletes nothing', () => {
    const statements = sql.replace(/--.*$/gm, '').replace(/ON (DELETE|UPDATE) (CASCADE|SET NULL)/g, '');
    expect(statements).not.toMatch(/\bDROP\b|\bRENAME\b|\bALTER\s+COLUMN\b.*\bTYPE\b|\bDELETE\b|\bTRUNCATE\b|\bUPDATE\b/i);
  });

  it('adds the roll\'s link as nullable and the campaign switch with a default, so nothing stored needs a backfill', () => {
    expect(sql).toMatch(/ALTER TABLE "DiceRoll" ADD COLUMN\s+"combatEventId" TEXT;/);
    expect(sql).toMatch(/ALTER TABLE "Campaign" ADD COLUMN\s+"playersSeeTargetNumbers" BOOLEAN NOT NULL DEFAULT false/);
  });
});
