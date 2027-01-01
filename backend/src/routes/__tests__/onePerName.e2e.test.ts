// Added for Mistwarden on 2027-01-01.
/**
 * One row per name in what a campaign's character builder is given
 * (utils/onePerName.ts behind routes/campaignCharacterOptions.ts and
 * campaignClasses.ts): a switched-off book adds nothing, and a reader without
 * the right to imported texts gets none through a merged subspecies.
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
const [FULL, OTHER, ADDS] = ['ful', 'oth', 'add'].map((t) => `custom:${t}${run}`);
const MOSS = `Mossfolk ${run}`;
const PATH = `Path of Moss ${run}`;
const users: string[] = [];
let campaignId: string;
let classId: string;

async function signIn(role: 'ADMIN' | 'USER' = 'USER'): Promise<{ id: string; agent: request.Agent }> {
  const user = await createTestUser({ role, displayName: `Moss ${role}` });
  users.push(user.id);
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return { id: user.id, agent };
}
let gm: { id: string; agent: request.Agent };
let player: { id: string; agent: request.Agent };
let admin: { id: string; agent: request.Agent };

const sub = (name: string, trait: string) => ({ name, abilityBonuses: [], skills: [], languages: [], proficiencies: [], traits: [trait] });
const numbers = { abilityBonuses: [], skills: [], languages: [], proficiencies: [] };

beforeAll(async () => {
  gm = await signIn();
  player = await signIn();
  admin = await signIn('ADMIN');
  const campaign = await createTestCampaign(gm.id, { name: `Moss ${run}`, gameSystem: 'FIFTH_EDITION' });
  campaignId = campaign.id;
  await prisma.campaignMembership.create({ data: { userId: gm.id, campaignId, role: 'GM', characterIds: [] } });
  await prisma.campaignMembership.create({ data: { userId: player.id, campaignId, role: 'PLAYER', characterIds: [] } });
  await prisma.librarySource.createMany({ data: [FULL, OTHER, ADDS].map((tag) => ({ tag, edition: '2014' })) });
  const row = (source: string, data: object, featureTexts: object) => ({ name: MOSS, source, gameSystem: 'FIFTH_EDITION' as const, description: `About ${source}`, data, featureTexts });
  await prisma.speciesTemplate.createMany({ data: [
    row(FULL, { ...numbers, size: 'Medium', speed: 30, traits: ['Roots', 'Bark'], subspecies: [sub('Hill', 'Sturdy')] }, { Roots: 'Full roots.' }),
    row(OTHER, { ...numbers, size: 'Small', speed: 25, traits: ['Roots'], subspecies: [] }, { Roots: 'Other roots.' }),
    row(ADDS, { ...numbers, traits: [], subspecies: [sub('Dusk', 'Gloaming')] }, { Gloaming: 'You see in gloom.' }),
  ] });
  classId = (await prisma.classTemplate.create({ data: { name: `Warden ${run}`, source: FULL, gameSystem: 'FIFTH_EDITION', progression: {} } })).id;
  await prisma.subclassTemplate.createMany({ data: [FULL, OTHER].map((source) => ({ name: PATH, className: `Warden ${run}`, source, gameSystem: 'FIFTH_EDITION' as const, progression: { features: [{ level: 3, name: 'Moss' }] }, description: source })) });
});

afterAll(async () => {
  await prisma.shownVersion.deleteMany({ where: { key: { contains: run } } });
  const where = { where: { source: { in: [FULL, OTHER, ADDS] } } };
  await Promise.all([prisma.speciesTemplate.deleteMany(where), prisma.subclassTemplate.deleteMany(where), prisma.classTemplate.deleteMany(where)]);
  await cleanupCampaigns([campaignId]);
  await prisma.librarySource.deleteMany({ where: { tag: { in: [FULL, OTHER, ADDS] } } });
  await cleanupUsers(users);
  await prisma.$disconnect();
});

const species = async (agent: request.Agent, query = {}) => {
  const res = await agent.get(`/api/campaigns/${campaignId}/character-options`).query(query);
  expect(res.status).toBe(200);
  return (res.body.species as Array<{ name: string; source: string; versions?: Array<{ source: string }>; data: { subspecies: Array<{ name: string; from?: { source: string; featureTexts: unknown } }> } }>).filter((s) => s.name === MOSS);
};
const allow = async (source: string, allowed: boolean) => expect((await gm.agent.put(`/api/campaigns/${campaignId}/sources/${encodeURIComponent(source)}`).send({ allowed })).status).toBe(200);

it('lists a species of three books once, the other books\' subspecies in it, the differing book as a version', async () => {
  const [row, ...rest] = await species(gm.agent);
  expect(rest).toEqual([]);
  expect(row.source).toBe(FULL);
  expect(row.data.subspecies.map((s) => [s.name, s.from?.source])).toEqual([['Hill', undefined], ['Dusk', ADDS]]);
  expect(row.data.subspecies[1].from?.featureTexts).toEqual({ Gloaming: 'You see in gloom.' });
  expect(row.versions?.map((v) => v.source)).toEqual([OTHER]);
  expect((await species(gm.agent, { all: '1' })).map((s) => s.source).sort()).toEqual([FULL, OTHER, ADDS].sort());
});

it('gives a player who may not read imported texts none, in the subspecies and versions neither', async () => {
  const text = JSON.stringify(await species(player.agent));
  expect(text).not.toMatch(/roots\.|gloom|About/);
  expect(text).toContain('"Dusk"');
});

it('sends each version as its own book has it, without what the other books add', async () => {
  const [row] = await species(gm.agent);
  expect((row.versions as unknown as Array<{ data: { subspecies: unknown[] } }>)[0].data.subspecies).toEqual([]);
});

it('gives a sheet every book\'s numbers without texts, a switched-off one\'s marked while the campaign lists the name', async () => {
  const numbersOf = async () => {
    const mine = await species(player.agent, { numbers: '1' }) as unknown as Array<{ source: string; unlisted?: boolean; data: { speed?: number } }>;
    expect(JSON.stringify(mine)).not.toMatch(/roots\.|gloom|About|featureTexts|description/);
    return Object.fromEntries(mine.map((r) => [r.source, [r.data.speed, r.unlisted]]));
  };
  expect(await numbersOf()).toEqual({ [FULL]: [30, undefined], [OTHER]: [25, undefined], [ADDS]: [undefined, undefined] });
  await allow(OTHER, false);
  expect(await numbersOf()).toEqual({ [FULL]: [30, undefined], [OTHER]: [25, true], [ADDS]: [undefined, undefined] });
  // A name no listed book has is not told.
  await allow(FULL, false);
  await allow(ADDS, false);
  expect(await numbersOf()).toEqual({});
  for (const book of [FULL, OTHER, ADDS]) await allow(book, true);
  const instance = await player.agent.get('/api/character-options').query({ numbers: '1' });
  expect(instance.body.species.filter((s: { name: string }) => s.name === MOSS)).toHaveLength(3);
  expect(instance.text).not.toContain('featureTexts');
});

it('merges only the books the campaign lists: with the fullest switched off the next is shown', async () => {
  await allow(FULL, false);
  let [row] = await species(player.agent);
  expect([row.source, row.versions, row.data.subspecies.map((s) => s.name)]).toEqual([OTHER, undefined, ['Dusk']]);
  await allow(ADDS, false);
  [row] = await species(player.agent);
  expect(row.data.subspecies).toEqual([]);
  await allow(FULL, true);
  await allow(ADDS, true);
});

it('lists a subclass two books print alike once, in the list and in its class', async () => {
  const list = await gm.agent.get(`/api/campaigns/${campaignId}/classes`);
  const mine = (rows: Array<{ name: string; versions?: unknown }>) => rows.filter((s) => s.name === PATH).map((s) => s.versions);
  expect(mine(list.body.subclasses)).toEqual([undefined]);
  expect(mine((await gm.agent.get(`/api/campaigns/${campaignId}/classes/${classId}`)).body.subclasses)).toEqual([undefined]);
});

it('sends a reader of the texts each row of a subclass once', async () => {
  const body = (await gm.agent.get(`/api/campaigns/${campaignId}/classes/${classId}`)).body as Record<'subclasses' | 'sameNamed', Array<{ name: string; source: string }>>;
  expect([...body.subclasses, ...body.sameNamed].filter((s) => s.name === PATH).map((s) => s.source).sort()).toEqual([FULL, OTHER].sort());
});

it('sends a class every row of a subclass two books have, one of a switched-off book marked, for the character that holds it', async () => {
  const held = async () => {
    const body = (await player.agent.get(`/api/campaigns/${campaignId}/classes/${classId}`)).body as Record<'subclasses' | 'sameNamed', Array<{ name: string; source: string; unlisted?: boolean; description: string | null }>>;
    expect(body.subclasses.filter((s) => s.name === PATH)).toHaveLength(1);
    // A book's texts stay as closed here as in the list.
    expect(body.sameNamed.every((s) => s.description === null)).toBe(true);
    return body.sameNamed.map((s) => [s.source, s.unlisted]);
  };
  expect(await held()).toEqual([FULL, OTHER].sort().map((s) => [s, undefined]));
  await allow(OTHER, false);
  expect(await held()).toEqual([FULL, OTHER].sort().map((s) => [s, s === OTHER ? true : undefined]));
  await allow(OTHER, true);
});

it('gives a sheet\'s origins every version of its species', async () => {
  const res = await gm.agent.get('/api/feature-mappings/origins').query({ campaignId, race: MOSS });
  expect(res.status).toBe(200);
  // Each book's row as it is, not merged by name.
  expect((res.body.library.species as Array<{ name: string; traits: string[] }>).filter((s) => s.name === MOSS).map((s) => s.traits).sort()).toEqual([[], ['Roots'], ['Roots', 'Bark']]);
});

describe('the version an administrator shows', () => {
  const choice = (source: string | null) => ({ kind: 'species', name: MOSS, edition: '2014', source });
  const set = (agent: request.Agent, source: string | null) => agent.put('/api/admin/library/versions').send(choice(source));
  const listed = async () => ((await admin.agent.get('/api/admin/library')).body.duplicates as Array<{ name: string; shown: string[]; versions?: unknown }>).filter((d) => d.name === MOSS || d.name === PATH);

  it('is an administrator\'s to set, among the books that differ', async () => {
    expect((await set(request.agent(app), OTHER)).status).toBe(401);
    for (const { agent } of [gm, player]) expect((await set(agent, OTHER)).status).toBe(403);
    for (const source of [ADDS, 'srd', 'custom:none']) expect((await set(admin.agent, source)).status).toBe(400);
    expect((await admin.agent.put('/api/admin/library/versions').send({ ...choice(OTHER), kind: 'spells' })).status).toBe(400);
    expect(await prisma.shownVersion.count({ where: { source: { in: [FULL, OTHER, ADDS] } } })).toBe(0);
    // Two books that print a name alike have no versions to choose between.
    const [moss, path] = [MOSS, PATH].map(async (n) => (await listed()).find((d) => d.name === n));
    expect((await moss)?.versions).toEqual([{ edition: '2014', fullest: FULL, sources: [FULL, OTHER].sort(), shown: null }]);
    expect((await path)?.versions).toBeUndefined();
  });

  it('is the base for everyone, with the subspecies the other books add', async () => {
    expect((await set(admin.agent, OTHER)).status).toBe(200);
    for (const { agent } of [gm, player]) {
      const [row, ...rest] = await species(agent);
      expect([rest, row.source, (row as { pinned?: boolean }).pinned]).toEqual([[], OTHER, true]);
      expect(row.data.subspecies.map((s) => [s.name, s.from?.source])).toEqual(expect.arrayContaining([['Dusk', ADDS], ['Hill', FULL]]));
      // A character that holds the other version still finds its row.
      expect(row.versions?.map((v) => v.source)).toEqual([FULL]);
    }
    expect((await species(gm.agent, { all: '1' })).filter((s) => (s as { pinned?: boolean }).pinned).map((s) => s.source)).toEqual([OTHER]);
    expect((await listed()).find((d) => d.name === MOSS)).toMatchObject({ shown: [OTHER], versions: [{ shown: OTHER }] });
  });

  it('gives way where a campaign has the book off, and comes back with it', async () => {
    await allow(OTHER, false);
    const [row] = await species(player.agent);
    expect([row.source, (row as { pinned?: boolean }).pinned]).toEqual([FULL, undefined]);
    await allow(OTHER, true);
    expect((await species(player.agent))[0].source).toBe(OTHER);
  });

  it('can be left to the players, who then see every version', async () => {
    expect((await species(player.agent))[0]).not.toHaveProperty('playersChoose');
    expect((await set(admin.agent, 'players')).status).toBe(200);
    const [row] = await species(player.agent);
    expect([row.source, (row as { playersChoose?: boolean }).playersChoose, row.versions?.map((v) => v.source)]).toEqual([FULL, true, [OTHER]]);
    expect((await listed()).find((d) => d.name === MOSS)).toMatchObject({ shown: [FULL], versions: [{ shown: 'players' }] });
    // Only where the books differ is there something to leave to them.
    expect((await admin.agent.put('/api/admin/library/versions').send({ kind: 'subclasses', name: PATH, className: `Warden ${run}`, edition: '2014', source: 'players' })).status).toBe(400);
    expect((await set(admin.agent, OTHER)).status).toBe(200);
  });

  it('can be the SRD\'s beside a fuller book', async () => {
    const srd = await prisma.speciesTemplate.create({ data: { name: MOSS, source: 'srd', gameSystem: 'FIFTH_EDITION', description: 'SRD', data: { ...numbers, size: 'Medium', speed: 20, traits: ['Roots'], subspecies: [] }, featureTexts: {} } });
    try {
      expect((await listed()).find((d) => d.name === MOSS)).toMatchObject({ versions: [{ fullest: FULL, sources: [FULL, OTHER, 'srd'].sort() }] });
      expect((await set(admin.agent, 'srd')).status).toBe(200);
      const [row] = await species(player.agent);
      expect([row.source, (row.data as { speed?: number }).speed]).toEqual(['srd', 20]);
    } finally {
      await prisma.speciesTemplate.delete({ where: { id: srd.id } });
      await set(admin.agent, OTHER);
    }
  });

  it('outlives the book\'s re-import, and null goes back to the fullest book', async () => {
    const { id: _id, shorts: _shorts, ...old } = await prisma.speciesTemplate.findFirstOrThrow({ where: { source: OTHER } });
    await prisma.speciesTemplate.deleteMany({ where: { source: OTHER } });
    expect((await species(player.agent))[0].source).toBe(FULL);
    await prisma.speciesTemplate.create({ data: { ...old, data: old.data as object, featureTexts: old.featureTexts as object } });
    expect((await species(player.agent))[0].source).toBe(OTHER);
    expect((await set(admin.agent, null)).status).toBe(200);
    expect((await species(player.agent))[0].source).toBe(FULL);
  });
});
