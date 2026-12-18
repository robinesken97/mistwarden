// Added for Mistwarden on 2026-12-18.
/**
 * Light from spells over the socket (services/spellLight.ts, spellLightHooks.ts):
 * a GM, a cleric's player, and the campaign's library spells.
 *
 * - Daylight placed over Darkness (2nd level) ends the darkness; Darkness
 *   placed into Daylight is refused (SRD 5.1: Daylight dispels darkness of a
 *   spell of 3rd level or lower).
 * - Darkness placed over Light (a cantrip) ends the light.
 * - An area of a concentration spell the caster concentrates on is held by
 *   that concentration, and ends when it ends or moves to another spell; a
 *   long rest on the clock ends it too. A spell without concentration is
 *   held by none.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { getSocketInstance, notifyCharacterChanged } from '../utils';
import { passTime } from '../../services/effectClock';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let cleric: string;
let gm: ClientSocket;
let player: ClientSocket;
const spells: Record<string, string> = {};

type Answer = { ok: boolean; error?: string; id?: string };
const call = (socket: ClientSocket, event: string, payload: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const place = (socket: ClientSocket, area: Record<string, unknown>) =>
  call(socket, 'area:add', { mapId, area: { shape: 'sphere', anchorX: 500, anchorY: 500, sizeFt: 10, exact: true, element: 'none', ...area } });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function eventually<T>(read: () => Promise<T>, ok: (value: T) => boolean): Promise<T> {
  for (let i = 0; i < 80; i += 1) {
    const value = await read();
    if (ok(value)) return value;
    await sleep(50);
  }
  throw new Error(`never held: ${JSON.stringify(await read())}`);
}
const areaRow = (id: string) => prisma.mapArea.findUnique({ where: { id } });
const concentrateOn = async (spell: string | null) => {
  await prisma.character.update({ where: { id: cleric }, data: { data: toJson({ characterName: 'Ilsa', ...(spell ? { concentration: { spell } } : {}) }) } });
  await notifyCharacterChanged(campaignId, cleric);
};

beforeAll(async () => {
  const users = await Promise.all(['gm', 'player'].map((name) =>
    prisma.user.create({ data: { email: `spell-light-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Light ${name}` } })));
  [gmId, playerId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Light ${runId}`, ownerId: gmId, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION' } })).id;
  cleric = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Ilsa', gameSystem: 'FIFTH_EDITION', data: toJson({ characterName: 'Ilsa' }) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [cleric] },
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Vault', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 40, height: 40, gridSize: 50, annotations: [], tokens: [],
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  // The SRD 5.1 levels and concentration of each, as the campaign's library holds them.
  for (const [key, name, level, concentration] of [
    ['daylight', 'Daylight', 3, false], ['darkness', 'Darkness', 2, true], ['light', 'Light', 0, false], ['moonbeam', 'Moonbeam', 2, true],
  ] as const) {
    spells[key] = (await prisma.spellTemplate.create({ data: { name, level, concentration, campaignId, source: 'custom', gameSystem: 'FIFTH_EDITION' } })).id;
  }
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
});

beforeEach(async () => {
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await prisma.character.update({ where: { id: cleric }, data: { data: toJson({ characterName: 'Ilsa' }) } });
});

afterAll(async () => {
  for (const socket of [gm, player]) socket?.disconnect();
  await server?.close();
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.spellTemplate.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
  await prisma.$disconnect();
});

describe('Daylight and Darkness', () => {
  it('Daylight placed over Darkness ends the darkness, and every reader is told', async () => {
    const dark = await place(gm, { spellId: spells.darkness, label: 'Darkness', effect: 'magicalDarkness', sizeFt: 15 });
    expect(dark.ok).toBe(true);
    const gone = waitForEvent<{ areaId: string }>(player, 'area:removed');
    const day = await place(gm, { spellId: spells.daylight, label: 'Daylight', effect: 'light', anchorX: 900, sizeFt: 60 });
    expect(day.ok).toBe(true);
    expect((await gone).areaId).toBe(dark.id);
    expect(await areaRow(dark.id!)).toBeNull();
    expect(await areaRow(day.id!)).not.toBeNull();
  });

  it('Darkness placed into Daylight is refused, and Darkness far from it is placed', async () => {
    expect((await place(gm, { spellId: spells.daylight, label: 'Daylight', effect: 'light', sizeFt: 60 })).ok).toBe(true);
    expect(await place(gm, { spellId: spells.darkness, label: 'Darkness', effect: 'magicalDarkness', anchorX: 700, sizeFt: 15 }))
      .toEqual({ ok: false, error: 'Daylight dispels it where their areas overlap' });
    expect((await place(gm, { spellId: spells.darkness, label: 'Darkness', effect: 'magicalDarkness', anchorX: 1900, anchorY: 1900, sizeFt: 15 })).ok).toBe(true);
  });

  it('Darkness placed over Light ends the light; darkness placed by hand ends nothing', async () => {
    const light = await place(player, { spellId: spells.light, label: 'Light', effect: 'light', sizeFt: 20 });
    expect(light.ok).toBe(true);
    expect((await place(gm, { effect: 'magicalDarkness', anchorX: 550, sizeFt: 15 })).ok).toBe(true);
    expect(await areaRow(light.id!)).not.toBeNull();
    expect((await place(gm, { spellId: spells.darkness, label: 'Darkness', effect: 'magicalDarkness', anchorX: 550, sizeFt: 15 })).ok).toBe(true);
    expect(await areaRow(light.id!)).toBeNull();
  });
});

describe('an area held by concentration', () => {
  it('is held by the caster concentrating on its spell, and ends when the concentration ends', async () => {
    await concentrateOn('Moonbeam');
    const beam = await place(player, { spellId: spells.moonbeam, label: 'Moonbeam', shape: 'cylinder', sizeFt: 5, effect: 'dimLight' });
    expect(beam.ok).toBe(true);
    expect((await areaRow(beam.id!))?.concentrationOf).toBe(cleric);
    // A change that keeps it leaves the area.
    await concentrateOn('Moonbeam');
    await sleep(300);
    expect(await areaRow(beam.id!)).not.toBeNull();
    const gone = waitForEvent<{ areaId: string }>(gm, 'area:removed');
    await concentrateOn(null);
    expect((await gone).areaId).toBe(beam.id);
    expect(await areaRow(beam.id!)).toBeNull();
  });

  it('ends when the caster concentrates on another spell', async () => {
    await concentrateOn('Moonbeam');
    const beam = await place(gm, { spellId: spells.moonbeam, label: 'Moonbeam', shape: 'cylinder', sizeFt: 5, effect: 'dimLight' });
    // The DM's placement is held by the one character concentrating on it.
    expect((await areaRow(beam.id!))?.concentrationOf).toBe(cleric);
    await concentrateOn('Darkness');
    await eventually(() => areaRow(beam.id!), (row) => row === null);
  });

  it('is held by none for a spell without concentration, or with nobody concentrating on it', async () => {
    const light = await place(gm, { spellId: spells.light, label: 'Light', effect: 'light', sizeFt: 20 });
    const beam = await place(gm, { spellId: spells.moonbeam, label: 'Moonbeam', shape: 'cylinder', sizeFt: 5, effect: 'dimLight', anchorX: 1500 });
    expect((await areaRow(light.id!))?.concentrationOf).toBeNull();
    expect((await areaRow(beam.id!))?.concentrationOf).toBeNull();
    await concentrateOn(null);
    await sleep(300);
    expect(await areaRow(beam.id!)).not.toBeNull();
  });

  it('ends with a long rest on the clock, and an area of no concentration stays', async () => {
    await concentrateOn('Moonbeam');
    const beam = await place(player, { spellId: spells.moonbeam, label: 'Moonbeam', shape: 'cylinder', sizeFt: 5, effect: 'dimLight' });
    const light = await place(gm, { spellId: spells.light, label: 'Light', effect: 'light', sizeFt: 20, anchorX: 1500 });
    await passTime(getSocketInstance(), campaignId, { rest: 'long' });
    expect(await areaRow(beam.id!)).toBeNull();
    expect(await areaRow(light.id!)).not.toBeNull();
  });
});
