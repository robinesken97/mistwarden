// Added for Mistwarden on 2027-01-01.
/**
 * A trap with a place of its own in the initiative order, over the socket (services/trapTurns.ts): when it acts, on whom, how
 * often, and what the players are sent of it.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createTestUser } from '../../__tests__/helpers/db';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { tokenCentre } from '../../utils/tokenCentre';
import type { TriggerFiredEvent } from '../../services/areaTriggers';
import { seenBy } from '../../services/effects';
import { clearState, getState, setState, type CombatantEntry } from '../initiativeState';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
const FRAME = { width: 20, height: 20, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 };
let server: WsTestServer;
let gmId: string, playerId: string, otherId: string, campaignId: string, mapId: string;
let gm: ClientSocket, player: ClientSocket, other: ClientSocket;
let heardGm: Array<[string, unknown]> = [];
let heard: Array<[string, unknown]> = [];

type Answer = { ok: boolean; error?: string; id?: string };
const call = (socket: ClientSocket, event: string, payload: unknown = {}) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const quiet = () => new Promise((resolve) => setTimeout(resolve, 200));
const tok = (id: string, x: number, y: number, extra: object = {}) => ({
  id, name: id, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null,
  type: 'npc', disposition: 'hostile', hp: { current: 60, max: 60, temp: 0 }, statBlock: { ac: 15, abilities: { dex: 10 } }, ...extra,
});
/** Two creatures in the trap's square of 15 feet, one outside. */
const place = (...tokens: object[]) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
const combatant = (tokenId: string, initiative: number | null): CombatantEntry => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative, hp: null, type: 'npc', disposition: null, characterId: null });
const order = (...list: Array<[string, number | null]>) => setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: list.map(([id, n]) => combatant(id, n)) });
const trapArea = (over: object = {}) => {
  const { x, y } = tokenCentre({ position: { x: 10, y: 10 }, size: { width: 1, height: 1 } }, FRAME);
  return { kind: 'trigger', shape: 'cube', sizeFt: 15, anchorX: x, anchorY: y, label: `Blades ${runId}`, onceOnly: false, hiddenFromPlayers: true, damage: '1d4', damageType: 'slashing', saveAbility: 'dex', saveDc: 13, turnOrder: { initiative: 15, actions: 1 }, ...over };
};
const trap = async (over: object = {}) => { const placed = await call(gm, 'area:add', { mapId, area: trapArea(over) }); expect(placed.error).toBeUndefined(); return placed.id!; };
/** The cards since the last look, each as "creature action/of". */
const cards = async () => {
  await quiet();
  const list = heardGm.filter(([e]) => e === 'trigger.fired').map(([, p]) => p as TriggerFiredEvent);
  heardGm = [];
  return list.map((c) => `${c.tokenId} ${c.acts?.action}/${c.acts?.of}`);
};
const start = () => call(gm, 'initiative.start');
const next = () => call(gm, 'initiative.next', { turnId: getState(campaignId).turnId });

beforeAll(async () => {
  [gmId, playerId, otherId] = (await Promise.all(['gm', 'p', 'o'].map((name) => createTestUser({ email: `trapturn-${name}-${runId}@test.mistwarden.local`, displayName: `Trap ${name}` })))).map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Trap ${runId}`, ownerId: gmId, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION' } })).id;
  await prisma.campaignMembership.createMany({ data: [{ userId: gmId, campaignId, role: 'GM', characterIds: [] }, { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] }, { userId: otherId, campaignId, role: 'PLAYER', characterIds: [] }] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Hall', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 20, gridSize: 50, annotations: [], tokens: [], fogEnabled: false } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  other = await server.connectAndAuth(await server.loginAs(otherId), campaignId);
  gm.onAny((e: string, p: unknown) => { heardGm.push([e, p]); });
  for (const socket of [player, other]) socket.onAny((e: string, p: unknown) => { heard.push([e, p]); });
});

beforeEach(async () => {
  clearState(campaignId);
  await prisma.triggerCard.deleteMany({ where: { campaignId } });
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await place(tok('orc', 10, 10), tok('elf', 11, 11), tok('far', 2, 2));
  await quiet();
  heardGm = [];
  heard = [];
});

afterAll(async () => {
  for (const s of [gm, player, other]) s?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.triggerCard.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId, otherId] } } });
});

describe('a trap in the initiative order', () => {
  it('acts once a round after everyone of its count, on each creature in it, for each of its actions', async () => {
    await trap({ turnOrder: { initiative: 15, actions: 2 } });
    order(['orc', 18], ['elf', 15], ['far', 7]);
    await start();
    expect(await cards()).toEqual([]);
    await next();
    expect(await cards()).toEqual([]);
    await next();
    expect(await cards()).toEqual(['orc 1/2', 'elf 1/2', 'orc 2/2', 'elf 2/2']);
    await next();
    expect(await cards()).toEqual([]);
    await next();
    await next();
    expect(await cards()).toHaveLength(4);
    expect(getState(campaignId).round).toBe(2);
  });

  it('acts before the first turn where its count is above, and at the end of the round where it is below all', async () => {
    await trap({ turnOrder: { initiative: 30, actions: 1 } });
    await trap({ turnOrder: { initiative: 1, actions: 1 }, label: 'Last' });
    order(['orc', 18], ['far', 7]);
    await start();
    expect(await cards()).toEqual(['orc 1/1', 'elf 1/1']);
    await next();
    expect(await cards()).toEqual([]);
    // The low one ends round 1, the high one begins round 2.
    await next();
    expect(await cards()).toHaveLength(4);
  });

  it('does not act again for a turn the DM goes back over', async () => {
    await trap();
    order(['orc', 18], ['far', 7]);
    await start();
    await next();
    expect(await cards()).toHaveLength(2);
    await call(gm, 'initiative.previous');
    await next();
    expect(await cards()).toEqual([]);
  });

  it('stays hidden with nobody in it, and never acts disarmed or on another scene', async () => {
    const id = await trap();
    await place(tok('orc', 1, 1), tok('crate', 10, 10, { type: 'object' }), tok('far', 2, 2));
    order(['orc', 18], ['far', 7]);
    await start();
    await next();
    expect(await cards()).toEqual([]);
    expect((await prisma.mapArea.findUniqueOrThrow({ where: { id } })).hiddenFromPlayers).toBe(true);
    await place(tok('orc', 10, 10), tok('far', 2, 2));
    await prisma.mapArea.update({ where: { id }, data: { disabled: true } });
    await next();
    await next();
    expect(await cards()).toEqual([]);
  });

  it('is the DM\'s alone: the players are sent neither its place nor a card, and cannot give one', async () => {
    await trap({ hiddenFromPlayers: false });
    await quiet();
    order(['orc', 18], ['far', 7]);
    await start();
    await next();
    expect(await cards()).toHaveLength(2);
    expect(heard.some(([e, p]) => e.startsWith('area') && JSON.stringify(p).includes(`Blades ${runId}`))).toBe(true);
    expect(JSON.stringify(heard)).not.toMatch(/turnOrder|trapRounds|trigger\.fired|"acts"/);
    expect(JSON.stringify(heardGm.concat([['state', getState(campaignId)]]))).toContain('trapRounds');
    expect(await call(player, 'area:add', { mapId, area: trapArea({ onceOnly: true, saveDc: null, damage: null, damageType: null, saveAbility: null }) })).toMatchObject({ ok: false });
  });

  describe('hidden, with a creature in it', () => {
    const hidden = async (id: string) => (await prisma.mapArea.findUniqueOrThrow({ where: { id } })).hiddenFromPlayers;
    const told = () => JSON.stringify(heard).includes(`Blades ${runId}`);
    /** The trap acts, and its first card. */
    const acts = async () => {
      order(['orc', 18], ['far', 7]);
      await start();
      await next();
      await quiet();
      const card = heardGm.find(([e]) => e === 'trigger.fired')![1] as TriggerFiredEvent;
      return card.id;
    };
    afterEach(async () => { await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false, wallSegments: [] } }); });

    it('is shown as it acts on one every player is shown', async () => {
      const id = await trap();
      await acts();
      expect([await hidden(id), told()]).toEqual([false, true]);
    });

    it('stays hidden on one no player is shown, until the DM resolves it; a skip tells nothing', async () => {
      const id = await trap();
      await place(tok('orc', 10, 10, { visible: false }), tok('far', 2, 2));
      const card = await acts();
      expect([await hidden(id), told()]).toEqual([true, false]);
      expect(await call(gm, 'trigger.resolve', { id: card, choice: 'skip' })).toMatchObject({ ok: true });
      await quiet();
      expect([await hidden(id), told()]).toEqual([true, false]);
      await next();
      await next();
      await quiet();
      const again = heardGm.filter(([e]) => e === 'trigger.fired').pop()![1] as TriggerFiredEvent;
      expect(await call(gm, 'trigger.resolve', { id: again.id, choice: 'resolve' })).toMatchObject({ ok: true });
      await quiet();
      expect([await hidden(id), told()]).toEqual([false, true]);
    });

    it('stays hidden on one only some of the players are shown, as the others would learn of it', async () => {
      const id = await trap();
      await place(tok('orc', 10, 10), tok('far', 2, 2), tok('near', 13, 10, { type: 'player', controlledBy: playerId }), tok('away', 2, 10, { type: 'player', controlledBy: otherId }));
      await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: true, globalIllumination: true, wallSegments: toJson([{ id: 'w', x1: 250, y1: 0, x2: 250, y2: 1000, type: 'wall' }]) } });
      await acts();
      const seen = await seenBy(campaignId, [playerId, otherId].map((userId) => ({ userId, role: 'PLAYER' })));
      expect([playerId, otherId].map((userId) => seen.get(userId)!.sent.has('orc'))).toEqual([true, false]);
      expect([await hidden(id), told()]).toEqual([true, false]);
    });
  });

  it('is refused on an ordinary area, a trap that is gone after once, and with numbers out of range', async () => {
    for (const over of [{ onceOnly: true }, { kind: 'area', hiddenFromPlayers: false }, { turnOrder: { initiative: 15, actions: 0 } }, { turnOrder: { initiative: 99, actions: 1 } }]) {
      expect((await call(gm, 'area:add', { mapId, area: trapArea(over) })).ok).toBe(false);
    }
  });
});
