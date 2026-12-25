/**
 * A campaign archive carries the campaign's own items, in `items/items.json`,
 * hidden ones and overrides included, each keeping its source. An override
 * names its instance item by source and name: an import relinks it to this
 * server's item of that source and name, or keeps it as an item of its own.
 * The instance's items stay out. Every item here is invented for the test.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { randomUUID } from 'crypto';

const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'mistwarden-archive-items-'));
process.env.UPLOAD_DIR = path.join(SCRATCH, 'uploads');

import { importCampaign } from '../campaignImporter';
import { prepareCampaignExport } from '../campaignExporter';
import { prisma, createTestUser, createTestCampaign, cleanupUsers } from '../../__tests__/helpers/db';

jest.setTimeout(60000);

const run = randomUUID().slice(0, 8);
const source = `custom:arch-${run}`;
let userId: string;
const EFFECTS = [{ name: 'Whisper Key', source: { kind: 'item', name: 'Whisper Key' }, modifiers: [{ kind: 'bonus', target: 'save.all', amount: 1 }] }];

beforeAll(async () => {
  userId = (await createTestUser({ displayName: 'Archive Items' })).id;
});

afterAll(async () => {
  await prisma.campaign.deleteMany({ where: { ownerId: userId } });
  await prisma.itemTemplate.deleteMany({ where: { name: { endsWith: run } } });
  await cleanupUsers([userId]);
  await prisma.$disconnect();
  fs.rmSync(SCRATCH, { recursive: true, force: true });
});

it('carries the campaign\'s own items there and back, relinking an override to the instance item of its source and name', async () => {
  const campaign = await createTestCampaign(userId, { name: 'Satchel' });
  await prisma.campaignMembership.create({ data: { userId, campaignId: campaign.id, role: 'GM', characterIds: [] } });
  const rope = await prisma.itemTemplate.create({ data: { name: `Reed Rope ${run}`, source, kind: 'gear', costCp: 20 } });
  const lens = await prisma.itemTemplate.create({ data: { name: `Brass Lens ${run}`, source, kind: 'gear' } });
  await prisma.itemTemplate.createMany({
    data: [
      { name: `Reed Rope ${run}`, source, kind: 'gear', costCp: 5, campaignId: campaign.id, baseItemId: rope.id },
      { name: `Brass Lens ${run}`, source, kind: 'gear', campaignId: campaign.id, baseItemId: lens.id },
      { name: `Whisper Key ${run}`, kind: 'wondrous', rarity: 'rare', hidden: true, properties: ['Quiet'], campaignId: campaign.id, description: 'Opens one door.', bonus: 2, effects: EFFECTS },
    ],
  });

  const file = path.join(SCRATCH, 'satchel.mistwarden');
  const prepared = await prepareCampaignExport(campaign.id, { userId, isAdmin: false });
  await prepared.writeTo(fs.createWriteStream(file));
  // The lens's instance item is gone on the server the archive goes to.
  await prisma.itemTemplate.delete({ where: { id: lens.id } });

  const result = await importCampaign(file, userId);
  const items = await prisma.itemTemplate.findMany({ where: { campaignId: result.campaignId }, orderBy: { name: 'asc' } });
  expect(items.map((i) => [i.name, i.source, i.baseItemId, i.hidden])).toEqual([
    [`Brass Lens ${run}`, source, null, false],
    [`Reed Rope ${run}`, source, rope.id, false],
    [`Whisper Key ${run}`, 'custom', null, true],
  ]);
  expect(items[1].costCp).toBe(5);
  expect(items[2]).toMatchObject({ kind: 'wondrous', rarity: 'rare', properties: ['Quiet'], description: 'Opens one door.', bonus: 2, effects: EFFECTS });
  // An item without any, as every item of an older archive.
  expect(items[1].effects).toBeNull();
  expect(items[1].bonus).toBeNull();
  expect(result.warnings.some((w) => w.startsWith(`Item "Brass Lens ${run}"`))).toBe(true);
  // The instance's own stay on the instance.
  expect(await prisma.itemTemplate.count({ where: { name: { endsWith: run }, campaignId: null } })).toBe(1);
});
