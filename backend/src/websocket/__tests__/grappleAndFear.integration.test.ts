// Added for Mistwarden on 2026-12-25.
/**
 * Conditions that bind a creature to another (SRD 5.1, Conditions; Grappling), over the socket and REST:
 * - a grappler drags whom it holds (token.move.end `drag`: services/drag.ts, movement.ts, reactions.ts);
 * - a charmed creature does not attack or harm its charmer, a frightened one does not come closer to what frightens it,
 *   and its disadvantage counts while that is in sight (services/bindingSources.ts);
 * - `condition.source`: the DM says what a condition ticked by hand comes from.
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
import logger from '../../utils/logger';
import { backgroundWork } from '../../utils/backgroundWork';
import { readTokens, toJson } from '../../utils/prisma-json';
import { clearOffers, type ReactionOffer } from '../../services/reactions';
import { clearContests } from '../../services/turnEconomy';
import { clearState, getState, setState, type CombatantEntry } from '../initiativeState';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string, playerId: string, otherId: string;
let campaignId: string, mapId: string, charId: string;
let gm: ClientSocket, player: ClientSocket, other: ClientSocket;
let web: ReturnType<typeof request.agent>;

type Square = { x: number; y: number };
type Answer = { ok: boolean; error?: string; warning?: string; eventId?: string; rollId?: string; mode?: string; reasons?: Array<{ label: string; effect: string; conditional?: string }> };
const sleep = (ms: number) => new Promise((resolve) => { setTimeout(resolve, ms); });
const call = (socket: ClientSocket, event: string, payload: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const tok = (id: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [] as string[], metadata: {},
  visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', statBlock: { ac: 10, speed: '30 ft.', creatureType: 'Medium humanoid' }, ...extra,
});
type Tok = ReturnType<typeof tok>;
const brann = (x: number, y: number, extra: Record<string, unknown> = {}) => tok('brann', x, y, { controlledBy: playerId, type: 'player', disposition: null, characterId: charId, statBlock: undefined, ...extra });
const goblin = (x: number, y: number, extra: Record<string, unknown> = {}) => tok('goblin', x, y, extra);
const at = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)!.position;
const moved = (id: string) => getState(campaignId).combatants.find((c) => c.tokenId === id)?.economy?.movementFt ?? 0;
const wall = (x: number, y1 = 0, y2 = 20, type = 'wall') => ({ id: `w${x}`, x1: x * 50, y1: y1 * 50, x2: x * 50, y2: y2 * 50, type });
const automation = (value: Record<string, string>) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: value } });
const setMap = (data: Record<string, unknown>) => prisma.map.update({ where: { id: mapId }, data });

/** Put these tokens on the map; with `acting`, all of them in a fight and that one on its turn. */
async function stage(list: Tok[], acting: string | null = list[0].id, map: Record<string, unknown> = {}): Promise<void> {
  await setMap({ difficultCells: toJson([]), wallSegments: toJson([]), tokens: toJson(list), ...map });
  const own = list.find((t) => t.id === 'brann');
  if (own) await prisma.character.update({ where: { id: charId }, data: { data: toJson(sheet({ conditions: own.conditions })) } });
  if (!acting) return;
  setState(campaignId, {
    active: true, round: 1, currentTokenId: acting,
    combatants: list.map((t): CombatantEntry => ({ tokenId: t.id, mapId, name: t.name, imageUrl: '', initiative: 10, hp: null, type: 'npc', disposition: null, characterId: t.characterId as string | null })),
  });
}
const sheet = (extra: object = {}) => ({
  characterName: 'Brann', hp: { current: 10, maximum: 10, temporary: 0 }, baseSpeed: 30, speedMode: 'computed', conditions: [] as string[], proficiencyBonus: 2, race: 'Human',
  stats: { strength: { score: 14 }, charisma: { score: 14 }, wisdom: { score: 14 } }, skills: { perception: { proficient: true } }, ...extra,
});

type Row = { target: string; source: string; hidden?: boolean };
/** A row in force on `target` from the token `source` (Brann's by his sheet). */
const row = ({ target, source, hidden }: Row, effect: object) => prisma.activeEffect.create({ data: {
  campaignId, ...(target === 'brann' ? { targetCharacterId: charId } : { targetTokenId: target }), ...(source === 'brann' ? { sourceCharacterId: charId } : { sourceTokenId: source }),
  hidden: hidden === true, effect: toJson(effect),
} });
const grapple = (target: string, source: string, extra: object = {}) => row({ target, source, ...extra }, { name: 'Grappled', source: { kind: 'condition', name: 'Grapple' }, modifiers: [{ kind: 'condition', condition: 'grappled' }], duration: { until: 'manual' }, tone: 'harmful' });
const spell = (name: string, condition: string, target: string, source: string, extra: object = {}) => row({ target, source, ...extra }, { name, source: { kind: 'spell', name }, modifiers: [{ kind: 'condition', condition }], tone: 'harmful' });
const grapples = () => prisma.activeEffect.count({ where: { campaignId, effect: { path: ['name'], equals: 'Grappled' } } });

/** Drop a token; the refusal the sender reads, or null once the move is confirmed. */
async function drop(socket: ClientSocket, tokenId: string, to: Square, extra: Record<string, unknown> = {}): Promise<string | null> {
  // The server tells the move first and what came of it after; this line is its last, so it says when all of it is told.
  const ends = jest.spyOn(logger, 'debug');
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
  if (reason === null) await until(() => (ends.mock.calls as unknown[][]).some(([what, about]) => what === 'token.move.end' && (about as { tokenId: string }).tokenId === tokenId), `the end of ${tokenId}'s move`);
  ends.mockRestore();
  await backgroundWork.finished();
  await heardAll();
  return reason;
}
/** Every socket has what it was sent before now: a round trip of its own. */
const heardAll = () => Promise.all([gm, player, other].map((s) => new Promise<void>((resolve) => { s.once('pong', () => resolve()); s.emit('ping'); })));
async function until(check: () => boolean, what: string): Promise<void> {
  for (const end = Date.now() + 10_000; !check();) {
    if (Date.now() > end) throw new Error(`waited for ${what}`);
    await sleep(20);
  }
}

/** What the table heard of `event` since the last test began. */
const heard: Array<{ who: 'gm' | 'player' | 'other'; event: string; payload: unknown }> = [];
const notices = (who: 'gm' | 'player' | 'other') => heard.filter((h) => h.who === who && h.event === 'effect.hook').map((h) => (h.payload as { text: string }).text);

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p', 'o'].map((name) => createTestUser({ email: `grip-${name}-${runId}@test.mistwarden.local`, displayName: `Grip ${name}` })));
  [gmId, playerId, otherId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Grip ${runId}`, ownerId: gmId, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION' } })).id;
  charId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Brann', gameSystem: 'FIFTH_EDITION', data: toJson(sheet()) } })).id;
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
  for (const [who, socket] of Object.entries({ gm, player, other })) socket.onAny((event: string, payload: unknown) => { heard.push({ who: who as 'gm', event, payload }); });
  web = request.agent(createTestApp());
  await web.post('/api/auth/login').send({ email: `grip-p-${runId}@test.mistwarden.local`, password: TEST_PASSWORD });
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await automation({});
  await setMap({ lightingEnabled: false, globalIllumination: false, lights: toJson([]), fogEnabled: false });
  clearOffers();
  clearContests();
  clearState(campaignId);
  await sleep(50);
  heard.length = 0;
});

afterAll(async () => {
  [gm, player, other].forEach((s) => s?.disconnect());
  await server?.close();
  clearOffers();
  clearContests();
  clearState(campaignId);
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId, otherId] } } });
});

describe('dragging a grappled creature', () => {
  const drag = { drag: ['goblin'] };

  it('takes it along at double the feet: 15 of a speed of 30, and no more', async () => {
    await stage([brann(5, 5), goblin(6, 5)]);
    await grapple('goblin', 'brann');
    expect(await drop(player, 'brann', { x: 9, y: 5 }, drag)).toMatch(/^That is 40 ft, 30 ft left this turn/);
    expect(await at('goblin')).toEqual({ x: 6, y: 5 });
    expect(await drop(player, 'brann', { x: 8, y: 5 }, drag)).toBeNull();
    expect([await at('goblin'), moved('brann'), moved('goblin'), await grapples()]).toEqual([{ x: 9, y: 5 }, 30, 0, 1]);
    expect(await drop(player, 'brann', { x: 7, y: 5 }, drag)).toMatch(/0 ft left/);
  });

  it('a creature two sizes smaller costs nothing more, one of several that is not does', async () => {
    const tiny = { size: { width: 1, height: 1 }, statBlock: { creatureType: 'Tiny beast' } };
    await stage([brann(5, 5), goblin(6, 5, tiny), tok('wolf', 4, 5)]);
    await grapple('goblin', 'brann');
    await grapple('wolf', 'brann');
    expect(await drop(player, 'brann', { x: 11, y: 5 }, drag)).toBeNull();
    expect([await at('goblin'), moved('brann')]).toEqual([{ x: 12, y: 5 }, 30]);
    // The wolf was not named: it is out of reach now, and free.
    expect([await at('wolf'), await grapples()]).toEqual([{ x: 4, y: 5 }, 1]);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await stage([brann(5, 5), goblin(6, 5, tiny), tok('wolf', 4, 5)]);
    await grapple('goblin', 'brann');
    await grapple('wolf', 'brann');
    expect(await drop(player, 'brann', { x: 7, y: 5 }, { drag: ['goblin', 'wolf'] })).toBeNull();
    expect([await at('goblin'), await at('wolf'), moved('brann'), await grapples()]).toEqual([{ x: 8, y: 5 }, { x: 6, y: 5 }, 20, 2]);
  });

  it('halves the speed on difficult terrain too', async () => {
    await stage([brann(5, 5), goblin(4, 5)], 'brann', { difficultCells: toJson([{ x: 6, y: 5 }]) });
    await grapple('goblin', 'brann');
    expect(await drop(player, 'brann', { x: 6, y: 5 }, drag)).toBeNull();
    expect([await at('goblin'), moved('brann')]).toEqual([{ x: 5, y: 5 }, 20]);
  });

  it('without the flag the move costs its own feet, and the grapple ends only out of reach', async () => {
    await stage([brann(5, 5), goblin(6, 5)]);
    await grapple('goblin', 'brann');
    expect(await drop(player, 'brann', { x: 5, y: 6 })).toBeNull();
    expect([await at('goblin'), moved('brann'), await grapples()]).toEqual([{ x: 6, y: 5 }, 5, 1]);
    expect(await drop(player, 'brann', { x: 2, y: 6 })).toBeNull();
    expect([await at('goblin'), moved('brann'), await grapples()]).toEqual([{ x: 6, y: 5 }, 20, 0]);
  });

  it('a wall stops it as it stops a push, and out of reach the grapple ends', async () => {
    // The way of the goblin's row is walled off, Brann's is open.
    await stage([brann(5, 5), goblin(5, 6)], 'brann', { wallSegments: toJson([wall(7, 0, 14)]) });
    await grapple('goblin', 'brann');
    expect(await drop(player, 'brann', { x: 10, y: 5 }, { ...drag })).toMatch(/50 ft/);
    expect(await drop(gm, 'brann', { x: 10, y: 5 }, { ...drag, placeAnyway: true })).toBeNull();
    expect([await at('goblin'), await grapples()]).toEqual([{ x: 6, y: 6 }, 0]);
    expect(notices('gm')).toEqual([expect.stringMatching(/goblin could not be dragged along/)]);
  });

  it('an occupied place beside the grappler is swapped for a free one within reach', async () => {
    await stage([brann(5, 5), goblin(6, 5), tok('rock', 9, 5)]);
    await grapple('goblin', 'brann');
    expect(await drop(player, 'brann', { x: 8, y: 5 }, drag)).toBeNull();
    const end = await at('goblin');
    expect(end).not.toEqual({ x: 9, y: 5 });
    expect(end).not.toEqual({ x: 8, y: 5 });
    expect(Math.max(Math.abs(end.x - 8), Math.abs(end.y - 5))).toBe(1);
    expect(await grapples()).toBe(1);
  });

  it('the way back with the same flag brings the creature back, a refused move moves neither', async () => {
    await stage([brann(5, 5), goblin(6, 5)], null);
    await grapple('goblin', 'brann');
    expect(await drop(player, 'brann', { x: 20, y: 9 }, drag)).toBeNull();
    expect(await at('goblin')).toEqual({ x: 21, y: 9 });
    expect(await drop(player, 'brann', { x: 5, y: 5 }, drag)).toBeNull();
    expect([await at('goblin'), await grapples()]).toEqual([{ x: 6, y: 5 }, 1]);
  });

  it('a creature not held, held by another, hidden or unknown stays where it is', async () => {
    await stage([brann(5, 5), goblin(6, 5), tok('ogre', 7, 5)]);
    await grapple('goblin', 'ogre');
    expect(await drop(player, 'brann', { x: 4, y: 5 }, drag)).toBe('That creature is not grappled by the one you move');
    expect(await drop(player, 'brann', { x: 4, y: 5 }, { drag: ['nobody'] })).toBe('Token not found');
    await stage([brann(5, 5), goblin(6, 5, { visible: false })]);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await grapple('goblin', 'brann');
    expect(await drop(player, 'brann', { x: 4, y: 5 }, drag)).toBe('Token not found');
    expect([await at('brann'), await at('goblin'), moved('brann')]).toEqual([{ x: 5, y: 5 }, { x: 6, y: 5 }, 0]);
    // The DM drags what the players do not see.
    expect(await drop(gm, 'brann', { x: 4, y: 5 }, drag)).toBeNull();
    expect(await at('goblin')).toEqual({ x: 5, y: 5 });
    expect(await drop(player, 'brann', { x: 4, y: 4 }, { drag: 'goblin' })).toBe('Invalid token move data');
  });

  it('a creature dragged on its own turn spends nothing, and provokes nothing; the grappler does', async () => {
    await stage([tok('ogre', 5, 5), goblin(4, 5, { controlledBy: playerId, type: 'player', disposition: null }), brann(6, 6, { size: { width: 1, height: 1 } }), tok('orc', 3, 5)], 'goblin');
    await grapple('goblin', 'ogre');
    const cards: ReactionOffer[] = [];
    const listen = (o: ReactionOffer) => { cards.push(o); };
    gm.on('reaction.offer', listen);
    expect(await drop(gm, 'ogre', { x: 12, y: 5 }, drag)).toBeNull();
    gm.off('reaction.offer', listen);
    expect([await at('goblin'), moved('goblin'), moved('ogre')]).toEqual([{ x: 11, y: 5 }, 0, 0]);
    // The orc loses the goblin from its reach and is offered nothing; Brann loses the ogre.
    expect(cards.map((c) => [c.reactorTokenId, c.triggerTokenId])).toEqual([['brann', 'ogre']]);
  });

  it('an unseen creature keeps no place from a player\'s drag, and the DM is told; from the DM\'s it does', async () => {
    const lurker = tok('lurker', 9, 5, { visible: false });
    await stage([brann(5, 5), goblin(6, 5), lurker]);
    await grapple('goblin', 'brann');
    expect(await drop(player, 'brann', { x: 8, y: 5 }, drag)).toBeNull();
    expect(await at('goblin')).toEqual({ x: 9, y: 5 });
    expect(notices('gm')).toEqual(['goblin is dragged into the space of lurker, which the player who drags it does not see.']);
    expect(heard.filter((h) => h.who !== 'gm' && /lurker/.test(JSON.stringify(h.payload)))).toEqual([]);
    // Nor does it stop the way.
    await stage([brann(5, 5), goblin(6, 5), tok('lurker', 7, 5, { visible: false })]);
    expect(await drop(player, 'brann', { x: 8, y: 5 }, drag)).toBeNull();
    expect([await at('goblin'), await grapples()]).toEqual([{ x: 9, y: 5 }, 1]);
    // Under the manual fog it is as unseen.
    await stage([brann(5, 5), goblin(6, 5, { controlledBy: playerId }), tok('lurker', 9, 5)], 'brann', { fogEnabled: true, fogData: toJson({ fogCols: 40, fogRows: 20, cellPx: 50, revealed: new Array(800).fill(false) }) });
    expect(await drop(player, 'brann', { x: 8, y: 5 }, drag)).toBeNull();
    expect(await at('goblin')).toEqual({ x: 9, y: 5 });
    await stage([brann(5, 5), goblin(6, 5), lurker], 'brann', { fogEnabled: false });
    expect(await drop(gm, 'brann', { x: 8, y: 5 }, drag)).toBeNull();
    expect(await at('goblin')).not.toEqual({ x: 9, y: 5 });
  });

  it.each([['a dead creature', { hp: { current: 0, max: 7, temp: 0 } }], ['one high above', { elevation: 20 }]])('%s takes no place and stops nothing', async (_what, extra) => {
    await stage([brann(5, 5), goblin(6, 5), tok('orc', 7, 5, extra), tok('wolf', 9, 5, extra)]);
    await grapple('goblin', 'brann');
    expect(await drop(player, 'brann', { x: 8, y: 5 }, drag)).toBeNull();
    expect([await at('goblin'), notices('gm')]).toEqual([{ x: 9, y: 5 }, []]);
  });

  it('one that stands out of reach before the move is not dragged, and a refusal sends its place back too', async () => {
    await stage([brann(5, 5), goblin(9, 5)]);
    await grapple('goblin', 'brann');
    expect(await drop(player, 'brann', { x: 7, y: 5 }, drag)).toBe('That creature is not grappled by the one you move');
    const back = heard.filter((h) => h.who === 'player' && h.event === 'token.moved').map((h) => h.payload);
    expect(back).toEqual([{ tokenId: 'brann', mapId, x: 5, y: 5, movedBy: null }, { tokenId: 'goblin', mapId, x: 9, y: 5, movedBy: null }]);
    expect(await at('goblin')).toEqual({ x: 9, y: 5 });
  });

  it('a refusal sends no place of a creature the player is not sent', async () => {
    await stage([brann(5, 5), goblin(6, 5, { visible: false })]);
    await grapple('goblin', 'brann');
    expect(await drop(player, 'brann', { x: 7, y: 5 }, drag)).toBe('Token not found');
    expect(heard.filter((h) => h.who === 'player' && h.event === 'token.moved').map((h) => (h.payload as { tokenId: string }).tokenId)).toEqual(['brann']);
  });

  it('only a won contest or the DM puts a grapple on a creature by hand', async () => {
    await automation({ effects: 'auto' });
    await stage([brann(5, 5), goblin(6, 5)], null);
    const effect = (name: string, source: string) => ({ name, source: { kind: 'condition', name: source }, modifiers: [], duration: { until: 'manual' } });
    const apply = (socket: ClientSocket, body: object, extra: object) => call(socket, 'effect.apply', { targets: [{ tokenId: 'goblin' }], effect: body, ...extra });
    const no = { ok: false, error: 'Only a won contest or the DM can put that on a creature' };
    expect(await apply(player, effect('Grappled', 'Grapple'), { sourceCharacterId: charId })).toEqual(no);
    expect(await apply(player, effect('Frightened', 'Set by the DM'), { sourceCharacterId: charId })).toEqual(no);
    expect(await grapples()).toBe(0);
    expect(await apply(player, effect('Marked', 'Shove'), { sourceCharacterId: charId })).toMatchObject({ ok: true });
    expect(await apply(gm, effect('Grappled', 'Grapple'), { sourceTokenId: 'brann' })).toMatchObject({ ok: true });
    expect(await grapples()).toBe(1);
  });

  it('a Large creature keeps its place, and finds another its whole size fits in', async () => {
    const large = { size: { width: 2, height: 2 }, statBlock: { creatureType: 'Large beast' } };
    await stage([brann(5, 5), goblin(6, 5, large)]);
    await grapple('goblin', 'brann');
    expect(await drop(player, 'brann', { x: 7, y: 5 }, drag)).toBeNull();
    expect([await at('goblin'), moved('brann')]).toEqual([{ x: 8, y: 5 }, 20]);
    await stage([brann(5, 5), goblin(6, 5, large), tok('orc', 9, 6)]);
    expect(await drop(player, 'brann', { x: 7, y: 5 }, drag)).toBeNull();
    const end = await at('goblin');
    const meets = (x: number, y: number) => x >= end.x && x < end.x + 2 && y >= end.y && y < end.y + 2;
    expect([meets(9, 6), meets(7, 5), await grapples()]).toEqual([false, false, 1]);
    // A Large grappler: a Small creature is two sizes smaller, and costs nothing more.
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await stage([tok('ogre', 5, 5, large), goblin(7, 6, { statBlock: { creatureType: 'Small humanoid' } })]);
    await grapple('goblin', 'ogre');
    expect(await drop(gm, 'ogre', { x: 8, y: 5 }, drag)).toBeNull();
    expect([await at('goblin'), moved('ogre'), await grapples()]).toEqual([{ x: 10, y: 6 }, 15, 1]);
  });

  it('on a map without snapping both keep their places between the squares', async () => {
    await stage([brann(5.25, 5.5), goblin(6.25, 5.5)], 'brann', { snapTokens: false });
    await grapple('goblin', 'brann');
    const first = await drop(player, 'brann', { x: 7.75, y: 5.5 }, drag);
    const kept = await at('goblin');
    await stage([brann(5.25, 5.5), goblin(6.25, 5.5), tok('orc', 9, 5.5)]);
    const second = await drop(player, 'brann', { x: 7.75, y: 5.5 }, drag);
    const end = await at('goblin');
    await setMap({ snapTokens: true });
    expect([first, kept, second]).toEqual([null, { x: 8.75, y: 5.5 }, null]);
    for (const other of [{ x: 9, y: 5.5 }, { x: 7.75, y: 5.5 }]) expect(Math.max(Math.abs(end.x - other.x), Math.abs(end.y - other.y))).toBeGreaterThanOrEqual(1);
    expect(await grapples()).toBe(1);
  });

  it('keeps its place on a hex map', async () => {
    await stage([brann(5, 5), goblin(6, 5)], 'brann', { gridType: 'hexPointy' });
    await grapple('goblin', 'brann');
    expect(await drop(player, 'brann', { x: 7, y: 5 }, drag)).toBeNull();
    const result = [await at('goblin'), moved('brann'), await grapples()];
    await setMap({ gridType: 'square' });
    expect(result).toEqual([{ x: 8, y: 5 }, 20, 1]);
  });
});

describe('charmed: not against the charmer', () => {
  // Past the ceiling on requests a second.
  beforeEach(() => sleep(1000));
  const attack = (socket: ClientSocket, targetTokenId: string, extra: object = {}) =>
    call(socket, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'brann', targetTokenId, roll: { expression: '1d20+5' }, ...extra });
  const NO = 'You are charmed: you cannot attack your charmer or target it with anything harmful';
  const table = (extra: Record<string, unknown> = {}) => stage([brann(5, 5, { conditions: ['Charmed'] }), goblin(6, 5, extra), tok('orc', 4, 5)]);

  it('auto refuses a player\'s attack, harmful spell and grapple, not one on another creature nor healing', async () => {
    await table();
    await spell('Charm Person', 'charmed', 'brann', 'goblin');
    expect(await attack(player, 'goblin')).toEqual({ ok: false, error: NO });
    expect(await attack(player, 'orc')).toMatchObject({ ok: true });
    expect(await call(player, 'combat.request', { kind: 'save', mapId, actorTokenId: 'brann', targetTokenIds: ['orc', 'goblin'], ability: 'wis', spell: { name: 'Sacred Flame' } })).toEqual({ ok: false, error: NO });
    expect(await call(player, 'combat.request', { kind: 'effect', mapId, actorTokenId: 'brann', targetTokenIds: ['goblin'], spell: { name: 'Hold Person' } })).toEqual({ ok: false, error: NO });
    expect(await call(player, 'contest.start', { kind: 'grapple', tokenId: 'brann', targetTokenId: 'goblin', mapId })).toEqual({ ok: false, error: NO });
    expect(await call(player, 'combat.request', { kind: 'heal', mapId, actorTokenId: 'brann', targetTokenIds: ['goblin'], heal: { expression: '1d8+2' } })).toMatchObject({ ok: true });
    expect(await call(player, 'combat.request', { kind: 'effect', mapId, actorTokenId: 'brann', targetTokenIds: ['goblin'], spell: { name: 'Bless' } })).toMatchObject({ ok: true });
  });

  it('suggest warns, manual says nothing, the DM is told and never refused', async () => {
    await table();
    await spell('Charm Person', 'charmed', 'brann', 'goblin');
    expect(await attack(gm, 'goblin')).toMatchObject({ ok: true, warning: expect.stringMatching(/brann is charmed by goblin/) });
    // Brann attacks again and again in one turn: his attacks are not counted here.
    await automation({ conditionsOnRolls: 'suggest', standardActions: 'manual' });
    expect(await attack(player, 'goblin')).toMatchObject({ ok: true, warning: NO });
    expect(notices('gm').some((t) => /brann is charmed by goblin/.test(t))).toBe(true);
    await automation({ conditionsOnRolls: 'manual', standardActions: 'manual' });
    heard.length = 0;
    expect((await attack(player, 'goblin')).warning).toBeUndefined();
    expect((await attack(gm, 'goblin')).warning).toBeUndefined();
    expect(notices('gm').filter((t) => /charmed by/.test(t))).toEqual([]);
  });

  it('a raging caster is told of the charm and of the rage', async () => {
    await table();
    const rage = [{ name: 'Rage', source: { kind: 'feature', name: 'Rage', id: 'Barbarian:rage' }, modifiers: [], state: 'rage' }];
    await prisma.character.update({ where: { id: charId }, data: { data: toJson(sheet({ conditions: ['Charmed'], activeEffects: rage })) } });
    await spell('Charm Person', 'charmed', 'brann', 'goblin');
    await automation({ conditionsOnRolls: 'suggest' });
    const { warning } = await call(player, 'combat.request', { kind: 'effect', mapId, actorTokenId: 'brann', targetTokenIds: ['goblin'], spell: { name: 'Hold Person' } });
    expect(warning).toMatch(/^You are charmed: .*harmful\. Raging: /);
  });

  it('without a source, or once the source is gone, all stays as it was', async () => {
    await table();
    expect(await attack(player, 'goblin')).toMatchObject({ ok: true });
    await spell('Charm Person', 'charmed', 'brann', 'goblin');
    await stage([brann(5, 5, { conditions: ['Charmed'] }), tok('orc', 4, 5)]);
    expect(await attack(player, 'orc')).toMatchObject({ ok: true });
  });

  it('a charm only the DM knows of is told to the DM alone', async () => {
    await table();
    await spell('Charm Person', 'charmed', 'brann', 'goblin', { hidden: true });
    const answer = await attack(player, 'goblin');
    expect(answer).toMatchObject({ ok: true });
    expect(answer.warning).toBeUndefined();
    await sleep(100);
    expect(notices('gm').some((t) => /brann is charmed by goblin/.test(t))).toBe(true);
    expect(notices('player')).toEqual([]);
  });

  it('the charmer\'s social check names the advantage and does not count it', async () => {
    await stage([brann(5, 5), goblin(6, 5, { conditions: ['Charmed'] }), tok('orc', 4, 5)]);
    await spell('Charm Person', 'charmed', 'goblin', 'brann');
    const check = (socket: ClientSocket, skill: string, targetTokenId?: string) => call(socket, 'check.roll', { tokenId: 'brann', skill, ...(targetTokenId && { targetTokenId }) });
    const named = { mode: 'normal', reasons: [{ label: 'Charmed', effect: 'adv', conditional: 'to interact socially with the creature it charmed' }] };
    expect(await check(player, 'persuasion', 'goblin')).toMatchObject(named);
    expect(await check(gm, 'persuasion', 'goblin')).toMatchObject(named);
    for (const [skill, target] of [['persuasion', 'orc'], ['persuasion', undefined], ['athletics', 'goblin']] as const) expect((await check(player, skill, target)).reasons).toEqual([]);
  });
});

describe('frightened: the source of the fear', () => {
  const NO = 'You cannot move closer to what frightens you.';
  const table = (extra: Record<string, unknown> = {}, map: Record<string, unknown> = {}) => stage([brann(5, 5, { conditions: ['Frightened'] }), goblin(10, 5, extra)], 'brann', map);
  const fear = (extra: object = {}) => spell('Fear', 'frightened', 'brann', 'goblin', extra);

  it('auto refuses a player\'s move that ends closer, not one sideways or away', async () => {
    await table();
    await fear();
    expect(await drop(player, 'brann', { x: 6, y: 5 })).toBe(NO);
    expect([await at('brann'), moved('brann')]).toEqual([{ x: 5, y: 5 }, 0]);
    expect(await drop(player, 'brann', { x: 5, y: 7 })).toBeNull();
    expect(await drop(player, 'brann', { x: 4, y: 7 })).toBeNull();
    const put = await web.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/brann`).send({ position: { x: 7, y: 7 } });
    expect([put.status, put.body.message]).toEqual([409, NO]);
    expect(await at('brann')).toEqual({ x: 4, y: 7 });
  });

  it('holds behind a wall and outside a fight too', async () => {
    await table({}, { wallSegments: toJson([wall(8)]) });
    await fear();
    clearState(campaignId);
    expect(await drop(player, 'brann', { x: 6, y: 5 })).toBe(NO);
  });

  it('suggest warns, manual says nothing, the DM is only told', async () => {
    await table();
    await fear();
    expect(await drop(gm, 'brann', { x: 6, y: 5 })).toBeNull();
    expect(notices('gm')).toEqual([expect.stringMatching(/^Frightened: brann moved closer to goblin/)]);
    await automation({ conditionsOnRolls: 'suggest' });
    heard.length = 0;
    expect(await drop(player, 'brann', { x: 7, y: 5 })).toBeNull();
    expect([notices('player'), notices('gm').length, notices('other')]).toEqual([['Frightened: you moved closer to what frightens you.'], 1, []]);
    await automation({ conditionsOnRolls: 'manual' });
    heard.length = 0;
    expect(await drop(player, 'brann', { x: 8, y: 5 })).toBeNull();
    expect(heard.filter((h) => h.event === 'effect.hook')).toEqual([]);
  });

  it('a push or a drag closer is no willing move', async () => {
    await stage([brann(5, 5, { conditions: ['Frightened'] }), goblin(10, 5), tok('ogre', 6, 5)], null);
    await fear();
    await grapple('brann', 'ogre');
    expect(await drop(gm, 'ogre', { x: 8, y: 5 }, { drag: ['brann'] })).toBeNull();
    expect(await at('brann')).toEqual({ x: 7, y: 5 });
    expect(await call(gm, 'token.push', { mapId, tokenId: 'brann', from: { x: 0, y: 725 }, feet: 5, direction: 'away' })).toMatchObject({ ok: true });
    expect(notices('gm').filter((t) => /Frightened/.test(t))).toEqual([]);
  });

  it('a frightened grappler may drag what frightens it, the source judged where it ends', async () => {
    await stage([brann(5, 5, { conditions: ['Frightened'] }), goblin(6, 5)], null);
    await fear();
    await grapple('goblin', 'brann');
    expect(await drop(player, 'brann', { x: 6, y: 5 }, { drag: ['goblin'] })).toBeNull();
    expect([await at('goblin'), notices('gm')]).toEqual([{ x: 7, y: 5 }, []]);
    // Left behind, it is where it was: away from it is no refusal, back to it is one.
    expect(await drop(player, 'brann', { x: 2, y: 5 })).toBeNull();
    expect(await drop(player, 'brann', { x: 4, y: 5 })).toBe(NO);
  });

  it('a source the player is not sent refuses nothing and is told to the DM alone', async () => {
    await table({ visible: false });
    await fear();
    expect(await drop(player, 'brann', { x: 6, y: 5 })).toBeNull();
    expect(notices('gm')).toEqual([expect.stringMatching(/brann moved closer to goblin/)]);
    expect([...notices('player'), ...notices('other')]).toEqual([]);
    expect(heard.filter((h) => h.who !== 'gm' && /goblin/.test(JSON.stringify(h.payload)))).toEqual([]);
  });

  it('one under the manual fog is as unknown', async () => {
    await table({}, { fogEnabled: true, fogData: toJson({ fogCols: 40, fogRows: 20, cellPx: 50, revealed: new Array(800).fill(false) }) });
    await fear();
    expect(await drop(player, 'brann', { x: 6, y: 5 })).toBeNull();
    expect(notices('gm').some((t) => /brann moved closer to goblin/.test(t))).toBe(true);
  });

  const roll = async (socket: ClientSocket, extra: object = {}) => {
    const answer = await call(socket, 'check.roll', { tokenId: 'brann', skill: 'athletics', ...extra });
    if (!answer.ok) throw new Error(answer.error);
    return (await prisma.diceRoll.findUniqueOrThrow({ where: { id: answer.rollId } })).expression;
  };
  const attacked = async (socket: ClientSocket, expression = '1d20+5', extra: object = {}) => {
    const answer = await call(socket, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'brann', targetTokenId: 'goblin', roll: { expression, ...extra } });
    if (!answer.ok) throw new Error(answer.error);
    const { data } = await prisma.combatEvent.findUniqueOrThrow({ where: { id: answer.eventId } });
    return (await prisma.diceRoll.findUniqueOrThrow({ where: { id: (data as { roll: { rollId: string } }).roll.rollId } })).expression;
  };

  it('its disadvantage counts while the source is in sight, not behind a wall', async () => {
    await table();
    await fear();
    expect(await roll(player)).toMatch(/^2d20kl1/);
    expect([await attacked(player), await attacked(player, '2d20kh1+5'), await attacked(player, '2d20kl1+5'), await attacked(player, '1d20+5', { settled: true })]).toEqual(['2d20kl1+5', '1d20+5', '2d20kl1+5', '1d20+5']);
    await setMap({ wallSegments: toJson([wall(8)]) });
    expect([await roll(player), await attacked(player)]).toEqual([expect.stringMatching(/^1d20/), '1d20+5']);
    await setMap({ wallSegments: toJson([]) });
    await automation({ conditionsOnRolls: 'manual' });
    expect([await roll(player), await attacked(player)]).toEqual([expect.stringMatching(/^1d20/), '1d20+5']);
  });

  it('a frightened creature under the painted fog takes no disadvantage into a public roll, as one hidden by hand', async () => {
    const check = async () => {
      const answer = await call(gm, 'check.roll', { tokenId: 'goblin', skill: 'athletics', secret: false });
      return (await prisma.diceRoll.findUniqueOrThrow({ where: { id: answer.rollId } })).expression;
    };
    const frightened = () => stage([goblin(6, 5, { conditions: ['Frightened'], statBlock: { skills: { athletics: 4 } } }), tok('orc', 8, 5)], null);
    await frightened();
    await spell('Fear', 'frightened', 'goblin', 'orc');
    expect(await check()).toBe('2d20kl1+4');
    await setMap({ fogEnabled: true, fogData: toJson({ fogCols: 40, fogRows: 20, cellPx: 50, revealed: new Array(800).fill(false) }) });
    expect(await check()).toBe('1d20+4');
    await sleep(100);
    expect(notices('gm').some((t) => /orc, which frightens it, is in sight/.test(t))).toBe(true);
  });

  it('on a lit map one it cannot make out in the dark is not in sight', async () => {
    await table({}, { lightingEnabled: true });
    await fear();
    expect(await roll(gm)).toMatch(/^1d20/);
    await setMap({ globalIllumination: true });
    expect(await roll(gm)).toMatch(/^2d20kl1/);
  });

  it('no source, a source gone, or one the roller is not sent: the dice are as they were', async () => {
    await table();
    expect(await roll(player)).toMatch(/^1d20/);
    await spell('Fear', 'frightened', 'brann', 'gone');
    expect(await roll(player)).toMatch(/^1d20/);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await table({ visible: false });
    await fear();
    expect(await roll(player)).toMatch(/^1d20/);
    await sleep(100);
    expect(notices('gm').some((t) => /goblin, which frightens it, is in sight/.test(t))).toBe(true);
    // The DM's own secret roll counts it.
    expect(await roll(gm, { secret: true })).toMatch(/^2d20kl1/);
  });
});

describe('condition.source', () => {
  const put = (socket: ClientSocket, sourceTokenId: string | null, extra: object = {}) => call(socket, 'condition.source', { tokenId: 'brann', condition: 'frightened', sourceTokenId, ...extra });
  const table = () => stage([brann(5, 5, { conditions: ['Frightened'] }), goblin(10, 5), tok('orc', 1, 5)], null);
  const NO = 'You cannot move closer to what frightens you.';

  it('the DM sets, changes and clears it; no player is sent it', async () => {
    await table();
    expect(await drop(player, 'brann', { x: 6, y: 5 })).toBeNull();
    expect(await put(gm, 'goblin')).toEqual({ ok: true });
    expect(await drop(player, 'brann', { x: 7, y: 5 })).toBe(NO);
    expect(await put(gm, 'orc')).toEqual({ ok: true });
    expect(await prisma.activeEffect.count({ where: { campaignId } })).toBe(1);
    expect(await drop(player, 'brann', { x: 7, y: 5 })).toBeNull();
    expect(await drop(player, 'brann', { x: 6, y: 5 })).toBe(NO);
    expect(await put(gm, null)).toEqual({ ok: true });
    expect(await drop(player, 'brann', { x: 5, y: 5 })).toBeNull();
    const sent = heard.filter((h) => h.who !== 'gm' && h.event === 'effects.state').map((h) => (h.payload as { effects: unknown[] }).effects);
    expect(sent.flat()).toEqual([]);
  });

  it('only the DM, only a condition it has, not one an effect with a source gives', async () => {
    await table();
    expect(await put(player, 'goblin')).toEqual({ ok: false, error: 'Only the DM can say what a condition comes from' });
    expect(await put(gm, 'goblin', { condition: 'charmed' })).toEqual({ ok: false, error: 'That creature is not charmed' });
    expect(await put(gm, 'brann')).toEqual({ ok: false, error: 'A creature is not the source of its own condition' });
    expect(await put(gm, 'nobody')).toEqual({ ok: false, error: 'Token not found' });
    expect((await put(gm, 'goblin', { condition: 'prone' })).ok).toBe(false);
    await spell('Fear', 'frightened', 'brann', 'orc');
    expect(await put(gm, 'goblin')).toEqual({ ok: false, error: 'An effect gives that condition and names its source: change the effect' });
  });

  it('goes with the condition, and the condition stays when the source is removed', async () => {
    await table();
    await put(gm, 'goblin');
    const agent = request.agent(createTestApp());
    await agent.post('/api/auth/login').send({ email: `grip-gm-${runId}@test.mistwarden.local`, password: TEST_PASSWORD });
    const tokenUrl = (id: string) => `/api/campaigns/${campaignId}/maps/${mapId}/tokens/${id}`;
    expect((await agent.delete(tokenUrl('goblin'))).status).toBeLessThan(300);
    expect((await prisma.character.findUniqueOrThrow({ where: { id: charId } })).data).toMatchObject({ conditions: ['Frightened'] });
    expect(await drop(player, 'brann', { x: 6, y: 5 })).toBeNull();
    await put(gm, 'orc');
    expect((await agent.put(tokenUrl('brann')).send({ conditions: [] })).status).toBe(200);
    await sleep(300);
    expect(await prisma.activeEffect.count({ where: { campaignId } })).toBe(0);
    // A creature without a sheet too.
    await stage([goblin(1, 1, { conditions: ['Charmed'] }), tok('orc', 2, 2)], null);
    expect(await call(gm, 'condition.source', { tokenId: 'goblin', condition: 'charmed', sourceTokenId: 'orc' })).toEqual({ ok: true });
    expect((await agent.put(tokenUrl('goblin')).send({ conditions: ['Prone'] })).status).toBe(200);
    await sleep(300);
    expect(await prisma.activeEffect.count({ where: { campaignId } })).toBe(0);
  });
});
