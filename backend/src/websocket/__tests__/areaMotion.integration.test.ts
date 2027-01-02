// Added for Mistwarden on 2026-12-18 (D2).
/**
 * Forced movement and areas that move or hurt along a path, over the socket:
 *
 * - `token.push` (services/forcedMove.ts): pushed and pulled square by square,
 *   stopped by a wall, a wall area that blocks movement, a creature and the
 *   map's edge; no movement spent and no opportunity attack; logged in chat.
 * - Spike Growth (`damageWhen: moved`): its dice for every 5 feet travelled
 *   inside, along a walk or a push; nothing on entering or at a turn's start.
 * - Plant Growth (`movementCost: 4`): each foot inside costs 4 on the turn.
 * - Flaming Sphere (`damageWhen: turnEnd`, services/areaMove.ts): moved 30 ft
 *   by its caster as a bonus action, rammed into a creature, and its dice at
 *   the end of a turn within 5 ft.
 * - Concentration (services/areaConcentration.ts): every SRD 5.1 wall spell
 *   ends with its concentration or its duration; Wall of Stone held to the
 *   end stays.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, expectNoEvent, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { readTokens, toJson } from '../../utils/prisma-json';
import { cellCentre, tokenCentre } from '../../utils/tokenCentre';
import { onAreaTurn, passAreaTime, type AreaDamageEvent } from '../../services/areaZones';
import { areasFor, resendAreas } from '../../services/mapAreas';
import { clearRammed } from '../../services/areaMove';
import { clearPushesMade } from '../../services/pushGrants';
import { endConcentrationOfAreas } from '../../services/areaConcentration';
import * as concentration from '../../services/concentration';
import { clearOffers } from '../../services/reactions';
import * as shared from '../shared';
import { notifyCharacterChanged } from '../utils';
import { clearState, getState, setState, type CombatState, type CombatantEntry } from '../initiativeState';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let playerId: string;
let otherId: string;
let campaignId: string;
let mapId: string;
let charId: string;
let gm: ClientSocket;
let player: ClientSocket;
let other: ClientSocket;

type Answer = { ok: boolean; error?: string; id?: string; moved?: boolean; result?: Record<string, unknown> };
const FRAME = { width: 20, height: 20, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 };
const call = (socket: ClientSocket, event: string, payload: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function eventually<T>(read: () => Promise<T>, ok: (value: T) => boolean): Promise<T> {
  for (let i = 0; i < 100; i += 1) {
    const value = await read();
    if (ok(value)) return value;
    await sleep(50);
  }
  throw new Error(`never held: ${JSON.stringify(await read())}`);
}
const centre = (x: number, y: number) => tokenCentre({ position: { x, y }, size: { width: 1, height: 1 } }, FRAME);
const tok = (id: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', ...extra,
});
const brann = (x = 5, y = 5) => tok('brann', x, y, { controlledBy: playerId, type: 'player', disposition: null, characterId: charId });
const setTokens = (tokens: unknown[]) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
const at = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)?.position;
const combatant = (tokenId: string, type: 'player' | 'npc'): CombatantEntry => ({
  tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type, disposition: type === 'npc' ? 'hostile' : null, characterId: type === 'player' ? charId : null,
});
const economy = (tokenId: string) => getState(campaignId).combatants.find((c) => c.tokenId === tokenId)?.economy;
/** The order: Brann (the player's), then the cultist; started, so it is Brann's turn. */
async function fight(): Promise<void> {
  const order: CombatState = { active: false, round: 0, currentTokenId: null, combatants: [combatant('brann', 'player'), combatant('cultist', 'npc')] };
  setState(campaignId, order);
  gm.emit('initiative.start');
  await sleep(250);
}
const next = async () => { gm.emit('initiative.next'); await sleep(250); };
/** Drop a token as the DM drags it, and wait until it is told. */
async function drop(tokenId: string, x: number, y: number): Promise<void> {
  const moved = waitForEvent(gm, 'token.moved');
  gm.emit('token.move.start', { tokenId, mapId });
  gm.emit('token.move.end', { tokenId, mapId, x, y });
  await moved;
}
const push = (socket: ClientSocket, payload: Record<string, unknown>) => call(socket, 'token.push', { mapId, ...payload });
/** The next `area.damage` the DM is told of that is `when`. */
const damageTold = (when: AreaDamageEvent['when']) => new Promise<AreaDamageEvent>((resolve, reject) => {
  const timer = setTimeout(() => { gm.off('area.damage', heard); reject(new Error(`no area.damage ${when}`)); }, 10000);
  const heard = (e: AreaDamageEvent) => { if (e.when === when) { clearTimeout(timer); gm.off('area.damage', heard); resolve(e); } };
  gm.on('area.damage', heard);
});
const lastLine = async () => (await prisma.message.findFirst({ where: { campaignId, type: 'SYSTEM' }, orderBy: { createdAt: 'desc' } }))?.content;
const concentrateOn = (spell: string | null) => prisma.character.update({
  where: { id: charId }, data: { data: toJson({ characterName: 'Brann', hp: { current: 30, maximum: 30, temporary: 0 }, ...(spell && { concentration: { spell } }) }) },
});

beforeAll(async () => {
  // These cases place areas faster than one person can: the flood ceiling (20 `area:add` a second) refused some on a quick run.
  jest.spyOn(shared, 'withinCeiling').mockReturnValue(true);
  const users = await Promise.all(['gm', 'p', 'o'].map((name) =>
    prisma.user.create({ data: { email: `motion-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Motion ${name}` } })));
  [gmId, playerId, otherId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Motion ${runId}`, ownerId: gmId, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION' } })).id;
  charId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Brann', gameSystem: 'FIFTH_EDITION', data: toJson({ characterName: 'Brann' }) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [charId] },
    { userId: otherId, campaignId, role: 'PLAYER', characterIds: [] },
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Glade', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 20, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson([]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  other = await server.connectAndAuth(await server.loginAs(otherId), campaignId);
});

beforeEach(async () => {
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'suggest' }, rules: {} } });
  await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([]), difficultCells: toJson([]) } });
  await setTokens([brann(), tok('cultist', 6, 5), tok('ogre', 15, 15)]);
  await concentrateOn(null);
  clearOffers();
  clearRammed();
  clearPushesMade();
  clearState(campaignId);
});

afterAll(async () => {
  gm?.disconnect();
  player?.disconnect();
  other?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.message.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId, otherId] } } });
  await prisma.$disconnect();
});

describe('area.move on a hex map', () => {
  afterEach(() => prisma.map.update({ where: { id: mapId }, data: { gridType: 'square' } }));

  it('moves a Moonbeam by the hexes it crosses, at most its 60 ft, and the sphere to the middle of a hex', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { gridType: 'hexPointy' } });
    const HEXES = { ...FRAME, gridType: 'hexPointy' };
    const from = cellCentre({ x: 2, y: 3 }, HEXES);
    const place = (label: string, damageWhen: string) => prisma.mapArea.create({ data: { mapId, shape: 'sphere', anchorX: from.x + 4, anchorY: from.y, angle: 0, sizeFt: 5, exact: true, label, damageWhen } });
    const beam = await place('Moonbeam', 'startTurn');
    const to = cellCentre({ x: 2, y: 9 }, HEXES);
    expect(await call(gm, 'area.move', { mapId, areaId: beam.id, to })).toMatchObject({ ok: true, moved: true, result: { to: { x: 2, y: 9 }, movedFt: 30, anchor: { x: expect.closeTo(to.x + 4), y: expect.closeTo(to.y) } } });
    expect(await call(gm, 'area.move', { mapId, areaId: beam.id, to: cellCentre({ x: 18, y: 9 }, HEXES) })).toMatchObject({ ok: true, result: { to: { x: 14, y: 9 }, movedFt: 60 } });
    const sphere = await place('Flaming Sphere', 'turnEnd');
    expect(await call(gm, 'area.move', { mapId, areaId: sphere.id, to })).toMatchObject({ ok: true, result: { anchor: { x: expect.closeTo(to.x), y: expect.closeTo(to.y) } } });
  });
});

describe('token.push', () => {
  // These walk free pushes: the house rule lets the player push without a spell's grant.
  beforeEach(async () => { await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { playersPushFreely: true } } }); });

  it('pushes a creature 10 ft away from the caster (Thunderwave) and says so in the chat', async () => {
    const done = await push(gm, { tokenId: 'cultist', fromTokenId: 'brann', feet: 10, direction: 'away', source: 'Thunderwave' });
    expect(done).toMatchObject({ ok: true, moved: true, result: { to: { x: 8, y: 5 }, movedFt: 10, stoppedBy: null } });
    expect(await at('cultist')).toEqual({ x: 8, y: 5 });
    expect(await lastLine()).toBe('cultist is pushed 10 ft away from brann (Thunderwave).');
  });

  it('only walks it on a preview', async () => {
    const seen = await push(gm, { tokenId: 'cultist', fromTokenId: 'brann', feet: 15, direction: 'away', preview: true });
    expect(seen).toMatchObject({ ok: true, moved: false, result: { to: { x: 9, y: 5 }, movedFt: 15 } });
    expect(await at('cultist')).toEqual({ x: 6, y: 5 });
  });

  it('stops at a wall', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([{ id: 'w', x1: 400, y1: 0, x2: 400, y2: 1000, type: 'wall' }]) } });
    const done = await push(gm, { tokenId: 'cultist', fromTokenId: 'brann', feet: 15, direction: 'away' });
    expect(done).toMatchObject({ ok: true, result: { to: { x: 7, y: 5 }, movedFt: 5, stoppedBy: 'wall' } });
    expect(await lastLine()).toBe('cultist is pushed 5 ft away from brann, stopped by a wall.');
  });

  it('passes an open door', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([{ id: 'd', x1: 400, y1: 0, x2: 400, y2: 1000, type: 'door-open' }]) } });
    expect(await push(gm, { tokenId: 'cultist', fromTokenId: 'brann', feet: 15, direction: 'away' })).toMatchObject({ result: { to: { x: 9, y: 5 } } });
  });

  it('stops at a wall area that blocks movement (Wall of Force)', async () => {
    await prisma.mapArea.create({ data: { mapId, shape: 'line', anchorX: 400, anchorY: 0, angle: Math.PI / 2, sizeFt: 100, widthFt: 5, exact: true, label: 'Wall of Force', blocksMovement: true } });
    expect(await push(gm, { tokenId: 'cultist', fromTokenId: 'brann', feet: 15, direction: 'away' })).toMatchObject({ result: { to: { x: 7, y: 5 }, stoppedBy: 'wall' } });
  });

  it('stops before another creature, and at the map\'s edge', async () => {
    await setTokens([brann(), tok('cultist', 6, 5), tok('ogre', 8, 5)]);
    expect(await push(gm, { tokenId: 'cultist', fromTokenId: 'brann', feet: 10, direction: 'away' })).toMatchObject({ result: { to: { x: 7, y: 5 }, stoppedBy: 'creature' } });
    await setTokens([brann(17, 5), tok('cultist', 18, 5)]);
    expect(await push(gm, { tokenId: 'cultist', fromTokenId: 'brann', feet: 20, direction: 'away' })).toMatchObject({ result: { to: { x: 19, y: 5 }, movedFt: 5, stoppedBy: 'edge' } });
  });

  it('pulls toward the caster and stops beside it', async () => {
    await setTokens([brann(), tok('cultist', 9, 5)]);
    expect(await push(gm, { tokenId: 'cultist', fromTokenId: 'brann', feet: 10, direction: 'toward' })).toMatchObject({ result: { to: { x: 7, y: 5 }, movedFt: 10 } });
    expect(await push(gm, { tokenId: 'cultist', fromTokenId: 'brann', feet: 30, direction: 'toward' })).toMatchObject({ result: { to: { x: 6, y: 5 }, movedFt: 5, stoppedBy: 'creature' } });
    expect(await lastLine()).toBe('cultist is pulled 5 ft toward brann, stopped by another creature.');
  });

  it('pushes away from a point, along a diagonal', async () => {
    const from = centre(5, 4);
    expect(await push(gm, { tokenId: 'cultist', from, feet: 10, direction: 'away' })).toMatchObject({ result: { to: { x: 8, y: 7 }, movedFt: 10 } });
  });

  it('spends none of the creature\'s movement and provokes no opportunity attack', async () => {
    await fight();
    const noCard = expectNoEvent(gm, 'reaction.offer', 600);
    // Shove: the cultist pushes Brann out of its reach on Brann's own turn.
    expect(await push(gm, { tokenId: 'brann', fromTokenId: 'cultist', feet: 5, direction: 'away', source: 'Shove' })).toMatchObject({ ok: true, moved: true });
    expect(await at('brann')).toEqual({ x: 4, y: 5 });
    await noCard;
    expect(economy('brann')?.movementFt ?? 0).toBe(0);
  });

  it('stops at a creature the players are not sent without naming or typing it to them; the GM reads what stopped it', async () => {
    await setTokens([brann(), tok('cultist', 6, 5), tok('ogre', 8, 5, { visible: false })]);
    const preview = await push(player, { tokenId: 'cultist', fromTokenId: 'brann', feet: 15, direction: 'away', preview: true });
    expect(preview).toMatchObject({ ok: true, result: { to: { x: 7, y: 5 }, movedFt: 5, stoppedBy: 'early' } });
    expect(JSON.stringify(preview)).not.toMatch(/ogre|creature/);

    const lines = [gm, player, other].map((s) => waitForEvent<{ content: string; metadata: Record<string, unknown> | null }>(s, 'chat.system'));
    const done = await push(player, { tokenId: 'cultist', fromTokenId: 'brann', feet: 15, direction: 'away', source: 'Thunderwave' });
    expect(done).toMatchObject({ ok: true, moved: true, result: { to: { x: 7, y: 5 }, stoppedBy: 'early' } });
    expect(JSON.stringify(done)).not.toMatch(/ogre|creature/);
    const [toGm, toPlayer, toOther] = await Promise.all(lines);
    expect(toGm.content).toBe('cultist is pushed 5 ft away from brann (Thunderwave), stopped by another creature.');
    for (const line of [toPlayer, toOther]) {
      expect(line.content).toBe('cultist is pushed 5 ft away from brann (Thunderwave), stopped early.');
      expect(JSON.stringify(line)).not.toMatch(/ogre|creature/);
    }
    // Stored once: the players' line, the GM's kept beside it for the GM's history.
    const row = await prisma.message.findFirstOrThrow({ where: { campaignId, type: 'SYSTEM' }, orderBy: { createdAt: 'desc' } });
    expect(row.content).toBe('cultist is pushed 5 ft away from brann (Thunderwave), stopped early.');
    expect(row.metadata).toMatchObject({ gmContent: 'cultist is pushed 5 ft away from brann (Thunderwave), stopped by another creature.' });

    // The GM's own push is answered in full; nothing is stopped at once for the players either.
    expect(await push(gm, { tokenId: 'cultist', fromTokenId: 'brann', feet: 5, direction: 'away', preview: true })).toMatchObject({ result: { movedFt: 0, stoppedBy: 'creature' } });
    const blocked = waitForEvent<{ content: string }>(other, 'chat.system');
    await push(gm, { tokenId: 'cultist', fromTokenId: 'brann', feet: 5, direction: 'away' });
    expect((await blocked).content).toBe('cultist is not pushed: it is stopped at once.');
  });

  it('names a creature every player is sent, in one line for all', async () => {
    await setTokens([brann(), tok('cultist', 6, 5), tok('ogre', 8, 5)]);
    const line = waitForEvent<{ content: string }>(other, 'chat.system');
    await push(player, { tokenId: 'cultist', fromTokenId: 'brann', feet: 15, direction: 'away' });
    expect((await line).content).toBe('cultist is pushed 5 ft away from brann, stopped by another creature.');
    const row = await prisma.message.findFirstOrThrow({ where: { campaignId, type: 'SYSTEM' }, orderBy: { createdAt: 'desc' } });
    expect(row.metadata).not.toHaveProperty('gmContent');
  });

  it('answers a player as for no token at all for one they are not sent: no preview, no push', async () => {
    // A lit map with no light: the ogre, far off in the dark, is not sent to the player (seenBy `sent`).
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: true, globalIllumination: false } });
    try {
      for (const preview of [true, false]) {
        const answer = await push(player, { tokenId: 'ogre', fromTokenId: 'brann', feet: 10, direction: 'away', preview });
        expect(answer).toEqual({ ok: false, error: 'Token not found.' });
      }
      expect(await at('ogre')).toEqual({ x: 15, y: 15 });
      // The GM still moves it.
      expect(await push(gm, { tokenId: 'ogre', fromTokenId: 'brann', feet: 5, direction: 'away', preview: true })).toMatchObject({ ok: true, result: { movedFt: 5 } });
    } finally {
      await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false } });
    }
  });

  it('lets a player push from their own creature only', async () => {
    expect(await push(player, { tokenId: 'brann', fromTokenId: 'cultist', feet: 5, direction: 'away' })).toEqual({ ok: false, error: 'Push or pull from a creature you control.' });
    expect(await push(player, { tokenId: 'cultist', from: centre(5, 5), feet: 5, direction: 'away' })).toEqual({ ok: false, error: 'Push or pull from a creature you control.' });
    expect(await push(player, { tokenId: 'cultist', fromTokenId: 'brann', feet: 5, direction: 'away', source: 'Shove' })).toMatchObject({ ok: true, moved: true });
    expect(await push(player, { tokenId: 'cultist', fromTokenId: 'brann', from: centre(1, 1), feet: 5, direction: 'away' })).toMatchObject({ ok: false });
  });
});

describe('token.push granted by a combat event (P8)', () => {
  /** A resolved Thunderwave of Brann's, stored as the server stores it (the row's id is the event's): the cultist failed its save, the ogre made it. */
  const stored = async (over: Record<string, unknown> = {}) => {
    const id = randomUUID();
    await prisma.combatEvent.create({ data: { id, campaignId, data: toJson({
      id, kind: 'save', stage: 'resolved', groupId: null,
      actor: { tokenId: 'brann', mapId, characterId: charId, name: 'Brann' },
      targets: [
        { creature: { tokenId: 'cultist', mapId, name: 'cultist' }, outcome: 'fail' },
        { creature: { tokenId: 'ogre', mapId, name: 'ogre' }, outcome: 'success' },
      ],
      against: { kind: 'dc', dc: 13, ability: 'con' }, spell: { id: null, name: 'Thunderwave', slotLevel: 1 },
      round: null, turn: null, secret: false, createdAt: new Date().toISOString(), ...over,
    }) } });
    return id;
  };
  const granted = (socket: ClientSocket, eventId: string, over: Record<string, unknown> = {}) =>
    push(socket, { tokenId: 'cultist', fromTokenId: 'brann', feet: 10, direction: 'away', eventId, ...over });

  it('lets the caster\'s player push a creature that failed its save, named in the chat, once', async () => {
    const eventId = await stored();
    expect(await granted(player, eventId, { preview: true })).toMatchObject({ ok: true, moved: false, result: { movedFt: 10 } });
    expect(await granted(player, eventId)).toMatchObject({ ok: true, moved: true, result: { to: { x: 8, y: 5 }, movedFt: 10 } });
    expect(await lastLine()).toBe('cultist is pushed 10 ft away from brann (Thunderwave).');
    expect(await granted(player, eventId)).toEqual({ ok: false, error: 'That push is already made.' });
    expect(await granted(gm, eventId, { preview: true })).toEqual({ ok: false, error: 'That push is already made.' });
  });

  it('lets it go less far, and refuses further, toward, or from another creature', async () => {
    const eventId = await stored();
    expect(await granted(player, eventId, { feet: 15 })).toEqual({ ok: false, error: 'Thunderwave pushes at most 10 ft.' });
    expect(await granted(player, eventId, { direction: 'toward' })).toEqual({ ok: false, error: 'Thunderwave pushes away, it does not pull.' });
    expect(await granted(gm, eventId, { fromTokenId: 'ogre' })).toEqual({ ok: false, error: 'Thunderwave pushes away from its caster.' });
    expect(await at('cultist')).toEqual({ x: 6, y: 5 });
    expect(await granted(player, eventId, { feet: 5 })).toMatchObject({ ok: true, result: { to: { x: 7, y: 5 }, movedFt: 5 } });
  });

  it('refuses a creature that made its save, an event still rolling, and another player', async () => {
    const eventId = await stored();
    expect(await granted(gm, eventId, { tokenId: 'ogre' })).toEqual({ ok: false, error: 'Thunderwave pushes only a creature that fails its save.' });
    expect(await granted(other, eventId)).toEqual({ ok: false, error: 'Push or pull from a creature you control.' });
    const rolling = await stored({ stage: 'rolled' });
    expect(await granted(gm, rolling)).toEqual({ ok: false, error: 'Its rolls are not all in yet.' });
    expect(await granted(gm, randomUUID())).toEqual({ ok: false, error: 'That event is not in this campaign.' });
  });

  it('gives the push back when the move is refused, so it can be made', async () => {
    const eventId = await stored();
    await prisma.campaign.update({ where: { id: campaignId }, data: { status: 'PAUSED' } });
    try {
      expect(await granted(player, eventId)).toMatchObject({ ok: false });
    } finally {
      await prisma.campaign.update({ where: { id: campaignId }, data: { status: 'ACTIVE' } });
    }
    expect(await granted(player, eventId)).toMatchObject({ ok: true, moved: true });
  });

  it('off by default, a player pushes only with a grant; the house rule lets them push freely; the DM always may', async () => {
    const free = { tokenId: 'cultist', fromTokenId: 'brann', feet: 5, direction: 'away' };
    expect(await push(player, free)).toEqual({ ok: false, error: 'Players push or pull a creature only when a spell lets them. The DM can turn on free pushing in the Rules tab.' });
    expect(await push(gm, { ...free, preview: true })).toMatchObject({ ok: true, result: { movedFt: 5 } });
    expect(await granted(player, await stored(), { feet: 5, preview: true })).toMatchObject({ ok: true });
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { playersPushFreely: true } } });
    expect(await push(player, free)).toMatchObject({ ok: true, moved: true });
  });

  it('refuses the DM\'s push from a point, or from another creature, with a grant', async () => {
    const eventId = await stored();
    expect(await push(gm, { tokenId: 'cultist', from: centre(5, 5), feet: 10, direction: 'away', eventId })).toEqual({ ok: false, error: 'Thunderwave pushes away from its caster.' });
    expect(await at('cultist')).toEqual({ x: 6, y: 5 });
  });

  it('refuses a creature that is no target of it, and answers a player as for no token for a hidden one', async () => {
    const eventId = await stored({ targets: [{ creature: { tokenId: 'cultist', mapId, name: 'cultist' }, outcome: 'fail' }] });
    expect(await granted(gm, eventId, { tokenId: 'ogre' })).toEqual({ ok: false, error: 'That creature is not one of its targets.' });
    await setTokens([brann(), tok('cultist', 6, 5, { visible: false }), tok('ogre', 15, 15)]);
    expect(await granted(player, eventId)).toEqual({ ok: false, error: 'Token not found.' });
    expect(await granted(gm, eventId, { preview: true })).toMatchObject({ ok: true, result: { movedFt: 10 } });
  });

  it('keeps the grant where the push moved no square, so it can be made once the way is clear', async () => {
    await setTokens([brann(), tok('cultist', 6, 5), tok('ogre', 7, 5)]);
    const eventId = await stored();
    expect(await granted(player, eventId)).toMatchObject({ ok: true, moved: false, result: { movedFt: 0, stoppedBy: 'creature' } });
    await setTokens([brann(), tok('cultist', 6, 5), tok('ogre', 15, 15)]);
    expect(await granted(player, eventId)).toMatchObject({ ok: true, moved: true, result: { movedFt: 10 } });
    expect(await granted(player, eventId)).toEqual({ ok: false, error: 'That push is already made.' });
  });

  it('two requests at once on one grant: one pushes, the other is told it is made', async () => {
    const eventId = await stored();
    const answers = await Promise.all([granted(player, eventId), granted(gm, eventId)]);
    expect(answers.filter((a) => a.ok && a.moved)).toHaveLength(1);
    expect(answers.filter((a) => !a.ok)).toEqual([{ ok: false, error: 'That push is already made.' }]);
    expect(await at('cultist')).toEqual({ x: 8, y: 5 });
  });

  it('outside a fight, is refused once a later event of the table is resolved', async () => {
    const eventId = await stored();
    expect(await granted(player, eventId, { preview: true })).toMatchObject({ ok: true });
    await stored({ stage: 'rolled' });
    expect(await granted(player, eventId, { preview: true })).toMatchObject({ ok: true });
    await stored();
    expect(await granted(player, eventId)).toEqual({ ok: false, error: 'That push has passed: another roll was resolved since.' });
  });

  it('is made in the event\'s own round of the fight, and refused once its caster\'s next turn has begun', async () => {
    await fight();
    const eventId = await stored({ round: getState(campaignId).round });
    expect(await granted(player, eventId, { preview: true })).toMatchObject({ ok: true });
    const round = getState(campaignId).round;
    await next();
    await next();
    expect(getState(campaignId).round).toBe(round + 1);
    expect(await granted(player, eventId)).toEqual({ ok: false, error: 'That push has passed: it holds until its caster\'s next turn begins.' });
    expect(await granted(gm, await stored({ round: null }))).toEqual({ ok: false, error: 'That push came before the fight: it can no longer be made.' });
  });

  it('grants Repelling Blast on an eldritch blast hit where the sheet lists the invocation', async () => {
    const blast = { kind: 'attack', against: { kind: 'ac' }, spell: { id: null, name: 'Eldritch Blast', slotLevel: null }, targets: [{ creature: { tokenId: 'cultist', mapId, name: 'cultist' }, outcome: 'hit' }] };
    const eventId = await stored(blast);
    expect(await granted(player, eventId)).toEqual({ ok: false, error: 'Brann has no Repelling Blast.' });
    await prisma.character.update({ where: { id: charId }, data: { data: toJson({ characterName: 'Brann', featuresAndTraits: [{ name: 'Repelling Blast', description: '' }] }) } });
    expect(await granted(player, eventId)).toMatchObject({ ok: true, moved: true, result: { movedFt: 10 } });
    expect(await lastLine()).toBe('cultist is pushed 10 ft away from brann (Repelling Blast).');
  });
});

describe('Moonbeam (P8)', () => {
  const beam = (x: number, y: number) => prisma.mapArea.create({ data: {
    mapId, shape: 'sphere', anchorX: centre(x, y).x, anchorY: centre(x, y).y, sizeFt: 5, exact: true, element: 'radiant', label: 'Moonbeam', authorId: playerId,
  } });
  const moveTo = (id: string, x: number, y: number, preview?: boolean) => call(player, 'area.move', { mapId, areaId: id, to: centre(x, y), ...(preview && { preview }) });

  it('moves up to 60 feet over creatures, and says how far it reaches', async () => {
    await setTokens([brann(), tok('cultist', 6, 2)]);
    const { id } = await beam(2, 2);
    expect(await moveTo(id, 19, 2, true)).toMatchObject({ ok: true, moved: false, result: { to: { x: 14, y: 2 }, movedFt: 60, rammed: null, stoppedBy: null }, reach: { feet: 60, cost: 'action' } });
    expect(await moveTo(id, 19, 2)).toMatchObject({ ok: true, moved: true });
  });

  it('keeps its place in its square as it moves (only a turnEnd area is put in the middle of one)', async () => {
    const { id } = await beam(2, 2);
    await prisma.mapArea.update({ where: { id }, data: { anchorX: centre(2, 2).x - 25 } });
    expect(await moveTo(id, 12, 2)).toMatchObject({ ok: true, moved: true });
    expect(await prisma.mapArea.findUniqueOrThrow({ where: { id } })).toMatchObject({ anchorX: centre(12, 2).x - 25, anchorY: centre(12, 2).y });
  });

  it('stops before a wall', async () => {
    await setTokens([brann(), tok('cultist', 15, 15)]);
    await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([{ id: 'w', x1: 400, y1: 0, x2: 400, y2: 1000, type: 'wall' }]) } });
    const { id } = await beam(2, 2);
    expect(await moveTo(id, 19, 2)).toMatchObject({ ok: true, moved: true, result: { to: { x: 7, y: 2 }, movedFt: 25, stoppedBy: 'wall' } });
  });

  it('gives the action back where the move goes nowhere, and spends it on one that moves', async () => {
    await setTokens([brann(), tok('cultist', 15, 15)]);
    await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([{ id: 'w', x1: 400, y1: 0, x2: 400, y2: 1000, type: 'wall' }]) } });
    const { id } = await beam(7, 2);
    await fight();
    expect(await moveTo(id, 12, 2)).toMatchObject({ ok: true, moved: false, result: { movedFt: 0, stoppedBy: 'wall' } });
    expect(economy('brann')?.action).toBe(false);
    expect(await moveTo(id, 2, 2)).toMatchObject({ ok: true, moved: true, result: { movedFt: 25 } });
    expect(economy('brann')?.action).toBe(true);
  });

  it('in a fight with no combatant of its caster\'s, only the DM moves it', async () => {
    await setTokens([brann(), tok('cultist', 15, 15)]);
    const stray = await prisma.mapArea.create({ data: {
      mapId, shape: 'sphere', anchorX: centre(2, 2).x, anchorY: centre(2, 2).y, sizeFt: 5, exact: true, element: 'radiant', label: 'Moonbeam', authorId: otherId,
    } });
    expect(await call(other, 'area.move', { mapId, areaId: stray.id, to: centre(2, 4), preview: true })).toMatchObject({ ok: true });
    await fight();
    expect(await call(other, 'area.move', { mapId, areaId: stray.id, to: centre(2, 4) })).toEqual({ ok: false, error: 'Its caster is not in the fight: only the DM can move it now.' });
    expect(await call(gm, 'area.move', { mapId, areaId: stray.id, to: centre(2, 4) })).toMatchObject({ ok: true, moved: true });
  });

  it('answers a refusal of the socket handler itself as a sentence', async () => {
    expect(await call(player, 'area.move', { mapId, areaId: 'x' })).toMatchObject({ ok: false, error: expect.stringMatching(/\.$/) });
    expect(await call(player, 'token.push', { mapId, tokenId: 'cultist', feet: 5, direction: 'away' })).toEqual({ ok: false, error: 'Name the creature or the point it is pushed from, one of the two.' });
  });

  it('is its caster\'s action on its own turn: refused on another turn and once the action is used', async () => {
    await setTokens([brann(), tok('cultist', 15, 15)]);
    const { id } = await beam(2, 2);
    await fight();
    expect(await moveTo(id, 2, 4)).toMatchObject({ ok: true, moved: true });
    expect(economy('brann')?.action).toBe(true);
    expect(await moveTo(id, 2, 6)).toEqual({ ok: false, error: 'The action is already used this turn.' });
    await next();
    expect(await moveTo(id, 2, 6)).toEqual({ ok: false, error: 'Moving it is an action on its caster\'s turn.' });
  });
});

describe('Spike Growth', () => {
  const spikes = () => prisma.mapArea.create({ data: {
    mapId, shape: 'sphere', anchorX: centre(10, 10).x, anchorY: centre(10, 10).y, sizeFt: 10, exact: true, label: 'Spike Growth',
    effect: 'damage', damage: '2d4', damageType: 'piercing', damageWhen: 'moved', difficultTerrain: true,
  } });

  it('deals 2d4 for every 5 feet a walk travels inside, and nothing on entering', async () => {
    await spikes();
    await setTokens([brann(), tok('cultist', 5, 10)]);
    const whens: string[] = [];
    const heard = (e: AreaDamageEvent) => whens.push(e.when);
    gm.on('area.damage', heard);
    const told = damageTold('moved');
    // Squares 8 to 12 of the row have their centres inside: 25 feet.
    await drop('cultist', 15, 10);
    expect(await told).toMatchObject({ tokenId: 'cultist', dice: '10d4', damageType: 'piercing', mode: 'suggest', when: 'moved' });
    await sleep(800);
    gm.off('area.damage', heard);
    expect(whens).toEqual(['moved']);
    expect(await prisma.activeEffect.count({ where: { campaignId } })).toBe(0);
  });

  it('counts a step within the area', async () => {
    await spikes();
    await setTokens([brann(), tok('cultist', 10, 10)]);
    const told = damageTold('moved');
    await drop('cultist', 11, 10);
    expect(await told).toMatchObject({ dice: '2d4' });
  });

  it('meets a creature pushed through it', async () => {
    await spikes();
    await setTokens([brann(), tok('cultist', 7, 10)]);
    const told = damageTold('moved');
    expect(await push(gm, { tokenId: 'cultist', from: centre(6, 10), feet: 15, direction: 'away' })).toMatchObject({ result: { to: { x: 10, y: 10 } } });
    expect(await told).toMatchObject({ tokenId: 'cultist', dice: '6d4' });
  });

  it('deals nothing at the start of a turn inside', async () => {
    await spikes();
    await setTokens([brann(), tok('cultist', 10, 10)]);
    const quiet = expectNoEvent(gm, 'area.damage', 800);
    await onAreaTurn(server.io, campaignId, { prev: null, next: 'cultist', roundWrapped: false });
    await quiet;
  });
});

describe('Plant Growth', () => {
  it('costs 4 feet for every foot moved inside', async () => {
    await prisma.mapArea.create({ data: {
      mapId, shape: 'sphere', anchorX: centre(7, 5).x, anchorY: centre(7, 5).y, sizeFt: 5, exact: true, label: 'Plant Growth', difficultTerrain: true, movementCost: 4,
    } });
    await setTokens([brann(), tok('cultist', 12, 12)]);
    await fight();
    await drop('brann', 6, 5);
    expect(economy('brann')?.movementFt).toBe(20);
    await drop('brann', 8, 5);
    expect(economy('brann')?.movementFt).toBe(60);
  });
});

describe('Flaming Sphere', () => {
  const sphere = (x: number, y: number) => ({
    shape: 'sphere', anchorX: centre(x, y).x, anchorY: centre(x, y).y, sizeFt: 5, exact: true, element: 'fire', label: 'Flaming Sphere',
    effect: 'damage', damage: '2d6', damageType: 'fire', saveAbility: 'dex', damageWhen: 'turnEnd', concentrationOf: charId,
  });
  const place = (x: number, y: number) => call(player, 'area:add', { mapId, area: sphere(x, y) });
  const moveTo = (id: string, x: number, y: number, preview?: boolean) => call(player, 'area.move', { mapId, areaId: id, to: centre(x, y), ...(preview && { preview }) });

  it('is placed held by the caster\'s concentration only while the sheet holds it', async () => {
    expect(await place(2, 2)).toEqual({ ok: false, error: 'Brann is not concentrating on Flaming Sphere: cast it from the sheet first, or place it without a caster' });
    await concentrateOn('Flaming Sphere');
    expect(await place(2, 2)).toMatchObject({ ok: true });
  });

  it('moves up to 30 feet', async () => {
    await concentrateOn('Flaming Sphere');
    const { id } = await place(2, 2);
    expect(await moveTo(id!, 12, 2, true)).toMatchObject({ ok: true, moved: false, result: { to: { x: 8, y: 2 }, movedFt: 30 } });
    expect(await moveTo(id!, 12, 2)).toMatchObject({ ok: true, moved: true });
    expect(await prisma.mapArea.findUniqueOrThrow({ where: { id: id! } })).toMatchObject({ anchorX: centre(8, 2).x, anchorY: centre(8, 2).y });
  });

  it('is placed in the middle of the square its anchor lies in, whether it was dropped on a grid line, mid-square or freely (Alt)', async () => {
    await concentrateOn('Flaming Sphere');
    for (const [dx, dy, exact] of [[-25, -25, false], [-25, -25, true], [10, -12, true]] as const) {
      const { id } = await call(player, 'area:add', { mapId, area: { ...sphere(2, 2), anchorX: centre(2, 2).x + dx, anchorY: centre(2, 2).y + dy, exact } });
      expect(await prisma.mapArea.findUniqueOrThrow({ where: { id: id! } })).toMatchObject({ anchorX: centre(2, 2).x, anchorY: centre(2, 2).y, exact: false });
    }
  });

  it('is moved into the middle of the square it stops in, an old one left on a grid line too: exactly its 30 feet', async () => {
    await concentrateOn('Flaming Sphere');
    // Stored on an intersection by an earlier version (the square its anchor lies in stays the truth).
    const old = await prisma.mapArea.create({ data: { ...sphere(2, 2), anchorX: centre(2, 2).x - 25, anchorY: centre(2, 2).y, concentrationOf: charId, mapId, authorId: playerId } });
    expect(await moveTo(old.id, 12, 2)).toMatchObject({ ok: true, moved: true, result: { movedFt: 30 } });
    expect(await prisma.mapArea.findUniqueOrThrow({ where: { id: old.id } })).toMatchObject({ anchorX: centre(8, 2).x, anchorY: centre(8, 2).y });
  });

  it('answers a preview with the middle of the square it would stop in', async () => {
    await concentrateOn('Flaming Sphere');
    const { id } = await place(2, 2);
    expect(await moveTo(id!, 12, 2, true)).toMatchObject({ ok: true, moved: false, result: { to: { x: 8, y: 2 }, movedFt: 30, anchor: centre(8, 2) } });
  });

  it('hits all eight neighbours of a moved sphere that end their turn, and none two squares off', async () => {
    await concentrateOn('Flaming Sphere');
    const { id } = await place(2, 2);
    await moveTo(id!, 8, 2);
    const around = [[7, 1], [8, 1], [9, 1], [7, 2], [9, 2], [7, 3], [8, 3], [9, 3]];
    await setTokens([brann(15, 15), ...around.map(([x, y], i) => tok(`n${i}`, x, y)), tok('far', 10, 2), tok('farther', 8, 4)]);
    const told: string[] = [];
    const hear = (e: AreaDamageEvent) => { if (e.when === 'turnEnd') told.push(e.tokenId); };
    gm.on('area.damage', hear);
    for (let i = 0; i < around.length; i++) await onAreaTurn(server.io, campaignId, { prev: `n${i}`, next: 'far', roundWrapped: false });
    await onAreaTurn(server.io, campaignId, { prev: 'far', next: 'farther', roundWrapped: false });
    await onAreaTurn(server.io, campaignId, { prev: 'farther', next: 'n0', roundWrapped: false });
    await sleep(800);
    gm.off('area.damage', hear);
    expect([...told].sort()).toEqual(around.map((_, i) => `n${i}`).sort());
  });

  it('rams a creature: the creature saves against its damage, and it stops moving this turn', async () => {
    await concentrateOn('Flaming Sphere');
    await setTokens([brann(), tok('cultist', 5, 2)]);
    const { id } = await place(2, 2);
    await fight();
    const told = damageTold('ram');
    expect(await moveTo(id!, 8, 2)).toMatchObject({ ok: true, result: { to: { x: 4, y: 2 }, rammed: 'cultist', stoppedBy: 'creature' } });
    expect(await told).toMatchObject({ tokenId: 'cultist', dice: '2d6', damageType: 'fire', save: { ability: 'dex' } });
    expect(await moveTo(id!, 4, 8)).toEqual({ ok: false, error: 'It was stopped: it moves no further this turn.' });
  });

  it('rams a creature the player is not sent without naming it to them', async () => {
    await concentrateOn('Flaming Sphere');
    await setTokens([brann(), tok('cultist', 5, 2, { visible: false })]);
    const { id } = await place(2, 2);
    expect(await moveTo(id!, 8, 2, true)).toMatchObject({ ok: true, result: { to: { x: 4, y: 2 }, rammed: null, stoppedBy: 'early' } });
    const told = damageTold('ram');
    const done = await moveTo(id!, 8, 2);
    expect(done).toMatchObject({ ok: true, result: { to: { x: 4, y: 2 }, rammed: null, stoppedBy: 'early' } });
    expect(JSON.stringify(done)).not.toContain('cultist');
    // The ram still happens: the GM is told.
    expect(await told).toMatchObject({ tokenId: 'cultist', dice: '2d6' });
  });

  it('is its caster\'s bonus action on its own turn', async () => {
    await concentrateOn('Flaming Sphere');
    await setTokens([brann(), tok('cultist', 15, 15)]);
    const { id } = await place(2, 2);
    await fight();
    expect(await moveTo(id!, 2, 4)).toMatchObject({ ok: true });
    expect(economy('brann')?.bonus).toBe(true);
    expect(await moveTo(id!, 2, 6)).toEqual({ ok: false, error: 'The bonus action is already used this turn.' });
    await next();
    expect(await moveTo(id!, 2, 6)).toEqual({ ok: false, error: 'Moving it is a bonus action on its caster\'s turn.' });
  });

  it('burns a creature that ends its turn within 5 feet, and none further off', async () => {
    await concentrateOn('Flaming Sphere');
    await setTokens([brann(), tok('cultist', 11, 11), tok('ogre', 12, 10)]);
    expect(await place(10, 10)).toMatchObject({ ok: true });
    const told = damageTold('turnEnd');
    await onAreaTurn(server.io, campaignId, { prev: 'cultist', next: 'ogre', roundWrapped: false });
    expect(await told).toMatchObject({ tokenId: 'cultist', when: 'turnEnd', dice: '2d6' });
    const quiet = expectNoEvent(gm, 'area.damage', 800);
    await onAreaTurn(server.io, campaignId, { prev: 'ogre', next: 'brann', roundWrapped: false });
    await quiet;
  });

  it('is refused to another player and for an area of another spell', async () => {
    const web = await prisma.mapArea.create({ data: { mapId, shape: 'sphere', anchorX: centre(3, 3).x, anchorY: centre(3, 3).y, sizeFt: 20, exact: true, label: 'Web', authorId: playerId } });
    expect(await moveTo(web.id, 6, 3)).toEqual({ ok: false, error: 'Only Flaming Sphere and Moonbeam can be moved by their caster.' });
    const other = await prisma.mapArea.create({ data: { mapId, ...sphere(3, 3), concentrationOf: null, authorId: gmId } });
    expect(await moveTo(other.id, 6, 3)).toEqual({ ok: false, error: 'Only its caster or the DM can move this area.' });
  });
});

/**
 * The SRD 5.1 wall spells, their duration and whether they need concentration, as Open5e's v1 API serves the
 * wotc-srd document (https://api.open5e.com/v1/spells/<slug>/, read 2026-12-18).
 */
const WALLS: Array<[name: string, rounds: number, concentration: boolean]> = [
  ['Wall of Fire', 10, true],
  ['Wall of Stone', 100, true],
  ['Wall of Force', 100, true],
  ['Wind Wall', 10, true],
  ['Wall of Ice', 100, true],
  ['Wall of Thorns', 100, true],
  ['Blade Barrier', 100, true],
  ['Prismatic Wall', 100, false],
];

describe.each(WALLS)('%s', (name, rounds, concentration) => {
  const wall = () => call(gm, 'area:add', { mapId, area: {
    shape: 'line', anchorX: 100, anchorY: 100, angle: 0, sizeFt: 50, widthFt: 5, exact: true, label: name, blocksSight: true,
    remainingRounds: rounds, ...(concentration && { concentrationOf: charId }),
  } });
  const areas = () => prisma.mapArea.findMany({ where: { mapId } });

  it('ends when its duration runs out', async () => {
    await concentrateOn(concentration ? name : null);
    const placed = await wall();
    expect(placed).toMatchObject({ ok: true });
    await passAreaTime(server.io, campaignId, rounds / 10 - 1);
    expect(await areas()).toHaveLength(1);
    await passAreaTime(server.io, campaignId, 1);
    if (name === 'Wall of Stone') {
      // "If you maintain your concentration on this spell for its whole duration, the wall becomes permanent".
      expect(await areas()).toMatchObject([{ id: placed.id, remainingRounds: null, concentrationOf: null }]);
    } else {
      expect(await areas()).toHaveLength(0);
    }
  });

  if (name === 'Wall of Stone') {
    it('with the round clock by hand is told as permanent once, and no longer hangs on the concentration', async () => {
      await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effectClock: 'manual' } } });
      const told: string[] = [];
      const on = (payload: { text: string }) => { told.push(payload.text); };
      gm.on('effect.hook', on);
      try {
        await concentrateOn(name);
        const placed = await wall();
        await passAreaTime(server.io, campaignId, rounds / 10);
        await passAreaTime(server.io, campaignId, 1);
        await sleep(200);
        expect(await areas()).toMatchObject([{ id: placed.id, remainingRounds: null, concentrationOf: null }]);
        expect(told).toEqual(['Wall of Stone: it is permanent now.']);
      } finally {
        gm.off('effect.hook', on);
        await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'suggest' } } });
      }
    });
  }

  if (concentration) {
    it('ends when its caster\'s concentration ends', async () => {
      await concentrateOn(name);
      expect(await wall()).toMatchObject({ ok: true });
      const removed = waitForEvent(player, 'area:removed');
      await concentrateOn('Bless');
      await notifyCharacterChanged(campaignId, charId);
      await removed;
      expect(await eventually(areas, (rows) => rows.length === 0)).toHaveLength(0);
    });

    it('stays while its caster keeps concentrating, and is not placed for one who is not', async () => {
      await concentrateOn(name);
      expect(await wall()).toMatchObject({ ok: true });
      await notifyCharacterChanged(campaignId, charId);
      await sleep(300);
      expect(await areas()).toHaveLength(1);
      await concentrateOn(null);
      expect(await wall()).toMatchObject({ ok: false, error: `Brann is not concentrating on ${name}: cast it from the sheet first, or place it without a caster` });
    });
  } else {
    it('needs no concentration: a sheet change leaves it', async () => {
      expect(await wall()).toMatchObject({ ok: true });
      await notifyCharacterChanged(campaignId, charId);
      await sleep(300);
      expect(await areas()).toHaveLength(1);
    });
  }
});

/**
 * Coordinator, #406: whose concentration holds an area reaches the GM and the caster's own player, and no other
 * player, who might not be sent the caster's token (hidden, unseen, on another plane).
 */
describe('the caster an area names', () => {
  type Sent = { area: { id: string; concentrationOf: string | null } };
  type State = { areas: Array<{ id: string; concentrationOf: string | null }> };

  it('goes to the GM and the caster\'s player, never to another player', async () => {
    await concentrateOn('Wall of Fire');
    await setTokens([brann(), tok('cultist', 6, 5)]);
    const heard = [gm, player, other].map((s) => waitForEvent<Sent>(s, 'area:added'));
    const placed = await call(gm, 'area:add', { mapId, area: {
      shape: 'line', anchorX: 100, anchorY: 100, angle: 0, sizeFt: 50, widthFt: 5, exact: true, label: 'Wall of Fire', remainingRounds: 10, concentrationOf: charId,
    } });
    expect(placed).toMatchObject({ ok: true });
    const [toGm, toPlayer, toOther] = await Promise.all(heard);
    expect(toGm.area.concentrationOf).toBe(charId);
    expect(toPlayer.area.concentrationOf).toBe(charId);
    expect(toOther.area.concentrationOf).toBeNull();

    // areas:state, as Edit Map and a moving area resend it, and as a page asks for it.
    const resent = [gm, player, other].map((s) => waitForEvent<State>(s, 'areas:state'));
    await resendAreas(campaignId, mapId);
    const [gmState, playerState, otherState] = await Promise.all(resent);
    expect(gmState.areas.find((a) => a.id === placed.id)?.concentrationOf).toBe(charId);
    expect(playerState.areas.find((a) => a.id === placed.id)?.concentrationOf).toBe(charId);
    expect(otherState.areas.find((a) => a.id === placed.id)?.concentrationOf).toBeNull();
    const asked = waitForEvent<State>(other, 'areas:state');
    other.emit('areas:request', { mapId });
    expect((await asked).areas.find((a) => a.id === placed.id)?.concentrationOf).toBeNull();

    // GET /maps/:id/areas.
    expect((await areasFor(mapId, 'PLAYER', otherId)).find((a) => a.id === placed.id)?.concentrationOf).toBeNull();
    expect((await areasFor(mapId, 'PLAYER', playerId)).find((a) => a.id === placed.id)?.concentrationOf).toBe(charId);
    expect((await areasFor(mapId, 'GM', gmId)).find((a) => a.id === placed.id)?.concentrationOf).toBe(charId);
  });
});

/**
 * Coordinator, #418 follow-up: an area that ends (erased by hand, its clock, dispelled) ends its caster's concentration
 * on that spell, once. A spell cast again does not end the old areas: the map's "Place for everyone" places one cast's
 * pieces as separate area:add calls with the same caster and spell (MapCanvas.tsx placeAreaRef, useMeasureTools.ts).
 */
describe('an area and the concentration that holds it', () => {
  const spells: Record<string, string> = {};
  const wall = (extra: Record<string, unknown> = {}, socket: ClientSocket = gm) => call(socket, 'area:add', { mapId, area: {
    shape: 'line', anchorX: 100, anchorY: 100, angle: 0, sizeFt: 50, widthFt: 5, exact: true, label: 'Wall of Fire', concentrationOf: charId, ...extra,
  } });
  const areaIds = async () => (await prisma.mapArea.findMany({ where: { mapId }, orderBy: { anchorX: 'asc' } })).map((a) => a.id);
  const sheetOf = async (id = charId) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as { concentration?: unknown };
  const piece = (extra: Record<string, unknown> = {}) => prisma.mapArea.create({ data: {
    mapId, authorId: gmId, shape: 'line', anchorX: 600, anchorY: 100, angle: 0, sizeFt: 50, widthFt: 5, exact: true, label: 'Wall of Fire', concentrationOf: charId, ...extra,
  } });
  const holdEffect = () => prisma.activeEffect.create({ data: {
    campaignId, targetCharacterId: charId, concentrationOf: charId, effect: toJson({ name: 'Wall of Fire', source: { kind: 'spell', name: 'Wall of Fire' }, modifiers: [] }),
  } });
  /** Every `event` a socket is sent from now on. */
  const hear = <T>(socket: ClientSocket, event: string) => { const got: T[] = []; socket.on(event, (d: T) => got.push(d)); return got; };
  type Updated = { character: { id: string; data: { concentration?: unknown } } };
  type Removed = { areaId: string };

  beforeAll(async () => {
    for (const [key, name, level] of [['fire', 'Wall of Fire', 4], ['dark', 'Darkness', 2], ['day', 'Daylight', 3]] as const) {
      spells[key] = (await prisma.spellTemplate.create({ data: { name, level, concentration: key !== 'day', campaignId, source: 'custom', gameSystem: 'FIFTH_EDITION' } })).id;
    }
  });
  afterAll(async () => { await prisma.spellTemplate.deleteMany({ where: { campaignId } }); });
  beforeEach(() => { for (const s of [gm, player, other]) s.removeAllListeners('area:removed').removeAllListeners('character.updated').removeAllListeners('area:added'); });

  it('erased by hand by the GM: the last area of the cast ends the concentration and its effects, an earlier one keeps both', async () => {
    await concentrateOn('Wall of Fire');
    const first = await wall();
    // Through the socket and placed one after the other, as the map places a cast's pieces.
    const second = await wall({ anchorX: 600 });
    const held = await holdEffect();
    const [removedOther, updatedPlayer] = [hear<Removed>(other, 'area:removed'), hear<Updated>(player, 'character.updated')];
    expect(await call(gm, 'area:remove', { mapId, areaId: first.id })).toMatchObject({ ok: true });
    expect((await sheetOf()).concentration).toMatchObject({ spell: 'Wall of Fire' });
    expect(await areaIds()).toEqual([second.id]);
    expect(await prisma.activeEffect.findUnique({ where: { id: held.id } })).not.toBeNull();
    expect(await call(gm, 'area:remove', { mapId, areaId: second.id })).toMatchObject({ ok: true });
    await eventually(sheetOf, (sheet) => sheet.concentration === null);
    await eventually(async () => updatedPlayer.length, (n) => n >= 1);
    expect(await prisma.activeEffect.findUnique({ where: { id: held.id } })).toBeNull();
    expect(removedOther.map((r) => r.areaId).sort()).toEqual([first.id!, second.id!].sort());
    expect(updatedPlayer.at(-1)?.character).toMatchObject({ id: charId, data: { concentration: null } });
  });

  it('erasing one of two walls ends its own burning side with it, and only that one', async () => {
    await concentrateOn('Wall of Fire');
    const side = (anchorX: number) => wall({ kind: 'trigger', label: 'Wall of Fire (burning side)', anchorX, anchorY: 130, widthFt: 10, damage: '5d8' });
    const [first, firstSide, second, secondSide] = [await wall(), await side(100), await wall({ anchorX: 600 }), await side(600)];
    expect([first, firstSide, second, secondSide]).toEqual(Array(4).fill(expect.objectContaining({ ok: true })));
    expect(await call(gm, 'area:remove', { mapId, areaId: first.id })).toMatchObject({ ok: true });
    await eventually(areaIds, (ids) => ids.length === 2);
    expect((await areaIds()).sort()).toEqual([second.id!, secondSide.id!].sort());
    expect((await sheetOf()).concentration).toMatchObject({ spell: 'Wall of Fire' });
  });

  it('an NPC caster\'s sheet is sent to the GM only: a player gets no character.updated', async () => {
    const npc = await prisma.character.create({ data: { userId: gmId, campaignId, name: 'Orc shaman', gameSystem: 'FIFTH_EDITION', npc: true, data: toJson({ characterName: 'Orc shaman', concentration: { spell: 'Wall of Fire' } }) } });
    try {
      const placed = await piece({ concentrationOf: npc.id });
      const [toGm, toPlayer, toOther] = [hear<Updated>(gm, 'character.updated'), hear<Updated>(player, 'character.updated'), hear<Updated>(other, 'character.updated')];
      const removedPlayer = hear<Removed>(player, 'area:removed');
      expect(await call(gm, 'area:remove', { mapId, areaId: placed.id })).toMatchObject({ ok: true });
      await eventually(async () => toGm.length, (n) => n >= 1);
      expect((await sheetOf(npc.id)).concentration).toBeNull();
      expect(toGm.at(-1)?.character).toMatchObject({ id: npc.id, data: { concentration: null } });
      expect(removedPlayer).toHaveLength(1);
      expect([toPlayer, toOther]).toEqual([[], []]);
    } finally { await prisma.character.delete({ where: { id: npc.id } }); }
  });

  it('erased by its caster\'s own player ends the concentration', async () => {
    await concentrateOn('Wall of Fire');
    const placed = await wall({}, player);
    expect(placed).toMatchObject({ ok: true });
    expect(await call(player, 'area:remove', { mapId, areaId: placed.id })).toMatchObject({ ok: true });
    await eventually(sheetOf, (sheet) => sheet.concentration === null);
  });

  it('a player who may not erase it is refused, and nothing ends; a player\'s clear touches only their own areas', async () => {
    await concentrateOn('Wall of Fire');
    const placed = await wall();
    const foreign = await call(other, 'area:remove', { mapId, areaId: placed.id });
    expect(foreign.ok).toBe(false);
    expect(await call(other, 'area:clear', { mapId })).toMatchObject({ ok: true });
    expect(await call(player, 'area:remove', { mapId, areaId: placed.id })).toMatchObject({ ok: false });
    expect(await areaIds()).toEqual([placed.id]);
    expect((await sheetOf()).concentration).toMatchObject({ spell: 'Wall of Fire' });
  });

  it('cleared by the GM ends the concentration of every area it held', async () => {
    await concentrateOn('Wall of Fire');
    expect(await wall()).toMatchObject({ ok: true });
    expect(await call(gm, 'area:clear', { mapId })).toMatchObject({ ok: true });
    await eventually(sheetOf, (sheet) => sheet.concentration === null);
  });

  it('erased by hand leaves a caster who concentrates on another spell alone', async () => {
    await concentrateOn('Bless');
    const stale = await piece();
    expect(await call(gm, 'area:remove', { mapId, areaId: stale.id })).toMatchObject({ ok: true });
    expect((await sheetOf()).concentration).toMatchObject({ spell: 'Bless' });
  });

  it('an area that names no spell is held by no concentration: erasing it ends nothing, and it cannot be placed held', async () => {
    await concentrateOn('Bless');
    const unnamed = await piece({ label: null });
    expect(await call(gm, 'area:remove', { mapId, areaId: unnamed.id })).toMatchObject({ ok: true });
    expect((await sheetOf()).concentration).toMatchObject({ spell: 'Bless' });
    expect(await wall({ label: null })).toMatchObject({ ok: false });
  });

  it('a part of a cast erased by hand keeps the concentration and the area; so does a main area a user named like a part', async () => {
    await concentrateOn('Wall of Fire');
    const main = await wall();
    for (const [label, anchorX] of [['Wall of Fire (burning side)', 300], ['Wall of Fire (outline)', 400]] as const) {
      const part = await wall({ label, anchorX });
      expect(part).toMatchObject({ ok: true });
      expect(await call(gm, 'area:remove', { mapId, areaId: part.id })).toMatchObject({ ok: true });
      expect((await sheetOf()).concentration).toMatchObject({ spell: 'Wall of Fire' });
    }
    expect(await areaIds()).toEqual([main.id]);
  });

  it('its clock running out ends the concentration', async () => {
    await concentrateOn('Wall of Fire');
    const placed = await wall({ remainingRounds: 10 });
    expect(placed).toMatchObject({ ok: true });
    const updated = hear<Updated>(player, 'character.updated');
    await passAreaTime(server.io, campaignId, 1);
    await eventually(areaIds, (ids) => !ids.includes(placed.id!));
    await eventually(sheetOf, (sheet) => sheet.concentration === null);
    await eventually(async () => updated.length, (n) => n >= 1);
    expect(updated.at(-1)?.character.data.concentration).toBeNull();
  });

  it('dispelled by another spell: the caster\'s other areas of it end through the sheet, nobody is told twice, and another player is told nothing new', async () => {
    await prisma.character.update({ where: { id: charId }, data: { data: toJson({ characterName: 'Brann', concentration: { spell: 'Darkness', librarySpellId: spells.dark } }) } });
    const dispelled = await wall({ shape: 'sphere', widthFt: undefined, anchorX: 200, anchorY: 200, sizeFt: 15, label: 'Darkness', spellId: spells.dark, effect: 'magicalDarkness' });
    expect(dispelled).toMatchObject({ ok: true });
    const survivor = await prisma.mapArea.create({ data: { mapId, authorId: gmId, shape: 'sphere', anchorX: 800, anchorY: 800, sizeFt: 15, exact: true, label: 'Darkness', spellId: spells.dark, effect: 'magicalDarkness', concentrationOf: charId } });
    const [removedOther, removedPlayer, addedOther] = [hear<Removed>(other, 'area:removed'), hear<Removed>(player, 'area:removed'), hear<{ area: { id: string; concentrationOf: string | null } }>(other, 'area:added')];
    const updated = hear<Updated>(player, 'character.updated');
    const day = await wall({ shape: 'sphere', widthFt: undefined, anchorX: 200, anchorY: 200, sizeFt: 20, label: 'Daylight', spellId: spells.day, effect: 'light', concentrationOf: null });
    expect(day).toMatchObject({ ok: true });
    await eventually(async () => [removedOther.length, removedPlayer.length], ([a, b]) => a >= 2 && b >= 2);
    await eventually(sheetOf, (sheet) => sheet.concentration === null);
    expect(await areaIds()).toEqual([day.id]);
    for (const heard of [removedOther, removedPlayer]) expect(heard.map((r) => r.areaId).sort()).toEqual([dispelled.id!, survivor.id].sort());
    expect(addedOther).toHaveLength(1);
    expect(addedOther[0].area).toMatchObject({ id: day.id, concentrationOf: null });
    expect(updated.at(-1)?.character).toMatchObject({ id: charId, data: { concentration: null } });
  });

  it('one caster\'s sheet failing does not skip the next', async () => {
    const second = await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Cora', gameSystem: 'FIFTH_EDITION', data: toJson({ characterName: 'Cora', concentration: { spell: 'Wall of Fire' } }) } });
    await concentrateOn('Wall of Fire');
    const real = concentration.endConcentrationOf;
    const spy = jest.spyOn(concentration, 'endConcentrationOf').mockRejectedValueOnce(new Error('boom')).mockImplementation(real);
    try {
      await endConcentrationOfAreas(campaignId, [{ concentrationOf: charId, spellId: null, label: 'Wall of Fire' }, { concentrationOf: second.id, spellId: null, label: 'Wall of Fire' }]);
    } finally { spy.mockRestore(); }
    expect((await prisma.character.findUniqueOrThrow({ where: { id: second.id } })).data).toMatchObject({ concentration: null });
    expect((await sheetOf()).concentration).toMatchObject({ spell: 'Wall of Fire' });
    await prisma.character.delete({ where: { id: second.id } });
  });
});
