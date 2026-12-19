// Added for Mistwarden on 2026-12-18.
/**
 * Light from spells over the socket (services/spellLight.ts): a GM, a player,
 * and the campaign's library spells.
 *
 * - Daylight placed over Darkness (2nd level) ends the darkness; Darkness
 *   placed into Daylight is refused (SRD 5.1: Daylight dispels darkness of a
 *   spell of 3rd level or lower).
 * - Darkness placed over Light (a cantrip) ends the light.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';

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
const areaRow = (id: string) => prisma.mapArea.findUnique({ where: { id } });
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

  it('Daylight dispelling a Darkness the caster concentrates on ends that concentration and what it held', async () => {
    const sheet = (concentration: unknown) => prisma.character.update({ where: { id: cleric }, data: { data: toJson({ characterName: 'Ilsa', concentration }) } });
    await sheet({ spell: 'Darkness', librarySpellId: spells.darkness });
    const held = await prisma.activeEffect.create({ data: {
      campaignId, targetCharacterId: cleric, concentrationOf: cleric, effect: toJson({ name: 'Darkness', source: { kind: 'spell', name: 'Darkness' }, modifiers: [] }),
    } });
    const dark = await place(gm, { spellId: spells.darkness, label: 'Darkness', effect: 'magicalDarkness', sizeFt: 15, concentrationOf: cleric });
    expect(dark.ok).toBe(true);
    const toGm = waitForEvent<{ character: { id: string; data: { concentration: unknown } } }>(gm, 'character.updated');
    const toPlayer = waitForEvent<{ character: { id: string } }>(player, 'character.updated');
    expect((await place(gm, { spellId: spells.daylight, label: 'Daylight', effect: 'light', anchorX: 900, sizeFt: 60 })).ok).toBe(true);
    expect((await toGm).character).toMatchObject({ id: cleric, data: { concentration: null } });
    expect((await toPlayer).character.id).toBe(cleric);
    expect(await areaRow(dark.id!)).toBeNull();
    expect((await prisma.character.findUniqueOrThrow({ where: { id: cleric } })).data).toMatchObject({ concentration: null });
    expect(await prisma.activeEffect.findUnique({ where: { id: held.id } })).toBeNull();
  });

  it('leaves a caster who concentrates on another spell alone', async () => {
    await prisma.character.update({ where: { id: cleric }, data: { data: toJson({ characterName: 'Ilsa', concentration: { spell: 'Moonbeam', librarySpellId: spells.moonbeam } }) } });
    const dark = await place(gm, { spellId: spells.darkness, label: 'Darkness', effect: 'magicalDarkness', sizeFt: 15, concentrationOf: cleric });
    // Placing is refused while the sheet does not hold the spell, so the area is set directly.
    expect(dark.ok).toBe(false);
    const row = await prisma.mapArea.create({ data: {
      mapId, authorId: gmId, shape: 'sphere', anchorX: 500, anchorY: 500, sizeFt: 15, exact: true, element: 'none', spellId: spells.darkness, label: 'Darkness',
      effect: 'magicalDarkness', concentrationOf: cleric,
    } });
    expect((await place(gm, { spellId: spells.daylight, label: 'Daylight', effect: 'light', anchorX: 900, sizeFt: 60 })).ok).toBe(true);
    expect(await areaRow(row.id)).toBeNull();
    expect((await prisma.character.findUniqueOrThrow({ where: { id: cleric } })).data).toMatchObject({ concentration: { spell: 'Moonbeam' } });
  });
});

describe('an area hidden from the players', () => {
  const hiddenDark = (extra: Record<string, unknown> = {}) => prisma.mapArea.create({ data: {
    mapId, authorId: gmId, shape: 'sphere', anchorX: 500, anchorY: 500, sizeFt: 15, exact: true, element: 'none', spellId: spells.darkness,
    label: 'Lich Shroud', effect: 'magicalDarkness', ...extra,
  } });

  it.each([['audience GM', { audience: 'GM' as const }], ['hidden from players', { hiddenFromPlayers: true }]])(
    "is neither dispelled by a player's Daylight nor ends its caster's concentration (%s)",
    async (_, hidden) => {
      const npc = await prisma.character.create({ data: {
        userId: gmId, campaignId, name: 'Vorn', gameSystem: 'FIFTH_EDITION', npc: true,
        data: toJson({ characterName: 'Vorn', concentration: { spell: 'Darkness', librarySpellId: spells.darkness } }),
      } });
      try {
        const dark = await hiddenDark({ ...hidden, concentrationOf: npc.id });
        const day = await place(player, { spellId: spells.daylight, label: 'Daylight', effect: 'light', anchorX: 900, sizeFt: 60 });
        expect(day.ok).toBe(true);
        expect(await areaRow(dark.id)).not.toBeNull();
        expect((await prisma.character.findUniqueOrThrow({ where: { id: npc.id } })).data).toMatchObject({ concentration: { spell: 'Darkness' } });
      } finally {
        await prisma.mapArea.deleteMany({ where: { mapId } });
        await prisma.character.delete({ where: { id: npc.id } });
      }
    },
  );

  it("neither refuses nor names itself to a player whose area it would dispel; the GM's placement is refused as before", async () => {
    await prisma.mapArea.create({ data: {
      mapId, authorId: gmId, audience: 'GM', shape: 'sphere', anchorX: 500, anchorY: 500, sizeFt: 60, exact: true, element: 'none',
      spellId: spells.daylight, label: 'Secret Sun', effect: 'light',
    } });
    const fromPlayer = await place(player, { spellId: spells.darkness, label: 'Darkness', effect: 'magicalDarkness', anchorX: 700, sizeFt: 15 });
    expect(fromPlayer.ok).toBe(true);
    expect(JSON.stringify(fromPlayer)).not.toMatch(/Secret Sun/);
    expect(await place(gm, { spellId: spells.darkness, label: 'Darkness', effect: 'magicalDarkness', anchorX: 700, sizeFt: 15 }))
      .toEqual({ ok: false, error: 'Secret Sun dispels it where their areas overlap' });
  });

  it('an area that follows a token the player is not sent is neither dispelled by them nor named to them', async () => {
    const token = { id: `shade-${runId}`, name: 'Shade', imageUrl: '', position: { x: 9, y: 9 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
      conditions: [], metadata: {}, visible: false, controlledBy: null, characterId: null, type: 'npc' };
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([token]) } });
    try {
      const dark = await hiddenDark({ followTokenId: token.id });
      expect((await place(player, { spellId: spells.daylight, label: 'Daylight', effect: 'light', anchorX: 900, sizeFt: 60 })).ok).toBe(true);
      expect(await areaRow(dark.id)).not.toBeNull();
      await prisma.mapArea.deleteMany({ where: { mapId } });
      await prisma.mapArea.create({ data: {
        mapId, authorId: gmId, shape: 'sphere', anchorX: 500, anchorY: 500, sizeFt: 60, exact: true, element: 'none',
        spellId: spells.daylight, label: 'Secret Sun', effect: 'light', followTokenId: token.id,
      } });
      const fromPlayer = await place(player, { spellId: spells.darkness, label: 'Darkness', effect: 'magicalDarkness', anchorX: 700, sizeFt: 15 });
      expect(fromPlayer.ok).toBe(true);
      expect(JSON.stringify(fromPlayer)).not.toMatch(/Secret Sun/);
    } finally {
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([]) } });
    }
  });

  it('a visible area still refuses a player\'s area it dispels, by its label', async () => {
    expect((await place(gm, { spellId: spells.daylight, label: 'Open Sun', effect: 'light', sizeFt: 60 })).ok).toBe(true);
    expect(await place(player, { spellId: spells.darkness, label: 'Darkness', effect: 'magicalDarkness', anchorX: 700, sizeFt: 15 }))
      .toEqual({ ok: false, error: 'Open Sun dispels it where their areas overlap' });
  });

  it("a GM's Daylight still ends a hidden Darkness", async () => {
    const dark = await hiddenDark({ audience: 'GM' });
    expect((await place(gm, { spellId: spells.daylight, label: 'Daylight', effect: 'light', anchorX: 900, sizeFt: 60 })).ok).toBe(true);
    expect(await areaRow(dark.id)).toBeNull();
  });
});
