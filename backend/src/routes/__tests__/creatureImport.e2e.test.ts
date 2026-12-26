/**
 * The instance's imported creatures (routes/creatureImport.ts): who may
 * import, delete and match pictures (an administrator), what a dry run
 * writes (nothing), what importing again does (updates in place), how one of
 * an SRD creature's name is kept beside it, who reads them (a campaign's GM,
 * never a player), and that no campaign archive carries them.
 *
 * The stat blocks are invented for these tests.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { randomUUID } from 'crypto';

const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'cozyvtt-creature-import-'));
process.env.UPLOAD_DIR = path.join(SCRATCH, 'uploads');

import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { prepareCampaignExport } from '../../services/campaignExporter';
import { importCampaign } from '../../services/campaignImporter';

jest.setTimeout(60000);

const app = createTestApp();
const run = randomUUID().slice(0, 8);
const tag = `t${run}`;
const users: string[] = [];
const campaigns: string[] = [];
const assets: string[] = [];

const block = (name: string, hp = 11) => `### ${name}

*Medium beast, unaligned*

**Armor Class** 12

**Hit Points** ${hp} (2d8 + 2)

**Speed** 30 ft.

| STR | DEX | CON | INT | WIS | CHA |
|-----|-----|-----|-----|-----|-----|
| 12 (+1) | 14 (+2) | 12 (+1) | 3 (-4) | 10 (+0) | 5 (-3) |

**Senses** passive Perception 10

**Languages** —

**Challenge** 1/4 (50 XP)

**Actions**

**Bite.** Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) piercing damage.
`;

const FILE = [
  `# Field Notes ${run}`,
  `## Draft`,
  block(`Draft Beast ${run}`),
  `## Checked Blocks`,
  block(`Moss Toad ${run}`),
  block(`Reed Stalker ${run}`),
  `### Swarm Template ${run}\n\nA swarm uses these rules.\n`,
].join('\n\n');

async function signIn(role: 'ADMIN' | 'USER' = 'USER'): Promise<{ id: string; agent: request.Agent }> {
  const user = await createTestUser({ role, displayName: `Import ${role}` });
  users.push(user.id);
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return { id: user.id, agent };
}

let admin: { id: string; agent: request.Agent };
let gm: { id: string; agent: request.Agent };
let player: { id: string; agent: request.Agent };
let campaignId: string;

beforeAll(async () => {
  admin = await signIn('ADMIN');
  gm = await signIn();
  player = await signIn();
  const campaign = await createTestCampaign(gm.id);
  campaignId = campaign.id;
  campaigns.push(campaignId);
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gm.id, campaignId, role: 'GM', characterIds: [] },
      { userId: player.id, campaignId, role: 'PLAYER', characterIds: [] },
    ],
  });
});

afterAll(async () => {
  await prisma.creatureTemplate.deleteMany({ where: { name: { endsWith: run } } });
  await prisma.asset.deleteMany({ where: { id: { in: assets } } });
  await prisma.campaign.deleteMany({ where: { ownerId: { in: users } } });
  await cleanupCampaigns(campaigns);
  await cleanupUsers(users);
  await prisma.$disconnect();
  fs.rmSync(SCRATCH, { recursive: true, force: true });
});

const imported = () => prisma.creatureTemplate.findMany({ where: { source: `custom:${tag}` }, orderBy: { name: 'asc' } });
const importFile = (agent: request.Agent, body: Record<string, unknown>) =>
  agent.post('/api/creatures/import-markdown').send({ markdown: FILE, sourceTag: tag, edition: '2014', ...body });

describe('a creature whose numbers are sentences', () => {
  it('is stored with them empty, kept on a second import, and placed on a map', async () => {
    const markdown = block(`Lamp Pebble ${run}`)
      .replace(/\*\*Armor Class:?\*\* .*/, "**Armor Class** equal to its keeper's").replace(/\*\*Hit Points:?\*\* .*/, "**Hit Points** equal to its keeper's level").replace(/\*\*Challenge:?\*\* .*/, '**Challenge** — (0 XP)');
    const own = { markdown, sourceTag: `${tag}s` };
    const res = await importFile(admin.agent, own);
    expect(res.body.counts).toMatchObject({ imported: 1, errors: 0 });
    expect(res.body.rows[0].warnings).toEqual(expect.arrayContaining([expect.stringMatching(/^Hit Points: no number/), expect.stringMatching(/^Armor Class: no number/), expect.stringMatching(/^Challenge: no number/)]));
    const stored = await prisma.creatureTemplate.findFirstOrThrow({ where: { source: `custom:${tag}s` } });
    expect(stored.challengeRating).toBeNull();
    expect(stored.statBlock).not.toHaveProperty('hpMax');
    expect(stored.statBlock).not.toHaveProperty('ac');
    expect((await importFile(admin.agent, own)).body.counts).toMatchObject({ kept: 1, errors: 0 });

    const map = await prisma.map.create({ data: { campaignId, name: 'Lamp Road', imageUrl: '', baseLayerUrl: '', width: 20, height: 20, annotations: [], tokens: [] } });
    const placed = await gm.agent.post(`/api/campaigns/${campaignId}/maps/${map.id}/tokens`).send({
      name: 'Pebble', imageUrl: '', position: { x: 2, y: 2 }, size: { width: 1, height: 1 }, type: 'npc', hp: { current: 10, max: 10, temp: 0 }, statBlock: stored.statBlock, creatureTemplateId: stored.id,
    });
    expect([placed.status, placed.body.token?.statBlock?.traits?.map((t: { name: string }) => t.name)]).toEqual([201, expect.arrayContaining(['Hit Points', 'Armor Class', 'Challenge'])]);
  });
});

describe('POST /api/creatures/import-markdown', () => {
  it('reads a growth that adds and one that takes the higher number, and keeps a number with a class it does not know', async () => {
    const markdown = `${block(`Trail Hound ${run}`).replace('**Actions**', '***Grows with Its Owner.*** Armor Class + PB; hit points at least 4 x ranger level; damage + rnager level.\n\n**Actions**')}`;
    const res = await importFile(admin.agent, { markdown, sourceTag: `${tag}g` });
    expect(res.body.counts).toMatchObject({ imported: 1, errors: 0 });
    expect(res.body.rows[0].warnings).toEqual(expect.arrayContaining(['"Grows with Its Owner": There is no class called rnager in the library yet. The number counts 0 until there is.']));
    const stored = await prisma.creatureTemplate.findFirstOrThrow({ where: { source: `custom:${tag}g` } });
    expect((stored.statBlock as { growth?: unknown }).growth).toEqual({ ac: { add: { proficiency: true } }, hpMax: { atLeast: { class: 'ranger', times: 4 } }, damage: { add: { class: 'rnager' } } });
  });

  it('is an administrator\'s alone', async () => {
    expect((await request(app).post('/api/creatures/import-markdown').send({ markdown: FILE, sourceTag: tag, edition: '2014' })).status).toBe(401);
    expect((await importFile(gm.agent, {})).status).toBe(403);
    expect(await imported()).toEqual([]);
  });

  it('refuses a tag it cannot store and a heading the file does not have', async () => {
    expect((await importFile(admin.agent, { sourceTag: 'Not a tag!' })).status).toBe(400);
    const missing = await importFile(admin.agent, { onlyUnderHeading: 'Nowhere' });
    expect(missing.status).toBe(400);
    expect(missing.body.message).toBe('The file has no heading "Nowhere"');
  });

  it('reports a dry run, and writes nothing', async () => {
    const res = await importFile(admin.agent, { dryRun: true });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ dryRun: true, armorClassLines: 3, counts: { imported: 3, updated: 0, skipped: 1, errors: 0 } });
    expect(res.body.rows.map((r: { name: string; status: string }) => [r.name, r.status])).toEqual([
      [`Draft Beast ${run}`, 'imported'], [`Moss Toad ${run}`, 'imported'], [`Reed Stalker ${run}`, 'imported'], [`Swarm Template ${run}`, 'skipped'],
    ]);
    expect(await imported()).toEqual([]);
  });

  it('reads a name twice in one file once, and lists the second', async () => {
    const res = await admin.agent.post('/api/creatures/import-markdown')
      .send({ markdown: `${block(`Twin Wisp ${run}`)}\n${block(`twin-wisp ${run}`)}`, sourceTag: tag, edition: '2014', dryRun: true });
    expect(res.body.rows.map((r: { status: string; reason?: string }) => [r.status, r.reason])).toEqual([
      ['imported', undefined], ['skipped', 'Same name as a stat block earlier in the file: not read twice'],
    ]);
  });

  it('imports only the blocks under a heading, keeps them when run again, and updates them in place when asked', async () => {
    const first = await importFile(admin.agent, { onlyUnderHeading: '## Checked Blocks' });
    expect(first.status).toBe(200);
    expect(first.body.counts).toEqual({ imported: 2, updated: 0, kept: 0, skipped: 1, errors: 0, descriptions: 0 });
    const before = await imported();
    expect(before.map((c) => c.name)).toEqual([`Moss Toad ${run}`, `Reed Stalker ${run}`]);
    expect(before[0]).toMatchObject({ campaignId: null, createdById: null, imageUrl: null, challengeRating: '1/4', creatureType: 'Medium beast', alignment: 'unaligned' });

    const changedFile = FILE.replace(block(`Moss Toad ${run}`), block(`Moss Toad ${run}`, 13));
    const kept = await importFile(admin.agent, { onlyUnderHeading: 'Checked Blocks', markdown: changedFile });
    expect(kept.body.counts).toEqual({ imported: 0, updated: 0, kept: 2, skipped: 1, errors: 0, descriptions: 0 });
    expect(((await imported())[0].statBlock as { hpMax: number }).hpMax).toBe((before[0].statBlock as { hpMax: number }).hpMax);

    const again = await importFile(admin.agent, { onlyUnderHeading: 'Checked Blocks', markdown: changedFile, replaceExisting: true });
    expect(again.body.counts).toEqual({ imported: 0, updated: 2, kept: 0, skipped: 1, errors: 0, descriptions: 0 });
    const after = await imported();
    expect(after.map((c) => c.id)).toEqual(before.map((c) => c.id));
    expect((after[0].statBlock as { hpMax: number }).hpMax).toBe(13);
  });

  it('gives a stored creature the description it has none of when the file has one, and nothing else', async () => {
    const [toad] = await imported();
    const stored = { ...(toad.statBlock as Record<string, unknown>), ac: 19 };
    await prisma.creatureTemplate.update({ where: { id: toad.id }, data: { statBlock: stored as object } });
    const markdown = FILE.replace(block(`Moss Toad ${run}`), `${block(`Moss Toad ${run}`)}\nIt waits under fallen leaves.\n`);
    const res = await importFile(admin.agent, { onlyUnderHeading: 'Checked Blocks', markdown });
    expect(res.body.counts).toEqual({ imported: 0, updated: 1, kept: 1, skipped: 1, errors: 0, descriptions: 1 });
    expect((await imported())[0].statBlock).toEqual({ ...stored, description: 'It waits under fallen leaves.' });
  });

  it('gives a stored creature the lair a new reading of the file finds before its block, once, and says how much', async () => {
    const [toad] = await imported();
    const markdown = FILE.replace(block(`Moss Toad ${run}`), `#### The Moss Toad ${run}'s Lair\n\n#### Lair Actions\n\nOne of these:\n\n- Moss grows.\n- Mud rises.\n\n${block(`Moss Toad ${run}`)}`);
    const again = async () => (await importFile(admin.agent, { onlyUnderHeading: 'Checked Blocks', markdown })).body.rows[0];
    expect(await again()).toMatchObject({ name: toad.name, status: 'updated', lairActionItems: 2, regionalEffectItems: 0, descriptionLength: 0 });
    const filled = (await imported())[0].statBlock;
    expect(filled).toEqual({ ...(toad.statBlock as object), lairActions: [{ name: 'Lair Actions', description: 'One of these:\n- Moss grows.\n- Mud rises.' }] });
    expect(await again()).toMatchObject({ status: 'kept', lairActionItems: 2 });
    expect((await imported())[0].statBlock).toEqual(filled);
  });

  it('keeps one of an SRD creature\'s name beside it, and lists the imported one first', async () => {
    const srd = await prisma.creatureTemplate.create({
      data: { name: `Moss Toad ${run}`, source: 'srd', gameSystem: 'FIFTH_EDITION', statBlock: { ac: 10, speed: '20 ft.', abilities: { str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 } } },
    });
    const res = await gm.agent.get(`/api/campaigns/${campaignId}/creatures`).query({ search: `Moss Toad ${run}` });
    expect(res.status).toBe(200);
    expect(res.body.creatures.map((c: { source: string }) => c.source)).toEqual([`custom:${tag}`, 'srd']);
    expect((await prisma.creatureTemplate.findUnique({ where: { id: srd.id } }))?.statBlock).toMatchObject({ ac: 10 });
    await prisma.creatureTemplate.delete({ where: { id: srd.id } });
  });

  it('is read by a campaign\'s DM, not changed by one, and never read by a player', async () => {
    const [toad] = await imported();
    expect((await gm.agent.get(`/api/campaigns/${campaignId}/creatures/${toad.id}`)).status).toBe(200);
    expect((await gm.agent.put(`/api/campaigns/${campaignId}/creatures/${toad.id}`).send({ name: 'Renamed' })).status).toBe(403);
    expect((await gm.agent.delete(`/api/campaigns/${campaignId}/creatures/${toad.id}`)).status).toBe(403);
    expect((await player.agent.get(`/api/campaigns/${campaignId}/creatures`)).status).toBe(403);
    expect((await player.agent.get(`/api/campaigns/${campaignId}/creatures/${toad.id}`)).status).toBe(403);
  });

  it('stays out of a campaign archive, which carries the campaign\'s own creatures', async () => {
    await prisma.creatureTemplate.create({
      data: { name: `Own Beast ${run}`, source: 'custom', campaignId, createdById: gm.id, statBlock: { ac: 10, speed: '30 ft.', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } } },
    });
    const file = path.join(SCRATCH, 'archive.cozyvtt');
    const prepared = await prepareCampaignExport(campaignId, { userId: gm.id, isAdmin: false });
    await prepared.writeTo(fs.createWriteStream(file));
    const result = await importCampaign(file, gm.id);
    const copies = await prisma.creatureTemplate.findMany({ where: { campaignId: result.campaignId } });
    expect(copies.map((c) => c.name)).toEqual([`Own Beast ${run}`]);
  });
});

describe('POST /api/creatures/match-token-pictures', () => {
  it('gives an imported creature with no picture the shared token picture of its name, and only that', async () => {
    const picture = (name: string, scope: 'GLOBAL' | 'USER') => prisma.asset.create({
      data: { type: 'TOKEN', scope, uploadedById: admin.id, filename: `${randomUUID()}.webp`, originalName: `${name}.webp`, mimeType: 'image/webp', fileSize: 10, filePath: `tokens/${name}.webp`, name, tags: [] },
    });
    const shared = await picture(`moss_toad-${run}`, 'GLOBAL');
    const personal = await picture(`Reed Stalker ${run}`, 'USER');
    assets.push(shared.id, personal.id);

    expect((await gm.agent.post('/api/creatures/match-token-pictures').send({ sourceTag: tag, edition: '2014' })).status).toBe(403);
    const res = await admin.agent.post('/api/creatures/match-token-pictures').send({ sourceTag: tag, edition: '2014' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ matched: [{ creature: `Moss Toad ${run}`, sourceTag: tag, picture: `moss_toad-${run}`, otherPicturesOfTheName: 0 }], withoutPicture: 1 });
    const [toad, stalker] = await imported();
    expect(toad.imageUrl).toBe(`/api/assets/tokens/${shared.id}`);
    expect(stalker.imageUrl).toBeNull();

    // Repeatable: a creature that has a picture is left alone.
    expect((await admin.agent.post('/api/creatures/match-token-pictures').send({})).body.matched).toEqual([]);
  });

  it('keeps the picture when the file is imported again', async () => {
    await importFile(admin.agent, { onlyUnderHeading: 'Checked Blocks' });
    expect((await imported())[0].imageUrl).toMatch(/^\/api\/assets\/tokens\//);
  });
});

describe('PUT /api/creatures/imported/:creatureId/picture', () => {
  it('sets one imported creature\'s picture to a global token picture, an administrator\'s alone', async () => {
    const picture = async (scope: 'GLOBAL' | 'USER', type: 'TOKEN' | 'MAP' = 'TOKEN') => {
      const asset = await prisma.asset.create({
        data: { type, scope, uploadedById: admin.id, filename: `${randomUUID()}.webp`, originalName: 'p.webp', mimeType: 'image/webp', fileSize: 10, filePath: 'tokens/p.webp', name: `own-${run}`, tags: [] },
      });
      assets.push(asset.id);
      return asset.id;
    };
    const creature = await prisma.creatureTemplate.findFirstOrThrow({ where: { source: `custom:${tag}`, name: `Moss Toad ${run}` } });
    const global = await picture('GLOBAL');
    const put = (agent: typeof admin.agent, id: string, body: object) => agent.put(`/api/creatures/imported/${id}/picture`).send(body);

    expect((await put(gm.agent, creature.id, { assetId: global })).status).toBe(403);
    expect((await put(admin.agent, creature.id, { assetId: await picture('USER') })).status).toBe(400);
    expect((await put(admin.agent, creature.id, { assetId: await picture('GLOBAL', 'MAP') })).status).toBe(400);
    expect((await put(admin.agent, creature.id, {})).status).toBe(400);
    expect((await put(admin.agent, randomUUID(), { assetId: global })).status).toBe(404);
    const res = await put(admin.agent, creature.id, { assetId: global });
    expect(res.status).toBe(200);
    expect((await prisma.creatureTemplate.findUniqueOrThrow({ where: { id: creature.id } })).imageUrl).toContain(global);
  });
});

describe('DELETE /api/creatures/imported/:sourceTag', () => {
  it('deletes a tag\'s creatures, an administrator\'s alone', async () => {
    expect((await gm.agent.delete(`/api/creatures/imported/${tag}`)).status).toBe(403);
    const res = await admin.agent.delete(`/api/creatures/imported/${tag}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ sourceTag: tag, deleted: 2 });
    expect(await imported()).toEqual([]);
    expect((await admin.agent.delete('/api/creatures/imported/NOT%20A%20TAG')).status).toBe(400);
  });
});
