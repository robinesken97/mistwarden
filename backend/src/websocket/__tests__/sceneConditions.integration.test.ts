// Added for Mistwarden on 2026-12-26.
/**
 * The conditions of a scene (Map.sceneConditions) over the real routes and sockets: what the DM may store, who is sent it and
 * when, what it does to Perception (services/stealth.ts) and to a day of travel (services/travelDay.ts), and that copies and
 * archives carry it. The conditions are made up. The ranged attack is the menu's: frontend targetContext.test.ts.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-scene-conditions-'));
process.env.UPLOAD_DIR = path.join(SCRATCH, 'uploads');

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { cleanupUsers, createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { importCampaign } from '../../services/campaignImporter';
import { prepareCampaignExport } from '../../services/campaignExporter';
import { ImportMapSchema } from '../../validators/campaignImport';
import { clearStealth } from '../../services/stealth';
import { clearState, setState } from '../initiativeState';
import { toJson } from '../../utils/prisma-json';

jest.setTimeout(60000);

const app = createTestApp();
const run = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string, playerId: string, campaignId: string, mapId: string, brann: string;
let gm: ReturnType<typeof request.agent>, player: ReturnType<typeof request.agent>;
let gmSocket: ClientSocket, playerSocket: ClientSocket;
const heard: Array<[string, unknown]> = [];

const ash = (shown: boolean, effects = ['sightPerceptionDisadvantage'], label = 'Ashfall', id = label) => ({ id, label, shown, effects });
const url = (rest = '') => `/api/campaigns/${campaignId}/maps/${mapId}${rest}`;
const set = (sceneConditions: unknown) => gm.put(url()).send({ sceneConditions });
/** Stored directly: nobody is told. */
const scene = (list: object[], more: object = {}) => prisma.map.update({ where: { id: mapId }, data: { sceneConditions: toJson(list), ...more } });
type Reason = { label: string; effect: string; conditional?: string };
type Answer = { ok: boolean; total?: number; rollId?: string; mode?: string; reasons?: Reason[]; hints?: string[]; surprised?: string[]; hidden?: Array<{ opponents: Array<{ tokenId: string; passive: number; mode: string; byHearingOnly?: true; reasons?: string[] }> }> };
const call = (socket: ClientSocket, event: string, payload: unknown = {}) => socket.timeout(5000).emitWithAck(event, payload) as Promise<Answer & { reasons?: never[] }>;
const look = (socket: ClientSocket, more: object = {}) => call(socket, 'check.roll', { tokenId: 'brann', skill: 'perception', targetTokenId: 'goblin', ...more }) as Promise<Answer>;
const diceOf = async (answer: Answer) => prisma.diceRoll.findUniqueOrThrow({ where: { id: answer.rollId } });
const watcher = async () => (await call(gmSocket, 'stealth.compare')).hidden![0].opponents.find((o) => o.tokenId === 'brann')!;
async function barrier(): Promise<void> {
  const label = randomUUID();
  await call(gmSocket, 'dice.roll', { expression: '1d1', label });
  for (let i = 0; i < 200 && !heard.some(([, p]) => (p as { label?: string } | undefined)?.label === label); i++) await new Promise((r) => setTimeout(r, 25));
}

const base = { imageUrl: '', size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile' };
const DIM = { lightingEnabled: true, globalIllumination: false, lights: toJson([{ id: 'l', x: 275, y: 425, brightRadius: 0, dimRadius: 12, color: '#ffffff', enabled: true }]) };
const DARK = { lightingEnabled: true, globalIllumination: false, lights: toJson([]) };

beforeAll(async () => {
  gmId = (await createTestUser({ email: `scene-gm-${run}@test.mistwarden.local`, displayName: 'Scene GM' })).id;
  playerId = (await createTestUser({ email: `scene-p-${run}@test.mistwarden.local`, displayName: 'Scene Player' })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Scene ${run}`, ownerId: gmId, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION' } })).id;
  // Wisdom 14 and proficient: passive Perception 14.
  brann = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Brann', gameSystem: 'FIFTH_EDITION', data: toJson({
    characterName: 'Brann', proficiencyBonus: 2, hp: { current: 10, maximum: 10, temporary: 0 }, stats: { wisdom: { score: 14 }, constitution: { score: 12 } }, skills: { perception: { proficient: true } },
  }) } })).id;
  await prisma.campaignMembership.createMany({ data: [{ userId: gmId, campaignId, role: 'GM', characterIds: [] }, { userId: playerId, campaignId, role: 'PLAYER', characterIds: [brann] }] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Slope', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, annotations: [], tokens: toJson([
    { ...base, id: 'brann', name: 'Brann', position: { x: 1, y: 1 }, controlledBy: playerId, characterId: brann, type: 'player', disposition: null },
    { ...base, id: 'goblin', name: 'Goblin', position: { x: 3, y: 1 }, statBlock: { senses: 'passive Perception 9', skills: { stealth: 6 } } },
  ]) } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  const signIn = async (id: string) => {
    const agent = request.agent(app);
    const { email } = await prisma.user.findUniqueOrThrow({ where: { id } });
    expect((await agent.post('/api/auth/login').send({ email, password: TEST_PASSWORD })).status).toBe(200);
    return agent;
  };
  [gm, player] = [await signIn(gmId), await signIn(playerId)];
  gmSocket = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  playerSocket = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  playerSocket.onAny((event: string, payload: unknown) => heard.push([event, payload]));
});

beforeEach(async () => {
  await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } });
  await scene([], { lightingEnabled: false, globalIllumination: true, lights: toJson([]) });
  clearStealth(campaignId);
  await barrier();
  heard.length = 0;
});

afterAll(async () => {
  for (const s of [gmSocket, playerSocket]) s?.disconnect();
  await server?.close();
  clearStealth(campaignId);
  clearState(campaignId);
  await prisma.campaign.updateMany({ where: { ownerId: gmId }, data: { currentMapId: null } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { ownerId: gmId } });
  await cleanupUsers([gmId, playerId]);
  fs.rmSync(SCRATCH, { recursive: true, force: true });
});

describe('what the DM stores', () => {
  it('is up to five entries, each checked', async () => {
    const five = Array.from({ length: 5 }, (_, i) => ash(true, [], `Entry ${i}`));
    expect((await set(five)).body.map.sceneConditions).toEqual(five);
    expect((await set([{ ...ash(true), label: '  Ashfall  ' }])).body.map.sceneConditions).toEqual([ash(true)]);
    for (const bad of [
      [...five, ash(true)], [ash(true), { ...ash(false, [], 'Other'), id: 'Ashfall' }], [ash(true, ['snow'])], [ash(true, ['hotWeather', 'hotWeather'])],
      [{ ...ash(true), label: '  ' }], [{ ...ash(true), label: 'x'.repeat(61) }], [{ id: 'a', label: 'a', effects: [] }], [{ ...ash(true), dc: 10 }], 'Ashfall',
    ]) {
      const res = await set(bad);
      expect([res.status, res.body.message]).toEqual([400, expect.stringMatching(/^sceneConditions: /)]);
    }
    expect((await player.put(url()).send({ sceneConditions: [] })).status).toBe(403);
  });

  it('reaches a player as the shown entries, and only when those change', async () => {
    const changes = () => heard.filter(([e]) => e === 'map.changed').map(([, p]) => (p as { mapData: { sceneConditions: unknown } }).mapData.sceneConditions);
    expect((await set([ash(false)])).status).toBe(200);
    await barrier();
    expect(heard.filter(([e]) => e !== 'dice.rolled')).toEqual([]);
    expect((await player.get(url())).body.map.sceneConditions).toEqual([]);
    expect((await gm.get(url())).body.map.sceneConditions).toEqual([ash(false)]);

    await set([ash(true), ash(false, ['hotWeather'], 'Embers')]);
    await barrier();
    const { shown: _shown, ...sent } = ash(true);
    expect(changes()).toEqual([[sent]]);
    expect((await player.get(url())).body.map.sceneConditions).toEqual([sent]);
    expect(JSON.stringify([heard, (await player.get(`/api/campaigns/${campaignId}`)).body, (await player.get(`/api/campaigns/${campaignId}/maps`)).body])).not.toMatch(/Embers|"shown"/);

    await set([ash(true), ash(false, ['hotWeather'], 'Cinders')]);
    await barrier();
    expect(changes()).toHaveLength(1);
  });
});

it('a save that changes the list tells every DM page the whole of it, and players nothing of a hidden entry', async () => {
  const told: unknown[] = [];
  const second = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  second.on('map:scene:updated', (p: unknown) => told.push(p));
  try {
    const settled = async () => { await barrier(); await call(second, 'stealth.compare'); };
    await settled();
    heard.length = 0;
    await set([ash(false)]);
    await set([ash(false)]);
    await gm.put(url()).send({ name: 'Slope' });
    await settled();
    expect(told).toEqual([{ mapId, sceneConditions: [ash(false)] }]);
    expect(heard.filter(([e]) => e !== 'dice.rolled')).toEqual([]);
    await set([ash(true)]);
    await settled();
    expect(told.slice(1)).toEqual([{ mapId, sceneConditions: [ash(true)] }]);
    expect(heard.map(([e]) => e)).not.toContain('map:scene:updated');
  } finally {
    second.disconnect();
  }
});

describe('Perception by sight', () => {
  const hide = async () => { await call(gmSocket, 'stealth.roll', { tokenId: 'goblin' }); };

  it('takes a passive 14 to 9, on an unlit map and in dim light, once; in darkness it goes by hearing', async () => {
    await hide();
    expect(await watcher()).toMatchObject({ passive: 14, mode: 'normal' });
    expect(await watcher()).not.toHaveProperty('reasons');
    // The DM alone reads the comparison: a hidden condition counts and is named.
    for (const shown of [true, false]) {
      await scene([ash(shown)]);
      expect(await watcher()).toMatchObject({ passive: 9, mode: 'disadvantage', reasons: ['Ashfall'] });
    }
    await scene([ash(true)], DIM);
    expect(await watcher()).toMatchObject({ passive: 9, reasons: ['Ashfall'] });
    await scene([], DIM);
    expect(await watcher()).toMatchObject({ passive: 9 });
    await scene([ash(true)], DARK);
    const dark = await watcher();
    expect(dark).toMatchObject({ passive: 14, byHearingOnly: true });
    expect(dark).not.toHaveProperty('reasons');
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { conditionsOnRolls: 'manual' } } });
    await scene([ash(true)]);
    expect(await watcher()).toMatchObject({ passive: 14 });
  });

  it('is not what blindsight goes by: the DM\'s numbers leave the scene out within its reach', async () => {
    const { tokens } = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    // The goblin is two squares away.
    const reach = async (squares: number) => {
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson((tokens as Array<{ id: string }>).map((t) => (t.id === 'brann' ? { ...t, blindsightRadius: squares } : t))) } });
      await hide();
    };
    try {
      for (const light of [{ lightingEnabled: false }, DIM]) {
        await scene([ash(true)], light);
        await reach(2);
        const near = await watcher();
        expect(near).toMatchObject({ passive: 14, mode: 'normal' });
        expect(near).not.toHaveProperty('reasons');
        for (const more of [{ secret: true }, {}]) expect(await look(gmSocket, more)).toMatchObject({ mode: 'normal', reasons: [] });
        // The player's own check does not tell.
        expect(await look(playerSocket)).toMatchObject({ mode: 'disadvantage', reasons: expect.arrayContaining([{ label: 'Ashfall', effect: 'dis' }]) });
        await reach(1);
        expect(await watcher()).toMatchObject({ passive: 9, reasons: ['Ashfall'] });
        expect(await look(gmSocket, { secret: true })).toMatchObject({ mode: 'disadvantage' });
      }
    } finally {
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
    }
  });

  it('counts in who is surprised, and says so', async () => {
    // Between 9 and 14, whatever the d20: the total is set by the bonus the DM gives.
    const random = jest.spyOn(Math, 'random').mockReturnValue(9.5 / 20);
    try { await call(gmSocket, 'stealth.roll', { tokenId: 'goblin' }); } finally { random.mockRestore(); }
    const total = (await call(gmSocket, 'stealth.compare')).hidden! as unknown as Array<{ total: number }>;
    expect(total[0].total).toBe(16);
    await prisma.character.update({ where: { id: brann }, data: { data: toJson({ characterName: 'Brann', proficiencyBonus: 2, hp: { current: 10, maximum: 10, temporary: 0 }, stats: { wisdom: { score: 20 }, constitution: { score: 12 } }, skills: { perception: { proficient: true } } }) } });
    setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: ['brann', 'goblin'].map((tokenId) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc' as const, disposition: null, characterId: null })) });
    try {
      // Passive 17 against 16; with the ash 12.
      expect(await call(gmSocket, 'surprise.suggest')).toEqual({ ok: true, surprised: [], unknown: [] });
      await scene([ash(false)]);
      expect(await call(gmSocket, 'surprise.suggest')).toEqual({ ok: true, surprised: ['brann'], unknown: [], reasons: ['Ashfall'] });
    } finally {
      await prisma.character.update({ where: { id: brann }, data: { data: toJson({ characterName: 'Brann', proficiencyBonus: 2, hp: { current: 10, maximum: 10, temporary: 0 }, stats: { wisdom: { score: 14 }, constitution: { score: 12 } }, skills: { perception: { proficient: true } } }) } });
    }
  });

  it('gives a player\'s check disadvantage from a shown one, whatever they look at, and nothing of a hidden one', async () => {
    const told = ({ total: _t, rollId: _r, ...rest }: Answer) => rest;
    const plain = told(await look(playerSocket));
    expect(plain).toMatchObject({ mode: 'normal', reasons: [] });
    await scene([ash(false)]);
    const hidden = await look(playerSocket);
    expect(told(hidden)).toEqual(plain);
    expect((await diceOf(hidden)).expression).toBe('1d20+4');
    await scene([ash(true)]);
    const shown = await look(playerSocket);
    expect(told(shown)).toMatchObject({ mode: 'disadvantage', reasons: [{ label: 'Ashfall', effect: 'dis' }] });
    expect((await diceOf(shown)).expression).toBe('2d20kl1+4');
    // The same for a target that is not there.
    expect(told(await look(playerSocket, { targetTokenId: 'nobody' }))).toEqual(told(shown));
    // Without a target it is no check by sight that the app knows of.
    expect(told(await look(playerSocket, { targetTokenId: undefined }))).toMatchObject({ mode: 'normal', reasons: [] });
  });

  it('counts a hidden one in the DM\'s secret check, and only hints at it in a public one', async () => {
    await scene([ash(false)]);
    const secret = await look(gmSocket, { secret: true });
    expect(secret).toMatchObject({ mode: 'disadvantage', reasons: [{ label: 'Ashfall', effect: 'dis' }] });
    expect((await diceOf(secret)).expression).toBe('2d20kl1+4');
    const open = await look(gmSocket);
    expect(open).toMatchObject({ mode: 'normal', reasons: [{ label: 'Ashfall', effect: 'dis', conditional: expect.stringContaining('only you know') }] });
    const row = await diceOf(open);
    expect(row.expression).toBe('1d20+4');
    expect(JSON.stringify(row)).not.toContain('Ashfall');
    await barrier();
    expect(JSON.stringify(heard)).not.toContain('Ashfall');
  });
});

it('a condition on hearing changes no number and is a hint to the DM', async () => {
  await scene([ash(true, ['hearingPerceptionDisadvantage'], 'Roaring falls')]);
  expect(await call(gmSocket, 'stealth.compare')).not.toHaveProperty('hints');
  await call(gmSocket, 'stealth.roll', { tokenId: 'goblin' });
  expect(await call(gmSocket, 'stealth.compare')).toMatchObject({ hints: ['Roaring falls: disadvantage on Perception by hearing, not counted here'], hidden: [{ opponents: [{ passive: 14 }] }] });
  expect(await look(playerSocket)).toMatchObject({ mode: 'normal', reasons: [] });
});

describe('a day of travel', () => {
  const day = (route: string, more: object = {}) => gm.post(`/api/campaigns/${campaignId}/travel/${route}`).send({ characterIds: [brann], pace: 'normal', hours: 8, perCharacter: { pounds: 1, gallons: 1 }, ...more });

  it('takes the heat of the scene where the request says nothing, shown or not', async () => {
    // One gallon is a full day's water, or half of a hot one's.
    expect((await day('preview')).body).toMatchObject({ hotWeather: false, characters: [{ water: { reason: 'Drank enough' } }] });
    for (const shown of [true, false]) {
      await scene([ash(shown, ['hotWeather'], 'Furnace wind')]);
      expect((await day('preview')).body).toMatchObject({ hotWeather: true, characters: [{ saves: [{ for: 'water', dc: 15 }], water: { reason: 'Half water' } }] });
      expect((await day('preview', { hotWeather: false })).body).toMatchObject({ hotWeather: false, characters: [{ saves: [], water: { reason: 'Drank enough' } }] });
    }
    const applied = await day('apply', { dayId: randomUUID() });
    expect(applied.body).toMatchObject({ hotWeather: true, characters: [{ saves: [{ for: 'water' }] }] });
    await scene([]);
    expect((await day('preview', { hotWeather: true })).body.hotWeather).toBe(true);
  });
});

describe('copies and archives', () => {
  const list = [ash(true), ash(false, ['hotWeather', 'rangedDisadvantage'], 'Embers')];

  it('a duplicate, a template and a map made from it keep the list', async () => {
    await scene(list);
    expect((await gm.post(url('/duplicate')).send({})).body.map.sceneConditions).toEqual(list);
    const template = (await gm.post(url('/save-as-template')).send({})).body.map;
    expect(template.sceneConditions).toEqual(list);
    expect((await gm.post(`/api/campaigns/${campaignId}/maps/${template.id}/create-from-template`).send({})).body.map.sceneConditions).toEqual(list);
    await prisma.map.deleteMany({ where: { campaignId, id: { not: mapId } } });
  });

  it('an archive carries it; one without it, or with one that cannot be read, gives none', async () => {
    await scene(list);
    const file = path.join(SCRATCH, 'scene.mistwarden');
    await (await prepareCampaignExport(campaignId, { userId: gmId, isAdmin: false }, { includeAudio: false })).writeTo(fs.createWriteStream(file));
    const imported = (await importCampaign(file, gmId)).campaignId;
    expect((await prisma.map.findFirstOrThrow({ where: { campaignId: imported } })).sceneConditions).toEqual(list);

    const old = { name: 'Old', width: 10, height: 10, gridSize: 50, feetPerSquare: 5, imageUrl: '' };
    expect(ImportMapSchema.parse(old).sceneConditions).toBeUndefined();
    expect(ImportMapSchema.parse({ ...old, sceneConditions: [{ label: 'x' }] }).sceneConditions).toBeUndefined();
    // The column's default.
    const plain = await prisma.map.create({ data: { campaignId, name: 'Plain', imageUrl: '', baseLayerUrl: '', width: 10, height: 10, gridSize: 50, annotations: [], tokens: [] } });
    expect(plain.sceneConditions).toEqual([]);
    await prisma.map.delete({ where: { id: plain.id } });
  });
});
