// Added for Mistwarden on 2026-12-06.
/**
 * A campaign archive carries the campaign's own classes and subclasses, in
 * `classes/`, each with its source, so an imported book's texts stay the
 * GM's after an import. The SRD's and the instance's stay out. Class data is
 * made up for the test.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { randomUUID } from 'crypto';

const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'mistwarden-archive-classes-'));
process.env.UPLOAD_DIR = path.join(SCRATCH, 'uploads');

import { importCampaign } from '../campaignImporter';
import { prepareCampaignExport } from '../campaignExporter';
import { prisma, createTestUser, createTestCampaign, cleanupUsers } from '../../__tests__/helpers/db';
import { writeZip } from '../../__tests__/helpers/zipFixtures';
import { openArchiveFile } from '../../utils/archive';

jest.setTimeout(60000);

const run = randomUUID().slice(0, 8);
let userId: string;

const progression = {
  hitDie: 8, savingThrows: ['wisdom'], casterKind: 'half-up', spellcastingAbility: 'wisdom', subclassLevel: 3,
  preparedSpells: { level: 'half' }, multiclass: { minimums: { all: ['wisdom'] }, proficiencies: [{ what: 'armor', give: ['Shields'] }] },
  optionalFeatures: [{ name: 'Test Glow', level: 2, replaces: 'Lantern Sense' }],
  levels: Array.from({ length: 20 }, (_, i) => ({ features: i === 0 ? ['Lantern Sense'] : [] })),
};

beforeAll(async () => {
  userId = (await createTestUser({ displayName: 'Archive Classes' })).id;
});

afterAll(async () => {
  await prisma.classTemplate.deleteMany({ where: { name: { endsWith: run } } });
  await prisma.subclassTemplate.deleteMany({ where: { name: { endsWith: run } } });
  await prisma.speciesTemplate.deleteMany({ where: { name: { endsWith: run } } });
  await prisma.backgroundTemplate.deleteMany({ where: { name: { endsWith: run } } });
  await prisma.featTemplate.deleteMany({ where: { name: { endsWith: run } } });
  await prisma.campaign.deleteMany({ where: { ownerId: userId } });
  await cleanupUsers([userId]);
  await prisma.$disconnect();
  fs.rmSync(SCRATCH, { recursive: true, force: true });
});

it("carries the campaign's own classes and subclasses there and back with their sources, and neither the SRD's nor the instance's", async () => {
  const source = await createTestCampaign(userId, { name: 'Classbook' });
  await prisma.campaignMembership.create({ data: { userId, campaignId: source.id, role: 'GM', characterIds: [] } });
  await prisma.classTemplate.createMany({
    data: [
      { name: `Lamplighter ${run}`, source: 'custom:homebrew', campaignId: source.id, createdById: userId, progression, description: 'Keeps the lamps.', featureTexts: { 'Lantern Sense': 'You see by lamplight.' }, shorts: { 'Lantern Sense': 'You see in dim light.' } },
      { name: `Server Class ${run}`, source: 'custom', campaignId: null, createdById: userId, progression },
      { name: `SRD Class ${run}`, source: 'srd', campaignId: null, progression },
    ],
  });
  await prisma.subclassTemplate.create({
    data: { name: `Wick Order ${run}`, className: `Lamplighter ${run}`, source: 'custom', campaignId: source.id, createdById: userId, progression: { features: [{ level: 3, name: 'Bright Wick', listSpells: ['Fireball'] }] } },
  });

  const file = path.join(SCRATCH, 'classbook.mistwarden');
  const prepared = await prepareCampaignExport(source.id, { userId, isAdmin: false });
  await prepared.writeTo(fs.createWriteStream(file));
  const directory = await openArchiveFile(file, 100);
  expect(directory.files.map((f) => f.path)).toEqual(expect.arrayContaining(['classes/classes.json', 'classes/subclasses.json']));

  const result = await importCampaign(file, userId);
  expect(result.warnings.filter((w) => /class/i.test(w))).toEqual([]);
  const classes = await prisma.classTemplate.findMany({ where: { campaignId: result.campaignId } });
  expect(classes).toEqual([expect.objectContaining({
    name: `Lamplighter ${run}`, source: 'custom:homebrew', createdById: userId, description: 'Keeps the lamps.',
    featureTexts: { 'Lantern Sense': 'You see by lamplight.' }, shorts: { 'Lantern Sense': 'You see in dim light.' }, progression,
  })]);
  const subclasses = await prisma.subclassTemplate.findMany({ where: { campaignId: result.campaignId } });
  expect(subclasses).toEqual([expect.objectContaining({ name: `Wick Order ${run}`, className: `Lamplighter ${run}`, source: 'custom', progression: { features: [{ level: 3, name: 'Bright Wick', listSpells: ['Fireball'] }] } })]);
});

it('keeps a malformed imported tag imported, takes no "srd", and leaves out a class the library would refuse', async () => {
  const file = path.join(SCRATCH, 'crafted.mistwarden');
  await writeZip(file, [
    {
      name: 'manifest.json',
      data: JSON.stringify({
        formatVersion: 1, exportedAt: '2026-12-06T12:00:00.000Z', exportedFrom: 'Mistwarden v1.2.0', campaignName: 'Crafted',
        gameSystem: 'NONE', mapCount: 0, tokenCount: 0, creatureCount: 0, tokenTemplateCount: 0, assetCount: 0,
        includesAudio: false, totalSizeBytes: 0,
      }),
    },
    { name: 'campaign.json', data: JSON.stringify({ name: 'Crafted', description: null, gameSystem: null, vibeSettings: { periods: [] } }) },
    {
      name: 'classes/classes.json',
      data: JSON.stringify([
        { name: `Bad Tag ${run}`, source: 'custom:Not A Tag', progression },
        { name: `Claims SRD ${run}`, source: 'srd', progression },
        { name: `No Levels ${run}`, progression: { ...progression, levels: [] } },
      ]),
    },
    { name: 'assets/asset-manifest.json', data: '{}' },
  ]);

  const result = await importCampaign(file, userId);
  const kept = await prisma.classTemplate.findMany({ where: { campaignId: result.campaignId }, orderBy: { name: 'asc' } });
  expect(kept.map((c) => [c.name, c.source])).toEqual([[`Bad Tag ${run}`, 'custom:imported'], [`Claims SRD ${run}`, 'custom']]);
  expect(result.warnings.some((w) => w.startsWith(`Left out class "No Levels ${run}"`))).toBe(true);
});

it("carries the campaign's own species, backgrounds and feats with their sources (stage 3)", async () => {
  const source = await createTestCampaign(userId, { name: 'Optionbook' });
  await prisma.campaignMembership.create({ data: { userId, campaignId: source.id, role: 'GM', characterIds: [] } });
  const own = { campaignId: source.id, createdById: userId };
  await prisma.speciesTemplate.create({ data: { ...own, name: `Lampkin ${run}`, source: 'custom:homebrew', data: { speed: 25, traits: ['Glow'] }, featureTexts: { Glow: 'You shed dim light.' }, shorts: { Glow: 'You glow.' } } });
  await prisma.speciesTemplate.create({ data: { name: `Server Kin ${run}`, data: {} } });
  await prisma.backgroundTemplate.create({ data: { ...own, name: `Wickmaker ${run}`, data: { skills: ['Arcana'], skillChoices: { count: 2, from: ['History', 'Insight', 'Religion'] }, gold: 10 } } });
  await prisma.featTemplate.create({ data: { ...own, name: `Steady Flame ${run}`, data: { prerequisite: 'None', uses: { max: 2, recharge: 'short' } }, description: 'You keep it lit.' } });

  const file = path.join(SCRATCH, 'optionbook.mistwarden');
  const prepared = await prepareCampaignExport(source.id, { userId, isAdmin: false });
  await prepared.writeTo(fs.createWriteStream(file));
  const result = await importCampaign(file, userId);
  expect(result.warnings.filter((w) => /species|background|feat/i.test(w))).toEqual([]);
  expect(await prisma.speciesTemplate.findMany({ where: { campaignId: result.campaignId } })).toEqual([expect.objectContaining({
    name: `Lampkin ${run}`, source: 'custom:homebrew', createdById: userId, featureTexts: { Glow: 'You shed dim light.' }, shorts: { Glow: 'You glow.' }, data: expect.objectContaining({ speed: 25 }),
  })]);
  expect(await prisma.backgroundTemplate.findMany({ where: { campaignId: result.campaignId } })).toEqual([expect.objectContaining({ name: `Wickmaker ${run}`, data: expect.objectContaining({ gold: 10, skillChoices: { count: 2, from: ['History', 'Insight', 'Religion'] } }) })]);
  expect(await prisma.featTemplate.findMany({ where: { campaignId: result.campaignId } })).toEqual([expect.objectContaining({ name: `Steady Flame ${run}`, description: 'You keep it lit.', data: expect.objectContaining({ uses: { max: 2, recharge: 'short' } }) })]);
});
