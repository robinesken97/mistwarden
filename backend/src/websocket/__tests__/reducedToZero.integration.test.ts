// Added for Mistwarden on 2026-12-14.
/**
 * A creature reduced to 0 hit points by a named attacker (services/featureKill.ts):
 * a GM, a Fiend warlock's player and another player.
 *
 * - `token.damage` with `attackerCharacterId` that brings a hostile creature
 *   to 0 tells the GM and the attacker's owner (`creature.reducedToZero`),
 *   never another player, and Dark One's Blessing gives the warlock
 *   Charisma modifier + warlock level temporary hit points.
 * - Not for damage that leaves hit points, nor without an attacker; a
 *   creature that was not hostile is told without the temporary hit points;
 *   `effectClock` on `manual` only says them.
 * - `character.hp.update` with `attackerCharacterId`: a character brought to
 *   0 is told too; a player may name only their own character.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, expectNoEvent, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { readTokens, toJson } from '../../utils/prisma-json';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let warlockUser: string;
let otherId: string;
let campaignId: string;
let mapId: string;
let warlockChar: string;
let fighterChar: string;
let gm: ClientSocket;
let warlock: ClientSocket;
let other: ClientSocket;
const open: ClientSocket[] = [];

type Answer = { ok: boolean; error?: string; [key: string]: unknown };
type Kill = { attackerCharacterId: string; targetTokenId?: string; targetCharacterId?: string; targetName: string; hostile: boolean };

const tok = (id: string, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', ...extra,
});
const goblin = `goblin-${runId}`;
const villager = `villager-${runId}`;
const warlockSheet = { characterName: 'Ilse', classes: [{ name: 'Warlock', level: 5 }], stats: { charisma: { score: 16 } }, hp: { current: 30, maximum: 30, temporary: 0 }, featuresAndTraits: [{ name: "Dark One's Blessing" }] };
const call = (socket: ClientSocket, event: string, payload: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const tempOf = async (id: string) => ((await prisma.character.findUniqueOrThrow({ where: { id } })).data as { hp: { temporary: number } }).hp.temporary;
const hit = (tokenId: string, amount: number, attackerCharacterId?: string) => call(gm, 'token.damage', { mapId, tokenId, parts: [{ amount, type: 'slashing' }], ...(attackerCharacterId && { attackerCharacterId }) });

beforeAll(async () => {
  const users = await Promise.all(['gm', 'warlock', 'other'].map((name) =>
    prisma.user.create({ data: { email: `kill-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Kill ${name}` } })));
  [gmId, warlockUser, otherId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Kill ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  warlockChar = (await prisma.character.create({ data: { userId: warlockUser, campaignId, name: 'Ilse', gameSystem: 'FIFTH_EDITION', data: toJson(warlockSheet) } })).id;
  fighterChar = (await prisma.character.create({ data: { userId: otherId, campaignId, name: 'Brann', gameSystem: 'FIFTH_EDITION', data: toJson({ characterName: 'Brann', hp: { current: 5, maximum: 20, temporary: 0 } }) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: warlockUser, campaignId, role: 'PLAYER', characterIds: [warlockChar] },
    { userId: otherId, campaignId, role: 'PLAYER', characterIds: [fighterChar] },
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Road', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, fogEnabled: false, annotations: [],
    tokens: toJson([tok(goblin, { disposition: 'hostile' }), tok(villager, { disposition: 'neutral' })]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  warlock = await server.connectAndAuth(await server.loginAs(warlockUser), campaignId);
  other = await server.connectAndAuth(await server.loginAs(otherId), campaignId);
  open.push(gm, warlock, other);
});

beforeEach(async () => {
  const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(readTokens(map.tokens).map((t) => ({ ...t, hp: { current: 7, max: 7, temp: 0 } }))) } });
  await prisma.character.update({ where: { id: warlockChar }, data: { data: toJson(warlockSheet) } });
  await prisma.character.update({ where: { id: fighterChar }, data: { data: toJson({ characterName: 'Brann', hp: { current: 5, maximum: 20, temporary: 0 } }) } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } });
});

afterAll(async () => {
  for (const socket of open) socket.disconnect();
  await server?.close();
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, warlockUser, otherId] } } });
});

describe('token.damage that drops a creature', () => {
  it("tells the GM and the attacker's owner, and Dark One's Blessing gives Cha + warlock level", async () => {
    const toGm = waitForEvent<Kill>(gm, 'creature.reducedToZero');
    const toWarlock = waitForEvent<Kill>(warlock, 'creature.reducedToZero');
    const said = waitForEvent<{ text: string }>(warlock, 'effect.hook');
    const notOther = expectNoEvent(other, 'creature.reducedToZero', 600);
    expect(await hit(goblin, 10, warlockChar)).toMatchObject({ ok: true });
    const kill = { attackerCharacterId: warlockChar, targetTokenId: goblin, targetName: goblin, hostile: true };
    expect(await toGm).toEqual(kill);
    expect(await toWarlock).toEqual(kill);
    expect((await said).text).toBe("Dark One's Blessing: gains 8 temporary hit points");
    await notOther;
    expect(await tempOf(warlockChar)).toBe(8);
  });

  it("tells the attacker's owner nothing of a token without a sheet they are not sent; the GM is told", async () => {
    const setGoblin = async (visible: boolean) => {
      const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(readTokens(map.tokens).map((t) => (t.id === goblin ? { ...t, visible } : t))) } });
    };
    await setGoblin(false);
    try {
      const toGm = waitForEvent<Kill>(gm, 'creature.reducedToZero');
      const none = expectNoEvent(warlock, 'creature.reducedToZero', 600);
      expect(await hit(goblin, 10, warlockChar)).toMatchObject({ ok: true });
      expect(await toGm).toMatchObject({ targetTokenId: goblin });
      await none;
    } finally {
      await setGoblin(true);
    }
  });

  it('acts no kill hook for a token the owner is not sent while the table rule unseenKillFeatures is off; the SRD default acts it', async () => {
    const setGoblin = async (visible: boolean) => {
      const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(readTokens(map.tokens).map((t) => (t.id === goblin ? { ...t, visible, hp: { current: 7, max: 7, temp: 0 } } : t))) } });
    };
    await setGoblin(false);
    try {
      await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { unseenKillFeatures: false } } });
      const quietHook = expectNoEvent(warlock, 'effect.hook', 600);
      expect(await hit(goblin, 10, warlockChar)).toMatchObject({ ok: true });
      await quietHook;
      expect(await tempOf(warlockChar)).toBe(0);
      await prisma.campaign.update({ where: { id: campaignId }, data: { rules: {} } });
      await setGoblin(false);
      const said = waitForEvent<{ text: string }>(warlock, 'effect.hook');
      expect(await hit(goblin, 10, warlockChar)).toMatchObject({ ok: true });
      expect((await said).text).toBe("Dark One's Blessing: gains 8 temporary hit points");
    } finally {
      await prisma.campaign.update({ where: { id: campaignId }, data: { rules: {} } });
      await setGoblin(true);
    }
  });

  it('says nothing for damage that leaves hit points, or without an attacker', async () => {
    const none = expectNoEvent(warlock, 'creature.reducedToZero', 600);
    expect(await hit(goblin, 3, warlockChar)).toMatchObject({ ok: true });
    expect(await hit(villager, 10)).toMatchObject({ ok: true });
    await none;
    expect(await tempOf(warlockChar)).toBe(0);
  });

  it('tells a creature that was not hostile, and gives no temporary hit points for it', async () => {
    const told = waitForEvent<Kill>(warlock, 'creature.reducedToZero');
    expect(await hit(villager, 7, warlockChar)).toMatchObject({ ok: true });
    expect(await told).toMatchObject({ targetTokenId: villager, hostile: false });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(await tempOf(warlockChar)).toBe(0);
  });

  it('with effectClock on manual only says the temporary hit points', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effectClock: 'manual' } } });
    const said = waitForEvent<{ text: string }>(warlock, 'effect.hook');
    expect(await hit(goblin, 10, warlockChar)).toMatchObject({ ok: true });
    expect((await said).text).toBe("Dark One's Blessing: gains 8 temporary hit points (apply it by hand)");
    expect(await tempOf(warlockChar)).toBe(0);
  });

  it('refuses an attacker who is not a character of the campaign', async () => {
    expect(await hit(goblin, 10, randomUUID())).toMatchObject({ ok: false, error: 'Attacker not found' });
  });
});

describe('character.hp.update that drops a character', () => {
  it('is told with the attacker the GM names, never hostile', async () => {
    const told = waitForEvent<Kill>(warlock, 'creature.reducedToZero');
    gm.emit('character.hp.update', { characterId: fighterChar, delta: -9, attackerCharacterId: warlockChar });
    expect(await told).toEqual({ attackerCharacterId: warlockChar, targetCharacterId: fighterChar, targetName: 'Brann', hostile: false });
  });

  it("refuses a player who names another's character as the attacker", async () => {
    const refused = waitForEvent<{ message: string }>(other, 'error');
    other.emit('character.hp.update', { characterId: fighterChar, delta: -9, attackerCharacterId: warlockChar });
    expect((await refused).message).toBe('Attacker not found');
    expect(((await prisma.character.findUniqueOrThrow({ where: { id: fighterChar } })).data as { hp: { current: number } }).hp.current).toBe(5);
  });
});
