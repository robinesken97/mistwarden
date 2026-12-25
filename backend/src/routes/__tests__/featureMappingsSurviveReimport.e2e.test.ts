// Added for Mistwarden on 2026-12-12.
/**
 * The instance's feature mappings (PUT and GET /api/admin/feature-mappings,
 * services/featureMappings.ts) are keyed by kind, owner and name, never by a
 * library row, so they outlast what replaces the rows: a book deleted by its
 * tag and imported again, and an SRD re-seed that mints new ids. After each,
 * a character's feature re-sync still finds them. Invented and SRD names only.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { toJson } from '../../utils/prisma-json';
import fixture from '../../services/__tests__/fixtures/open5eSrdClasses.json';

const app = createTestApp();
const run = randomUUID().slice(0, 8);
const tag = `fm${run}`;
const users: string[] = [];
const characters: string[] = [];

type Who = { id: string; agent: request.Agent };
async function signIn(role: 'ADMIN' | 'USER' = 'USER'): Promise<Who> {
  const user = await createTestUser({ role, displayName: `Mapping ${role}` });
  users.push(user.id);
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return { id: user.id, agent };
}

const className = `Lanternkeeper ${run}`;
const subclassName = `Order of the Ember ${run}`;
const book = {
  sourceTag: tag, edition: '2014',
  classes: [{
    name: className, gameSystem: 'FIFTH_EDITION', description: '',
    progression: { hitDie: 8, savingThrows: ['wisdom'], casterKind: 'none', subclassLevel: 3, levels: Array.from({ length: 20 }, (_, i) => ({ features: i === 0 ? ['Kindle'] : [] })) },
    featureTexts: {},
  }],
  subclasses: [{ name: subclassName, className, gameSystem: 'FIFTH_EDITION', description: '', progression: { features: [{ level: 3, name: 'Warm Hands' }] }, featureTexts: {} }],
};
const wizard = `Wizard ${run}`;
/** Open5e's page of SRD classes, each named for this run, so the seed touches no other suite's rows. */
const open5e = () => jest.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({
  ...fixture, results: fixture.results.map((c) => ({ ...c, name: `${c.name} ${run}` })),
}), { status: 200 }));

const usesMapping = (max: number) => ({ uses: { max, recharge: 'long' } });
let admin: Who;
let owner: Who;

/** A fresh character of `classes` listing `features` without an origin, re-synced by its owner: the uses its first feature got. */
async function syncedUses(classes: unknown[], features: string[]): Promise<unknown> {
  const data = { characterName: 'Keeper', level: 3, classes, featuresAndTraits: features.map((name) => ({ name, description: '' })) };
  const id = (await prisma.character.create({ data: { userId: owner.id, name: 'Keeper', gameSystem: 'FIFTH_EDITION', data: toJson(data) } })).id;
  characters.push(id);
  const res = await owner.agent.post(`/api/characters/${id}/feature-sync`).send({});
  expect(res.status).toBe(200);
  return ((await prisma.character.findUniqueOrThrow({ where: { id } })).data as { featuresAndTraits: Array<{ uses?: unknown }> }).featuresAndTraits[0].uses;
}

beforeAll(async () => {
  admin = await signIn('ADMIN');
  owner = await signIn();
});

afterEach(() => jest.restoreAllMocks());

afterAll(async () => {
  await prisma.character.deleteMany({ where: { id: { in: characters } } });
  await prisma.featureMapping.deleteMany({ where: { owner: { endsWith: run } } });
  await prisma.subclassTemplate.deleteMany({ where: { OR: [{ source: `custom:${tag}` }, { className: { endsWith: run } }] } });
  await prisma.classTemplate.deleteMany({ where: { OR: [{ source: `custom:${tag}` }, { name: { endsWith: run } }] } });
  await cleanupUsers(users);
  await prisma.$disconnect();
});

describe('writing a mapping', () => {
  it('takes an admin and a mapping that checks; lists it; deletes it with null', async () => {
    const key = { kind: 'feat', owner: `Lampwatch ${run}`, name: 'Lamp Sense (1/day)' };
    expect((await owner.agent.put('/api/admin/feature-mappings').send({ ...key, mapping: usesMapping(1) })).status).toBe(403);
    expect((await admin.agent.put('/api/admin/feature-mappings').send({ ...key, mapping: { uses: { max: 1, recharge: 'sometimes' } } })).status).toBe(400);
    expect((await admin.agent.put('/api/admin/feature-mappings').send({ ...key, mapping: { spell: 'x' } })).status).toBe(400);
    const put = await admin.agent.put('/api/admin/feature-mappings').send({ ...key, source: `custom:${tag}`, mapping: usesMapping(1) });
    expect(put.status).toBe(200);
    expect(put.body.mapping).toMatchObject({ kind: 'feat', owner: `lampwatch ${run}`, name: 'lamp sense', source: `custom:${tag}` });
    const listed = await admin.agent.get('/api/admin/feature-mappings');
    expect(listed.body.mappings).toContainEqual(expect.objectContaining({ owner: `lampwatch ${run}`, name: 'lamp sense', mapping: usesMapping(1) }));
    // A damage rider without a type is taken, and the writer is told whose type it gets.
    expect(put.body).not.toHaveProperty('warnings');
    const rider = async (type?: string) => (await admin.agent.put('/api/admin/feature-mappings').send({ ...key, mapping: { rider: { bonus: 2, ...(type && { type }) } } })).body as { mapping: object; warnings?: string[] };
    expect(await rider()).toMatchObject({ mapping: { mapping: { rider: { bonus: 2 } } }, warnings: [expect.stringMatching(/no damage type/)] });
    expect(await rider('fire')).not.toHaveProperty('warnings');
    expect((await admin.agent.put('/api/admin/feature-mappings').send({ ...key, mapping: null })).status).toBe(200);
    expect((await admin.agent.put('/api/admin/feature-mappings').send({ ...key, mapping: null })).status).toBe(404);
  });
});

describe('a mapping outlasts its rows', () => {
  it('a book deleted by its tag and imported again', async () => {
    expect((await admin.agent.post('/api/classes/import').send(book)).status).toBe(200);
    const key = { kind: 'subclass', owner: subclassName, name: 'Warm Hands' };
    expect((await admin.agent.put('/api/admin/feature-mappings').send({ ...key, mapping: usesMapping(2) })).status).toBe(200);
    const classes = [{ name: className, level: 3, subclass: subclassName }];
    expect(await syncedUses(classes, ['Warm Hands'])).toEqual({ max: 2, used: 0, recharge: 'long' });

    expect((await admin.agent.delete(`/api/classes/imported/${tag}`)).status).toBe(200);
    expect(await prisma.subclassTemplate.count({ where: { source: `custom:${tag}` } })).toBe(0);
    expect(await prisma.featureMapping.count({ where: { owner: subclassName.toLowerCase() } })).toBe(1);

    expect((await admin.agent.post('/api/classes/import').send(book)).status).toBe(200);
    expect(await syncedUses(classes, ['Warm Hands'])).toEqual({ max: 2, used: 0, recharge: 'long' });
  });

  it('an SRD re-seed that mints new ids', async () => {
    open5e();
    expect((await admin.agent.post('/api/classes/seed')).status).toBe(200);
    const firstId = (await prisma.classTemplate.findFirstOrThrow({ where: { name: wizard, source: 'srd' } })).id;
    expect((await admin.agent.put('/api/admin/feature-mappings').send({ kind: 'class', owner: wizard, name: 'Arcane Recovery', mapping: usesMapping(1) })).status).toBe(200);
    const classes = [{ name: wizard, level: 1 }];
    expect(await syncedUses(classes, ['Arcane Recovery'])).toEqual({ max: 1, used: 0, recharge: 'long' });

    await prisma.subclassTemplate.deleteMany({ where: { className: wizard } });
    await prisma.classTemplate.deleteMany({ where: { name: { endsWith: run }, source: 'srd' } });
    expect((await admin.agent.post('/api/classes/seed')).status).toBe(200);
    expect((await prisma.classTemplate.findFirstOrThrow({ where: { name: wizard, source: 'srd' } })).id).not.toBe(firstId);
    expect(await syncedUses(classes, ['Arcane Recovery'])).toEqual({ max: 1, used: 0, recharge: 'long' });
  });
});
