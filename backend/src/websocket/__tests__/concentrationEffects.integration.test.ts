// Added for Mistwarden on 2026-12-12.
/**
 * What a concentration holds (services/effects.ts endConcentration): a failed
 * Constitution save ends the sheet's concentration and, in the same
 * transaction, every effect it held on every character and token, and nothing
 * else. In the campaign's suggest mode the owner decides, so nothing ends;
 * a passed save ends nothing.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';

jest.setTimeout(20000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let ownerId: string;
let campaignId: string;
let caster: string;
let ally: string;
let gm: ClientSocket;
let owner: ClientSocket;

type Answer = { ok: boolean; applied?: string[] };
const call = (socket: ClientSocket, event: string, payload: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const bless = (name: string) => ({ name, source: { kind: 'spell', name }, modifiers: [{ kind: 'bonus', target: 'ac', amount: 1 }] });
const sheet = (dc: number) => toJson({
  characterName: 'Caster', hp: { current: 10, maximum: 10, temporary: 0 },
  concentration: { spell: 'Bless', pendingSaves: [{ dc, damage: dc * 2 }] },
});
const setUp = async (dc: number, mode: 'auto' | 'suggest') => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { concentration: mode } } });
  await prisma.character.update({ where: { id: caster }, data: { data: sheet(dc) } });
  // One concentration across a character and a token, an effect that is not held by it, and another caster's.
  const held = [
    ...(await call(gm, 'effect.apply', { targets: [{ characterId: ally }, { tokenId: 'gob' }], effect: bless('Bless'), sourceCharacterId: caster, concentration: true })).applied!,
  ];
  const free = (await call(gm, 'effect.apply', { targets: [{ characterId: ally }], effect: bless('Mage Armor'), sourceCharacterId: caster })).applied![0];
  const other = (await call(gm, 'effect.apply', { targets: [{ tokenId: 'gob' }], effect: bless('Bane'), sourceCharacterId: ally, concentration: true })).applied![0];
  return { held, free, other };
};
const remaining = async () => (await prisma.activeEffect.findMany({ where: { campaignId }, select: { id: true } })).map((r) => r.id).sort();
const storedSpell = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: caster } })).data as { concentration: { spell: string } | null }).concentration?.spell ?? null;

beforeAll(async () => {
  const users = await Promise.all(['gm', 'owner'].map((name) =>
    prisma.user.create({ data: { email: `conc-fx-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Conc ${name}` } })));
  [gmId, ownerId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Conc effects ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  caster = (await prisma.character.create({ data: { userId: ownerId, campaignId, name: 'Caster', gameSystem: 'FIFTH_EDITION', data: sheet(10) } })).id;
  ally = (await prisma.character.create({ data: { userId: gmId, campaignId, name: 'Ally', gameSystem: 'FIFTH_EDITION', data: toJson({ characterName: 'Ally', hp: { current: 9, maximum: 9, temporary: 0 } }) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [ally] },
    { userId: ownerId, campaignId, role: 'PLAYER', characterIds: [caster] },
  ] });
  const mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Crypt', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, annotations: [],
    tokens: toJson([{ id: 'gob', name: 'Goblin', imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc' }]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  owner = await server.connectAndAuth(await server.loginAs(ownerId), campaignId);
});

afterAll(async () => {
  gm?.disconnect();
  owner?.disconnect();
  await server?.close();
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, ownerId] } } });
});

it('a failed save ends the concentration and every effect it held, on characters and tokens, and no other', async () => {
  const { held, free, other } = await setUp(99, 'auto');
  expect(held).toHaveLength(2);
  const state = waitForEvent<{ effects: Array<{ id: string }> }>(gm, 'effects.state');
  const result = waitForEvent<{ passed: boolean; ended: boolean }>(owner, 'concentration.result');
  owner.emit('concentration.roll', { characterId: caster });
  expect(await result).toMatchObject({ passed: false, ended: true });
  expect((await state).effects.map((e) => e.id).sort()).toEqual([free, other].sort());
  expect(await remaining()).toEqual([free, other].sort());
  expect(await storedSpell()).toBeNull();
});

it('a passed save ends nothing', async () => {
  const { held, free, other } = await setUp(1, 'auto');
  const result = waitForEvent<{ passed: boolean }>(owner, 'concentration.result');
  owner.emit('concentration.roll', { characterId: caster });
  expect((await result).passed).toBe(true);
  expect(await remaining()).toEqual([...held, free, other].sort());
  expect(await storedSpell()).toBe('Bless');
});

it('in suggest mode a failed save leaves the owner to decide: nothing ends', async () => {
  const { held, free, other } = await setUp(99, 'suggest');
  const result = waitForEvent<{ passed: boolean; ended: boolean }>(owner, 'concentration.result');
  owner.emit('concentration.roll', { characterId: caster });
  expect(await result).toMatchObject({ passed: false, ended: false });
  expect(await remaining()).toEqual([...held, free, other].sort());
  expect(await storedSpell()).toBe('Bless');
});
