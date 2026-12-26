// Added for Mistwarden on 2026-12-18.
/**
 * A token names its sheet (`characterId`) to a player only where that sheet is theirs to know of
 * (services/sheetHp.ts sheetIdsSentTo): one they read whole (a player character, their own, one they play) or one
 * whose hit points they are sent (a bound token's bar is on). A token bound to an NPC sheet they may not read goes
 * with `characterId: null`, in every place a token is sent: the map (token state), a live token update, the
 * initiative order and a combat event's creatures. The GM is always sent it.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { broadcastMapData } from '../shared';
import { clearState, setState, type CombatantEntry } from '../initiativeState';
import { sendInitiativeState } from '../../services/initiative';
import { sendCombatEvent } from '../../services/combatEvents';
import type { CombatEvent } from '../../utils/rules/effects/combatEvent';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let ownerId: string;
let otherId: string;
let campaignId: string;
let mapId: string;
let pcSheet: string;
let npcSheet: string;
let barSheet: string;
let gm: ClientSocket;
let owner: ClientSocket;
let other: ClientSocket;

type Sent = { id: string; characterId?: string | null };
const sheet = () => toJson({ characterName: 'Sheet', hp: { current: 20, maximum: 20, temporary: 0 } });
const token = (id: string, x: number, extra: Record<string, unknown>) => ({
  id, name: id, imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', visible: true,
  rotation: 0, conditions: [], metadata: {}, controlledBy: null, hp: null, showHpBar: false, ...extra,
});
const tokens = () => [
  // An NPC sheet's token with its bar off: no player may know the sheet.
  token('npc', 1, { characterId: npcSheet }),
  // An NPC sheet's token with its bar on: every player is sent its hit points, keyed by the sheet's id.
  token('bar', 2, { characterId: barSheet, showHpBar: true }),
  // The owner's player character.
  token('pc', 3, { characterId: pcSheet, controlledBy: ownerId, type: 'player' }),
  // The other player's own token (no sheet), so a lit map lets them see.
  token('eye', 4, { controlledBy: otherId }),
];
const byId = (list: Sent[]) => new Map(list.map((t) => [t.id, t.characterId ?? null]));

beforeAll(async () => {
  const users = await Promise.all(['gm', 'owner', 'other'].map((name) =>
    prisma.user.create({ data: { email: `npcid-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `NpcId ${name}` } })));
  [gmId, ownerId, otherId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `NpcId ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  const make = (userId: string, name: string, npc: boolean) =>
    prisma.character.create({ data: { userId, campaignId, name, gameSystem: 'FIFTH_EDITION', npc, data: sheet() } });
  pcSheet = (await make(ownerId, 'Aldra', false)).id;
  npcSheet = (await make(gmId, 'Vizier', true)).id;
  barSheet = (await make(gmId, 'Captain', true)).id;
  // Lit, with Global light on: the players see every token through their own, and a move takes the lit path.
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Hall', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50,
    fogEnabled: false, annotations: [], lightingEnabled: true, globalIllumination: true, tokens: tokens(),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [npcSheet, barSheet] },
    { userId: ownerId, campaignId, role: 'PLAYER', characterIds: [pcSheet] },
    { userId: otherId, campaignId, role: 'PLAYER', characterIds: [] },
  ] });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  owner = await server.connectAndAuth(await server.loginAs(ownerId), campaignId);
  other = await server.connectAndAuth(await server.loginAs(otherId), campaignId);
});

afterEach(() => clearState(campaignId));

afterAll(async () => {
  for (const socket of [gm, owner, other]) socket?.disconnect();
  await server?.close();
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, ownerId, otherId] } } });
});

describe("a token's sheet id, as each member is sent it", () => {
  it('token state (the map): an NPC sheet null for a player, a PC and a bar-on NPC kept, everything for the GM', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: tokens() } });
    const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    type Changed = { mapData: { tokens: Sent[] } };
    const [toGm, toOwner, toOther] = [gm, owner, other].map((s) => waitForEvent<Changed>(s, 'map.changed'));
    await broadcastMapData(server.io, campaignId, map);
    const forGm = byId((await toGm).mapData.tokens);
    const forOwner = byId((await toOwner).mapData.tokens);
    const forOther = byId((await toOther).mapData.tokens);

    expect(forGm.get('npc')).toBe(npcSheet);
    expect(forGm.get('bar')).toBe(barSheet);
    for (const seen of [forOwner, forOther]) {
      expect(seen.has('npc')).toBe(true);
      expect(seen.get('npc')).toBeNull();
      expect(seen.get('bar')).toBe(barSheet);
      expect(seen.get('pc')).toBe(pcSheet);
    }
  });

  it('a token update (a move on a lit map): the moved NPC token arrives with null, a PC token with its id', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: tokens() } });
    type Appeared = { token: Sent };
    const npcAppears = waitForEvent<Appeared>(other, 'token:appeared');
    gm.emit('token.move.end', { tokenId: 'npc', mapId, x: 1, y: 2 });
    const moved = (await npcAppears).token;
    expect(moved.id).toBe('npc');
    expect(moved.characterId).toBeNull();

    const pcAppears = waitForEvent<Appeared>(other, 'token:appeared');
    gm.emit('token.move.end', { tokenId: 'pc', mapId, x: 3, y: 2 });
    const pc = (await pcAppears).token;
    expect(pc.id).toBe('pc');
    expect(pc.characterId).toBe(pcSheet);
  });

  it('initiative state: a combatant on an NPC sheet goes with null to a player, with its id to the GM', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: tokens() } });
    const entry = (tokenId: string, characterId: string, type: 'npc' | 'player'): CombatantEntry => ({
      tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type, disposition: null, characterId,
    });
    setState(campaignId, { active: true, round: 1, currentTokenId: null, combatants: [entry('npc', npcSheet, 'npc'), entry('bar', barSheet, 'npc'), entry('pc', pcSheet, 'player')] });
    type State = { combatants: Array<{ tokenId: string; characterId: string | null }> };
    const [toGm, toOther] = [gm, other].map((s) => waitForEvent<State>(s, 'initiative.state'));
    await sendInitiativeState(server.io, campaignId);
    const of = (state: State) => new Map(state.combatants.map((c) => [c.tokenId, c.characterId]));
    const forGm = of(await toGm);
    const forOther = of(await toOther);

    expect(forGm.get('npc')).toBe(npcSheet);
    expect(forOther.has('npc')).toBe(true);
    expect(forOther.get('npc')).toBeNull();
    expect(forOther.get('bar')).toBe(barSheet);
    expect(forOther.get('pc')).toBe(pcSheet);
  });

  it('a combat event: an NPC sheet creature goes without its sheet id to a player, a PC with it, the GM whole', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: tokens() } });
    const creature = (tokenId: string, characterId: string) => ({ tokenId, mapId, characterId, name: tokenId });
    const event: CombatEvent = {
      id: `npcid-${runId}`, kind: 'attack', stage: 'resolved', groupId: null,
      actor: creature('npc', npcSheet),
      targets: [{ creature: creature('pc', pcSheet), outcome: 'hit' }],
      against: { kind: 'ac' }, round: 1, turn: creature('npc', npcSheet), secret: false, createdAt: new Date().toISOString(),
    };
    type Sent = { actor: { characterId?: string } | null; turn: { characterId?: string } | null; targets: Array<{ creature: { characterId?: string } }> };
    const [toGm, toOther] = [gm, other].map((s) => waitForEvent<Sent>(s, 'combat.event'));
    await sendCombatEvent(server.io, campaignId, event);
    const forGm = await toGm;
    const forOther = await toOther;

    expect(forGm.actor?.characterId).toBe(npcSheet);
    expect(forGm.turn?.characterId).toBe(npcSheet);
    expect(forOther.actor).not.toBeNull();
    expect(forOther.actor).not.toHaveProperty('characterId');
    expect(forOther.turn).not.toHaveProperty('characterId');
    expect(forOther.targets[0].creature.characterId).toBe(pcSheet);
    expect(JSON.stringify(forOther)).not.toContain(npcSheet);
  });
});
