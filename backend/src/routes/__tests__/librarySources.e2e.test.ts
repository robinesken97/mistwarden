// Added for Mistwarden on 2026-12-11.
/**
 * Library sources and editions (services/librarySources.ts): which sources a
 * campaign lists by default (its edition's), what its GM may change (a 2014
 * book in a 2024 campaign, turning one off; never a 2024 book in a 2014
 * campaign), that every campaign list and search leaves the others out while
 * a row read by id still answers, that a newly imported book is listed where
 * its edition matches, that an import needs its edition, the administrator's
 * library routes, and a campaign's edition, automation, ability methods,
 * rule parameters and content policy.
 *
 * The books, their rows and their names are invented for these tests.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';

jest.setTimeout(60000);

const app = createTestApp();
const run = randomUUID().slice(0, 8);
const OLD = `custom:abc${run}`; // a 2014 book
const NEW = `custom:xyz${run}`; // a 2024 book
const IMPORTED = `n${run}`; // a book imported in a test, as custom:n…
const users: string[] = [];
const campaigns: string[] = [];

async function signIn(role: 'ADMIN' | 'USER' = 'USER'): Promise<{ id: string; agent: request.Agent }> {
  const user = await createTestUser({ role, displayName: `Library ${role}` });
  users.push(user.id);
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return { id: user.id, agent };
}

let admin: { id: string; agent: request.Agent };
let gm: { id: string; agent: request.Agent };
let player: { id: string; agent: request.Agent };
/** A 2014 campaign and a 2024 one, the GM's, the player a member of both. */
let c14: string;
let c24: string;
/** Each book's spell, creature, item and class, by book. */
const ids: Record<string, { spell: string; creature: string; item: string; class: string }> = {};

const name = (book: string, kind: string) => `${kind} of ${book === OLD ? 'Old' : 'New'} ${run}`;
const SHARED_FEAT = `Lantern Ward ${run}`;

beforeAll(async () => {
  admin = await signIn('ADMIN');
  gm = await signIn();
  player = await signIn();
  for (const edition of ['2014', '2024']) {
    const campaign = await createTestCampaign(gm.id, { name: `Library ${edition} ${run}`, gameSystem: 'FIFTH_EDITION' });
    campaigns.push(campaign.id);
    await prisma.campaign.update({ where: { id: campaign.id }, data: { edition, contentPolicy: edition === '2024' ? '2024-strict' : '2014-only' } });
    await prisma.campaignMembership.create({ data: { userId: gm.id, campaignId: campaign.id, role: 'GM', characterIds: [] } });
    await prisma.campaignMembership.create({ data: { userId: player.id, campaignId: campaign.id, role: 'PLAYER', characterIds: [] } });
  }
  [c14, c24] = campaigns;
  await prisma.librarySource.createMany({ data: [{ tag: OLD, edition: '2014' }, { tag: NEW, edition: '2024' }] });
  for (const source of [OLD, NEW]) {
    ids[source] = {
      spell: (await prisma.spellTemplate.create({ data: { name: name(source, 'Spell'), source, gameSystem: 'FIFTH_EDITION' } })).id,
      creature: (await prisma.creatureTemplate.create({ data: { name: name(source, 'Creature'), source, gameSystem: 'FIFTH_EDITION', statBlock: { armorClass: 12 } } })).id,
      item: (await prisma.itemTemplate.create({ data: { name: name(source, 'Item'), source, gameSystem: 'FIFTH_EDITION' } })).id,
      class: (await prisma.classTemplate.create({ data: { name: name(source, 'Class'), source, gameSystem: 'FIFTH_EDITION', progression: {} } })).id,
    };
    await prisma.speciesTemplate.create({ data: { name: name(source, 'Species'), source, gameSystem: 'FIFTH_EDITION', data: {} } });
    // Both books print a feat of one name.
    await prisma.featTemplate.create({ data: { name: SHARED_FEAT, source, gameSystem: 'FIFTH_EDITION', data: {}, description: source } });
  }
});

afterAll(async () => {
  const sources = [OLD, NEW, `custom:${IMPORTED}`];
  const where = { where: { source: { in: sources } } };
  await Promise.all([
    prisma.spellTemplate.deleteMany(where), prisma.creatureTemplate.deleteMany(where), prisma.itemTemplate.deleteMany(where),
    prisma.classTemplate.deleteMany(where), prisma.speciesTemplate.deleteMany(where), prisma.featTemplate.deleteMany(where),
  ]);
  await cleanupCampaigns(campaigns);
  await prisma.librarySource.deleteMany({ where: { tag: { in: sources } } });
  await cleanupUsers(users);
  await prisma.$disconnect();
});

/** The names a campaign's lists show, of this test's books. */
async function listed(campaignId: string, agent = gm.agent) {
  const mine = (rows: Array<{ name: string }>) => rows.map((r) => r.name).filter((n) => n.endsWith(run)).sort();
  const [spells, creatures, items, classes, options] = await Promise.all([
    agent.get(`/api/campaigns/${campaignId}/spells`),
    gm.agent.get(`/api/campaigns/${campaignId}/creatures`).query({ search: run, limit: 100 }),
    agent.get(`/api/campaigns/${campaignId}/items`),
    agent.get(`/api/campaigns/${campaignId}/classes`),
    agent.get(`/api/campaigns/${campaignId}/character-options`),
  ]);
  for (const res of [spells, creatures, items, classes, options]) expect(res.status).toBe(200);
  return {
    spells: mine(spells.body.spells),
    creatures: mine(creatures.body.creatures),
    creatureTotal: creatures.body.total as number,
    importedSources: (creatures.body.importedSources as string[]).filter((s) => s.endsWith(run)),
    items: mine(items.body.items),
    classes: mine(classes.body.classes),
    species: mine(options.body.species),
    feats: (options.body.feats as Array<{ name: string; source: string }>).filter((f) => f.name === SHARED_FEAT).map((f) => f.source),
  };
}

const sourceOf = (body: { sources: Array<{ tag: string }> }, tag: string) => body.sources.find((s) => s.tag === tag);

describe('the default', () => {
  it('lists a campaign\'s own edition\'s books, says so for every member, and counts each book\'s rows', async () => {
    const res = await player.agent.get(`/api/campaigns/${c14}/sources`);
    expect(res.status).toBe(200);
    expect(res.body.edition).toBe('2014');
    expect(sourceOf(res.body, OLD)).toMatchObject({
      edition: '2014', allowed: true, isDefault: true, builtIn: false, name: null,
      counts: { spells: 1, creatures: 1, items: 1, classes: 1, subclasses: 0, species: 1, backgrounds: 0, feats: 1 },
    });
    expect(sourceOf(res.body, NEW)).toMatchObject({ edition: '2024', allowed: false, isDefault: true });
    const in24 = await gm.agent.get(`/api/campaigns/${c24}/sources`);
    expect(sourceOf(in24.body, OLD)).toMatchObject({ allowed: false, isDefault: true });
    expect(sourceOf(in24.body, NEW)).toMatchObject({ allowed: true, isDefault: true });
  });

  it('is refused to someone not in the campaign', async () => {
    expect((await admin.agent.get(`/api/campaigns/${c14}/sources`)).status).toBe(403);
    expect((await request(app).get(`/api/campaigns/${c14}/sources`)).status).toBe(401);
  });
});

describe('enforcement', () => {
  it('leaves a book the campaign does not list out of every list and search, the player\'s included', async () => {
    const old = (kind: string) => [name(OLD, kind)];
    expect(await listed(c14)).toEqual({
      spells: old('Spell'), creatures: old('Creature'), creatureTotal: 1, importedSources: [OLD], items: old('Item'),
      classes: old('Class'), species: old('Species'), feats: [OLD],
    });
    const forPlayer = await listed(c14, player.agent);
    expect(forPlayer.spells).toEqual(old('Spell'));
    expect(forPlayer.items).toEqual(old('Item'));
    // Asking for the book by its source finds nothing either.
    const bySource = await gm.agent.get(`/api/campaigns/${c14}/creatures`).query({ source: NEW });
    expect(bySource.body.creatures).toEqual([]);
    const byCr = await gm.agent.get(`/api/campaigns/${c14}/creatures`).query({ search: run, sort: 'cr' });
    expect(byCr.body.creatures.map((c: { name: string }) => c.name)).toEqual(old('Creature'));
  });

  it('still answers a row of that book read by its id', async () => {
    const row = ids[NEW];
    expect((await player.agent.get(`/api/campaigns/${c14}/spells/${row.spell}`)).status).toBe(200);
    expect((await player.agent.get(`/api/campaigns/${c14}/items/${row.item}`)).status).toBe(200);
    expect((await player.agent.get(`/api/campaigns/${c14}/classes/${row.class}`)).status).toBe(200);
    expect((await gm.agent.get(`/api/campaigns/${c14}/creatures/${row.creature}`)).status).toBe(200);
  });

  it('follows the DM turning a book of the campaign\'s edition off and on again', async () => {
    const off = await gm.agent.put(`/api/campaigns/${c14}/sources/${encodeURIComponent(OLD)}`).send({ allowed: false });
    expect(off.status).toBe(200);
    expect(off.body).toEqual({ tag: OLD, edition: '2014', allowed: false, isDefault: false });
    expect(await prisma.campaignSource.findMany({ where: { campaignId: c14 } })).toEqual([{ campaignId: c14, tag: OLD, allowed: false }]);
    const hidden = await listed(c14);
    expect([hidden.spells, hidden.creatures, hidden.items, hidden.classes, hidden.species, hidden.feats]).toEqual([[], [], [], [], [], []]);
    expect((await player.agent.get(`/api/campaigns/${c14}/spells/${ids[OLD].spell}`)).status).toBe(200);

    const on = await gm.agent.put(`/api/campaigns/${c14}/sources/${encodeURIComponent(OLD)}`).send({ allowed: true });
    expect(on.body).toMatchObject({ allowed: true, isDefault: true });
    // The default again: nothing stored.
    expect(await prisma.campaignSource.count({ where: { campaignId: c14 } })).toBe(0);
    expect((await listed(c14)).spells).toEqual([name(OLD, 'Spell')]);
  });

  it('is the DM\'s to change, checked', async () => {
    const url = `/api/campaigns/${c14}/sources/${encodeURIComponent(OLD)}`;
    expect((await player.agent.put(url).send({ allowed: false })).status).toBe(403);
    expect((await gm.agent.put(url).send({ allowed: 'no' })).status).toBe(400);
    expect((await gm.agent.put(url).send({ allowed: false, extra: 1 })).status).toBe(400);
    expect((await gm.agent.put(`/api/campaigns/${c14}/sources/custom%3Anothing${run}`).send({ allowed: true })).status).toBe(404);
    expect(await prisma.campaignSource.count({ where: { campaignId: c14 } })).toBe(0);
  });
});

describe('the 2014 and 2024 rule', () => {
  it('never allows a 2024 book in a 2014 campaign', async () => {
    const res = await gm.agent.put(`/api/campaigns/${c14}/sources/${encodeURIComponent(NEW)}`).send({ allowed: true });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('A 2024 source cannot be allowed in a 2014 campaign');
    expect(await prisma.campaignSource.count({ where: { campaignId: c14 } })).toBe(0);
  });

  it('lets a 2024 campaign allow a 2014 book, and prefers its own edition\'s row of a shared name', async () => {
    expect((await listed(c24)).spells).toEqual([name(NEW, 'Spell')]);
    const res = await gm.agent.put(`/api/campaigns/${c24}/sources/${encodeURIComponent(OLD)}`).send({ allowed: true });
    expect(res.body).toMatchObject({ allowed: true, isDefault: false });
    const both = await listed(c24);
    expect(both.spells).toEqual([name(OLD, 'Spell'), name(NEW, 'Spell')].sort());
    expect(both.classes).toEqual([name(OLD, 'Class'), name(NEW, 'Class')].sort());
    // Both books print the feat; the campaign's edition's is the one listed.
    expect(both.feats).toEqual([NEW]);
  });

  it('drops a 2024 book when its campaign turns 2014, whatever was stored', async () => {
    // A choice stored before the edition changed cannot let a 2024 book through.
    await prisma.campaignSource.create({ data: { campaignId: c24, tag: NEW, allowed: true } });
    expect((await gm.agent.put(`/api/campaigns/${c24}`).send({ edition: '2014' })).status).toBe(200);
    const now = await listed(c24);
    expect(now.spells).toEqual([name(OLD, 'Spell')]);
    expect(now.feats).toEqual([OLD]);
    const sources = await gm.agent.get(`/api/campaigns/${c24}/sources`);
    expect(sourceOf(sources.body, NEW)).toMatchObject({ allowed: false, isDefault: true });
    await prisma.campaignSource.deleteMany({ where: { campaignId: c24 } });
    expect((await gm.agent.put(`/api/campaigns/${c24}`).send({ edition: '2024', contentPolicy: '2024-strict' })).status).toBe(200);
  });
});

describe('a new import', () => {
  const spell = (title: string) => `### ${title}\n*1st-level evocation*\n**Casting Time:** 1 action\n**Range:** 30 feet\n**Components:** V\n**Duration:** Instantaneous\n\nA spark.\n`;
  const body = { markdown: spell(`Spark of New ${run}`), sourceTag: IMPORTED };

  it('needs the book\'s edition, for every import', async () => {
    for (const url of ['/api/spells/import-markdown', '/api/creatures/import-markdown', '/api/items/import-markdown', '/api/character-options/feats/import-markdown']) {
      const res = await admin.agent.post(url).send(body);
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/edition/);
    }
    expect((await admin.agent.post('/api/classes/import').send({ sourceTag: IMPORTED })).status).toBe(400);
    expect((await admin.agent.post('/api/spells/import-markdown').send({ ...body, edition: '2020' })).status).toBe(400);
    expect(await prisma.librarySource.count({ where: { tag: `custom:${IMPORTED}` } })).toBe(0);
  });

  it('records nothing on a dry run', async () => {
    expect((await admin.agent.post('/api/spells/import-markdown').send({ ...body, edition: '2024', dryRun: true })).status).toBe(200);
    expect(await prisma.librarySource.count({ where: { tag: `custom:${IMPORTED}` } })).toBe(0);
  });

  it('records its source, and is listed at once where its edition matches', async () => {
    const res = await admin.agent.post('/api/spells/import-markdown').send({ ...body, edition: '2024', name: 'Book of Sparks' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ edition: '2024', counts: { imported: 1 } });
    expect(await prisma.librarySource.findUnique({ where: { tag: `custom:${IMPORTED}` } })).toMatchObject({ edition: '2024', name: 'Book of Sparks', builtIn: false });
    expect((await listed(c24)).spells).toContain(`Spark of New ${run}`);
    expect((await listed(c14)).spells).not.toContain(`Spark of New ${run}`);
    // Importing again without a name keeps the title.
    await admin.agent.post('/api/spells/import-markdown').send({ ...body, edition: '2024' });
    expect((await prisma.librarySource.findUnique({ where: { tag: `custom:${IMPORTED}` } }))?.name).toBe('Book of Sparks');
  });
});

describe('GET and PATCH /api/admin/library', () => {
  it('is an administrator\'s alone', async () => {
    expect((await request(app).get('/api/admin/library')).status).toBe(401);
    expect((await gm.agent.get('/api/admin/library')).status).toBe(403);
    expect((await request(app).patch(`/api/admin/library/${encodeURIComponent(OLD)}`).send({ name: 'X' })).status).toBe(401);
    expect((await gm.agent.patch(`/api/admin/library/${encodeURIComponent(OLD)}`).send({ name: 'X' })).status).toBe(403);
    expect((await prisma.librarySource.findUnique({ where: { tag: OLD } }))?.name).toBeNull();
  });

  it('lists every source with its counts, and the names two sources share', async () => {
    const res = await admin.agent.get('/api/admin/library');
    expect(res.status).toBe(200);
    expect(sourceOf(res.body, NEW)).toMatchObject({ edition: '2024', builtIn: false, counts: { spells: 1, creatures: 1, feats: 1 } });
    expect(res.body.duplicates.filter((d: { name: string }) => d.name === SHARED_FEAT)).toEqual([
      { kind: 'feats', name: SHARED_FEAT, sources: [OLD, NEW].sort(), shown: [OLD, NEW].sort() },
    ]);
  });

  it('sets a source\'s title and edition, checked', async () => {
    const url = `/api/admin/library/${encodeURIComponent(OLD)}`;
    const res = await admin.agent.patch(url).send({ name: '  Old Book  ' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ tag: OLD, name: 'Old Book', edition: '2014' });
    expect((await admin.agent.patch(url).send({ edition: '2020' })).status).toBe(400);
    expect((await admin.agent.patch(url).send({ tag: 'custom:other' })).status).toBe(400);
    expect((await admin.agent.patch(`/api/admin/library/custom%3Anothing${run}`).send({ name: 'X' })).status).toBe(404);
    expect((await admin.agent.patch(url).send({ name: null })).body.name).toBeNull();
    // A 2014 book made 2024 leaves the 2014 campaign's lists.
    expect((await admin.agent.patch(url).send({ edition: '2024' })).body.edition).toBe('2024');
    expect((await listed(c14)).spells).toEqual([]);
    await admin.agent.patch(url).send({ edition: '2014' });
  });
});

describe('campaign edition, automation and ability methods', () => {
  it('are set by the DM, checked, and shown in the campaign', async () => {
    const automation = { attackDamage: 'auto', deathSaves: 'suggest', ammoCharges: 'manual' };
    const res = await gm.agent.put(`/api/campaigns/${c14}`).send({ automation });
    expect(res.status).toBe(200);
    const read = await player.agent.get(`/api/campaigns/${c14}`);
    expect(read.body.campaign).toMatchObject({ edition: '2014', automation });

    for (const bad of [{ edition: '2020' }, { automation: { attackDamage: 'always' } }, { automation: { flanking: 'auto' } }, { automation: 'auto' }]) {
      expect((await gm.agent.put(`/api/campaigns/${c14}`).send(bad)).status).toBe(400);
    }
    expect((await player.agent.put(`/api/campaigns/${c14}`).send({ edition: '2024' })).status).toBe(403);
    expect(await prisma.campaign.findUnique({ where: { id: c14 }, select: { edition: true, automation: true } })).toEqual({ edition: '2014', automation });
  });

  it('stores the builder\'s ability methods, a non-empty subset of the four', async () => {
    expect((await gm.agent.put(`/api/campaigns/${c14}`).send({ abilityMethods: ['pointBuy', 'standard'] })).status).toBe(200);
    expect((await player.agent.get(`/api/campaigns/${c14}`)).body.campaign.abilityMethods).toEqual(['pointBuy', 'standard']);
    for (const bad of [[], ['dice'], ['roll', 'roll'], 'roll', ['standard', 'pointBuy', 'roll', 'manual', 'standard']]) {
      const res = await gm.agent.put(`/api/campaigns/${c14}`).send({ abilityMethods: bad });
      expect(res.status).toBe(400);
      expect(res.body.message).toBe('abilityMethods must be a non-empty list of standard, pointBuy, roll and manual');
    }
    expect((await player.agent.put(`/api/campaigns/${c14}`).send({ abilityMethods: ['manual'] })).status).toBe(403);
    expect((await prisma.campaign.findUnique({ where: { id: c14 } }))?.abilityMethods).toEqual(['pointBuy', 'standard']);
  });

  it('starts a new campaign at 2014, with no automation settings and every ability method', async () => {
    const created = await gm.agent.post('/api/campaigns').send({ name: `Fresh ${run}` });
    expect(created.status).toBe(201);
    campaigns.push(created.body.campaign.id);
    expect(created.body.campaign).toMatchObject({ edition: '2014', automation: {}, abilityMethods: ['standard', 'pointBuy', 'roll', 'manual'] });
  });
});

describe('rule parameters and content policy', () => {
  const picked = {
    edition: '2024', contentPolicy: '2024-legacy-fallback',
    rules: { exhaustion: '2024-stacking', surprise: '2024-disadvantage-initiative', grapple: '2024-save', oneSlotPerTurn: true, heroicInspiration: true, bloodied: true },
  };

  /** This block's own spells: an import test earlier in the file leaves one more in the 2024 campaign. */
  const spellsOf = (r: { spells: string[] }) => r.spells.filter((n) => n.startsWith('Spell of'));

  it('starts a campaign with the 2014 values, and one created from the picker with its own', async () => {
    const plain = await gm.agent.post('/api/campaigns').send({ name: `Plain ${run}` });
    campaigns.push(plain.body.campaign.id);
    expect(plain.body.campaign).toMatchObject({ edition: '2014', rules: {}, contentPolicy: '2014-only' });
    const created = await gm.agent.post('/api/campaigns').send({ name: `Picked ${run}`, ...picked });
    expect(created.status).toBe(201);
    campaigns.push(created.body.campaign.id);
    expect(created.body.campaign).toMatchObject(picked);
    const bad = await gm.agent.post('/api/campaigns').send({ name: `Bad ${run}`, rules: { grapple: 'shove' } });
    expect(bad.status).toBe(400);
  });

  it('is set by the DM, checked, and shown to every member', async () => {
    expect((await gm.agent.put(`/api/campaigns/${c14}`).send({ rules: picked.rules, contentPolicy: '2014-only' })).status).toBe(200);
    expect((await player.agent.get(`/api/campaigns/${c14}`)).body.campaign).toMatchObject({ rules: picked.rules, contentPolicy: '2014-only' });
    const bad = [
      { rules: { exhaustion: '2014-stacking' } }, { rules: { bloodied: 'yes' } }, { rules: { flanking: true } }, { rules: 'all' }, { contentPolicy: '2024' },
    ];
    for (const body of bad) expect((await gm.agent.put(`/api/campaigns/${c14}`).send(body)).status).toBe(400);
    expect((await prisma.campaign.findUnique({ where: { id: c14 } }))).toMatchObject({ rules: picked.rules, contentPolicy: '2014-only' });
    await prisma.campaign.update({ where: { id: c14 }, data: { rules: {} } });
  });

  it('changes only the parameters sent, and keeps the rest', async () => {
    expect((await gm.agent.put(`/api/campaigns/${c14}`).send({ rules: picked.rules })).status).toBe(200);
    expect((await gm.agent.put(`/api/campaigns/${c14}`).send({ rules: { bloodied: false } })).status).toBe(200);
    expect((await prisma.campaign.findUnique({ where: { id: c14 } }))?.rules).toEqual({ ...picked.rules, bloodied: false });
    // From nothing stored, the one sent is all there is.
    await prisma.campaign.update({ where: { id: c14 }, data: { rules: {} } });
    await gm.agent.put(`/api/campaigns/${c14}`).send({ rules: { bloodied: true } });
    expect((await prisma.campaign.findUnique({ where: { id: c14 } }))?.rules).toEqual({ bloodied: true });
    await prisma.campaign.update({ where: { id: c14 }, data: { rules: {} } });
  });

  it('is the DM\'s alone: a player is refused and nothing changes', async () => {
    for (const body of [{ rules: { bloodied: true } }, { contentPolicy: '2024-strict' }, { edition: '2024' }]) {
      expect((await player.agent.put(`/api/campaigns/${c14}`).send(body)).status).toBe(403);
    }
    expect(await prisma.campaign.findUnique({ where: { id: c14 }, select: { rules: true, contentPolicy: true, edition: true } })).toEqual({ rules: {}, contentPolicy: '2014-only', edition: '2014' });
  });

  it('gives a new edition its default policy, unless the request names one', async () => {
    expect((await gm.agent.put(`/api/campaigns/${c24}`).send({ edition: '2014' })).status).toBe(200);
    expect((await prisma.campaign.findUnique({ where: { id: c24 } }))?.contentPolicy).toBe('2014-only');
    expect((await gm.agent.put(`/api/campaigns/${c24}`).send({ edition: '2024', contentPolicy: '2024-legacy-fallback' })).status).toBe(200);
    expect((await prisma.campaign.findUnique({ where: { id: c24 } }))?.contentPolicy).toBe('2024-legacy-fallback');
    expect((await gm.agent.put(`/api/campaigns/${c24}`).send({ edition: '2024' })).status).toBe(200);
    expect((await prisma.campaign.findUnique({ where: { id: c24 } }))?.contentPolicy).toBe('2024-legacy-fallback');
  });

  it('lists both editions under 2024-legacy-fallback, the newest print winning a shared name', async () => {
    expect((await gm.agent.put(`/api/campaigns/${c24}`).send({ contentPolicy: '2024-legacy-fallback' })).status).toBe(200);
    const both = await listed(c24);
    expect(spellsOf(both)).toEqual([name(OLD, 'Spell'), name(NEW, 'Spell')].sort());
    expect(both.feats).toEqual([NEW]);
    const sources = await gm.agent.get(`/api/campaigns/${c24}/sources`);
    expect(sources.body.contentPolicy).toBe('2024-legacy-fallback');
    expect(sourceOf(sources.body, OLD)).toMatchObject({ allowed: true, isDefault: true });
    // A GM can still turn a fallback book off.
    expect((await gm.agent.put(`/api/campaigns/${c24}/sources/${encodeURIComponent(OLD)}`).send({ allowed: false })).body).toMatchObject({ allowed: false, isDefault: false });
    expect(spellsOf(await listed(c24))).toEqual([name(NEW, 'Spell')]);
    await prisma.campaignSource.deleteMany({ where: { campaignId: c24 } });
  });

  it('lists only 2014 books under 2014-only whatever the edition says, and 2024-strict hides 2014 books', async () => {
    expect((await gm.agent.put(`/api/campaigns/${c24}`).send({ contentPolicy: '2014-only' })).status).toBe(200);
    expect(spellsOf(await listed(c24))).toEqual([name(OLD, 'Spell')]);
    expect((await gm.agent.put(`/api/campaigns/${c24}/sources/${encodeURIComponent(NEW)}`).send({ allowed: true })).status).toBe(400);
    expect((await gm.agent.put(`/api/campaigns/${c24}`).send({ contentPolicy: '2024-strict' })).status).toBe(200);
    const strict = await listed(c24);
    expect(spellsOf(strict)).toEqual([name(NEW, 'Spell')]);
    expect(strict.feats).toEqual([NEW]);
  });
});

describe('DELETE /api/admin/library/:tag', () => {
  const GONE = `custom:del${run}`;
  const BUILT_IN = `custom:bi${run}`;

  afterAll(async () => {
    await prisma.spellTemplate.deleteMany({ where: { source: { in: [GONE, BUILT_IN] } } });
    await prisma.librarySource.deleteMany({ where: { tag: { in: [GONE, BUILT_IN] } } });
  });

  it('deletes every instance row of the source, the source and the campaigns\' choices, and says how many', async () => {
    await prisma.librarySource.create({ data: { tag: GONE, edition: '2014' } });
    await prisma.spellTemplate.createMany({ data: [1, 2].map((n) => ({ name: `Gone Spell ${n} ${run}`, source: GONE })) });
    await prisma.featTemplate.create({ data: { name: `Gone Feat ${run}`, source: GONE, data: {} } });
    // A campaign's own row with that source is the campaign's, and stays.
    const own = await prisma.spellTemplate.create({ data: { name: `Kept Spell ${run}`, source: GONE, campaignId: c14 } });
    await prisma.campaignSource.create({ data: { campaignId: c14, tag: GONE, allowed: false } });
    const url = `/api/admin/library/${encodeURIComponent(GONE)}`;
    expect((await request(app).delete(url)).status).toBe(401);
    expect((await gm.agent.delete(url)).status).toBe(403);

    const res = await admin.agent.delete(url);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ tag: GONE, deleted: { creatures: 0, spells: 2, items: 0, classes: 0, subclasses: 0, species: 0, backgrounds: 0, feats: 1, tables: 0 } });
    expect(await prisma.spellTemplate.findMany({ where: { source: GONE }, select: { id: true } })).toEqual([{ id: own.id }]);
    expect(await prisma.featTemplate.count({ where: { source: GONE } })).toBe(0);
    expect(await prisma.librarySource.count({ where: { tag: GONE } })).toBe(0);
    expect(await prisma.campaignSource.count({ where: { tag: GONE } })).toBe(0);
    expect((await admin.agent.delete(url)).status).toBe(404);
  });

  it('refuses a built-in source and homebrew', async () => {
    await prisma.librarySource.create({ data: { tag: BUILT_IN, edition: '2014', builtIn: true } });
    await prisma.spellTemplate.create({ data: { name: `Built-in Spell ${run}`, source: BUILT_IN } });
    expect((await admin.agent.delete(`/api/admin/library/${encodeURIComponent(BUILT_IN)}`)).status).toBe(400);
    expect((await admin.agent.delete('/api/admin/library/custom')).status).toBe(400);
    expect(await prisma.spellTemplate.count({ where: { source: BUILT_IN } })).toBe(1);
    expect(await prisma.librarySource.count({ where: { tag: BUILT_IN } })).toBe(1);
  });

  it('is also what a per-kind delete does once a source has no rows left', async () => {
    const tag = `pk${run}`;
    const spell = `### Last Spark ${run}\n*1st-level evocation*\n**Casting Time:** 1 action\n**Range:** 30 feet\n**Components:** V\n**Duration:** Instantaneous\n\nA spark.\n`;
    expect((await admin.agent.post('/api/spells/import-markdown').send({ markdown: spell, sourceTag: tag, edition: '2014' })).status).toBe(200);
    expect((await admin.agent.post('/api/character-options/feats/import-markdown').send({ markdown: `### Last Ward ${run}\n\nA ward.\n`, sourceTag: tag, edition: '2014' })).status).toBe(200);
    expect((await admin.agent.delete(`/api/spells/imported/${tag}`)).body.deleted).toBe(1);
    // The feat is still there: so is the source.
    expect(await prisma.librarySource.count({ where: { tag: `custom:${tag}` } })).toBe(1);
    expect((await admin.agent.delete(`/api/character-options/feats/imported/${tag}`)).body.deleted).toBe(1);
    expect(await prisma.librarySource.count({ where: { tag: `custom:${tag}` } })).toBe(0);
  });
});
