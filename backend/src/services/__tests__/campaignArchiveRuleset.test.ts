// Added for Mistwarden on 2026-12-11.
/**
 * A campaign archive carries the ruleset: edition, rule parameters and content
 * policy (Campaign.edition, rules, contentPolicy). An archive from before them
 * imports as a 2014 campaign with the 2014 values.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'cozyvtt-archive-ruleset-'));
process.env.UPLOAD_DIR = path.join(SCRATCH, 'uploads');

import { importCampaign } from '../campaignImporter';
import { CampaignSettingsSchema } from '../../validators/campaignImport';
import { prepareCampaignExport } from '../campaignExporter';
import { prisma, createTestUser, createTestCampaign, cleanupUsers } from '../../__tests__/helpers/db';

jest.setTimeout(120000);

let userId: string;

beforeAll(async () => {
  userId = (await createTestUser({ displayName: 'Archive Ruleset' })).id;
});

afterAll(async () => {
  await prisma.campaign.deleteMany({ where: { ownerId: userId } });
  await cleanupUsers([userId]);
  await prisma.$disconnect();
  fs.rmSync(SCRATCH, { recursive: true, force: true });
});

async function roundTrip(name: string, data: Record<string, unknown>) {
  const source = await createTestCampaign(userId, { name });
  await prisma.campaignMembership.create({ data: { userId, campaignId: source.id, role: 'GM', characterIds: [] } });
  await prisma.campaign.update({ where: { id: source.id }, data });
  const file = path.join(SCRATCH, `${name}.cozyvtt`);
  const prepared = await prepareCampaignExport(source.id, { userId, isAdmin: false });
  await prepared.writeTo(fs.createWriteStream(file));
  const result = await importCampaign(file, userId);
  const { edition, rules, contentPolicy } = await prisma.campaign.findUniqueOrThrow({ where: { id: result.campaignId } });
  return { edition, rules, contentPolicy };
}

it('keeps the edition, the rule parameters and the content policy through an export and an import', async () => {
  const set = {
    edition: '2024', contentPolicy: '2024-legacy-fallback',
    rules: { exhaustion: '2024-stacking', surprise: '2024-disadvantage-initiative', grapple: '2024-save', oneSlotPerTurn: true, heroicInspiration: true, bloodied: false },
  };
  expect(await roundTrip('Ruleset 2024', set)).toEqual(set);
});

it('a campaign that never set them is a 2014 campaign, and so is its import', async () => {
  expect(await roundTrip('Ruleset default', {})).toEqual({ edition: '2014', rules: {}, contentPolicy: '2014-only' });
});

it('an archive of a newer version, with a rule or a value this one does not know, keeps every other rule', async () => {
  const rules = { surprise: '2024-disadvantage-initiative', restVariant: 'gritty', oneSlotPerTurn: true };
  expect(CampaignSettingsSchema.parse({ name: 'x', optionalRules: { flanking: true, ruleOfTomorrow: true } }).optionalRules).toEqual({ flanking: true });
  expect((await roundTrip('Ruleset newer', { rules: { ...rules, ruleOfTomorrow: true, levelUpHp: 'ruleOfTomorrow' } })).rules).toEqual(rules);
});

it('reads rules that are no object as none', () => {
  for (const rules of [[], 'gritty', 3, null]) expect(CampaignSettingsSchema.parse({ name: 'x', rules }).rules).toBeUndefined();
});
