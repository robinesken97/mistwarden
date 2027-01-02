// Added for Mistwarden on 2026-12-25.
/**
 * Movement by kind of speed, other creatures' spaces, height and reach (SRD 5.1, Movement and Position; Opportunity
 * Attacks), over the drop (token.move.end) and a player's token update (REST): services/movement.ts, creatureSpeeds.ts,
 * falls.ts, reactions.ts.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { prisma } from '../../config/database';
import { createWsTestServer, type WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { readTokens, toJson } from '../../utils/prisma-json';
import { clearOffers, type ReactionOffer } from '../../services/reactions';
import { clearState, getState, setState, type CombatantEntry, type TurnEconomy } from '../initiativeState';

jest.setTimeout(20000);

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
let agents: Record<'gm' | 'p', ReturnType<typeof request.agent>>;

type Square = { x: number; y: number };
type Hook = { effect: string; text: string; tokenId?: string };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const call = (socket: ClientSocket, event: string, payload: unknown) => new Promise<{ ok: boolean; error?: string; economy?: TurnEconomy }>((resolve) => { socket.emit(event, payload, resolve); });
const tok = (id: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {},
  visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', ...extra,
});
const mine = () => ({ controlledBy: playerId, type: 'player', disposition: null });
const brann = (x: number, y: number, extra: Record<string, unknown> = {}) => tok('brann', x, y, { ...mine(), characterId: charId, ...extra });
const tokens = async () => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens);
const at = async (id: string) => (await tokens()).find((t) => t.id === id)!.position;
const economy = (id: string) => getState(campaignId).combatants.find((c) => c.tokenId === id)?.economy;
const moved = (id: string) => economy(id)?.movementFt ?? 0;
const sheet = (data: Record<string, unknown> = {}) => prisma.character.update({ where: { id: charId }, data: { data: toJson({ characterName: 'Brann', hp: { current: 10, maximum: 10, temporary: 0 }, baseSpeed: 30, speedMode: 'computed', conditions: [], ...data }) } });

/** Put these tokens on the map, all of them in the fight, `acting` (the first by default) on its turn. */
async function stage(list: Array<ReturnType<typeof tok>>, acting = list[0].id): Promise<void> {
  await prisma.map.update({ where: { id: mapId }, data: { difficultCells: toJson([]), tokens: toJson(list) } });
  setState(campaignId, {
    active: true, round: 1, currentTokenId: acting,
    combatants: list.map((t): CombatantEntry => ({ tokenId: t.id, mapId, name: t.name, imageUrl: '', initiative: 10, hp: null, type: 'npc', disposition: null, characterId: t.characterId as string | null })),
  });
}

/** Drop a token over the socket; the refusal the sender reads, or null once the move is confirmed. */
async function drop(socket: ClientSocket, tokenId: string, to: Square, extra: Record<string, unknown> = {}): Promise<string | null> {
  const reason = await new Promise<string | null>((resolve) => {
    const done = (why: string | null) => {
      socket.off('token.moved', confirmed); socket.off('token.move.refused', asked); socket.off('error', told);
      resolve(why);
    };
    const mover = socket === gm ? gmId : playerId;
    const confirmed = (e: { tokenId: string; movedBy: string | null }) => { if (e.tokenId === tokenId && e.movedBy === mover) done(null); };
    const asked = (e: { reason: string }) => done(`card: ${e.reason}`);
    const told = (e: { message: string }) => done(e.message);
    socket.on('token.moved', confirmed); socket.on('token.move.refused', asked); socket.on('error', told);
    socket.emit('token.move.end', { tokenId, mapId, ...to, ...extra });
  });
  await sleep(150);
  return reason;
}

const put = (who: 'gm' | 'p', tokenId: string, body: Record<string, unknown>) => agents[who].put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/${tokenId}`).send(body);

/** What `event` brings each of these sockets while `run` runs, and a little after. */
async function hearing<T>(event: string, run: () => Promise<unknown>): Promise<Record<'gm' | 'player' | 'other', T[]>> {
  const got = { gm: [] as T[], player: [] as T[], other: [] as T[] };
  const on = Object.entries({ gm, player, other }).map(([who, socket]) => {
    const listen = (p: T) => { got[who as keyof typeof got].push(p); };
    socket.on(event, listen);
    return () => { socket.off(event, listen); };
  });
  await run();
  await sleep(300);
  on.forEach((stop) => stop());
  return got;
}

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p', 'o'].map((name) => createTestUser({ email: `space-${name}-${runId}@test.mistwarden.local`, displayName: `Space ${name}` })));
  [gmId, playerId, otherId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Space ${runId}`, ownerId: gmId, vibeSettings: {}, status: 'ACTIVE' } })).id;
  charId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Brann', gameSystem: 'FIFTH_EDITION', data: {} } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [charId] },
    { userId: otherId, campaignId, role: 'PLAYER', characterIds: [] },
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Field', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 40, height: 20, gridSize: 50, annotations: [], tokens: toJson([]), fogEnabled: false,
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  other = await server.connectAndAuth(await server.loginAs(otherId), campaignId);
  const app = createTestApp();
  agents = { gm: request.agent(app), p: request.agent(app) };
  for (const who of ['gm', 'p'] as const) await agents[who].post('/api/auth/login').send({ email: `space-${who}-${runId}@test.mistwarden.local`, password: TEST_PASSWORD });
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await sheet();
  clearOffers();
  clearState(campaignId);
});

afterAll(async () => {
  [gm, player, other].forEach((s) => s?.disconnect());
  await server?.close();
  clearOffers();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId, otherId] } } });
});

describe('several speeds', () => {
  const flyer = (speed: string, extra: Record<string, unknown> = {}) => tok('flyer', 1, 1, { statBlock: { speed }, ...extra });

  it('standing up costs half the walking speed: walk 30, fly 60 costs 15', async () => {
    await stage([flyer('30 ft., fly 60 ft.', { conditions: ['Prone'] })]);
    expect(await call(gm, 'economy.use', { tokenId: 'flyer', action: 'standUp' })).toMatchObject({ ok: true, economy: { movementFt: 15 } });
  });

  it('walk 10, fly 60: stands for 5 and flies the other 55, not 60', async () => {
    await stage([flyer('10 ft., fly 60 ft.', { conditions: ['Prone'] })]);
    expect(await call(gm, 'economy.use', { tokenId: 'flyer', action: 'standUp' })).toMatchObject({ ok: true, economy: { movementFt: 5 } });
    expect(await drop(gm, 'flyer', { x: 13, y: 1 })).toBe('card: That is 60 ft, 55 ft left this turn');
    expect(await drop(gm, 'flyer', { x: 12, y: 1 })).toBeNull();
    expect(moved('flyer')).toBe(60);
  });

  it('prone it only crawls, at the walking speed; without its flight it has 10', async () => {
    await stage([flyer('10 ft., fly 60 ft.', { conditions: ['Prone'] })]);
    expect(await drop(gm, 'flyer', { x: 3, y: 1 })).toMatch(/^card: That is 20 ft, 10 ft left this turn/);
    expect(await drop(gm, 'flyer', { x: 2, y: 1 })).toBeNull();
    expect(moved('flyer')).toBe(10);
    await stage([flyer('10 ft.')]);
    expect(await drop(gm, 'flyer', { x: 4, y: 1 })).toBe('card: That is 15 ft, 10 ft left this turn');
  });

  it('flies 20, walks 10 and flies 30 with a speed of 30 and a flying speed of 60, as in the SRD', async () => {
    await stage([flyer('30 ft., fly 60 ft.')]);
    const go = async (moving: string, x: number) => {
      expect((await call(gm, 'economy.set', { tokenId: 'flyer', patch: { moving } })).ok).toBe(true);
      return drop(gm, 'flyer', { x, y: 1 });
    };
    expect(await go('fly', 5)).toBeNull();
    expect(await go('walk', 7)).toBeNull();
    expect(await go('fly', 13)).toBeNull();
    expect(moved('flyer')).toBe(60);
    expect(await go('walk', 14)).toBe('card: That is 5 ft, 0 ft left this turn');
  });

  it('a move past the speed chosen counts as another speed that allows it', async () => {
    await stage([flyer('30 ft., fly 60 ft.')]);
    expect((await call(gm, 'economy.set', { tokenId: 'flyer', patch: { moving: 'walk' } })).ok).toBe(true);
    expect(await drop(gm, 'flyer', { x: 10, y: 1 })).toBeNull();
    expect(moved('flyer')).toBe(45);
    await stage([flyer('20 ft., swim 40 ft.')]);
    expect(await drop(gm, 'flyer', { x: 9, y: 1 })).toBeNull();
    expect(moved('flyer')).toBe(40);
  });

  it('Dash is taken back while another speed covers the feet moved', async () => {
    await stage([flyer('10 ft., fly 60 ft.')]);
    expect((await call(gm, 'economy.set', { tokenId: 'flyer', patch: { moving: 'climb' } })).ok).toBe(true);
    expect((await call(gm, 'economy.use', { tokenId: 'flyer', action: 'dash' })).ok).toBe(true);
    expect(await drop(gm, 'flyer', { x: 11, y: 1 })).toBeNull();
    expect(moved('flyer')).toBe(50);
    expect(await call(gm, 'economy.set', { tokenId: 'flyer', patch: { undo: { action: 'dash', of: 1 } } })).toMatchObject({ ok: true, economy: { dashed: false } });
  });

  it('sends the walking speed beside the budget, to the DM and the token\'s player alone', async () => {
    await stage([flyer('10 ft., fly 60 ft.', mine()), tok('wolf', 9, 9, { statBlock: { speed: '40 ft.' } })]);
    const got = await hearing<{ combatants: Array<{ tokenId: string; economy: Record<string, unknown> }> }>('initiative.state', async () => { for (const s of [gm, player, other]) s.emit('initiative.request_state'); });
    const of = (who: 'gm' | 'player' | 'other', id: string) => got[who][0].combatants.find((c) => c.tokenId === id)!.economy;
    expect([of('gm', 'flyer'), of('gm', 'wolf'), of('player', 'flyer')]).toMatchObject([{ budgetFt: 60, walkFt: 10 }, { budgetFt: 40, walkFt: 40 }, { budgetFt: 60, walkFt: 10 }]);
    for (const e of [of('player', 'wolf'), of('other', 'flyer'), of('other', 'wolf')]) expect(e).not.toHaveProperty('walkFt');
  });
});

describe('what a move tells of a hidden creature', () => {
  it('sends players no initiative state for one on its own turn: theirs is as it was', async () => {
    await stage([tok('lurker', 1, 1, { visible: false }), brann(10, 10)]);
    const got = await hearing('initiative.state', async () => { expect(await drop(gm, 'lurker', { x: 3, y: 1 })).toBeNull(); });
    expect({ gm: got.gm.length, player: got.player.length, other: got.other.length }).toEqual({ gm: 1, player: 0, other: 0 });
  });
});

const TAKEN = 'Another creature stands there: a move cannot end in its space';

describe('another creature\'s space', () => {
  it('is no place to end a move: the player reads why, the DM is asked and may place the token anyway', async () => {
    await stage([brann(1, 1), tok('wolf', 3, 1)]);
    expect(await drop(player, 'brann', { x: 3, y: 1 })).toBe(TAKEN);
    expect([await at('brann'), moved('brann')]).toEqual([{ x: 1, y: 1 }, 0]);
    expect(await drop(gm, 'brann', { x: 3, y: 1 })).toBe(`card: ${TAKEN}`);
    expect(await drop(gm, 'brann', { x: 3, y: 1 }, { placeAnyway: true })).toBeNull();
    expect([await at('brann'), moved('brann')]).toEqual([{ x: 3, y: 1 }, 0]);
  });

  it('refuses a player over REST too, on any square of a large creature', async () => {
    await stage([brann(1, 1), tok('ogre', 3, 1, { size: { width: 2, height: 2 } })]);
    const refused = await put('p', 'brann', { position: { x: 4, y: 2 } });
    expect([refused.status, refused.body.message]).toEqual([409, TAKEN]);
  });

  /** Creatures from the map's edge up across the straight line, wider than a way of the same length gets round. */
  const wall = (extra: Record<string, unknown> = {}) => tok('wall', 3, 0, { size: { width: 1, height: 4 }, ...extra });

  it('costs double where no way as short leads round it, once where the ground is difficult already', async () => {
    await stage([brann(1, 1), wall()]);
    expect(await drop(player, 'brann', { x: 5, y: 1 })).toBeNull();
    expect(moved('brann')).toBe(25);
    await stage([brann(1, 1), wall()]);
    await prisma.map.update({ where: { id: mapId }, data: { difficultCells: toJson([0, 1, 2, 3].map((y) => ({ x: 3, y }))) } });
    expect(await drop(player, 'brann', { x: 5, y: 1 })).toBeNull();
    expect(moved('brann')).toBe(25);
  });

  it('costs nothing where walking round it is as short: 30 feet past a wolf with a speed of 30', async () => {
    await stage([brann(1, 1), tok('wolf', 4, 1)]);
    expect(await drop(player, 'brann', { x: 7, y: 1 })).toBeNull();
    expect(moved('brann')).toBe(30);
    // A painted square on the line is walked round too.
    await stage([brann(1, 1), tok('wolf', 3, 1)]);
    await prisma.map.update({ where: { id: mapId }, data: { difficultCells: toJson([{ x: 4, y: 1 }]) } });
    expect(await drop(player, 'brann', { x: 5, y: 1 })).toBeNull();
    expect(moved('brann')).toBe(20);
  });

  /** Creatures of one square each from the map's edge up, across the straight line. */
  const line = (extra: Record<string, unknown> = {}, rows = 20) => Array.from({ length: rows }, (_, y) => tok(`foe${y}`, 3, y, extra));

  it("a foe's cannot be passed: round it at its cost, refused where no way is left, passed by a friend, a nimble one and one two sizes off", async () => {
    await stage([brann(1, 1), ...line({}, 4)]);
    expect(await drop(player, 'brann', { x: 5, y: 1 })).toBeNull();
    expect(moved('brann')).toBe(30);
    await stage([brann(1, 1), ...line()]);
    const none = 'No way leads there with the 30 ft left this turn: creatures stand in the way';
    expect([await drop(player, 'brann', { x: 5, y: 1 }), moved('brann'), await at('brann')]).toEqual([none, 0, { x: 1, y: 1 }]);
    expect(await drop(gm, 'brann', { x: 5, y: 1 })).toBe(`card: ${none}`);
    for (const extra of [{ disposition: 'friendly' }, { disposition: 'neutral' }, { statBlock: { creatureType: 'Tiny beast' } }]) {
      await stage([brann(1, 1), ...line(extra)]);
      expect(await drop(player, 'brann', { x: 5, y: 1 })).toBeNull();
      expect(moved('brann')).toBe(25);
    }
    await sheet({ race: 'Lightfoot Halfling', featuresAndTraits: [{ name: 'Halfling Nimbleness', source: 'species' }] });
    await stage([brann(1, 1), ...line()]);
    expect(await drop(player, 'brann', { x: 5, y: 1 })).toBeNull();
    expect(moved('brann')).toBe(25);
  });

  it("a creature whose side a player is not told of stands in the way as anyone's: no refusal says what it is", async () => {
    await stage([brann(1, 1), ...line({ obscured: true, disposition: 'hostile' })]);
    expect(await drop(player, 'brann', { x: 5, y: 1 })).toBeNull();
    expect(moved('brann')).toBe(25);
  });

  it('a hidden one among those in the way blocks nobody: the move goes through where it stands, and no refusal names one', async () => {
    await stage([brann(1, 1), ...line().map((t) => (t.id === 'foe1' ? { ...t, visible: false } : t))]);
    const crossed = await hearing<Hook>('effect.hook', async () => { expect(await drop(player, 'brann', { x: 5, y: 1 })).toBeNull(); });
    expect([moved('brann'), crossed.gm.map((h) => h.text), crossed.player]).toEqual([20, [expect.stringMatching(/crosses the space of foe1, which/)], []]);
  });

  it('beside a foe between two squares there is room, from one too, and the way ends where the token does', async () => {
    await stage([brann(1, 3, { size: { width: 0.5, height: 0.5 } }), tok('foe', 4, 3, { statBlock: { creatureType: 'Small humanoid' } })]);
    expect(await drop(player, 'brann', { x: 3.5, y: 3 })).toBeNull();
    expect([await at('brann'), moved('brann')]).toEqual([{ x: 3.5, y: 3 }, 15]);
    await prisma.map.update({ where: { id: mapId }, data: { snapTokens: false } });
    await stage([brann(8, 3), tok('foe', 4.3, 3)]);
    expect(await drop(player, 'brann', { x: 5.3, y: 3 })).toBeNull();
    expect([await at('brann'), moved('brann')]).toEqual([{ x: 5.3, y: 3 }, 15]);
    expect(await drop(player, 'brann', { x: 7, y: 3 })).toBeNull();
    expect(moved('brann')).toBe(25);
    expect(await drop(player, 'brann', { x: 5.2, y: 3 })).toMatch(/Another creature stands there/);
    // The wolf's end, not the square nearest to it, is what the reach is measured to.
    await stage([tok('wolf', 6, 5, { statBlock: { speed: '30 ft.' } }), brann(5, 5)]);
    const offers = async (x: number) => (await hearing<ReactionOffer>('reaction.offer', () => drop(gm, 'wolf', { x, y: 5 }))).gm.map((o) => o.text);
    const got = [await offers(6.6), await offers(8)];
    await prisma.map.update({ where: { id: mapId }, data: { snapTokens: true } });
    expect(got).toEqual([[], ['wolf leaves your reach.']]);
  });

  it('too far is said to be too far, whoever stands on the line', async () => {
    await stage([brann(1, 1), tok('foe', 3, 1)]);
    expect(await drop(player, 'brann', { x: 13, y: 1 })).toBe('That is 60 ft, 30 ft left this turn');
    await stage([brann(1, 1), ...line()]);
    expect(await drop(player, 'brann', { x: 13, y: 1 })).toBe('That is 60 ft, 30 ft left this turn');
  });

  it('under the manual fog is unseen: no refusal, no cost, the DM is told', async () => {
    const fog = async (revealed: (x: number, y: number) => boolean) => prisma.map.update({ where: { id: mapId }, data: { fogEnabled: true, fogData: toJson({
      fogCols: 40, fogRows: 20, cellPx: 50, revealed: Array.from({ length: 800 }, (_, i) => revealed(i % 40, 19 - Math.floor(i / 40))),
    }) } });
    try {
      await stage([brann(1, 1), wall()]);
      await fog((x) => x < 3);
      const crossed = await hearing<Hook>('effect.hook', async () => { expect(await drop(player, 'brann', { x: 5, y: 1 })).toBeNull(); });
      expect(moved('brann')).toBe(20);
      const ended = await hearing<Hook>('effect.hook', async () => { expect(await drop(player, 'brann', { x: 3, y: 1 })).toBeNull(); });
      expect([...crossed.gm, ...ended.gm].map((h) => h.text)).toEqual([expect.stringMatching(/crosses the space of wall/), expect.stringMatching(/ends in the space of wall/)]);
      expect([crossed.player, ended.player]).toEqual([[], []]);
      // The square its centre stands on revealed: it is on the player's screen.
      await stage([brann(1, 1), wall()]);
      await fog((x, y) => x === 3 && y === 1);
      expect(await drop(player, 'brann', { x: 3, y: 1 })).toBe(TAKEN);
      // His own creature he sees in the fog.
      await stage([brann(1, 1), tok('dog', 5, 5, mine())]);
      expect(await drop(player, 'brann', { x: 5, y: 5 })).toBe(TAKEN);
      // The DM sees through it.
      await stage([brann(1, 1), tok('wolf', 9, 9)]);
      expect(await drop(gm, 'brann', { x: 9, y: 9 }, {})).toBe(`card: ${TAKEN}`);
    } finally {
      await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: false } });
    }
  });

  it('a second rider gets on a mount that carries one already', async () => {
    await stage([brann(1, 1), tok('horse', 2, 1, { ...mine(), size: { width: 2, height: 2 } }), tok('odo', 2, 1, { ...mine(), mountedOn: 'horse' })]);
    expect((await put('p', 'brann', { mountedOn: 'horse' })).status).toBe(200);
    // Half its speed, whatever lies between (SRD 5.1, Mounting and Dismounting).
    expect(moved('brann')).toBe(15);
  });

  it('of a Tiny creature of his own a player may stop in, not of a larger one or another\'s', async () => {
    const tiny = { statBlock: { creatureType: 'Tiny beast' } };
    await stage([brann(1, 1), tok('owl', 2, 1, { ...mine(), ...tiny })]);
    expect(await drop(player, 'brann', { x: 2, y: 1 })).toBeNull();
    // The owl on its own turn lands on him just as well.
    await stage([tok('owl', 2, 1, { ...mine(), ...tiny }), brann(1, 1)]);
    expect(await drop(player, 'owl', { x: 1, y: 1 })).toBeNull();
    for (const extra of [{ ...mine(), statBlock: { creatureType: 'Small beast' } }, tiny]) {
      await stage([brann(1, 1), tok('owl', 2, 1, extra)]);
      expect(await drop(player, 'brann', { x: 2, y: 1 })).toBe(TAKEN);
    }
  });

  it('is the DM\'s to know where the creature is hidden: no refusal, no cost, no word to a player', async () => {
    await stage([brann(1, 1), tok('lurker', 3, 1, { visible: false })]);
    const crossed = await hearing<Hook>('effect.hook', async () => { expect(await drop(player, 'brann', { x: 5, y: 1 })).toBeNull(); });
    expect(moved('brann')).toBe(20);
    expect(crossed.gm).toEqual([{ effect: 'Movement', tokenId: 'brann', text: expect.stringMatching(/crosses the space of lurker.*did not count/) }]);
    await stage([brann(1, 1), tok('lurker', 3, 1, { visible: false })]);
    const ended = await hearing<Hook>('effect.hook', async () => { expect(await drop(player, 'brann', { x: 3, y: 1 })).toBeNull(); });
    expect(ended.gm).toEqual([{ effect: 'Movement', tokenId: 'brann', text: expect.stringMatching(/ends in the space of lurker/) }]);
    expect([crossed.player, crossed.other, ended.player, ended.other]).toEqual([[], [], [], []]);
  });

  it('one the mover sees and another player does not refuses the mover, and is not in the feet the other reads', async () => {
    const scene = () => stage([brann(1, 1, { seesInvisible: true }), tok('ghost', 3, 1, { conditions: ['Invisible'] }), tok('odo', 1, 5, { ...mine(), controlledBy: otherId })]);
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: true, globalIllumination: true } });
    await scene();
    const crossed = await hearing<Hook>('effect.hook', async () => { expect(await drop(player, 'brann', { x: 5, y: 1 })).toBeNull(); });
    expect([moved('brann'), crossed.gm.map((h) => h.text), crossed.player]).toEqual([20, [expect.stringMatching(/crosses the space of ghost, which not every player sees/)], []]);
    await scene();
    expect(await drop(player, 'brann', { x: 3, y: 1 })).toBe(TAKEN);
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false, globalIllumination: false } });
  });

  it('charges nobody for a hidden creature the DM moves past: every player reads the feet', async () => {
    await stage([tok('wolf', 1, 1, { statBlock: { speed: '40 ft.' } }), tok('lurker', 3, 1, { visible: false })]);
    expect(await drop(gm, 'wolf', { x: 5, y: 1 })).toBeNull();
    expect(moved('wolf')).toBe(20);
  });

  it('is free where the creature is dead, an object, on the other plane or 10 feet above', async () => {
    const down = { current: 0, max: 7, temp: 0 };
    for (const extra of [{ hp: down }, { type: 'object' }, { layer: 'spirit' }, { elevation: 10 }]) {
      await stage([brann(1, 1), tok('it', 3, 1, extra)]);
      expect(await drop(player, 'brann', { x: 5, y: 1 })).toBeNull();
      expect(await drop(player, 'brann', { x: 3, y: 1 })).toBeNull();
      expect(moved('brann')).toBe(30);
    }
    // A player's creature at 0 is unconscious, not dead: still in the way.
    await stage([brann(1, 1), tok('friend', 3, 1, { type: 'player', disposition: null, hp: down })]);
    expect(await drop(player, 'brann', { x: 3, y: 1 })).toBe(TAKEN);
  });

  it('does not count for a mount and its rider, nor among tokens dropped together', async () => {
    await stage([tok('horse', 1, 1, { ...mine(), statBlock: { speed: '60 ft.' }, size: { width: 2, height: 2 } }), brann(1, 1, { mountedOn: 'horse' })]);
    expect(await drop(player, 'horse', { x: 5, y: 1 })).toBeNull();
    expect([await at('brann'), moved('horse')]).toEqual([{ x: 5, y: 1 }, 20]);
    await stage([brann(1, 1), tok('dog', 2, 1, mine())]);
    expect(await drop(player, 'brann', { x: 2, y: 1 }, { with: [{ tokenId: 'dog', x: 3, y: 1 }] })).toBeNull();
    expect([await at('brann'), await at('dog'), moved('brann')]).toEqual([{ x: 2, y: 1 }, { x: 3, y: 1 }, 5]);
    // Getting on a mount ends on its square.
    await stage([brann(1, 1), tok('pony', 2, 1, mine())]);
    expect((await put('p', 'brann', { mountedOn: 'pony' })).status).toBe(200);
  });

  it('may be entered by a swarm, and a swarm\'s by anyone', async () => {
    const swarm = { statBlock: { speed: '30 ft.', traits: [{ name: 'Swarm', description: "The swarm can occupy another creature's space and vice versa." }] } };
    await stage([tok('rats', 1, 1, swarm), brann(3, 1)]);
    expect(await drop(gm, 'rats', { x: 3, y: 1 })).toBeNull();
    await stage([brann(1, 1), tok('rats', 3, 1, swarm)]);
    expect(await drop(player, 'brann', { x: 3, y: 1 })).toBeNull();
  });
});

describe('height', () => {
  it('costs its feet on the own turn, and a player is refused past the speed', async () => {
    await stage([tok('flyer', 1, 1, { ...mine(), statBlock: { speed: '10 ft., fly 60 ft.' } })]);
    expect((await put('p', 'flyer', { elevation: 40 })).status).toBe(200);
    expect(moved('flyer')).toBe(40);
    const refused = await put('p', 'flyer', { elevation: 65 });
    expect([refused.status, refused.body.message]).toEqual([409, 'That is 25 ft, 20 ft left this turn']);
    expect((await put('p', 'flyer', { elevation: 30, position: { x: 3, y: 1 } })).status).toBe(200);
    expect(moved('flyer')).toBe(60);
    expect((await put('gm', 'flyer', { elevation: 100 })).status).toBe(200);
    expect(moved('flyer')).toBe(60);
  });

  it('climbing without a climbing speed costs twice its feet', async () => {
    await stage([brann(1, 1)]);
    expect((await call(player, 'economy.set', { tokenId: 'brann', patch: { moving: 'climb' } })).ok).toBe(true);
    expect((await put('p', 'brann', { elevation: 10 })).status).toBe(200);
    expect(moved('brann')).toBe(20);
  });

  it('a creature comes down into nobody\'s space', async () => {
    await stage([tok('flyer', 1, 1, { ...mine(), elevation: 10, statBlock: { speed: '10 ft., fly 60 ft.' } }), tok('wolf', 1, 1)]);
    const refused = await put('p', 'flyer', { elevation: 0 });
    expect([refused.status, refused.body.message]).toEqual([409, TAKEN]);
  });

  const falls = (run: () => Promise<unknown>) => hearing<Hook>('effect.hook', run).then((got) => {
    expect([got.player, got.other]).toEqual([[], []]);
    return got.gm.filter((h) => h.effect === 'Falling');
  });
  const aloft = async (speed: string, extra: Record<string, unknown> = {}) => {
    await stage([tok('flyer', 1, 1, { elevation: 30, statBlock: { speed }, ...extra }), brann(5, 5)]);
    await hearing('initiative.state', async () => { gm.emit('initiative.request_state'); });
  };

  it('a flyer knocked prone or grappled in the air falls: the DM alone is told, once, with the height', async () => {
    for (const condition of ['Prone', 'Grappled', 'Stunned']) {
      await aloft('10 ft., fly 60 ft.');
      const told = await falls(async () => {
        expect((await put('gm', 'flyer', { conditions: [condition] })).status).toBe(200);
        expect((await put('gm', 'flyer', { conditions: [condition, 'Poisoned'] })).status).toBe(200);
      });
      expect(told).toEqual([{ effect: 'Falling', tokenId: 'flyer', text: expect.stringMatching(/^flyer falls 30 ft/), fall: { id: expect.any(String), expression: '3d6' } }]);
      expect((await tokens()).find((t) => t.id === 'flyer')!.elevation).toBe(30);
    }
  });

  it('not one that hovers, stands on the ground or never flew', async () => {
    for (const [speed, extra] of [['0 ft., fly 60 ft. (hover)', {}], ['10 ft., fly 60 ft.', { elevation: 0 }], ['30 ft.', {}]] as const) {
      await aloft(speed, extra);
      expect(await falls(() => put('gm', 'flyer', { conditions: ['Prone'] }))).toEqual([]);
    }
  });

  it('the fly spell holds a prone creature up, and drops it when it ends', async () => {
    const fly = { name: 'Fly', source: { kind: 'spell', name: 'Fly' }, modifiers: [{ kind: 'set', target: 'speed.fly', value: 60 }], duration: { until: 'manual' }, tone: 'beneficial' };
    await aloft('30 ft.');
    expect((await call(gm, 'effect.apply', { targets: [{ tokenId: 'flyer' }], effect: fly })).ok).toBe(true);
    expect(await falls(() => put('gm', 'flyer', { conditions: ['Prone'] }))).toEqual([]);
    const row = await prisma.activeEffect.findFirstOrThrow({ where: { campaignId } });
    expect(await falls(async () => { expect((await call(gm, 'effect.end', { id: row.id })).ok).toBe(true); })).toEqual([{ effect: 'Falling', tokenId: 'flyer', text: expect.stringMatching(/^flyer falls 30 ft/), fall: { id: expect.any(String), expression: '3d6' } }]);
  });
});

describe('opportunity attacks', () => {
  const cards = async (run: () => Promise<unknown>) => (await hearing<ReactionOffer>('reaction.offer', run)).gm.map((o) => o.reactorTokenId);
  const glaive = { inventory: [{ name: 'Glaive', quantity: 1, equipped: true }] };
  const wolf = (x: number, extra: Record<string, unknown> = {}) => tok('wolf', x, 5, { statBlock: { speed: '40 ft.' }, ...extra });

  it('a glaive reaches 10 feet: a card from 10 to 15 feet, none from 5 to 10', async () => {
    await sheet(glaive);
    await stage([wolf(6), brann(5, 5)]);
    expect(await cards(() => drop(gm, 'wolf', { x: 7, y: 5 }))).toEqual([]);
    expect(await cards(() => drop(gm, 'wolf', { x: 8, y: 5 }))).toEqual(['brann']);
  });

  it('follows the way: one card past a foe, one there and back through a reach, none on Disengage or placed anyway', async () => {
    // From one side of Brann's reach to the other in one go: only the way enters it.
    await stage([tok('wolf', 2, 6, { statBlock: { speed: '60 ft.' } }), brann(5, 5)]);
    const got = await hearing<ReactionOffer>('reaction.offer', () => drop(gm, 'wolf', { x: 8, y: 6 }));
    expect(got.gm.map((o) => [o.reactorTokenId, o.text])).toEqual([['brann', 'wolf leaves your reach.']]);
    // Round a line of foes inside a third one's reach and out again.
    const detour = () => stage([tok('wolf', 2, 1, { statBlock: { speed: '60 ft.' } }), ...[0, 1, 2, 3].map((y) => tok(`ally${y}`, 3, y, { disposition: 'friendly', conditions: ['Unconscious'] })), brann(3, 5)]);
    clearOffers();
    await detour();
    expect(await cards(() => drop(gm, 'wolf', { x: 4, y: 1 }))).toEqual(['brann']);
    for (const placed of [false, true]) {
      clearOffers();
      await detour();
      if (!placed) expect((await call(gm, 'economy.use', { tokenId: 'wolf', action: 'disengage' })).ok).toBe(true);
      expect(await cards(() => drop(gm, 'wolf', { x: 4, y: 1 }, placed ? { placeAnyway: true } : {}))).toEqual([]);
    }
  });

  it('without a reach weapon in hand it is 5 feet', async () => {
    for (const inventory of [[], [{ name: 'Glaive', quantity: 1, equipped: false }, { name: 'Longsword', quantity: 1, equipped: true }]]) {
      await sheet({ inventory });
      clearOffers();
      await stage([wolf(6), brann(5, 5)]);
      expect(await cards(() => drop(gm, 'wolf', { x: 7, y: 5 }))).toEqual(['brann']);
    }
  });

  it('a glaive does not lengthen a grapple', async () => {
    await sheet(glaive);
    await stage([wolf(6), brann(5, 5)]);
    const grappled = { name: 'Grappled', source: { kind: 'condition', name: 'Grapple' }, modifiers: [{ kind: 'condition', condition: 'grappled' }], duration: { until: 'manual' }, tone: 'harmful' };
    expect((await call(gm, 'effect.apply', { targets: [{ tokenId: 'wolf' }], effect: grappled, sourceTokenId: 'brann' })).ok).toBe(true);
    expect(await drop(gm, 'wolf', { x: 7, y: 5 }, { placeAnyway: true })).toBeNull();
    expect(await prisma.activeEffect.count({ where: { campaignId } })).toBe(0);
  });

  it('counts the height: flying up out of reach is leaving it, passing high above is not', async () => {
    await stage([tok('hawk', 6, 5, { controlledBy: playerId, statBlock: { speed: '10 ft., fly 60 ft.' } }), tok('ogre', 5, 5)]);
    expect(await cards(() => put('p', 'hawk', { elevation: 5 }))).toEqual([]);
    expect(await cards(() => put('p', 'hawk', { elevation: 15 }))).toEqual(['ogre']);
    clearOffers();
    expect(await cards(() => drop(gm, 'hawk', { x: 8, y: 5 }))).toEqual([]);
  });

  it('a height the DM puts right by hand provokes none', async () => {
    await stage([tok('hawk', 6, 5, { controlledBy: playerId, statBlock: { speed: '10 ft., fly 60 ft.' } }), tok('ogre', 5, 5)]);
    expect(await cards(() => put('gm', 'hawk', { elevation: 15 }))).toEqual([]);
  });

  it('gives none to a blinded creature nor against an invisible one, but for a sense that notices it', async () => {
    const leaves = async (foe: Record<string, unknown>, mover: Record<string, unknown>) => {
      await stage([wolf(6, mover), tok('guard', 5, 5, { disposition: 'friendly', ...foe })]);
      clearOffers();
      return (await cards(() => drop(gm, 'wolf', { x: 8, y: 5 }))).length;
    };
    const blinded = { conditions: ['Blinded'] };
    const invisible = { conditions: ['Invisible'] };
    expect(await leaves({}, {})).toBe(1);
    expect(await leaves(blinded, {})).toBe(0);
    expect(await leaves({ ...blinded, blindsightRadius: 2 }, {})).toBe(1);
    expect(await leaves({ ...blinded, statBlock: { senses: 'blindsight 30 ft. (blind beyond this radius), passive Perception 10' } }, {})).toBe(1);
    expect(await leaves({ ...blinded, truesightRadius: 24 }, {})).toBe(0);
    expect(await leaves({}, invisible)).toBe(0);
    expect(await leaves({ truesightRadius: 24 }, invisible)).toBe(1);
    expect(await leaves({ seesInvisible: true }, invisible)).toBe(1);
    expect(await leaves({ ...blinded, seesInvisible: true }, invisible)).toBe(0);
  });
});
