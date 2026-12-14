// Added for Mistwarden on 2026-12-14.
/**
 * A spell's effect as the instance's own data (kind `spell`, key `spell:<name>`):
 * written by an admin through PUT /api/admin/feature-mappings with no owner,
 * stored under `*`, read by any signed-in user through GET /api/feature-mappings,
 * and taken before the SRD table where a spell is applied (srdSpells.ts
 * spellEffectFor). Invented names only.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { spellEffectFor } from '../../utils/rules/effects/srdSpells';

const app = createTestApp();
const run = randomUUID().slice(0, 8);
const users: string[] = [];
const spell = `Lantern Ward ${run}`;
const effect = { name: spell, source: { kind: 'spell', name: spell }, duration: { rounds: 10 }, modifiers: [{ kind: 'acFloor', value: 15 }], upcast: { base: 2, rounds: [{ from: 4, rounds: 100 }] } };

async function signIn(role: 'ADMIN' | 'USER'): Promise<request.Agent> {
  const user = await createTestUser({ role, displayName: `Spell ${role}` });
  users.push(user.id);
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return agent;
}

afterAll(async () => {
  await prisma.featureMapping.deleteMany({ where: { kind: 'spell', name: { endsWith: run } } });
  await cleanupUsers(users);
  await prisma.$disconnect();
});

describe('spell mappings', () => {
  it('are written by an admin without an owner and read by a player, then applied before the SRD table', async () => {
    const admin = await signIn('ADMIN');
    const player = await signIn('USER');
    const put = await admin.put('/api/admin/feature-mappings').send({ kind: 'spell', name: spell, source: 'custom:test', mapping: { effects: [effect] } });
    expect(put.status).toBe(200);
    expect(put.body.mapping).toMatchObject({ kind: 'spell', owner: '*', name: spell.toLowerCase() });

    const read = await player.get('/api/feature-mappings');
    const rows = read.body.mappings.filter((m: { kind: string }) => m.kind === 'spell');
    expect(rows).toContainEqual({ kind: 'spell', owner: '*', name: spell.toLowerCase(), mapping: { effects: [effect] } });
    expect(spellEffectFor(spell, rows, 5)).toMatchObject({ name: spell, spellLevel: 5, duration: { rounds: 100 } });
  });

  it('refuses a spell with an owner, two effects or another block; a player cannot write one', async () => {
    const admin = await signIn('ADMIN');
    expect((await admin.put('/api/admin/feature-mappings').send({ kind: 'spell', owner: 'wizard', name: spell, mapping: { effects: [effect] } })).status).toBe(400);
    expect((await admin.put('/api/admin/feature-mappings').send({ kind: 'spell', name: spell, mapping: { effects: [effect, effect] } })).status).toBe(400);
    expect((await admin.put('/api/admin/feature-mappings').send({ kind: 'spell', name: spell, mapping: { effects: [effect], level: 3 } })).status).toBe(400);
    const player = await signIn('USER');
    expect((await player.put('/api/admin/feature-mappings').send({ kind: 'spell', name: spell, mapping: { effects: [effect] } })).status).toBe(403);
  });

  it('deletes one by its name alone', async () => {
    const admin = await signIn('ADMIN');
    expect((await admin.put('/api/admin/feature-mappings').send({ kind: 'spell', name: spell, mapping: null })).status).toBe(200);
    expect(await prisma.featureMapping.count({ where: { kind: 'spell', name: spell.toLowerCase() } })).toBe(0);
  });
});
