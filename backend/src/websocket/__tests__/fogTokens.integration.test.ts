// Added for Mistwarden on 2026-12-26.
/**
 * A creature under a map's painted fog is not sent to a player (services/fogCover.ts), whoever changes the fog or moves the
 * creature and by whichever way. `page` is what a member's page holds, worked out from what it was sent; after every change it is
 * what opening the map would give, and a page that nothing changed for was sent nothing.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { mapSends, SEND_TURN } from '../../utils/mapTokens';
import { toJson } from '../../utils/prisma-json';
import { clearState, setState, type CombatantEntry } from '../initiativeState';
import { emitToSheetHpReaders } from '../../services/sheetHp';
import type { EffectView } from '../../services/effects';
import * as areaZones from '../../services/areaZones';
import { endForm, endTokenFormsWithoutRow, turnCharacter, turnToken, type FormPlan, type FormSubject } from '../../services/transform';
import { spellRule, transformSpell } from '../../utils/rules/transform';
import { WEREBEAR } from '../../__tests__/helpers/srdCreatures';

jest.setTimeout(40000);

const runId = randomUUID().slice(0, 8);
type Who = 'gm' | 'alice' | 'bob' | 'cleo' | 'dan' | 'spec';
const WHO: Who[] = ['gm', 'alice', 'bob', 'cleo', 'dan', 'spec'];
const MEMBERS = WHO.filter((w) => w !== 'gm');
type Tok = Record<string, unknown> & { id: string; position: { x: number; y: number } };
type Sent = { mapId: string; tokens?: { appeared: Tok[]; gone: string[] } };

let server: WsTestServer;
let rest: ReturnType<typeof request.agent>;
let url: string, campaignId: string, mapId: string, aliceId: string, wardenId: string;
const ids = {} as Record<Who, string>;
const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
const sockets = {} as Record<Who, ClientSocket>;
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], alice: [], bob: [], cleo: [], dan: [], spec: [] };
const page = {} as Record<Who, Map<string, Tok>>;

const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[], showHpBar: false };
const npc = (id: string, x: number, y: number, more: object = {}): Tok => ({ ...base, id, name: id, position: { x, y }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 20, max: 20, temp: 0 }, ...more });
const tokens = (): Tok[] => [
  npc('pc', 1, 1, { name: 'Aldra', characterId: aliceId, controlledBy: ids.alice, type: 'player', disposition: null, hp: null }),
  npc('hound', 9, 9, { controlledBy: ids.bob }),
  npc('orc', 5, 1), npc('warden', 5, 5, { characterId: wardenId, hp: null, showHpBar: true }), npc('lurker', 15, 1, { visible: false }),
];
const cell = (x: number, y: number) => (19 - y) * 20 + x;
/** The painted fog over these squares alone. */
const fogOver = (...under: Array<[number, number]>) => {
  const covered = new Set(under.map(([x, y]) => cell(x, y)));
  return { fogEnabled: true, fogData: toJson({ fogCols: 20, fogRows: 20, cellPx: 50, revealed: Array.from({ length: 400 }, (_, i) => !covered.has(i)) }) };
};
const combatant = (tokenId: string): CombatantEntry => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc', disposition: null, characterId: null });

const all = <T>(who: Who, event: string) => heard[who].filter(([e]) => e === event).map(([, p]) => p as T);
async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 30));
  }
  throw new Error(`timed out waiting for ${what}`);
}
const quiet = () => new Promise((resolve) => setTimeout(resolve, 400));
/** What a page makes of an event, as MapCanvas.tsx does. */
function take(who: Who, event: string, payload: unknown): void {
  const p = payload as Sent & { mapData?: { tokens: Tok[] }; token?: Tok; tokenId?: string; x?: number; y?: number };
  if (event === 'map.changed') page[who] = new Map(p.mapData!.tokens.map((t) => [t.id, t]));
  if (event === 'fog:cells') {
    for (const t of p.tokens?.appeared ?? []) page[who].set(t.id, t);
    for (const id of p.tokens?.gone ?? []) page[who].delete(id);
  }
  if (event === 'token:appeared') page[who].set(p.token!.id, p.token!);
  if (event === 'token:disappeared') page[who].delete(p.tokenId!);
  const held = event === 'token.moved' && page[who].get(p.tokenId!);
  if (held) page[who].set(held.id, { ...held, position: { x: p.x!, y: p.y! } });
}
const placed = (list: Iterable<Tok>) => [...list].map((t) => `${t.id}@${t.position.x},${t.position.y}`).sort();
const opened = async (who: Who) => ((await agents[who].get(url)).body as { map: { tokens: Tok[] } }).map.tokens;
/** Every page holds what opening the map gives. */
const inStep = async () => { for (const who of WHO) expect({ who, holds: placed(page[who].values()) }).toEqual({ who, holds: placed(await opened(who)) }); };
const holds = (id: string) => MEMBERS.filter((who) => page[who].has(id));

async function lay(list: Tok[], map: Prisma.MapUpdateInput): Promise<void> {
  await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false, globalIllumination: false, wallSegments: toJson([]), lights: toJson([]), ...map, tokens: toJson(list) } });
  await quiet();
  for (const who of WHO) {
    page[who] = new Map((await opened(who)).map((t) => [t.id, t]));
    heard[who] = [];
  }
}
/** Do it, and wait until the GM hears `event` and the rest has settled. */
async function after(act: () => unknown, event: string): Promise<void> {
  for (const who of WHO) heard[who] = [];
  await act();
  await until(() => all('gm', event).length > 0, event);
  await quiet();
}
const paint = (operation: object) => after(() => sockets.gm.emit('fog:operation', { mapId, operation }), 'fog:updated');
const hide = (...at: Array<[number, number]>) => paint({ op: 'hide', cells: at.map(([x, y]) => cell(x, y)) });
const reveal = (...at: Array<[number, number]>) => paint({ op: 'reveal', cells: at.map(([x, y]) => cell(x, y)) });
const drop = (who: Who, tokenId: string, x: number, y: number) => after(() => {
  sockets[who].emit('token.move.start', { tokenId, mapId });
  sockets[who].emit('token.move.end', { tokenId, mapId, x, y });
}, 'token.moved');
/** What tells a page of its tokens, by name. */
const TOKEN_EVENTS = new Set(['map.changed', 'fog:cells', 'token:appeared', 'token:disappeared', 'token.moved', 'token.move.start']);
const tokenEvents = (who: Who) => heard[who].map(([e]) => e).filter((e) => TOKEN_EVENTS.has(e));

beforeAll(async () => {
  for (const who of WHO) ids[who] = (await createTestUser({ email: `fogtok-${who}-${runId}@test.mistwarden.local`, displayName: `Fog ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Fog ${runId}`, ownerId: ids.gm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  const make = async (userId: string, name: string, isNpc = false) => (await prisma.character.create({ data: { userId, campaignId, name, gameSystem: 'FIFTH_EDITION', npc: isNpc, data: toJson({ level: 5, hp: { maximum: 30, current: 30, temporary: 0 } }) } })).id;
  aliceId = await make(ids.alice, 'Aldra');
  wardenId = await make(ids.gm, 'Orvane Thistle', true);
  await prisma.campaignMembership.createMany({
    data: WHO.map((who) => ({ userId: ids[who], campaignId, role: who === 'gm' ? 'GM' as const : who === 'spec' ? 'SPECTATOR' as const : 'PLAYER' as const, characterIds: who === 'alice' ? [aliceId] : [] })),
  });
  mapId = (await prisma.map.create({
    data: { campaignId, name: 'Hall', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 20, height: 20, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson(tokens()) },
  })).id;
  url = `/api/campaigns/${campaignId}/maps/${mapId}`;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  for (const who of WHO) {
    agents[who] = request.agent(createTestApp());
    const { email } = await prisma.user.findUniqueOrThrow({ where: { id: ids[who] }, select: { email: true } });
    expect((await agents[who].post('/api/auth/login').send({ email, password: TEST_PASSWORD })).status).toBe(200);
    sockets[who] = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
    page[who] = new Map();
    sockets[who].onAny((event: string, payload: unknown) => { heard[who].push([event, payload]); take(who, event, payload); });
  }
  rest = agents.gm;
});

afterAll(async () => {
  for (const s of Object.values(sockets)) s?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
});

beforeEach(async () => {
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.mapArea.deleteMany({ where: { mapId } });
});

describe('a change of the fog', () => {
  it.each([
    ['the brush', () => hide([5, 1]), () => reveal([5, 1])],
    ['hide all and reveal all', () => paint({ op: 'hide_all' }), () => paint({ op: 'reveal_all' })],
    ['a rectangle', () => hide([4, 0], [5, 0], [4, 1], [5, 1]), () => reveal([4, 0], [5, 0], [4, 1], [5, 1])],
    ['a fog operation over REST', () => after(() => rest.post(`${url}/fog/operation`).send({ op: 'hide', cells: [cell(5, 1)] }), 'fog:updated'), () => after(() => rest.post(`${url}/fog/operation`).send({ op: 'reveal', cells: [cell(5, 1)] }), 'fog:updated')],
  ])('%s takes the creature from every page and brings it back, in one message with the squares', async (_, cover, lift) => {
    await lay(tokens(), fogOver());
    await cover();
    expect(holds('orc')).toEqual([]);
    for (const who of MEMBERS) {
      expect(tokenEvents(who)).toEqual(['fog:cells']);
      expect(all<Sent>(who, 'fog:cells')[0].tokens).toMatchObject({ appeared: [], gone: expect.arrayContaining(['orc']) });
    }
    await inStep();
    await lift();
    expect(holds('orc')).toEqual(MEMBERS);
    for (const who of MEMBERS) expect(tokenEvents(who)).toEqual(['fog:cells']);
    await inStep();
  });

  it('leaves whose own it is with it, and says nothing of one hidden by hand', async () => {
    await lay(tokens(), fogOver());
    await hide([9, 9], [1, 1], [15, 1]);
    expect(holds('hound')).toEqual(['bob']);
    expect(holds('pc')).toEqual(['alice']);
    for (const who of MEMBERS) expect(JSON.stringify(heard[who])).not.toContain('lurker');
    await inStep();
    await reveal([15, 1]);
    for (const who of MEMBERS) expect(all<Sent>(who, 'fog:cells').map((f) => f.tokens)).toEqual([undefined]);
  });

  it('sends the players nothing for a stroke that changes no square', async () => {
    await lay(tokens(), fogOver([5, 1]));
    await hide([5, 1]);
    for (const who of MEMBERS) expect(heard[who]).toEqual([]);
  });

  it('switched on and off over REST sends the map before its flag', async () => {
    await lay(tokens(), { ...fogOver([5, 1]), fogEnabled: false });
    expect(holds('orc')).toEqual(MEMBERS);
    for (const fogEnabled of [true, false]) {
      await after(() => rest.put(url).send({ fogEnabled }), 'map:settings:updated');
      expect(holds('orc')).toEqual(fogEnabled ? [] : MEMBERS);
      for (const who of MEMBERS) {
        const [map, flag] = ['map.changed', 'map:settings:updated'].map((e) => heard[who].findIndex(([name]) => name === e));
        expect(map).toBeGreaterThanOrEqual(0);
        expect(map).toBeLessThan(flag);
      }
      await inStep();
    }
  });

  it('goes to a page before anything that names the creature: the order, its sheet\'s hit points, an area that follows it', async () => {
    await lay(tokens(), fogOver([5, 5]));
    await prisma.mapArea.create({ data: { mapId, authorId: ids.gm, kind: 'area', shape: 'sphere', anchorX: 275, anchorY: 725, sizeFt: 10, exact: true, element: 'none', effect: 'slowed', audience: 'ALL', followTokenId: 'warden' } as Prisma.MapAreaUncheckedCreateInput });
    setState(campaignId, { active: true, round: 1, currentTokenId: 'warden', turnId: randomUUID(), combatants: [combatant('warden'), combatant('pc')] });
    await reveal([5, 5]);
    for (const who of MEMBERS) {
      const events = heard[who].map(([e]) => e);
      expect(events[0]).toBe('fog:cells');
      expect(events).toEqual(expect.arrayContaining(['initiative.state', 'areas:state', 'character.hp.updated']));
      expect(all<{ currentTokenId: string | null }>(who, 'initiative.state').at(-1)!.currentTokenId).toBe('warden');
    }
    await hide([5, 5]);
    for (const who of MEMBERS) {
      expect(heard[who][0][0]).toBe('fog:cells');
      const order = all<{ currentTokenId: string | null; combatants: Array<{ tokenId: string }> }>(who, 'initiative.state').at(-1)!;
      expect([order.currentTokenId, order.combatants.map((c) => c.tokenId)]).toEqual([null, ['pc']]);
      expect(all<{ areas: unknown[] }>(who, 'areas:state').at(-1)!.areas).toEqual([]);
      expect(all<{ hp: unknown }>(who, 'character.hp.updated').map((h) => h.hp)).toEqual([null]);
    }
    // Whom it does not concern hears nothing more: a hidden creature's square opened.
    setState(campaignId, { active: true, round: 1, currentTokenId: 'pc', turnId: randomUUID(), combatants: [combatant('lurker'), combatant('pc')] });
    await hide([15, 1]);
    for (const who of MEMBERS) expect(heard[who].map(([e]) => e)).toEqual(['fog:cells']);
  });

  it('takes the light a creature carries with it, and what stood in that light', async () => {
    // Dark but for the orc's torch, which the warden stands in; everybody but the GM looks from Alice's and Bob's creatures.
    const torch = { enabled: true, brightRadius: 6, dimRadius: 0, color: '#ffffff' };
    await lay(tokens().map((t) => (t.id === 'orc' ? { ...t, position: { x: 3, y: 1 }, light: torch } : t.id === 'warden' ? { ...t, position: { x: 4, y: 1 } } : t)), { ...fogOver(), lightingEnabled: true });
    expect([page.alice.has('orc'), page.alice.has('warden')]).toEqual([true, true]);
    await hide([3, 1]);
    expect(all<Sent>('alice', 'fog:cells')[0].tokens!.gone.sort()).toEqual(['orc', 'warden']);
    await inStep();
    await reveal([3, 1]);
    expect([page.alice.has('orc'), page.alice.has('warden')]).toEqual([true, true]);
    await inStep();
  });

  it.each([['darkness', 'magicalDarkness'], ['a fog cloud', 'heavilyObscured']] as const)('does not show a creature that goes in %s of its own as the fog over it is lifted, nor who stands in it', async (_, effect) => {
    const near = tokens().map((t) => (t.id === 'warden' ? { ...t, position: { x: 6, y: 1 } } : t));
    const lit = { lightingEnabled: true, globalIllumination: true };
    const area = { mapId, authorId: ids.gm, kind: 'area', shape: 'sphere', anchorX: 275, anchorY: 925, sizeFt: 15, exact: true, element: 'none', effect, audience: 'ALL', followTokenId: 'orc' } as Prisma.MapAreaUncheckedCreateInput;
    // Seen without it, so that its absence below is the area's doing.
    await lay(near, { ...fogOver(), ...lit });
    expect([page.alice.has('orc'), page.alice.has('warden')]).toEqual([true, true]);
    await prisma.mapArea.create({ data: area });
    const covered: Array<[number, number]> = [[5, 1], [6, 1]];
    for (const [cover, lift] of [
      [() => hide(...covered), () => reveal(...covered)],
      [() => paint({ op: 'hide_all' }), () => paint({ op: 'reveal_all' })],
      // Undo of a stroke that hid the bearer alone, as the DM's page sends it.
      [() => hide([5, 1]), () => reveal([5, 1])],
    ]) {
      await lay(near, { ...fogOver(), ...lit });
      await cover();
      await inStep();
      await lift();
      for (const who of MEMBERS) {
        expect([who, page[who].has('orc'), page[who].has('warden')]).toEqual([who, false, false]);
        expect(JSON.stringify(all<Sent>(who, 'fog:cells').flatMap((f) => f.tokens?.appeared ?? []))).not.toMatch(/"orc"|"warden"/);
      }
      await inStep();
    }
  });

  it('names a mount to its rider\'s page only while the mount is sent', async () => {
    await lay(tokens().map((t) => (t.id === 'pc' ? { ...t, mountedOn: 'orc', position: { x: 5, y: 1 } } : t)), fogOver());
    expect(page.alice.get('pc')!.mountedOn).toBe('orc');
    await hide([5, 1]);
    expect(page.alice.get('pc')!.mountedOn ?? null).toBeNull();
    expect(page.alice.has('orc')).toBe(false);
    await reveal([5, 1]);
    expect(page.alice.get('pc')!.mountedOn).toBe('orc');
    await inStep();
  });

  it('costs one message a member at most, with a hundred tokens and six members, and none where nothing changed', async () => {
    const crowd = Array.from({ length: 100 }, (_, i) => npc(`c${i}`, i % 20, 10 + Math.floor(i / 20)));
    await lay(crowd, fogOver());
    const queries = jest.spyOn(prisma.character, 'findMany');
    await hide(...crowd.slice(0, 60).map((t): [number, number] => [t.position.x, t.position.y]));
    for (const who of MEMBERS) {
      expect(heard[who].map(([e]) => e)).toEqual(['fog:cells']);
      expect(all<Sent>(who, 'fog:cells')[0].tokens!.gone).toHaveLength(60);
    }
    // Read for the whole table at once, not by member or token.
    expect(queries.mock.calls.length).toBeLessThan(10);
    queries.mockRestore();
    await hide([0, 10]);
    for (const who of MEMBERS) expect(heard[who]).toEqual([]);
    await inStep();
  });

  it('keeps up with a fast brush on a lit map: twenty strokes in two seconds, a hundred tokens, six members', async () => {
    const torch = { enabled: true, brightRadius: 4, dimRadius: 8, color: '#ffffff' };
    const eyes = (['alice', 'bob', 'cleo', 'dan'] as const).map((who, i) => npc(`eye${i}`, 2 + 5 * i, 2, { controlledBy: ids[who], type: 'player', light: torch }));
    const crowd = Array.from({ length: 96 }, (_, i) => npc(`c${i}`, i % 20, 3 + Math.floor(i / 20)));
    const walls = Array.from({ length: 40 }, (_, i) => ({ id: randomUUID(), x1: (i % 10) * 100, y1: 300 + Math.floor(i / 10) * 150, x2: (i % 10) * 100 + 60, y2: 300 + Math.floor(i / 10) * 150, type: 'wall' }));
    await lay([...eyes, ...crowd], { ...fogOver(), lightingEnabled: true, wallSegments: toJson(walls) });
    setState(campaignId, { active: true, round: 1, currentTokenId: 'eye0', turnId: randomUUID(), combatants: [...eyes, ...crowd.slice(0, 20)].map((t) => combatant(t.id)) });
    const began = Date.now();
    for (let i = 0; i < 20; i++) {
      const cells = Array.from({ length: 5 }, (_, k) => cell((i * 5 + k) % 20, 3 + Math.floor(i / 4)));
      sockets.gm.emit('fog:operation', { mapId, operation: { op: 'hide', cells } });
      await new Promise((r) => setTimeout(r, 105));
    }
    const sent = Date.now() - began;
    await until(() => MEMBERS.every((who) => all(who, 'fog:cells').length === 20), 'the last stroke');
    const done = Date.now() - began;
    process.stdout.write(`twenty strokes sent in ${sent} ms, the last one on every page after ${done} ms\n`);
    // Never a line that grows: the last stroke is out soon after it was painted.
    expect(done - sent).toBeLessThan(3000);
    await quiet(); await quiet();
    await inStep();
  });

  it('and moves crossing each other leave every page with what the map holds', async () => {
    await lay(tokens(), fogOver());
    for (const who of WHO) heard[who] = [];
    for (let i = 0; i < 12; i++) {
      sockets.gm.emit('fog:operation', { mapId, operation: { op: i % 2 ? 'reveal' : 'hide', cells: [cell(5, 1), cell(5, 5)] } });
      sockets.gm.emit('token.move.end', { tokenId: 'orc', mapId, x: 5 + (i % 3), y: 1 });
      if (i % 4 === 0) void rest.put(`${url}/tokens/warden`).send({ position: { x: 5, y: 5 + (i % 2) } }).then(() => undefined);
    }
    await until(() => all('gm', 'fog:updated').length > 0 && all('gm', 'token.moved').length >= 12, 'the last move');
    await quiet(); await quiet();
    await inStep();
  });
});

describe('a creature that crosses the edge of the fog', () => {
  it('disappears for exactly who had it and appears for exactly who had not, by a drop', async () => {
    await lay(tokens(), fogOver([6, 1], [7, 1]));
    await drop('gm', 'orc', 6, 1);
    for (const who of MEMBERS) expect(tokenEvents(who)).toEqual(['token.move.start', 'token:disappeared']);
    await inStep();
    // Within the fog: nobody hears that anything moved.
    await drop('gm', 'orc', 7, 1);
    for (const who of MEMBERS) expect(heard[who]).toEqual([]);
    await drop('gm', 'orc', 8, 1);
    for (const who of MEMBERS) expect(tokenEvents(who)).toContain('token:appeared');
    await inStep();
  });

  it('by its own player: theirs stays, and the others lose and gain it', async () => {
    await lay(tokens(), fogOver([10, 9]));
    await drop('bob', 'hound', 10, 9);
    expect(holds('hound')).toEqual(['bob']);
    await inStep();
    await drop('bob', 'hound', 11, 9);
    expect(holds('hound')).toEqual(MEMBERS);
    await inStep();
  });

  it('over REST, moved or resized, the map goes first', async () => {
    await lay(tokens(), fogOver([6, 1], [6, 2], [5, 2]));
    setState(campaignId, { active: true, round: 1, currentTokenId: 'pc', turnId: randomUUID(), combatants: [combatant('orc'), combatant('pc')] });
    const names = (who: Who) => heard[who].findIndex(([e, p]) => e !== 'map.changed' && JSON.stringify(p).includes('"orc"'));
    const put = (body: object) => after(async () => { expect((await rest.put(`${url}/tokens/orc`).send(body)).status).toBe(200); }, 'map.changed');
    await put({ position: { x: 6, y: 1 } });
    expect(holds('orc')).toEqual([]);
    await inStep();
    await put({ position: { x: 5, y: 1 } });
    for (const who of MEMBERS) expect(heard[who].findIndex(([e]) => e === 'map.changed')).toBeLessThan(names(who));
    expect(holds('orc')).toEqual(MEMBERS);
    // Three squares wide, its middle square is another: (6, 2), under the fog.
    await put({ size: { width: 3, height: 3 } });
    expect(holds('orc')).toEqual([]);
    for (const who of MEMBERS) expect(all<{ combatants: Array<{ tokenId: string }> }>(who, 'initiative.state').at(-1)!.combatants.map((c) => c.tokenId)).toEqual(['pc']);
    await inStep();
  });

  it('is followed frame by frame while it is carried, by the fog as it is then', async () => {
    await lay(tokens(), fogOver([6, 1]));
    const frame = async (x: number) => { sockets.gm.emit('token.move', { tokenId: 'orc', mapId, x, y: 1 }); await new Promise((r) => setTimeout(r, 120)); };
    sockets.gm.emit('token.move.start', { tokenId: 'orc', mapId });
    await frame(5);
    await frame(6);
    expect(holds('orc')).toEqual([]);
    await frame(7);
    expect(placed(page.alice.values())).toContain('orc@7,1');
    // Painted meanwhile where it is held: the next frame takes it.
    sockets.gm.emit('fog:operation', { mapId, operation: { op: 'hide', cells: [cell(7, 1)] } });
    await until(() => MEMBERS.every((who) => all(who, 'fog:cells').length === 1), 'the fog');
    await frame(7);
    expect(holds('orc')).toEqual([]);
    // Its own square covered and the one it is held over open: the page has it there.
    sockets.gm.emit('fog:operation', { mapId, operation: { op: 'hide', cells: [cell(5, 1)] } });
    await until(() => MEMBERS.every((who) => all(who, 'fog:cells').length === 2), 'the fog');
    await frame(8);
    expect(placed(page.alice.values())).toContain('orc@8,1');
    sockets.gm.emit('token.move.end', { tokenId: 'orc', mapId, x: 6, y: 1 });
    await quiet();
    expect(holds('orc')).toEqual([]);
    await inStep();
  });

  it('is put down with no further frame after the fog changed under the hold: no page keeps it where it stood', async () => {
    // Under the fog where it stands and where it is held, so no page has it; then its own square is opened, and it is dropped under the fog.
    await lay(tokens(), fogOver([5, 1], [6, 1], [7, 1]));
    sockets.gm.emit('token.move.start', { tokenId: 'orc', mapId });
    sockets.gm.emit('token.move', { tokenId: 'orc', mapId, x: 6, y: 1 });
    await quiet();
    expect(holds('orc')).toEqual([]);
    await reveal([5, 1]);
    expect(holds('orc')).toEqual(MEMBERS);
    await after(() => sockets.gm.emit('token.move.end', { tokenId: 'orc', mapId, x: 7, y: 1 }), 'token.moved');
    expect(holds('orc')).toEqual([]);
    await inStep();
    // The other way: held in the open where every page has it, its own square covered, and dropped in the open.
    await lay(tokens(), fogOver());
    sockets.gm.emit('token.move.start', { tokenId: 'orc', mapId });
    sockets.gm.emit('token.move', { tokenId: 'orc', mapId, x: 6, y: 1 });
    await quiet();
    await hide([5, 1]);
    await after(() => sockets.gm.emit('token.move.end', { tokenId: 'orc', mapId, x: 7, y: 1 }), 'token.moved');
    expect(holds('orc')).toEqual(MEMBERS);
    await inStep();
  });

  it('takes the effects on it along, for the page that asks again', async () => {
    await lay(tokens(), fogOver());
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'orc', appliedById: ids.gm, effect: { name: 'Dazed', source: { kind: 'spell', name: 'Dazed' }, modifiers: [] } } });
    const rows = async () => {
      heard.alice = [];
      sockets.alice.emit('effects.request_state');
      await until(() => all('alice', 'effects.state').length > 0, 'the effects');
      return all<{ effects: EffectView[] }>('alice', 'effects.state').at(-1)!.effects.length;
    };
    expect(await rows()).toBe(1);
    await hide([5, 1]);
    expect(await rows()).toBe(0);
  });
});

describe('the party under the fog', () => {
  /** Who of the order each member is told, by name. */
  const order = (who: Who) => all<{ combatants: Array<{ tokenId: string; name: string }> }>(who, 'initiative.state').at(-1)!.combatants.map((c) => c.name).sort();

  // `null`: a sheet from before the mark, the GM's own (services/sides.ts characterSheets).
  it.each([true, null])('keeps its place in the order, its name and its open rolls for everyone; only its token goes, and a villain with a sheet (npc: %s) stays covered', async (mark) => {
    await prisma.character.update({ where: { id: wardenId }, data: { npc: mark } });
    // Placed as the app places every sheet, as a player's kind of token with no disposition: the villain by its sheet's mark alone.
    const villain = npc('warden', 5, 5, { name: 'Orvane', characterId: wardenId, type: 'player', disposition: null, hp: null });
    await lay([...tokens().filter((t) => t.id !== 'warden'), villain], fogOver());
    setState(campaignId, { active: true, round: 1, currentTokenId: 'pc', turnId: randomUUID(), combatants: [combatant('pc'), combatant('warden'), combatant('hound'), combatant('lurker')] });
    await paint({ op: 'hide_all' });
    expect(holds('pc')).toEqual(['alice']);
    expect(holds('warden')).toEqual([]);
    for (const who of MEMBERS) {
      sockets[who].emit('initiative.request_state');
      await until(() => all(who, 'initiative.state').length > 0, 'the order');
      expect({ who, order: order(who) }).toEqual({ who, order: who === 'bob' ? ['Aldra', 'hound'] : ['Aldra'] });
      expect(all<{ currentTokenId: string | null }>(who, 'initiative.state').at(-1)!.currentTokenId).toBe('pc');
    }
    await after(() => sockets.alice.emit('dice.roll', { expression: '1d20', tokenId: 'pc', mapId, characterName: 'Aldra', kind: 'check', purpose: 'Check' }), 'dice.rolled');
    for (const who of WHO) expect(all(who, 'dice.rolled')).toMatchObject([{ characterName: 'Aldra' }]);
    // Before the fight begins a player rolls for their own place in it.
    setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: [{ ...combatant('pc'), initiative: null }] });
    await after(() => sockets.alice.emit('initiative.roll', { tokenId: 'pc', mapId, expression: '1d20' }), 'dice.rolled');
    for (const who of WHO) {
      expect(all(who, 'dice.rolled')).toMatchObject([{ characterName: 'Aldra' }]);
      if (who !== 'gm') expect(JSON.stringify(heard[who])).not.toMatch(/Orvane|"warden"|lurker/);
    }
    await inStep();
    await prisma.character.update({ where: { id: wardenId }, data: { npc: true } });
  });
});

describe('what names a creature by its sheet', () => {
  it('sends an effect\'s source token only where that very token is sent, else the one of the same sheet that is', async () => {
    await lay([...tokens(), npc('warden2', 12, 12, { characterId: wardenId, hp: null, showHpBar: true })], fogOver([5, 5]));
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'pc', sourceTokenId: 'warden', sourceCharacterId: wardenId, appliedById: ids.gm, effect: { name: 'Bane', source: { kind: 'spell', name: 'Bane' }, modifiers: [] } } });
    const source = async () => {
      heard.alice = [];
      sockets.alice.emit('effects.request_state');
      await until(() => all('alice', 'effects.state').length > 0, 'the effects');
      return all<{ effects: EffectView[] }>('alice', 'effects.state').at(-1)!.effects[0].sourceTokenId;
    };
    expect(await source()).toBe('warden2');
    await reveal([5, 5]);
    expect(await source()).toBe('warden');
    await hide([5, 5], [12, 12]);
    expect(await source()).toBeUndefined();
  });

  it('sends its hit points only to who is sent a token of it', async () => {
    await lay(tokens(), fogOver([5, 5]));
    const hurt = () => after(() => sockets.gm.emit('character.hp.update', { characterId: wardenId, delta: -1 }), 'character.hp.updated');
    await hurt();
    for (const who of MEMBERS) expect(JSON.stringify(heard[who])).not.toContain(wardenId);
    // A death save's result and a form's end go the same way.
    const told = async () => {
      for (const who of WHO) heard[who] = [];
      for (const event of ['deathSave.result', 'character.form.ended']) await emitToSheetHpReaders(server.io, campaignId, wardenId, event, () => ({ characterId: wardenId }));
      await quiet();
      return WHO.filter((who) => heard[who].length === 2);
    };
    expect(await told()).toEqual(['gm']);
    await reveal([5, 5]);
    await hurt();
    for (const who of MEMBERS) expect(all(who, 'character.hp.updated')).toHaveLength(1);
    expect(await told()).toEqual(WHO);
  });
});

describe('a form that changes a token\'s size, and with it the side of the fog its middle is on', () => {
  // What hangs on a token that crossed follows (services/fogChange.ts afterFogCrossed): the names auras go by stand for all of it.
  let followed: jest.SpyInstance;
  beforeEach(() => { followed = jest.spyOn(areaZones, 'aurasAfterShown'); });
  afterEach(() => followed.mockRestore());
  async function follows(tokenId: string, act: () => unknown): Promise<void> {
    followed.mockClear();
    await act();
    await until(() => followed.mock.calls.length > 0, `what follows ${tokenId}`);
    await quiet();
    expect(followed.mock.calls.map((call) => call[3])).toEqual([[tokenId]]);
  }
  const gmMember = () => ({ campaignId, userId: ids.gm, role: 'GM' as const });
  const plan = (): FormPlan => ({ rule: spellRule(transformSpell('Polymorph')!, 9), source: { kind: 'spell', name: 'Polymorph' }, caster: null });
  const giant = (side: number): FormSubject => ({
    id: randomUUID(), name: 'Giant Boar', challengeRating: '1', creatureType: 'beast', imageUrl: null, size: { width: side, height: side },
    statBlock: { ac: 12, hpMax: 30, speed: '40 ft.', abilities: { str: 17, dex: 10, con: 16, int: 2, wis: 7, cha: 5 }, actions: [] },
  });
  const withOrc = (more: object) => tokens().map((t) => (t.id === 'orc' ? { ...t, statBlock: { ac: 13, speed: '30 ft.', abilities: {} }, ...more } : t));

  it('by hand, as a stat block\'s own form', async () => {
    // Large at the map's edge, it moves in a square: out of the fog over the one it stood in.
    await lay(withOrc({ statBlock: WEREBEAR, position: { x: 19, y: 1 } }), fogOver([19, 1]));
    await follows('orc', async () => expect(await sockets.gm.emitWithAck('token.creature.update', { mapId, tokenId: 'orc', form: 'bear' })).toMatchObject({ ok: true }));
  });

  it('by a spell on a creature, at its start, at its end and where damage breaks it', async () => {
    await lay(withOrc({}), fogOver([5, 1]));
    await follows('orc', () => turnToken(server.io, gmMember(), { mapId, tokenId: 'orc' }, giant(3), plan()));
    await follows('orc', async () => {
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      await endTokenFormsWithoutRow({ id: mapId });
    });
    await follows('orc', () => turnToken(server.io, gmMember(), { mapId, tokenId: 'orc' }, giant(3), plan()));
    await follows('orc', () => sockets.gm.emit('token.damage', { mapId, tokenId: 'orc', parts: [{ amount: 30, type: 'slashing' }] }));
  });

  it('by a spell on a sheet, at its start and at its end', async () => {
    await lay(tokens(), fogOver([5, 5]));
    await follows('warden', () => turnCharacter(server.io, gmMember(), { id: wardenId }, giant(3), plan()));
    await follows('warden', () => endForm(server.io, campaignId, wardenId, 'revert'));
  });

  it('by hit points set to 0, where the size going back moves it too', async () => {
    const was = { statBlock: WEREBEAR, hp: { current: 20, max: 20, temp: 0 }, size: { width: 3, height: 3 }, imageUrl: '' };
    await lay(withOrc({ position: { x: 19, y: 0 }, turned: { effectId: randomUUID(), name: 'Giant Boar', source: { kind: 'spell', name: 'Polymorph' }, was } }), fogOver([18, 1]));
    await follows('orc', async () => expect((await rest.put(`${url}/tokens/orc`).send({ hpChange: { delta: -20 } })).status).toBe(200));
    expect((await opened('gm')).find((t) => t.id === 'orc')!.position).toEqual({ x: 17, y: 0 });
  });

  it('and a plain move across it is told once', async () => {
    await lay(tokens(), fogOver([6, 1]));
    await follows('orc', async () => expect((await rest.put(`${url}/tokens/orc`).send({ position: { x: 6, y: 1 } })).status).toBe(200));
  });
});

describe('an older copy of the map', () => {
  /** Hold the answer of the `nth` read of the map from now on, as it was read then, until released. */
  const holdRead = (nth: number) => {
    let release!: () => void;
    let held = false;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const real = prisma.map.findUnique.bind(prisma.map);
    let count = 0;
    const spy = jest.spyOn(prisma.map, 'findUnique').mockImplementation(((args: Prisma.MapFindUniqueArgs) => {
      const read = real(args);
      if (args.where.id !== mapId || count++ !== nth) return read;
      return (async () => { const row = await read; held = true; await gate; return row; })();
    }) as unknown as typeof prisma.map.findUnique);
    return { release, waiting: () => held, restore: () => spy.mockRestore() };
  };

  it('never overtakes a newer one: a switch of the map read before a creature was hidden, or before a stroke', async () => {
    for (const fogEnabled of [false, true]) {
      await lay(tokens(), { ...fogOver(), fogEnabled });
      const read = holdRead(0);
      try {
        sockets.gm.emit('map.change', { mapId });
        await until(read.waiting, 'the first read');
        if (fogEnabled) await hide([5, 1]);
        else await after(() => rest.put(`${url}/tokens/orc`).send({ visible: false }), 'map.changed');
        expect(holds('orc')).toEqual([]);
        for (const who of WHO) heard[who] = [];
        read.release();
        await until(() => WHO.every((who) => all(who, 'map.changed').length > 0), 'the held send');
      } finally {
        read.release();
        read.restore();
      }
      await quiet();
      for (const who of MEMBERS) expect(all<{ mapData: { tokens: Tok[] } }>(who, 'map.changed').every((m) => !m.mapData.tokens.some((t) => t.id === 'orc'))).toBe(true);
      await inStep();
    }
  });

  it('is read again where the map was written while it was being made ready', async () => {
    await lay(tokens(), { fogEnabled: false });
    // The send's own read, after the handler's.
    const read = holdRead(1);
    try {
      sockets.gm.emit('map.change', { mapId });
      await until(read.waiting, 'the send');
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'orc' ? { ...t, visible: false } : t))) } });
      read.release();
      await until(() => all('alice', 'map.changed').length > 0, 'the map');
    } finally {
      read.release();
      read.restore();
    }
    await quiet();
    expect(holds('orc')).toEqual([]);
    await inStep();
  });
});

describe('a send that does not come back', () => {
  /** Hold the first read of `model` by a send of the map, once it has its place in line, until released. */
  const holdSend = (model: 'campaign' | 'campaignMembership', method: 'findUnique' | 'findMany') => {
    const limit = jest.replaceProperty(SEND_TURN, 'ms', 300);
    let armed = false;
    let held = false;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const turnFor = mapSends.turnFor.bind(mapSends);
    const line = jest.spyOn(mapSends, 'turnFor').mockImplementation((key) => { armed = true; return turnFor(key); });
    const table = prisma[model] as unknown as Record<string, (args: unknown) => Promise<unknown>>;
    const real = table[method].bind(table);
    const read = jest.spyOn(table, method).mockImplementation((args) => {
      const row = real(args);
      if (!armed || held) return row;
      held = true;
      return (async () => { const kept = await row; await gate; return kept; })();
    });
    return { release, waiting: () => held, restore: () => { release(); limit.restore(); line.mockRestore(); read.mockRestore(); } };
  };

  it('a stroke: the next send is the whole map with its fog, so no page keeps what is gone', async () => {
    await lay(tokens(), fogOver());
    const stuck = holdSend('campaign', 'findUnique');
    try {
      sockets.gm.emit('fog:operation', { mapId, operation: { op: 'hide', cells: [cell(5, 1)] } });
      await until(stuck.waiting, 'the stroke to be held');
      await new Promise((r) => setTimeout(r, 400));
      expect(holds('orc')).toEqual(MEMBERS);
      // Another creature's move, which would say nothing of the orc.
      sockets.gm.emit('token.move.end', { tokenId: 'warden', mapId, x: 6, y: 5 });
      await until(() => WHO.every((who) => all(who, 'map.changed').length === 1), 'the whole map');
      await quiet();
      expect(holds('orc')).toEqual([]);
      for (const who of MEMBERS) expect(all<{ revealedCells: number[] }>(who, 'fog:cells').at(-1)!.revealedCells).not.toContain(cell(5, 1));
      await inStep();
    } finally {
      stuck.restore();
    }
    await quiet();
    await inStep();
  });

  it('a drop on a map without light and fog: its old place never comes after a newer one', async () => {
    await lay(tokens(), { fogEnabled: false });
    const stuck = holdSend('campaignMembership', 'findMany');
    try {
      sockets.gm.emit('token.move.end', { tokenId: 'orc', mapId, x: 6, y: 1 });
      await until(stuck.waiting, 'the drop to be held');
      await new Promise((r) => setTimeout(r, 400));
      // Moved on another way: the same page's drops of one token wait for each other.
      expect((await rest.put(`${url}/tokens/orc`).send({ position: { x: 7, y: 1 } })).status).toBe(200);
      await until(() => WHO.every((who) => all(who, 'map.changed').length > 0), 'the whole map');
      await quiet();
      await inStep();
      for (const who of WHO) heard[who] = [];
      stuck.release();
      await until(() => WHO.every((who) => all(who, 'map.changed').length > 0), 'the map in place of the late drop');
      await quiet();
      for (const who of WHO) expect(all(who, 'token.moved')).toEqual([]);
      await inStep();
    } finally {
      stuck.restore();
    }
  });
});
