// Added for Mistwarden on 2026-12-06.
/**
 * The instance's imported classes (POST /api/classes/import, DELETE
 * /api/classes/imported/:sourceTag): who may import and delete (an
 * administrator), that every entry is checked on its own (one that does not
 * fit is an error row, the others are stored), what a dry run writes
 * (nothing), what importing again does (updates in place), and that a player
 * reads an imported class's numbers but not its texts. Species, backgrounds
 * and feats go the same way. Where a book's row has an SRD row's name, the
 * campaign lists show the book's only, and subclasses attach to it.
 *
 * The classes are invented for these tests.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';

const app = createTestApp();
const run = randomUUID().slice(0, 8);
const tag = `t${run}`;
const users: string[] = [];
const campaigns: string[] = [];

async function signIn(role: 'ADMIN' | 'USER' = 'USER'): Promise<{ id: string; agent: request.Agent }> {
  const user = await createTestUser({ role, displayName: `Class import ${role}` });
  users.push(user.id);
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return { id: user.id, agent };
}

const className = `Lanternkeeper ${run}`;
const invented = {
  name: className,
  gameSystem: 'FIFTH_EDITION',
  description: 'Keepers of the lamps.',
  progression: {
    hitDie: 8, savingThrows: ['wisdom', 'charisma'], casterKind: 'none', subclassTitle: 'Lantern Order', subclassLevel: 3,
    levels: Array.from({ length: 20 }, (_, i) => ({ features: i === 0 ? ['Kindle'] : [], columns: { Wicks: String(i + 1) } })),
  },
  featureTexts: { Kindle: 'You light a lamp.' },
};
const inventedSub = {
  name: 'Order of the Ember', className, gameSystem: 'FIFTH_EDITION', description: 'Embers.',
  progression: { features: [{ level: 3, name: 'Warm Hands' }] },
  featureTexts: { 'Warm Hands': 'Your hands are warm.' },
};

let admin: { id: string; agent: request.Agent };
let player: { id: string; agent: request.Agent };
let campaignId: string;

beforeAll(async () => {
  admin = await signIn('ADMIN');
  const gm = await signIn();
  player = await signIn();
  const campaign = await createTestCampaign(gm.id);
  campaigns.push(campaign.id);
  campaignId = campaign.id;
  await prisma.campaignMembership.create({ data: { userId: gm.id, campaignId, role: 'GM', characterIds: [] } });
  await prisma.campaignMembership.create({ data: { userId: player.id, campaignId, role: 'PLAYER', characterIds: [] } });
});

afterAll(async () => {
  await prisma.subclassTemplate.deleteMany({ where: { OR: [{ source: `custom:${tag}` }, { className: { endsWith: run } }] } });
  await prisma.classTemplate.deleteMany({ where: { OR: [{ source: `custom:${tag}` }, { name: { endsWith: run } }] } });
  await prisma.speciesTemplate.deleteMany({ where: { OR: [{ source: `custom:${tag}` }, { name: { endsWith: run } }] } });
  await prisma.backgroundTemplate.deleteMany({ where: { source: `custom:${tag}` } });
  await prisma.featTemplate.deleteMany({ where: { source: `custom:${tag}` } });
  await cleanupCampaigns(campaigns);
  await cleanupUsers(users);
  await prisma.$disconnect();
});

const count = () => Promise.all([
  prisma.classTemplate.count({ where: { source: `custom:${tag}` } }),
  prisma.subclassTemplate.count({ where: { source: `custom:${tag}` } }),
]);
const optionCount = () => Promise.all([
  prisma.speciesTemplate.count({ where: { source: `custom:${tag}` } }),
  prisma.backgroundTemplate.count({ where: { source: `custom:${tag}` } }),
  prisma.featTemplate.count({ where: { source: `custom:${tag}` } }),
]);
const kinName = `Mossfolk ${run}`;
const kin = { name: kinName, description: 'Small and green.', data: { size: 'Small', speed: 25, traits: ['Damp'] }, featureTexts: { Damp: 'You are damp.' } };
const lamplighter = { name: `Lamplighter ${run}`, data: { skills: ['Perception'], feature: 'Wick' }, featureTexts: { Wick: 'You know wicks.' } };
const sturdy = { name: `Sturdy ${run}`, description: 'You are sturdy.', data: { prerequisite: 'None at all' } };

describe('POST /api/classes/import', () => {
  it('refuses a user who is not an administrator', async () => {
    const res = await player.agent.post('/api/classes/import').send({ sourceTag: tag, edition: '2014', classes: [invented] });
    expect(res.status).toBe(403);
    expect(await count()).toEqual([0, 0]);
  });

  it("stores a feature's own short line apart from its text, for a class and a subclass", async () => {
    const ownTag = `s${run}`;
    const where = { where: { source: `custom:${ownTag}` } };
    const cls = { ...invented, name: `Shortkeeper ${run}`, featureTexts: { Kindle: '**In short:** Light a lamp as an action.\n\nYou light a lamp.' } };
    const sub = { ...inventedSub, className: cls.name, featureTexts: { 'Warm Hands': `**In short:** ${'Warm '.repeat(30)}hands.\n\nYour hands are warm.` } };
    try {
      const res = await admin.agent.post('/api/classes/import').send({ sourceTag: ownTag, edition: '2014', classes: [cls], subclasses: [sub] });
      expect(res.body.counts).toMatchObject({ imported: 2, errors: 0 });
      expect(res.body.rows.map((r: { warnings: string[] }) => r.warnings)).toEqual([[], ['"Warm Hands": "In short" has 156 characters, at most 110 fit: not taken as the short line, the text is kept as it is']]);
      expect(await prisma.classTemplate.findFirst(where)).toMatchObject({ featureTexts: { Kindle: 'You light a lamp.' }, shorts: { Kindle: 'Light a lamp as an action.' } });
      expect(await prisma.subclassTemplate.findFirst(where)).toMatchObject({ featureTexts: { 'Warm Hands': sub.featureTexts['Warm Hands'] }, shorts: {} });
    } finally {
      await prisma.subclassTemplate.deleteMany(where);
      await prisma.classTemplate.deleteMany(where);
      await prisma.librarySource.deleteMany({ where: { tag: `custom:${ownTag}` } });
    }
  });

  it('refuses a request with no valid source tag', async () => {
    expect((await admin.agent.post('/api/classes/import').send({ sourceTag: 'Not A Tag!', edition: '2014', classes: [invented] })).status).toBe(400);
  });

  it('reports each entry in a dry run and writes nothing', async () => {
    const broken = { ...invented, name: `Broken ${run}`, progression: { ...invented.progression, levels: [] } };
    const orphan = { ...inventedSub, name: 'Lost Order', className: `Nobody ${run}` };
    const res = await admin.agent.post('/api/classes/import')
      .send({ sourceTag: tag, edition: '2014', dryRun: true, classes: [invented, broken], subclasses: [inventedSub, orphan] });
    expect(res.status).toBe(200);
    expect(res.body.counts).toEqual({ imported: 3, updated: 0, unchanged: 0, kept: 0, skipped: 0, errors: 1 });
    expect(res.body.rows[1]).toMatchObject({ kind: 'class', name: `Broken ${run}`, status: 'error' });
    expect(res.body.rows[1].errors.join(' ')).toMatch(/progression\.levels/);
    expect(res.body.rows[2]).toMatchObject({ kind: 'subclass', status: 'imported', warnings: [] });
    expect(res.body.rows[3].warnings[0]).toMatch(/No class/);
    expect(await count()).toEqual([0, 0]);
  });

  it('checks and stores a class that casts by its own row, and serves its fields to a player', async () => {
    const own = { casterKind: 'half-up', spellcastingAbility: 'intelligence', preparedSpells: { level: 'half' }, multiclass: { minimums: { all: ['intelligence'] }, proficiencies: [{ what: 'armor', give: ['Light armor'] }] } };
    const tinker = { ...invented, name: `Test Tinker ${run}`, progression: { ...invented.progression, ...own } };
    const wrong = { ...tinker, name: `Test Wrong ${run}`, progression: { ...tinker.progression, preparedSpells: { level: 'third' } } };
    const ownTag = `u${run}`;
    const send = (dryRun: boolean) => admin.agent.post('/api/classes/import').send({ sourceTag: ownTag, edition: '2014', dryRun, classes: [tinker, wrong] });
    try {
      const dry = await send(true);
      expect(dry.body.counts).toMatchObject({ imported: 1, errors: 1 });
      expect(dry.body.rows[1].errors.join(' ')).toMatch(/preparedSpells\.level/);
      expect(await prisma.classTemplate.count({ where: { source: `custom:${ownTag}` } })).toBe(0);
      expect((await send(false)).body.counts).toMatchObject({ imported: 1, errors: 1 });
      expect((await send(false)).body.counts).toMatchObject({ unchanged: 1, errors: 1 });
      const listed = (await player.agent.get(`/api/campaigns/${campaignId}/classes`)).body.classes.find((c: { name: string }) => c.name === tinker.name);
      expect(listed.progression).toMatchObject(own);
    } finally {
      await admin.agent.delete(`/api/classes/imported/${ownTag}`);
    }
  });

  it('stores the entries that fit, then finds them unchanged, keeps a changed one unless asked to replace it, then updates in place', async () => {
    const first = await admin.agent.post('/api/classes/import').send({ sourceTag: tag, edition: '2014', classes: [invented], subclasses: [inventedSub] });
    expect(first.body.counts).toMatchObject({ imported: 2, errors: 0 });
    expect(await count()).toEqual([1, 1]);
    const { id } = await prisma.classTemplate.findFirstOrThrow({ where: { source: `custom:${tag}` } });

    const again = await admin.agent.post('/api/classes/import').send({ sourceTag: tag, edition: '2014', classes: [invented], subclasses: [inventedSub] });
    expect(again.body.counts).toMatchObject({ imported: 0, unchanged: 2 });

    const kept = await admin.agent.post('/api/classes/import')
      .send({ sourceTag: tag, edition: '2014', classes: [{ ...invented, featureTexts: { Kindle: 'You light two lamps.' } }] });
    expect(kept.body.counts).toMatchObject({ updated: 0, kept: 1 });
    expect((await prisma.classTemplate.findUniqueOrThrow({ where: { id } })).featureTexts).toEqual(invented.featureTexts);

    const changed = await admin.agent.post('/api/classes/import')
      .send({ sourceTag: tag, edition: '2014', replaceExisting: true, classes: [{ ...invented, featureTexts: { Kindle: 'You light two lamps.' } }] });
    expect(changed.body.counts).toMatchObject({ updated: 1 });
    const row = await prisma.classTemplate.findUniqueOrThrow({ where: { id } });
    expect(row.featureTexts).toEqual({ Kindle: 'You light two lamps.' });
    expect(row.campaignId).toBeNull();
  });

  it('gives a player the imported class with its numbers and without its texts', async () => {
    const res = await player.agent.get(`/api/campaigns/${campaignId}/classes`);
    expect(res.status).toBe(200);
    const listed = (res.body.classes as Array<{ id: string; name: string }>).find((c) => c.name === className);
    expect(listed).toBeDefined();
    const one = await player.agent.get(`/api/campaigns/${campaignId}/classes/${listed!.id}`);
    expect(one.status).toBe(200);
    expect(one.body).toMatchObject({ progression: { hitDie: 8 }, featureTexts: null, description: null });
    expect(one.body.subclasses).toEqual([expect.objectContaining({ name: 'Order of the Ember', featureTexts: null, description: null })]);
  });
});

describe('POST /api/classes/import: species, backgrounds and feats', () => {
  it('reports each in a dry run and writes nothing, then stores them and finds them unchanged', async () => {
    const broken = { name: `Broken kin ${run}`, data: { speed: -5 } };
    const dry = await admin.agent.post('/api/classes/import')
      .send({ sourceTag: tag, edition: '2014', dryRun: true, species: [kin, broken], backgrounds: [lamplighter], feats: [sturdy] });
    expect(dry.status).toBe(200);
    expect(dry.body.counts).toEqual({ imported: 3, updated: 0, unchanged: 0, kept: 0, skipped: 0, errors: 1 });
    expect(dry.body.rows.map((r: { kind: string; status: string }) => `${r.kind}:${r.status}`))
      .toEqual(['species:imported', 'species:error', 'background:imported', 'feat:imported']);
    expect(await optionCount()).toEqual([0, 0, 0]);

    await admin.agent.post('/api/classes/import').send({ sourceTag: tag, edition: '2014', species: [kin], backgrounds: [lamplighter], feats: [sturdy] });
    expect(await optionCount()).toEqual([1, 1, 1]);
    const again = await admin.agent.post('/api/classes/import').send({ sourceTag: tag, edition: '2014', species: [kin], backgrounds: [lamplighter], feats: [sturdy] });
    expect(again.body.counts).toMatchObject({ imported: 0, unchanged: 3 });
  });
});

describe('a book row beside an SRD row of its name', () => {
  it('lists the book row only, keeps the SRD row stored, and attaches subclasses to the class shown', async () => {
    const srdClass = await prisma.classTemplate.create({ data: { name: className, source: 'srd', progression: invented.progression } });
    await prisma.subclassTemplate.create({ data: { name: 'Order of the Ember', className, source: 'srd', progression: inventedSub.progression } });
    await prisma.subclassTemplate.create({ data: { name: 'Order of Ash', className, source: 'srd', progression: inventedSub.progression } });
    await prisma.speciesTemplate.create({ data: { name: kinName, source: 'srd', data: kin.data } });

    const list = await player.agent.get(`/api/campaigns/${campaignId}/classes`);
    const named = (list.body.classes as Array<{ name: string; source: string }>).filter((c) => c.name === className);
    expect(named.map((c) => c.source)).toEqual([`custom:${tag}`]);
    const subs = (list.body.subclasses as Array<{ name: string; className: string; source: string }>).filter((c) => c.className === className);
    expect(subs.map((c) => `${c.name}:${c.source}`).sort()).toEqual(['Order of Ash:srd', `Order of the Ember:custom:${tag}`]);

    const book = named[0] as unknown as { id: string };
    const one = await player.agent.get(`/api/campaigns/${campaignId}/classes/${book.id}`);
    expect(one.body.subclasses.map((c: { source: string }) => c.source).sort()).toEqual([`custom:${tag}`, 'srd']);

    const options = await player.agent.get(`/api/campaigns/${campaignId}/character-options`);
    expect((options.body.species as Array<{ name: string; source: string }>).filter((x) => x.name === kinName).map((x) => x.source)).toEqual([`custom:${tag}`]);
    expect(await prisma.classTemplate.findUnique({ where: { id: srdClass.id } })).not.toBeNull();
  });
});

describe('DELETE /api/classes/imported/:sourceTag', () => {
  it('refuses a user who is not an administrator, then deletes every row of the tag', async () => {
    expect((await player.agent.delete(`/api/classes/imported/${tag}`)).status).toBe(403);
    expect(await count()).toEqual([1, 1]);
    const res = await admin.agent.delete(`/api/classes/imported/${tag}`);
    expect(res.status).toBe(200);
    expect(res.body.deleted).toEqual({ classes: 1, subclasses: 1, species: 1, backgrounds: 1, feats: 1 });
    expect(await count()).toEqual([0, 0]);
    expect(await optionCount()).toEqual([0, 0, 0]);
  });
});

// Added for Mistwarden on 2026-12-18.
describe('POST /api/classes/import: texts cleaned as the Markdown readers clean theirs', () => {
  const cleanTag = `c${run}`;
  afterAll(async () => {
    await prisma.classTemplate.deleteMany({ where: { source: `custom:${cleanTag}` } });
    await prisma.librarySource.deleteMany({ where: { tag: `custom:${cleanTag}` } });
  });

  it('takes out a page comment, joins a word split at a line end and drops a paragraph printed twice, and says what it dropped', async () => {
    const twice = 'The lamp burns for an hour on a single wick.';
    const res = await admin.agent.post('/api/classes/import').send({
      sourceTag: cleanTag, edition: '2014',
      classes: [{ ...invented, name: `Wickwarden ${run}`, description: 'Keepers <!-- Book p. 3 --> of wicks.', featureTexts: { Kindle: `${twice}\n\nIts light is glim-\nmering.\n\n${twice}` } }],
    });
    expect(res.status).toBe(200);
    expect(res.body.rows).toEqual([expect.objectContaining({ status: 'imported', warnings: [expect.stringMatching(/^"Kindle": Dropped a paragraph printed twice/)] })]);
    const row = await prisma.classTemplate.findFirstOrThrow({ where: { source: `custom:${cleanTag}` } });
    expect(row.description).toBe('Keepers of wicks.');
    expect(row.featureTexts).toEqual({ Kindle: `${twice}\n\nIts light is glimmering.` });
  });
});
