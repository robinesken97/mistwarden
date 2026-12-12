// Added for Mistwarden on 2026-12-12.
/**
 * Campaign.combatState holds hidden combatants, so no campaign read sends it:
 * not the REST routes a player reads campaigns and characters through, not
 * the socket join, not a campaign archive, which an import must not carry.
 * Nor do they send a stored death save proposal (DeathSaveProposal), which
 * goes to the character's owner and the GM over the socket alone.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'cozyvtt-combat-state-'));
process.env.UPLOAD_DIR = path.join(SCRATCH, 'uploads');

import { randomUUID } from 'crypto';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupCampaigns, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { clearState, flushCombatStates, setState } from '../../websocket/initiativeState';
import { prepareCampaignExport } from '../../services/campaignExporter';
import { importCampaign } from '../../services/campaignImporter';
import { toJson } from '../../utils/prisma-json';

jest.setTimeout(120000);

const app = createTestApp();
let gmId: string;
let playerId: string;
let campaignId: string;
let characterId: string;
let proposalId: string;
let player: ReturnType<typeof request.agent>;
let server: WsTestServer;
const imported: string[] = [];

beforeAll(async () => {
  const stamp = randomUUID().slice(0, 8);
  const gm = await createTestUser({ email: `combat-leak-gm-${stamp}@test.mistwarden.local`, displayName: 'GM' });
  const pl = await createTestUser({ email: `combat-leak-pl-${stamp}@test.mistwarden.local`, displayName: 'Player' });
  [gmId, playerId] = [gm.id, pl.id];
  campaignId = (await createTestCampaign(gmId, { name: `Combat leak ${stamp}` })).id;
  characterId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Liora', gameSystem: 'FIFTH_EDITION', data: toJson({ characterName: 'Liora' }) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [characterId] },
  ] });
  const hidden = { id: 'lurker', name: 'Lurker', imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: false };
  const mapId = (await prisma.map.create({ data: { campaignId, name: 'Crypt', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, annotations: [], tokens: [hidden] } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  setState(campaignId, { active: true, round: 2, currentTokenId: 'lurker', combatants: [
    { tokenId: 'lurker', mapId, name: 'Lurker', imageUrl: '', initiative: 20, hp: null, type: 'npc', disposition: 'hostile', characterId: null },
  ] });
  await flushCombatStates();
  expect((await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { combatState: true } })).combatState).not.toBeNull();
  // A proposal on the GM's own character: a player is never sent it.
  const gmCharacter = (await prisma.character.create({ data: { userId: gmId, campaignId, name: 'Varo', gameSystem: 'FIFTH_EDITION', data: toJson({ characterName: 'Varo' }) } })).id;
  proposalId = (await prisma.deathSaveProposal.create({ data: {
    campaignId, characterId: gmCharacter, step: { kind: 'hp', reason: 'critical' }, change: { proposed: { successes: 0, failures: 2 }, reason: 'critical', applied: false, dead: false, stable: false }, expiresAt: new Date(Date.now() + 60_000),
  } })).id;
  player = request.agent(app);
  expect((await player.post('/api/auth/login').send({ email: pl.email, password: TEST_PASSWORD })).status).toBe(200);
  server = await createWsTestServer();
});

afterAll(async () => {
  await server?.close();
  clearState(campaignId);
  await flushCombatStates();
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId: { in: [campaignId, ...imported] } } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await cleanupCampaigns([campaignId, ...imported]);
  await cleanupUsers([gmId, playerId]);
  fs.rmSync(SCRATCH, { recursive: true, force: true });
});

it.each([
  '/api/campaigns',
  () => `/api/campaigns/${campaignId}`,
  () => `/api/campaigns/${campaignId}/characters`,
  '/api/characters',
  () => `/api/characters/${characterId}`,
])('is not in what a player reads from %s', async (route) => {
  const res = await player.get(typeof route === 'string' ? route : route());
  expect(res.status).toBe(200);
  expect(JSON.stringify(res.body)).not.toContain('combatState');
  expect(JSON.stringify(res.body)).not.toContain(proposalId);
});

it('is not in anything a player is sent on joining over the socket', async () => {
  const seen: string[] = [];
  const socket = await server.connectClient(await server.loginAs(playerId));
  socket.onAny((event: string, ...args: unknown[]) => seen.push(event + JSON.stringify(args)));
  await new Promise<void>((resolve) => { socket.once('authenticated', () => resolve()); socket.emit('authenticate', { campaignId }); });
  socket.emit('initiative.request_state');
  await new Promise((resolve) => setTimeout(resolve, 500));
  socket.disconnect();
  expect(seen.length).toBeGreaterThan(0);
  expect(seen.join('\n')).not.toContain('combatState');
  expect(seen.join('\n')).not.toContain('Lurker');
  expect(seen.join('\n')).not.toContain(proposalId);
});

it('is not carried by a campaign archive into an import', async () => {
  const file = path.join(SCRATCH, 'leak.cozyvtt');
  const prepared = await prepareCampaignExport(campaignId, { userId: gmId, isAdmin: false });
  await prepared.writeTo(fs.createWriteStream(file));
  const { campaignId: copy } = await importCampaign(file, gmId);
  imported.push(copy);
  expect((await prisma.campaign.findUniqueOrThrow({ where: { id: copy }, select: { combatState: true } })).combatState).toBeNull();
  expect(await prisma.deathSaveProposal.count({ where: { campaignId: copy } })).toBe(0);
});
