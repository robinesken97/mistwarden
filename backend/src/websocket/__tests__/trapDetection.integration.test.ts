// Added for Mistwarden on 2026-12-26.
/**
 * Traps over the socket (services/trapDetection.ts): who would notice one, the report as a character passes, found and
 * hidden again, disarmed at its DC and not below, set off by a failure once, dispelled, sensed; and what an old trigger and
 * a campaign archive keep. That no player learns of any of it is roleLeakSweep's.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { tokenCentre } from '../../utils/tokenCentre';
import type { TriggerFiredEvent } from '../../services/areaTriggers';
import { areaForArchive, areasFor } from '../../services/mapAreas';
import { forgetReported, trapsAfterMove, type DoorNoticedEvent, type TrapCharacter, type TrapNoticedEvent } from '../../services/trapDetection';
import { NewAreaSchema } from '../../validators/areas';
import * as shared from '../shared';
import { getSocketInstance } from '../utils';
import * as mapAreas from '../../services/mapAreas';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
const FRAME = { width: 40, height: 20, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 };
let server: WsTestServer;
let gmId: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let gm: ClientSocket;
let player: ClientSocket;
let heardGm: Array<[string, unknown]> = [];
let heard: Array<[string, unknown]> = [];

type Answer = { ok: boolean; error?: string; id?: string; characters?: TrapCharacter[]; checks?: string[]; disabled?: boolean; setOff?: boolean; hidden?: boolean; line?: string; traps?: Array<{ areaId: string; nature: string; distanceFt: number }> };
const call = (socket: ClientSocket, event: string, payload: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const centre = (x: number, y: number) => tokenCentre({ position: { x, y }, size: { width: 1, height: 1 } }, FRAME);
const tok = (id: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', ...extra,
});
const pc = (id: string, x: number, y: number, passive: number | null, extra: Record<string, unknown> = {}) =>
  tok(id, x, y, { type: 'player', controlledBy: playerId, statBlock: { senses: passive === null ? 'darkvision 60 ft.' : `passive Perception ${passive}` }, ...extra });
const of = <T>(event: string, list = heardGm) => list.filter(([e]) => e === event).map(([, p]) => p as T);
async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 100; i++) { if (check()) return; await sleep(40); }
  throw new Error(`timed out waiting for ${what}`);
}
const move = async (tokenId: string, x: number, y: number) => {
  const before = of('token.moved').length;
  gm.emit('token.move.start', { tokenId, mapId });
  gm.emit('token.move.end', { tokenId, mapId, x, y });
  await until(() => of('token.moved').length > before, 'the move');
  await sleep(300);
};
const setMap = (data: Record<string, unknown>) => prisma.map.update({ where: { id: mapId }, data });
/** A 5 ft trap on the square (10, 10). */
const trap = async (over: Record<string, unknown> = {}, at: [number, number] = [10, 10]) => {
  const { x, y } = centre(...at);
  const placed = await call(gm, 'area:add', { mapId, area: { kind: 'trigger', shape: 'cube', sizeFt: 5, anchorX: x, anchorY: y, label: 'Pit', damage: '2d10', damageType: 'piercing', hiddenFromPlayers: true, onceOnly: false, detectDc: 15, disableDc: 15, ...over } });
  expect(placed).toMatchObject({ ok: true });
  heard = [];
  return placed.id!;
};
const stored = (id: string) => prisma.mapArea.findUnique({ where: { id } });

beforeAll(async () => {
  jest.spyOn(shared, 'withinCeiling').mockReturnValue(true);
  const users = await Promise.all(['gm', 'p'].map((name) =>
    prisma.user.create({ data: { email: `trap-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Trap ${name}` } })));
  [gmId, playerId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Trap ${runId}`, ownerId: gmId, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION' } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] }, { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
  ] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Tomb', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 40, height: 20, gridSize: 50, annotations: [], tokens: [] } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  gm.onAny((e: string, p: unknown) => { heardGm.push([e, p]); });
  player.onAny((e: string, p: unknown) => { heard.push([e, p]); });
});

beforeEach(async () => {
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await prisma.triggerCard.deleteMany({ where: { campaignId } });
  await setMap({ lightingEnabled: false, globalIllumination: false, lights: [], wallSegments: [], tokens: toJson([pc('mira', 8, 10, 15), pc('tarn', 10, 14, 17), tok('bandit', 12, 10)]) });
  await prisma.campaign.update({ where: { id: campaignId }, data: { playersMayDraw: false } });
  forgetReported();
  heardGm = [];
  heard = [];
});

afterAll(async () => {
  gm?.disconnect();
  player?.disconnect();
  await server?.close();
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
  await prisma.$disconnect();
});

describe('who would notice a trap', () => {
  const ask = async (id: string) => Object.fromEntries((await call(gm, 'trap.notice', { areaId: id })).characters!.map((c) => [c.name, c]));

  it('lists each player\'s creature with its passive, the light as it sees it, its distance and whether a wall lies between', async () => {
    // Dim light on the trap: Mira's darkvision makes it bright to her, Tarn has none. The owlbear's passive cannot be read.
    await setMap({
      lightingEnabled: true, lights: toJson([{ id: 'l', ...centre(11, 10), brightRadius: 0, dimRadius: 3, color: '#ffffff', enabled: true }]),
      wallSegments: toJson([{ id: 'w', x1: 400, y1: 700, x2: 700, y2: 700, type: 'wall' }]),
      tokens: toJson([pc('mira', 8, 10, 15, { sightRadius: 12 }), pc('tarn', 10, 14, 17), pc('owlbear', 13, 5, null, { type: 'npc' }), tok('bandit', 12, 10), pc('ghost', 9, 9, 20, { layer: 'spirit' })]),
    });
    const id = await trap();
    const got = await ask(id);
    expect(Object.keys(got)).toEqual(['mira', 'tarn', 'owlbear']);
    expect(got.mira).toMatchObject({ passive: 15, light: 'clear', notices: true, distanceFt: 10, inSight: true });
    expect(got.tarn).toMatchObject({ passive: 12, light: 'dim', notices: false, distanceFt: 20, inSight: true });
    expect(got.owlbear).toMatchObject({ passive: null, notices: null, distanceFt: 25, inSight: false });
  });

  it('cannot tell in the dark, and says no for one that is unconscious', async () => {
    await setMap({ lightingEnabled: true, tokens: toJson([pc('mira', 8, 10, 25), pc('tarn', 10, 14, 25, { conditions: ['unconscious'], hp: { current: 0, max: 9, temp: 0 } }), pc('bat', 9, 9, 16, { blindsightRadius: 6 })]) });
    const got = await ask(await trap());
    expect([got.mira.light, got.mira.notices]).toEqual(['dark', null]);
    expect(got.tarn.notices).toBe(false);
    expect([got.bat.light, got.bat.notices]).toEqual(['clear', true]);
  });

  it('counts the distance to the nearest square of a larger trap', async () => {
    expect((await ask(await trap({ shape: 'sphere', sizeFt: 5, exact: true }))).mira.distanceFt).toBe(5);
  });

  it('has a trap on a door in sight from either side of it, and one behind the wall not', async () => {
    // The line x = 450 px runs between the squares 8 and 9; row 10 is its door.
    await setMap({
      wallSegments: toJson([{ id: 'n', x1: 450, y1: 0, x2: 450, y2: 450, type: 'wall' }, { id: 'd', x1: 450, y1: 450, x2: 450, y2: 500, type: 'door-closed' }, { id: 's', x1: 450, y1: 500, x2: 450, y2: 1000, type: 'wall' }]),
      tokens: toJson([pc('west', 5, 10, 15), pc('east', 13, 10, 15), pc('aslant', 6, 14, 15)]),
    });
    for (const exact of [true, false]) {
      const id = await trap({ anchorX: 450, exact });
      const got = await ask(id);
      expect([got.west.inSight, got.east.inSight, got.aslant.inSight]).toEqual([true, true, true]);
      for (const tokenId of ['west', 'east']) expect((await call(gm, 'trap.sense', { tokenId })).traps!.map((t) => t.areaId)).toContain(id);
      await call(gm, 'area:remove', { mapId, areaId: id });
    }
    const behind = await ask(await trap({}, [10, 10]));
    expect([behind.west.inSight, behind.east.inSight]).toEqual([false, true]);
  });

  it('counts the scene\'s conditions on sight once with dim light, by name, but not in darkness or within blindsight', async () => {
    const id = await trap();
    const tokens = toJson([pc('mira', 8, 10, 25), pc('bat', 8, 9, 16, { blindsightRadius: 12 })]);
    const sceneConditions = toJson([{ id: 'a', label: 'Ashfall', shown: false, effects: ['sightPerceptionDisadvantage'] }]);
    try {
      const dim = { lightingEnabled: true, lights: toJson([{ id: 'l', ...centre(11, 10), brightRadius: 0, dimRadius: 3, color: '#ffffff', enabled: true }]) };
      for (const light of [{ lightingEnabled: false }, dim]) {
        await setMap({ ...light, tokens, sceneConditions });
        const got = await ask(id);
        expect(got.mira).toMatchObject({ passive: 20, reasons: ['Ashfall'] });
        expect(got.bat).toMatchObject({ passive: 16, light: 'clear' });
        expect(got.bat).not.toHaveProperty('reasons');
      }
      await setMap({ lightingEnabled: true, globalIllumination: false, lights: toJson([]), tokens, sceneConditions });
      const { mira } = await ask(id);
      expect(mira).toMatchObject({ passive: 25, light: 'dark' });
      expect(mira).not.toHaveProperty('reasons');
    } finally {
      await setMap({ sceneConditions: toJson([]) });
    }
  });

  it('is dark to a blinded creature in bright light and on a map without lighting, but where its blindsight reaches', async () => {
    for (const lightingEnabled of [true, false]) {
      await setMap({ lightingEnabled, globalIllumination: true, tokens: toJson([pc('mira', 8, 10, 25, { conditions: ['blinded'] }), pc('bat', 8, 9, 16, { conditions: ['blinded'], blindsightRadius: 4 }), pc('tarn', 8, 11, 16)]) });
      const got = await ask(await trap());
      expect([got.mira.light, got.mira.notices]).toEqual(['dark', null]);
      expect([got.bat.notices, got.tarn.notices]).toEqual([true, true]);
    }
  });

  it('answers a trap of another campaign, an area and no trap alike', async () => {
    const plain = await call(gm, 'area:add', { mapId, area: { shape: 'cube', sizeFt: 5, anchorX: 100, anchorY: 100 } });
    for (const areaId of [plain.id, randomUUID(), 'x']) expect(await call(gm, 'trap.notice', { areaId })).toEqual({ ok: false, error: 'That trap is not on this map' });
  });
});

describe('a secret door', () => {
  const DOOR = randomUUID();
  const WALL = randomUUID();
  /** On the line between the squares 8 and 9, beside row 10, in a wall across the map. */
  const door = (over: Record<string, unknown> = {}) => ({ id: DOOR, x1: 450, y1: 450, x2: 450, y2: 500, type: 'door-locked', secret: true, findDc: 15, ...over });
  const across = (over: Record<string, unknown> = {}) => toJson([
    { id: WALL, x1: 450, y1: 0, x2: 450, y2: 450, type: 'wall' }, door(over), { id: randomUUID(), x1: 450, y1: 500, x2: 450, y2: 1000, type: 'wall' },
  ]);
  const told = () => of<DoorNoticedEvent>('door.noticed');
  const ask = async () => Object.fromEntries((await call(gm, 'door.notice', { mapId, wallId: DOOR })).characters!.map((c) => [c.name, c]));

  it('is noticed at its DC and not below, from either side, and the door itself hides it from nobody', async () => {
    await setMap({
      wallSegments: toJson([...(across() as object[]), { id: randomUUID(), x1: 600, y1: 400, x2: 600, y2: 550, type: 'wall' }]),
      tokens: toJson([pc('west', 6, 10, 15), pc('east', 9, 10, 14), pc('behind', 14, 10, 20), tok('bandit', 7, 10)]),
    });
    const got = await ask();
    expect(Object.keys(got)).toEqual(['west', 'east', 'behind']);
    expect(got.west).toMatchObject({ passive: 15, notices: true, distanceFt: 10, inSight: true });
    expect(got.east).toMatchObject({ passive: 14, notices: false, distanceFt: 0, inSight: true });
    expect(got.behind).toMatchObject({ notices: true, distanceFt: 25, inSight: false });
  });

  it('is found the easier by one with a sense for doors, a trap is not', async () => {
    const keen = await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Keen', gameSystem: 'FIFTH_EDITION', data: toJson({ characterName: 'Keen', level: 1, stats: { wisdom: { score: 10 } }, skills: { perception: { proficient: false } },
      activeEffects: [{ name: 'Test Delver', source: { kind: 'feature', name: 'Test Delver' }, modifiers: [{ kind: 'knack', does: 'doorSense' }] }] }) } });
    await setMap({ wallSegments: across(), tokens: toJson([tok('keen', 6, 10, { type: 'player', controlledBy: playerId, characterId: keen.id })]) });
    expect((await ask()).keen).toMatchObject({ passive: 15, notices: true });
    const id = await trap({ findDc: 15 }, [5, 10]);
    expect((await call(gm, 'trap.notice', { areaId: id })).characters).toEqual([expect.objectContaining({ passive: 10, notices: false })]);
    await prisma.character.delete({ where: { id: keen.id } });
  });

  it('is judged by the light on the watcher\'s side', async () => {
    await setMap({
      lightingEnabled: true, wallSegments: across(), lights: toJson([{ id: 'l', ...centre(9, 10), brightRadius: 3, dimRadius: 3, color: '#ffffff', enabled: true }]),
      tokens: toJson([pc('west', 6, 10, 20), pc('east', 11, 10, 20)]),
    });
    const got = await ask();
    expect([got.west.light, got.west.notices]).toEqual(['dark', null]);
    expect([got.east.light, got.east.notices]).toEqual(['clear', true]);
  });

  it('is told of on a map without a trap, once for each character, within 30 feet and shut', async () => {
    await setMap({ wallSegments: across(), tokens: toJson([pc('mira', 1, 10, 15), pc('tarn', 1, 11, 14)]) });
    await move('mira', 1, 9);
    expect(told()).toEqual([]); // 35 feet
    await move('mira', 2, 10); // 30 feet
    await until(() => told().length === 1, 'the report');
    expect(told()[0]).toEqual({ mapId, wallId: DOOR, characters: [expect.objectContaining({ tokenId: 'mira', passive: 15, notices: true, distanceFt: 30, inSight: true })] });
    await move('mira', 5, 10);
    await move('tarn', 7, 10);
    expect(told()).toHaveLength(1);
    expect(of('trap.noticed')).toEqual([]);
    expect(of('door.noticed', heard)).toEqual([]);
  });

  it('is not told of open, shown or without a DC to find it', async () => {
    for (const over of [{ type: 'door-open' }, { secret: undefined }, { findDc: undefined }]) {
      await setMap({ wallSegments: across(over) });
      await move('mira', 7, 10);
      await move('mira', 8, 10);
    }
    expect(told()).toEqual([]);
  });

  it('is told of beside a trap, each by its own event', async () => {
    await setMap({ wallSegments: across() });
    const id = await trap();
    await move('mira', 8, 11);
    await until(() => told().length === 1 && of('trap.noticed').length === 1, 'both reports');
    expect(of<TrapNoticedEvent>('trap.noticed')[0].areaId).toBe(id);
  });

  it('answers a wall, a door that is no secret, another map and nonsense alike', async () => {
    await setMap({ wallSegments: across({ secret: undefined }) });
    for (const data of [{ mapId, wallId: WALL }, { mapId, wallId: DOOR }, { mapId, wallId: randomUUID() }, { mapId: randomUUID(), wallId: DOOR }, { mapId, wallId: 'x' }, null]) {
      expect(await call(gm, 'door.notice', data)).toEqual({ ok: false, error: 'That is no secret door on this map' });
    }
  });
});

describe('a report made out of sight', () => {
  /** A wall across the map on the line between the squares 11 and 12, open below row 15; the trap and the door lie west of it. */
  const wall = { id: randomUUID(), x1: 600, y1: 250, x2: 600, y2: 1000, type: 'wall' };
  const DOOR = randomUUID();
  const both = async (over: Record<string, unknown> = {}) => {
    await setMap({ wallSegments: toJson([wall, { id: DOOR, x1: 450, y1: 450, x2: 450, y2: 500, type: 'door-closed', secret: true, findDc: 15 }]), tokens: toJson([pc('mira', 14, 9, 15)]), ...over });
    await trap();
  };
  const said = (event: string) => of<TrapNoticedEvent | DoorNoticedEvent>(event).map((e) => [e.characters[0].notices, e.characters[0].inSight]);
  const settled = async (count: number) => {
    await until(() => said('trap.noticed').length >= count && said('door.noticed').length >= count, 'the reports');
    await sleep(200);
  };

  it('is made once more as it first comes into sight, never a third time, for a trap and a door', async () => {
    await both();
    await move('mira', 13, 9);
    await settled(1);
    // Still behind the wall: nothing new.
    await move('mira', 13, 10);
    for (const event of ['trap.noticed', 'door.noticed']) expect(said(event)).toEqual([[true, false]]);
    await move('mira', 10, 9);
    await settled(2);
    await move('mira', 13, 9);
    await move('mira', 10, 11);
    for (const event of ['trap.noticed', 'door.noticed']) expect(said(event)).toEqual([[true, false], [true, true]]);
  });

  it('made where nobody could say waits for sight too', async () => {
    await both({ lightingEnabled: true });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([pc('mira', 14, 9, null)]) } });
    await move('mira', 13, 9);
    await settled(1);
    await setMap({ globalIllumination: true, tokens: toJson([pc('mira', 13, 9, 15)]) });
    await move('mira', 13, 10);
    for (const event of ['trap.noticed', 'door.noticed']) expect(said(event)).toEqual([[null, false]]);
    await move('mira', 10, 9);
    await settled(2);
    for (const event of ['trap.noticed', 'door.noticed']) expect(said(event)).toEqual([[null, false], [true, true]]);
  });
});

describe('the report as a character passes', () => {
  const told = () => of<TrapNoticedEvent>('trap.noticed');

  it('is told once for each character that ends a move within 30 feet and notices, or may', async () => {
    const id = await trap({}, [20, 10]);
    await move('mira', 13, 10); // 35 feet
    expect(told()).toEqual([]);
    await move('mira', 14, 10); // 30 feet
    await until(() => told().length === 1, 'the report');
    expect(told()[0]).toMatchObject({ areaId: id, mapId, characters: [{ tokenId: 'mira', passive: 15, notices: true, distanceFt: 30 }] });
    await move('mira', 15, 10);
    await move('tarn', 19, 12);
    await until(() => told().length === 2, 'the second character\'s report');
    expect(told()[1].characters[0].tokenId).toBe('tarn');
    await move('bandit', 21, 12);
    expect(told()).toHaveLength(2);
  });

  it('is not told where nobody would notice, of a trap without a DC, a found one or a disabled one', async () => {
    await trap({ detectDc: 16 });
    await trap({ detectDc: null });
    await trap({ hiddenFromPlayers: false });
    await call(gm, 'trap.state', { areaId: await trap(), disabled: true });
    await move('mira', 9, 11);
    expect(told()).toEqual([]);
  });

  it('stays to be told while no DM is there', async () => {
    const id = await trap();
    const cookie = await server.loginAs(gmId);
    gm.disconnect();
    await sleep(200);
    player.emit('token.move.end', { tokenId: 'mira', mapId, x: 8, y: 11 });
    await until(() => of('token.moved', heard).length > 0, 'the player\'s move');
    await sleep(500);
    gm = await server.connectAndAuth(cookie, campaignId);
    gm.onAny((e: string, p: unknown) => { heardGm.push([e, p]); });
    await move('mira', 8, 10);
    await until(() => told().length === 1, 'the report');
    expect(told()[0].areaId).toBe(id);
  });

  it('is told once more where nobody could say and now it notices', async () => {
    await setMap({ lightingEnabled: true });
    await trap();
    await move('mira', 8, 11);
    await until(() => told().length === 1, 'the report');
    expect(told()[0].characters[0].notices).toBeNull();
    await move('mira', 8, 10);
    expect(told()).toHaveLength(1);
    await setMap({ globalIllumination: true });
    await move('mira', 8, 11);
    await until(() => told().length === 2, 'the second report');
    expect(told()[1].characters[0].notices).toBe(true);
    await setMap({ globalIllumination: false });
    await move('mira', 8, 10);
    expect(told()).toHaveLength(2);
  });

  it('reads the map, its walls and the character once, however many traps it does not notice', async () => {
    const reads = async () => {
      const spies = [jest.spyOn(prisma.map, 'findFirst'), jest.spyOn(prisma.activeEffect, 'findMany'), jest.spyOn(prisma.mapArea, 'findMany')];
      await trapsAfterMove(getSocketInstance(), { campaignId, mapId, tokenId: 'mira' });
      const counts = spies.map((s) => s.mock.calls.length);
      spies.forEach((s) => s.mockRestore());
      return counts;
    };
    await trap({ detectDc: 30 });
    const one = await reads();
    for (let i = 0; i < 6; i++) await trap({ detectDc: 30 });
    expect(await reads()).toEqual(one);
    expect(one[0]).toBeGreaterThan(0);
  });

  it('is told of one that may be noticed: a passive nobody can read', async () => {
    await setMap({ tokens: toJson([pc('owlbear', 2, 10, null)]) });
    await trap();
    await move('owlbear', 8, 10);
    await until(() => told().length === 1, 'the report');
    expect(told()[0].characters[0]).toMatchObject({ passive: null, notices: null });
  });
});

describe('found and hidden again', () => {
  it('sends the players the trap as it is found and that it is gone as it is hidden; a disarming nothing', async () => {
    const id = await trap({ magical: true, dispelDc: 13, condition: 'prone', saveAbility: 'dex', saveDc: 17 });
    expect(await call(gm, 'trap.state', { areaId: id, disabled: true })).toMatchObject({ ok: true, disabled: true, hidden: true });
    expect(await call(gm, 'trap.state', { areaId: id, disabled: false })).toMatchObject({ ok: true, disabled: false });
    await sleep(300);
    expect(heard).toEqual([]);
    expect(await call(gm, 'trap.state', { areaId: id, hidden: false })).toMatchObject({ ok: true, hidden: false });
    await until(() => heard.length > 0, 'the trap');
    expect(heard.map(([e]) => e)).toEqual(['area:added']);
    const { area } = heard[0][1] as { area: Record<string, unknown> };
    expect(area).toMatchObject({ id, kind: 'trigger', label: 'Pit', damage: null, damageType: null, saveAbility: null, saveDc: null, onceOnly: true });
    for (const key of ['detectDc', 'disableDc', 'magical', 'dispelDc', 'disabled', 'condition']) expect(area).not.toHaveProperty(key);
    heard = [];
    await call(gm, 'trap.state', { areaId: id, hidden: true });
    await until(() => heard.length > 0, 'the trap gone');
    expect(heard).toEqual([['area:removed', { mapId, areaId: id }]]);
  });

  it('shown and hidden again many times at once, the players hear it in the order it was done and end with what is stored', async () => {
    const id = await trap();
    // Each send asks for the table's map first: that answer takes long for some, as a busy database's would.
    const read = prisma.campaign.findUnique.bind(prisma.campaign);
    let n = 0;
    const slow = jest.spyOn(prisma.campaign, 'findUnique').mockImplementation((async (args: Parameters<typeof read>[0]) => {
      if (args.select?.currentMapId && Object.keys(args.select).length === 1) await sleep(n++ % 3 === 1 ? 150 : 0);
      return read(args);
    }) as never);
    try {
      await Promise.all(Array.from({ length: 12 }, (_, i) => call(gm, 'trap.state', { areaId: id, hidden: i % 2 === 1 })));
      await sleep(500);
    } finally { slow.mockRestore(); }
    const told = heard.map(([e]) => e).filter((e) => e === 'area:added' || e === 'area:removed');
    expect(told.length).toBeGreaterThan(1);
    // Each one other than the last, the first an adding: never gone before it came, never twice.
    expect(told).toEqual(told.map((_, i) => (i % 2 ? 'area:removed' : 'area:added')));
    expect(told.at(-1)).toBe((await stored(id))!.hiddenFromPlayers ? 'area:removed' : 'area:added');
  });

  it('leaves out the spell and the rounds, and keeps its rules from one who placed it as a DM and is none now', async () => {
    const id = await trap({ spellId: 'fire-trap', remainingRounds: 9, hiddenFromPlayers: false, onceOnly: true });
    await prisma.mapArea.update({ where: { id }, data: { authorId: playerId } });
    const [area] = await areasFor(mapId, 'PLAYER', playerId);
    expect(area).toMatchObject({ id, spellId: null, remainingRounds: null, damage: null });
    // A glyph as a player places one keeps what they gave it.
    await prisma.mapArea.update({ where: { id }, data: { detectDc: null, disableDc: null } });
    expect((await areasFor(mapId, 'PLAYER', playerId))[0]).toMatchObject({ damage: '2d10', spellId: 'fire-trap' });
    expect((await areasFor(mapId, 'PLAYER', gmId))[0]).toMatchObject({ damage: null, spellId: null });
    // Nor do they learn that the DM disabled it.
    const [before] = await areasFor(mapId, 'PLAYER', playerId);
    await prisma.mapArea.update({ where: { id }, data: { disabled: true } });
    expect((await areasFor(mapId, 'PLAYER', playerId))[0]).toEqual(before);
  });

  it('shows one placed for the DM alone to the players too', async () => {
    const id = await trap({ audience: 'GM', hiddenFromPlayers: false });
    await call(gm, 'trap.state', { areaId: id, hidden: false });
    await until(() => heard.some(([e]) => e === 'area:added'), 'the trap');
    expect((await areasFor(mapId, 'PLAYER', playerId)).map((a) => a.id)).toEqual([id]);
  });
});

describe('disarming', () => {
  const disarm = (areaId: string, total: number, over: Record<string, unknown> = {}) => call(gm, 'trap.disarm', { areaId, tokenId: 'mira', total, how: 'tools', ...over });
  const fired = () => of<TriggerFiredEvent>('trigger.fired');

  it('at the DC it is disabled and nothing sets it off any more, until it is armed again', async () => {
    const doorId = randomUUID();
    const door = (type: string) => ({ id: doorId, x1: 450, y1: 450, x2: 450, y2: 550, type });
    await setMap({ wallSegments: toJson([door('door-closed')]) });
    const id = await trap();
    const onDoor = await trap({ triggerOn: 'door', triggerDoorId: doorId }, [10, 9]);
    for (const areaId of [id, onDoor]) expect(await disarm(areaId, 15, { setsOff: true })).toMatchObject({ ok: true, disabled: true, setOff: false });
    await move('bandit', 10, 10);
    gm.emit('wall:update', { mapId, segment: door('door-open') });
    await sleep(500);
    expect(await call(gm, 'trigger.fire', { mapId, areaId: id, tokenId: 'mira' })).toEqual({ ok: false, error: 'That trap is disabled. Arm it first.' });
    expect(await disarm(id, 20)).toEqual({ ok: false, error: 'This trap is disabled already' });
    expect(fired()).toEqual([]);
    expect(heard.filter(([e]) => e.startsWith('area'))).toEqual([]);
    await call(gm, 'trap.state', { areaId: id, disabled: false });
    await move('bandit', 12, 10);
    await move('bandit', 10, 10);
    await until(() => fired().length === 1, 'the trap armed again');
  });

  it('below it, it stays armed, and goes off at the creature only where the DM says so', async () => {
    const id = await trap();
    expect(await disarm(id, 14)).toMatchObject({ ok: true, disabled: false, setOff: false });
    expect(fired()).toEqual([]);
    expect(await disarm(id, 14, { setsOff: true })).toMatchObject({ ok: true, disabled: false, setOff: true });
    expect(fired().map((c) => [c.areaId, c.tokenId])).toEqual([[id, 'mira']]);
    expect((await stored(id))?.disabled).toBe(false);
  });

  it('sets a trap that stays off once for a request sent again, though telling of it failed', async () => {
    const id = await trap({ onceOnly: false });
    const requestId = randomUUID();
    const failing = jest.spyOn(mapAreas, 'resendAreas').mockRejectedValueOnce(new Error('no connection'));
    try {
      const first = await disarm(id, 14, { setsOff: true, requestId });
      expect(first).toMatchObject({ ok: true, setOff: true });
      expect(await disarm(id, 14, { setsOff: true, requestId })).toEqual({ ...first, repeated: true });
    } finally { failing.mockRestore(); }
    expect(await prisma.triggerCard.count({ where: { area: { path: ['id'], equals: id } } })).toBe(1);
  });

  it('two failures at once set a once-only trap off once; a success beside a failure never lets both stand', async () => {
    const id = await trap({ onceOnly: true });
    const answers = await Promise.all([disarm(id, 14, { setsOff: true }), disarm(id, 14, { setsOff: true })]);
    expect(answers.filter((a) => a.ok)).toHaveLength(1);
    expect(answers.find((a) => !a.ok)?.error).toBe('That trap is not on this map');
    expect(fired()).toHaveLength(1);
    const second = await trap({ onceOnly: true });
    const [good, bad] = await Promise.all([disarm(second, 15), disarm(second, 14, { setsOff: true })]);
    expect([good.ok, bad.ok].filter(Boolean)).toHaveLength(1);
    expect(fired()).toHaveLength(bad.ok ? 2 : 1);
  });

  it('Arcana serves for a magic trap at the same DC, a dispelling has its own; without a DC the DM sets the state', async () => {
    const plain = await trap();
    expect(await disarm(plain, 20, { how: 'arcana' })).toMatchObject({ ok: false });
    expect(await disarm(plain, 20, { how: 'dispel' })).toMatchObject({ ok: false });
    const magic = await trap({ magical: true, dispelDc: 19 });
    expect(await disarm(magic, 18, { how: 'dispel' })).toMatchObject({ ok: true, disabled: false });
    expect(await disarm(magic, 15, { how: 'arcana' })).toMatchObject({ ok: true, disabled: true });
    const other = await trap({ magical: true, dispelDc: 19, disableDc: null });
    expect(await disarm(other, 30)).toMatchObject({ ok: false, error: 'This trap has no DC to disarm it: mark it disabled instead' });
    expect(await disarm(other, 19, { how: 'dispel' })).toMatchObject({ ok: true, disabled: true });
    expect(await disarm(magic, 15, { tokenId: 'nobody' })).toEqual({ ok: false, error: 'That creature is not on this map' });
  });
});

describe('Find Traps', () => {
  it('senses the armed traps within 120 feet with no wall between, hidden glyphs among them, and names their nature alone', async () => {
    await setMap({ wallSegments: toJson([{ id: 'w', x1: 0, y1: 250, x2: 2000, y2: 250, type: 'wall' }]) });
    const pit = await trap();
    const near = await trap({ damage: null, damageType: null, magical: true, detectDc: null }, [32, 10]); // 120 feet
    await trap({ damageType: 'cold' }, [33, 10]); // 125 feet
    await trap({ damageType: 'acid' }, [8, 18]); // behind the wall
    await call(gm, 'trap.state', { areaId: await trap({ damageType: 'fire' }), disabled: true });
    const got = await call(gm, 'trap.sense', { tokenId: 'mira' });
    expect(got.traps).toEqual([{ areaId: pit, nature: 'piercing damage', distanceFt: 10 }, { areaId: near, nature: 'magic', distanceFt: 120 }]);
    expect(got.line).toBe('You sense the presence of a trap: magic, piercing damage.');
    expect(heard).toEqual([]);
  });
});

describe('what a trap may be', () => {
  const { x, y } = centre(10, 10);
  const base = { shape: 'cube', sizeFt: 5, anchorX: x, anchorY: y };
  it('its fields are a trigger\'s alone, a dispel DC a magical one\'s, and none come from a player', async () => {
    const add = (socket: ClientSocket, area: object) => call(socket, 'area:add', { mapId, area: { ...base, ...area } });
    for (const field of [{ detectDc: 10 }, { disableDc: 10 }, { magical: false }, { disabled: true }]) expect(await add(gm, field)).toEqual({ ok: false, error: 'Only a trigger has trigger fields' });
    expect(await add(gm, { kind: 'trigger', dispelDc: 10 })).toMatchObject({ ok: false, error: 'Only a magical trap has a DC to dispel it' });
    for (const dc of [0, 31, 1.5]) expect(await add(gm, { kind: 'trigger', detectDc: dc })).toMatchObject({ ok: false, error: 'A trap\'s DC is a whole number from 1 to 30' });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersMayDraw: true } });
    expect(await add(player, { kind: 'trigger', hiddenFromPlayers: true, detectDc: 15 })).toMatchObject({ ok: false, error: 'Only the DM can say how hard a trap is to find and disarm' });
    expect(await add(player, { kind: 'trigger', hiddenFromPlayers: true })).toMatchObject({ ok: true });
  });

  it('goes into an archive and back, and one from before loads as an armed trigger without a DC', async () => {
    const row = (await stored(await trap({ magical: true, dispelDc: 19 })))!;
    await prisma.mapArea.update({ where: { id: row.id }, data: { disabled: true } });
    const { share: _share, ...entry } = JSON.parse(JSON.stringify(areaForArchive((await stored(row.id))!, gmId))) as Record<string, unknown>;
    expect(NewAreaSchema.parse(entry)).toMatchObject({ detectDc: 15, disableDc: 15, magical: true, dispelDc: 19, disabled: true });
    for (const key of ['detectDc', 'disableDc', 'magical', 'dispelDc', 'disabled']) delete entry[key];
    expect(NewAreaSchema.parse(entry)).toMatchObject({ kind: 'trigger', damage: '2d10', detectDc: null, disableDc: null, magical: null, dispelDc: null, disabled: false });
  });
});
