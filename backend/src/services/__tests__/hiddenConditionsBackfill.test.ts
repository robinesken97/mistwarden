// Added for Mistwarden on 2026-12-26.
/**
 * Effects hidden before their conditions were marked as the DM's alone: the migration notes the hidden ones in force, and
 * the pass at start marks what they give on a sheet and on a creature's token, once each. What the DM or a player opened by
 * hand since is not covered again. Kept to its own campaign: the test database is shared.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import path from 'path';
import { Client } from 'pg';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns } from '../../__tests__/helpers/db';
import { prisma as servicePrisma } from '../../config/database';
import { toJson } from '../../utils/prisma-json';
import { markConditionsHiddenBefore } from '../effectConditions';

const MIGRATIONS = path.resolve(__dirname, '../../../prisma/migrations');
const name = fs.readdirSync(MIGRATIONS).find((entry) => entry.endsWith('_hidden_conditions_due'));
if (!name) throw new Error('no migration ending in _hidden_conditions_due');
const SQL = fs.readFileSync(path.join(MIGRATIONS, name, 'migration.sql'), 'utf8');

let gmId: string;
let campaignId: string;
let characterId: string;
let mapId: string;
const token = (id: string, conditions: string[]) => ({ id, name: id, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', type: 'npc', controlledBy: null, conditions });
const effect = (targetTokenId: string | null, condition: string | null, extra: object) => prisma.activeEffect.create({ data: {
  campaignId, targetTokenId, targetCharacterId: targetTokenId ? null : characterId, setConditions: condition ? [condition] : [],
  effect: toJson({ name: 'Gloom Knot', source: { kind: 'manual', name: 'Gloom Knot' }, modifiers: condition ? [{ kind: 'condition', condition }] : [] }), ...extra,
} });
const sheet = async () => (await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).data as { conditions: string[]; hiddenConditions?: string[] };
const tokens = async () => Object.fromEntries(((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as unknown as Array<{ id: string; conditions: string[]; hiddenConditions?: string[] }>).map((t) => [t.id, t.hiddenConditions]));

beforeAll(async () => {
  gmId = (await createTestUser({ displayName: 'GM' })).id;
  campaignId = (await createTestCampaign(gmId, { gameSystem: 'FIFTH_EDITION' })).id;
  characterId = (await prisma.character.create({ data: { userId: gmId, campaignId, name: 'Aldra', gameSystem: 'FIFTH_EDITION', data: toJson({ characterName: 'Aldra', conditions: ['prone', 'restrained'] }) } })).id;
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Hall', width: 10, height: 10, gridSize: 50, imageUrl: '', baseLayerUrl: '', annotations: [],
    tokens: toJson([token('wolf', ['Prone', 'Poisoned']), token('open', ['Poisoned']), token('waiting', ['Poisoned']), token('later', ['Poisoned'])]),
  } })).id;
  await effect(null, 'restrained', { hidden: true, conditionsDue: true });
  await effect('wolf', 'poisoned', { hidden: true, conditionsDue: true });
  await effect('wolf', null, { hidden: true, conditionsDue: true });
  // Shown, or no longer in force, since the migration noted it; and one the migration did not note.
  await effect('open', 'poisoned', { hidden: false, conditionsDue: true });
  await effect('waiting', 'poisoned', { hidden: true, pending: true, conditionsDue: true });
  await effect('later', 'poisoned', { hidden: true });
});

afterAll(async () => {
  await prisma.character.deleteMany({ where: { userId: gmId } });
  await cleanupCampaigns([campaignId]);
  await cleanupUsers([gmId]);
  await prisma.$disconnect();
});

it('notes the hidden effects in force, and no other', async () => {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query('CREATE TEMP TABLE "ActiveEffect" (id TEXT, hidden BOOLEAN, pending BOOLEAN)');
    await client.query(`INSERT INTO "ActiveEffect" VALUES ('hidden', true, false), ('waiting', true, true), ('open', false, false)`);
    await client.query(SQL);
    expect((await client.query('SELECT id FROM "ActiveEffect" WHERE "conditionsDue"')).rows).toEqual([{ id: 'hidden' }]);
  } finally {
    await client.end();
  }
});

it('marks the conditions of each once, on a sheet and on a token, and covers nothing opened by hand again', async () => {
  await markConditionsHiddenBefore([campaignId]);
  expect(await sheet()).toMatchObject({ conditions: ['prone', 'restrained'], hiddenConditions: ['restrained'] });
  expect(await tokens()).toEqual({ wolf: ['Poisoned'], open: undefined, waiting: undefined, later: undefined });
  expect(await prisma.activeEffect.count({ where: { campaignId, conditionsDue: true } })).toBe(0);

  const { hiddenConditions: _opened, ...rest } = await sheet();
  await prisma.character.update({ where: { id: characterId }, data: { data: toJson(rest) } });
  await markConditionsHiddenBefore([campaignId]);
  expect(await sheet()).not.toHaveProperty('hiddenConditions');
});

it('keeps one that could not be marked for the next start, and goes on with the others', async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await effect(null, 'restrained', { hidden: true, conditionsDue: true });
  await effect('open', 'poisoned', { hidden: true, conditionsDue: true });
  const due = () => prisma.activeEffect.count({ where: { campaignId, conditionsDue: true } });
  const failing = jest.spyOn(servicePrisma, '$transaction').mockRejectedValueOnce(new Error('no connection'));
  await markConditionsHiddenBefore([campaignId]);
  failing.mockRestore();
  expect(await due()).toBe(1);
  await markConditionsHiddenBefore([campaignId]);
  expect(await due()).toBe(0);
  expect([(await sheet()).hiddenConditions, (await tokens()).open]).toEqual([['restrained'], ['Poisoned']]);
});
