/**
 * A request holding U+0000, the null character, is refused before any route
 * reads it.
 *
 * PostgreSQL cannot store the character, in a text column or in a jsonb
 * one, in a value or a key, so a request carrying it answered 500 wherever
 * it reached the database: a campaign's description, a key in a
 * character's sheet, a search. Every request is now refused with 400 and
 * one message, whatever field holds it. Uploads are refused the same way
 * once their form is read (uploadMetadata.e2e.test.ts,
 * campaignImport.e2e.test.ts).
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';

const app = createTestApp();
const REFUSED = { error: 'Validation Error', message: 'Text cannot contain the null character (U+0000).' };

let userId: string;
let agent: request.Agent;

beforeAll(async () => {
  const user = await createTestUser({ displayName: 'Null Character' });
  userId = user.id;
  agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
});

afterAll(async () => {
  await prisma.character.deleteMany({ where: { userId } });
  await prisma.campaign.deleteMany({ where: { ownerId: userId } });
  await cleanupUsers([userId]);
  await prisma.$disconnect();
});

describe('a request holding U+0000', () => {
  it('is refused in a text field of a JSON body, and nothing is stored', async () => {
    const res = await agent.post('/api/campaigns').send({ name: 'Nul', description: 'Under\u0000 the hill' });
    expect(res.status).toBe(400);
    expect(res.body).toEqual(REFUSED);
    expect(await prisma.campaign.count({ where: { ownerId: userId } })).toBe(0);
  });

  it('is refused in a key of data stored as JSON, and nothing is stored', async () => {
    const res = await agent.post('/api/characters').send({ name: 'Nul', data: { notes: { 'sec\u0000ret': 'kept' } } });
    expect(res.status).toBe(400);
    expect(res.body).toEqual(REFUSED);
    expect(await prisma.character.count({ where: { userId } })).toBe(0);
  });

  it('is refused in a query string', async () => {
    const res = await agent.get('/api/assets').query({ search: 'gob\u0000lin' });
    expect(res.status).toBe(400);
    expect(res.body).toEqual(REFUSED);
  });

  it('is refused before the sign-in is checked', async () => {
    const res = await request(app).post('/api/campaigns').send({ name: '\u0000' });
    expect(res.status).toBe(400);
    expect(res.body).toEqual(REFUSED);
  });

  it('leaves text without one alone, a backslash and the letters u0000 included', async () => {
    const res = await agent.post('/api/campaigns').send({ name: 'Nul', description: 'Written as \\u0000' });
    expect(res.status).toBe(201);
    const campaign = await prisma.campaign.findUniqueOrThrow({ where: { id: res.body.campaign.id } });
    expect(campaign.description).toBe('Written as \\u0000');
  });
});

describe('a request holding a lone surrogate (half of a UTF-16 pair), which the database cannot store either', () => {
  const SURROGATE = { error: 'Validation Error', message: 'Text cannot contain half of a surrogate pair (U+D800 to U+DFFF alone).' };
  // As a client sends it: JSON's own escape, which JSON.parse reads as the lone half.
  const raw = (body: string) => agent.post('/api/campaigns').set('Content-Type', 'application/json').send(body);

  it('is refused with a plain 400 in a value and in a key, and nothing is stored', async () => {
    const before = await prisma.campaign.count({ where: { ownerId: userId } });
    for (const body of ['{"name":"Long\\ud800sword"}', '{"name":"Nul","settings":{"\\udc00":1}}']) {
      const res = await raw(body);
      expect(res.status).toBe(400);
      expect(res.body).toEqual(SURROGATE);
    }
    expect(await prisma.campaign.count({ where: { ownerId: userId } })).toBe(before);
  });

  it('is still refused as U+0000 where both stand in one request, and a whole pair is stored', async () => {
    expect((await raw('{"name":"\\u0000","description":"\\ud800"}')).body).toEqual(REFUSED);
    const res = await raw('{"name":"Blade \\ud83d\\udde1"}');
    expect(res.status).toBe(201);
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: res.body.campaign.id } })).name).toBe('Blade \u{1F5E1}');
  });
});
