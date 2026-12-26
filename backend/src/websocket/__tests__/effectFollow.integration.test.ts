// Added for Mistwarden on 2026-12-13.
/**
 * What follows the table's effects (services/effectFollow.ts), over the socket:
 *
 * - Aid (`hpMax` +5): healing stops at the stored maximum plus 5, the stored
 *   maximum never changes, and ending the effect caps current hit points at
 *   the stored maximum again.
 * - Darkvision (`sense` 60 ft): the token bound to the character carries the
 *   sight (`effectSightRadius`), its controller is sent it as `sightRadius`,
 *   and it goes when the effect ends.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { readTokens, toJson } from '../../utils/prisma-json';
import { clearState } from '../initiativeState';
import { srdSpellEffect } from '../../utils/rules/effects/srdSpells';
import { passTime } from '../../services/effectClock';
import { endStatesOfUnconscious } from '../../services/unconsciousStates';
import { castSpellEffect } from '../../utils/rules/effects/upcast';

jest.setTimeout(20000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let p1Id: string;
let campaignId: string;
let mapId: string;
let charA: string;
let gm: ClientSocket;
let p1: ClientSocket;
const open: ClientSocket[] = [];

type Answer = { ok: boolean; error?: string; applied?: string[] };
type HpUpdate = { characterId: string; hp: { current: number; max: number; temp: number } };
type MapChanged = { mapId: string; mapData: { tokens: Array<{ id: string; sightRadius?: number; effectSightRadius?: number }> } };
const call = (socket: ClientSocket, event: string, payload?: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const sheet = (current: number) => toJson({ characterName: 'Aria', hp: { current, maximum: 20, temporary: 0 } });
const storedHp = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: charA } })).data as { hp: { current: number; maximum: number } }).hp;
const tokA = async () => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === 'tokA')!;
const apply = async (name: string) => {
  const answer = await call(gm, 'effect.apply', { targets: [{ characterId: charA }], effect: srdSpellEffect(name) });
  expect(answer).toMatchObject({ ok: true });
  return answer.applied![0];
};

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p1'].map((name) =>
    prisma.user.create({ data: { email: `follow-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Follow ${name}` } })));
  [gmId, p1Id] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Follow ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  charA = (await prisma.character.create({ data: { userId: p1Id, campaignId, name: 'Aria', gameSystem: 'FIFTH_EDITION', data: sheet(10) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: p1Id, campaignId, role: 'PLAYER', characterIds: [charA] },
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Crypt', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, annotations: [],
    tokens: toJson([{
      id: 'tokA', name: 'Aria', imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
      conditions: [], metadata: {}, visible: true, controlledBy: p1Id, characterId: charA, type: 'player', sightRadius: 0,
    }]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  p1 = await server.connectAndAuth(await server.loginAs(p1Id), campaignId);
  open.push(gm, p1);
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.character.update({ where: { id: charA }, data: { data: sheet(10) } });
  clearState(campaignId);
});

afterAll(async () => {
  for (const socket of open) socket.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, p1Id] } } });
});

describe('healing under a stronger casting of Aid the GM hides', () => {
  type HpAnswer = Answer & { regained?: number };
  const heal = (socket: ClientSocket, delta: number) => call(socket, 'character.hp.update', { characterId: charA, delta }) as Promise<HpAnswer>;
  const aid = (level: number, hidden: boolean) => call(gm, 'effect.apply', { targets: [{ characterId: charA }], effect: castSpellEffect(srdSpellEffect('Aid')!, level), ...(hidden && { sourceTokenId: 'tokA', hidden: true }) });

  it('goes to the true maximum, none lost and none past it, and answers what was regained up to the maximum the player reads', async () => {
    expect(await aid(2, false)).toMatchObject({ ok: true });
    expect(await aid(4, true)).toMatchObject({ ok: true });
    // The player reads 25 (Aid at 2nd level), the true maximum is 35.
    expect(await heal(p1, 18)).toEqual({ ok: true, regained: 15 });
    expect((await storedHp())).toMatchObject({ current: 28, maximum: 20 });
    expect(await heal(p1, 18)).toEqual({ ok: true, regained: 0 });
    expect((await storedHp())).toMatchObject({ current: 35, maximum: 20 });
    expect(await heal(p1, 18)).toEqual({ ok: true, regained: 0 });
    // Damage regains nothing, and counts from where the hit points stand.
    expect(await heal(p1, -3)).toEqual({ ok: true });
    expect((await storedHp()).current).toBe(32);
    expect(await heal(gm, 18)).toEqual({ ok: true, regained: 3 });
  });

  it('answers the form\'s hit points for a character in one, and heals from 0', async () => {
    const formed = { creatureId: 'wolf', name: 'Wolf', current: 5, maximum: 11, source: { kind: 'feature' }, mind: 'own', looks: {} };
    await prisma.character.update({ where: { id: charA }, data: { data: toJson({ characterName: 'Aria', hp: { current: 10, maximum: 20, temporary: 4, form: formed } }) } });
    expect(await heal(p1, 9)).toEqual({ ok: true, regained: 6 });
    expect(await storedHp()).toMatchObject({ current: 10, temporary: 4, form: { current: 11 } });
    await prisma.character.update({ where: { id: charA }, data: { data: toJson({ characterName: 'Aria', hp: { current: 0, maximum: 20, temporary: 4 }, deathSaves: { successes: 1, failures: 2 } }) } });
    expect(await heal(p1, 9)).toEqual({ ok: true, regained: 9 });
    const data = (await prisma.character.findUniqueOrThrow({ where: { id: charA } })).data;
    expect(data).toMatchObject({ hp: { current: 9, temporary: 4 }, deathSaves: { successes: 0, failures: 0 } });
    await prisma.character.update({ where: { id: charA }, data: { data: toJson({ characterName: 'Aria', hp: { maximum: 20 } }) } });
    expect(await heal(p1, 9)).toEqual({ ok: true });
  });
});

describe('Aid: the hit point maximum read through effects', () => {
  it('heals up to stored + 5, keeps the stored maximum, and caps again when it ends', async () => {
    const id = await apply('Aid');

    const healed = waitForEvent<HpUpdate>(gm, 'character.hp.updated');
    p1.emit('character.hp.update', { characterId: charA, delta: 30 });
    expect((await healed).hp).toEqual({ current: 25, max: 25, temp: 0 });
    expect(await storedHp()).toMatchObject({ current: 25, maximum: 20 });

    const capped = waitForEvent<HpUpdate>(gm, 'character.hp.updated');
    expect(await call(gm, 'effect.end', { id })).toMatchObject({ ok: true });
    expect((await capped).hp).toEqual({ current: 20, max: 20, temp: 0 });
    expect(await storedHp()).toMatchObject({ current: 20, maximum: 20 });
  });

  it('without it, healing stops at the stored maximum', async () => {
    const healed = waitForEvent<HpUpdate>(gm, 'character.hp.updated');
    p1.emit('character.hp.update', { characterId: charA, delta: 30 });
    expect((await healed).hp).toEqual({ current: 20, max: 20, temp: 0 });
  });
});

describe('Darkvision: sight from effects', () => {
  it('gives the bound token 60 feet of sight while it lasts, and takes it away when it ends', async () => {
    const sent = waitForEvent<MapChanged>(p1, 'map.changed');
    const id = await apply('Darkvision');
    expect((await tokA()).effectSightRadius).toBe(12);
    expect((await tokA()).sightRadius).toBe(0);
    const own = (await sent).mapData.tokens.find((t) => t.id === 'tokA')!;
    expect(own.sightRadius).toBe(12);
    expect('effectSightRadius' in own).toBe(false);

    const resent = waitForEvent<MapChanged>(p1, 'map.changed');
    expect(await call(gm, 'effect.end', { id })).toMatchObject({ ok: true });
    expect('effectSightRadius' in (await tokA())).toBe(false);
    expect((await resent).mapData.tokens.find((t) => t.id === 'tokA')!.sightRadius).toBe(0);
  });

  it('one that waits for a state is on the token only while the state is: switched on, run out, its bearer unconscious', async () => {
    const put = (effect: object) => call(gm, 'effect.apply', { targets: [{ characterId: charA }], effect });
    const glow = { name: 'Test Glow', source: { kind: 'manual', name: 'Test Glow' }, modifiers: [], duration: { rounds: 10 }, inState: { key: 'test-eyes', ends: ['unconscious'] } };
    expect(await put({ name: 'Test Eyes', source: { kind: 'spell', name: 'Test Eyes' }, modifiers: [{ kind: 'sense', sense: 'darkvision', feet: 60, when: ['state:test-eyes'] }] })).toMatchObject({ ok: true });
    expect('effectSightRadius' in (await tokA())).toBe(false);
    expect(await put(glow)).toMatchObject({ ok: true });
    expect((await tokA()).effectSightRadius).toBe(12);
    await passTime(server.io, campaignId, { minutes: 1 });
    expect('effectSightRadius' in (await tokA())).toBe(false);

    expect(await put(glow)).toMatchObject({ ok: true });
    expect((await tokA()).effectSightRadius).toBe(12);
    await prisma.character.update({ where: { id: charA }, data: { data: sheet(0) } });
    await endStatesOfUnconscious(server.io, campaignId, { characterId: charA });
    expect('effectSightRadius' in (await tokA())).toBe(false);
  });
});
