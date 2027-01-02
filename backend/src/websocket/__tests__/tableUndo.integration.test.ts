// Added for Mistwarden on 2027-01-02.
/**
 * The table's Undo (services/tableUndo.ts) over real sockets and routes: each kind of act taken back and done again, by its author alone, two people
 * at once, what somebody changed since, and what a player may not be told.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, type WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { prisma } from '../../config/database';
import * as initiative from '../../services/initiative';
import * as sheetHp from '../../services/sheetHp';
import { mayEnd } from '../../services/effects';
import { GONE, recordAct, stepsHeld } from '../../services/tableUndo';
import { srdSpellEffect } from '../../utils/rules/effects/srdSpells';
import { canActOnTokenPlane } from '../../utils/spirit-layer';
import { readTokens, toJson } from '../../utils/prisma-json';
import { clearState, economyOf, getState, setState, type CombatantEntry } from '../initiativeState';

jest.setTimeout(40000);

const app = createTestApp();

const runId = randomUUID().slice(0, 8);
type Who = 'gm' | 'gm2' | 'alice' | 'bob';
const WHO: Who[] = ['gm', 'gm2', 'alice', 'bob'];
const email = (who: Who) => `tableundo-${who}-${runId}@test.mistwarden.local`;
let server: WsTestServer;
const ids = {} as Record<Who, string>;
let campaignId: string, mapId: string, rogueId: string;
const sockets = {} as Record<Who, ClientSocket>;
const http = {} as Record<Who, ReturnType<typeof request.agent>>;
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], gm2: [], alice: [], bob: [] };

const stats = Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((k) => [k, { score: 10, modifier: 0 }]));
const rogue = { characterName: 'Brannoc', classes: [{ name: 'Fighter', level: 5 }], level: 5, race: 'Human', class: 'Fighter', proficiencyBonus: 3, acMode: 'manual', armorClass: 14, stats, speed: 30, hp: { maximum: 30, current: 30, temporary: 0 }, deathSaves: { successes: 0, failures: 0 } };
const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[], showHpBar: false };
const npc = (id: string, name: string, x: number, more: object = {}) => ({ ...base, statBlock: { ac: 10 }, id, name, position: { x, y: 1 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 15, max: 15, temp: 0 }, ...more });
const tokens = () => [
  { ...base, id: 'bob', name: 'Brannoc', position: { x: 1, y: 1 }, characterId: rogueId, controlledBy: ids.bob, type: 'player', hp: null },
  { ...base, statBlock: { ac: 10 }, id: 'hound', name: 'Hound', position: { x: 1, y: 4 }, controlledBy: ids.alice, type: 'player', hp: { current: 9, max: 9, temp: 0 } },
  npc('orc', 'Orc', 5), npc('lurker', 'Lurker', 7, { visible: false }),
];
const combatant = (tokenId: string, type: 'player' | 'npc', initiative = 10): CombatantEntry => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative, hp: null, type, disposition: type === 'npc' ? 'hostile' : null, characterId: tokenId === 'bob' ? rogueId : null });

const GRAPPLE = { name: 'Grappled', source: { kind: 'condition', name: 'Grapple' }, modifiers: [{ kind: 'condition', condition: 'grappled' }], duration: { until: 'manual' }, tone: 'harmful' };
type Answer = { ok: boolean; said?: string; error?: string; gone?: true };
const quiet = (ms = 300) => new Promise((resolve) => setTimeout(resolve, ms));
const stepsOf = (who: Who) => heard[who].filter(([e]) => e === 'undo.step').map(([, p]) => p as { id: string; label: string });
/** The step an act left with who did it. */
async function step(who: Who, act: () => unknown): Promise<{ id: string; label: string }> {
  const before = stepsOf(who).length;
  await act();
  for (let i = 0; i < 100 && stepsOf(who).length === before; i++) await quiet(30);
  const made = stepsOf(who).slice(before);
  expect(made).toHaveLength(1);
  return made[0];
}
const take = (who: Who, id: string, again = false) => sockets[who].timeout(15000).emitWithAck('undo.take', { id, ...(again && { again }) }) as Promise<Answer>;
const list = async () => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens);
const token = async (id: string) => (await list()).find((t) => t.id === id);
const at = async (id: string) => (await token(id))?.position;
const sheet = async () => (await prisma.character.findUniqueOrThrow({ where: { id: rogueId } })).data as unknown as typeof rogue & { conditions?: string[] };
const url = (id = '') => `/api/campaigns/${campaignId}/maps/${mapId}/tokens${id && `/${id}`}`;
const from = (who: Who) => ({ 'X-Socket-Id': sockets[who].id! });
const edit = (who: Who, id: string, body: object) => http[who].put(url(id)).set(from(who)).send(body).then((r) => expect(r.status).toBe(200));
const drop = (who: Who, tokenId: string, x: number, y = 1) => {
  sockets[who].emit('token.move.start', { tokenId, mapId });
  sockets[who].emit('token.move.end', { tokenId, mapId, x, y });
};
const order = () => getState(campaignId).combatants.map((c) => c.tokenId);

beforeAll(async () => {
  for (const who of WHO) ids[who] = (await createTestUser({ email: email(who), displayName: `Undo ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Undo ${runId}`, ownerId: ids.gm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  rogueId = (await prisma.character.create({ data: { userId: ids.bob, campaignId, name: 'Brannoc', gameSystem: 'FIFTH_EDITION', data: toJson(rogue) } })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: ids.gm, campaignId, role: 'GM', characterIds: [] }, { userId: ids.gm2, campaignId, role: 'GM', characterIds: [] },
      { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [] }, { userId: ids.bob, campaignId, role: 'PLAYER', characterIds: [rogueId] },
    ],
  });
  mapId = (await prisma.map.create({
    data: { campaignId, name: 'Hall', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 20, height: 20, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson(tokens()) },
  })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId, status: 'ACTIVE' } });
  server = await createWsTestServer();
  for (const who of WHO) {
    http[who] = request.agent(app);
    expect((await http[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    sockets[who] = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
    sockets[who].onAny((event: string, payload: unknown) => { heard[who].push([event, payload]); });
  }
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
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  await prisma.character.update({ where: { id: rogueId }, data: { data: toJson(rogue) } });
  await quiet();
  for (const who of WHO) heard[who] = [];
});

describe('tokens', () => {
  it('a move goes back and again, the step is its author\'s alone, and a second press does nothing', async () => {
    const done = await step('gm', () => drop('gm', 'orc', 9));
    expect(done.label).toBe('Orc moved 20 feet');
    await quiet();
    for (const who of ['gm2', 'alice', 'bob'] as const) expect(stepsOf(who)).toEqual([]);
    expect(await take('gm2', done.id)).toMatchObject({ ok: false, gone: true });
    expect(await take('bob', done.id)).toEqual({ ok: false, error: GONE, gone: true });
    const both = await Promise.all([take('gm', done.id), take('gm', done.id)]);
    expect(both.filter((a) => a.ok)).toEqual([{ ok: true, said: 'Orc is back where it was.' }]);
    expect(await at('orc')).toEqual({ x: 5, y: 1 });
    expect(await take('gm', done.id, true)).toEqual({ ok: true, said: 'Orc is where it was moved to.' });
    expect(await at('orc')).toEqual({ x: 9, y: 1 });
  });

  it('a thing moved by somebody else since stays where it is, and two people take back their own', async () => {
    const mine = await step('gm', () => drop('gm', 'orc', 9));
    const other = await step('gm2', () => drop('gm2', 'orc', 11));
    expect(await take('gm', mine.id)).toEqual({ ok: false, error: 'Orc has been moved since.', gone: true });
    expect(await at('orc')).toEqual({ x: 11, y: 1 });
    expect(await take('gm2', other.id)).toMatchObject({ ok: true });
    const [a, b] = [await step('alice', () => drop('alice', 'hound', 2, 4)), await step('bob', () => drop('bob', 'bob', 3))];
    expect(await Promise.all([take('alice', a.id), take('bob', b.id)])).toMatchObject([{ ok: true }, { ok: true }]);
    expect([await at('hound'), await at('bob')]).toEqual([{ x: 1, y: 4 }, { x: 1, y: 1 }]);
  });

  it('the feet of a move come back in its turn, and no longer once it is over', async () => {
    setState(campaignId, { active: true, round: 1, currentTokenId: 'bob', combatants: [combatant('bob', 'player', 15), combatant('orc', 'npc')] });
    const spent = () => economyOf(getState(campaignId).combatants.find((c) => c.tokenId === 'bob')!).movementFt;
    const done = await step('bob', () => drop('bob', 'bob', 4));
    expect(spent()).toBe(15);
    expect(await take('bob', done.id)).toMatchObject({ ok: true });
    expect([spent(), await at('bob')]).toEqual([0, { x: 1, y: 1 }]);
    expect(await take('bob', done.id, true)).toMatchObject({ ok: true });
    expect([spent(), await at('bob')]).toEqual([15, { x: 4, y: 1 }]);
    await sockets.gm.timeout(5000).emitWithAck('initiative.next', {});
    expect(await take('bob', done.id)).toMatchObject({ ok: false, error: 'That turn is over.' });
    expect(await at('bob')).toEqual({ x: 4, y: 1 });
  });

  it('a paused session keeps a player\'s step for later, and who no longer controls the token is refused', async () => {
    const done = await step('alice', () => drop('alice', 'hound', 3, 4));
    await prisma.campaign.update({ where: { id: campaignId }, data: { status: 'PAUSED' } });
    const answer = await take('alice', done.id);
    await prisma.campaign.update({ where: { id: campaignId }, data: { status: 'ACTIVE' } });
    expect(answer).toMatchObject({ ok: false });
    expect(answer.gone).toBeUndefined();
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson((await list()).map((t) => (t.id === 'hound' ? { ...t, controlledBy: null } : t))) } });
    expect(await take('alice', done.id)).toEqual({ ok: false, error: GONE, gone: true });
  });

  it('a deleted token comes back whole, at its place in the list, with its effects and its place in the order', async () => {
    setState(campaignId, { active: true, round: 1, currentTokenId: 'bob', combatants: [combatant('bob', 'player'), combatant('orc', 'npc', 9), combatant('hound', 'player', 3)] });
    const effect = await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'orc', appliedById: ids.gm, effect: { name: 'Bless', source: { kind: 'spell', name: 'Bless' }, modifiers: [] }, remainingRounds: 10 } });
    const before = await list();
    const done = await step('gm', () => http.gm.delete(url('orc')).set(from('gm')).then((r) => expect(r.status).toBe(200)));
    expect(done.label).toBe('Orc deleted');
    expect([await token('orc'), order(), await prisma.activeEffect.count({ where: { id: effect.id } })]).toEqual([undefined, ['bob', 'hound'], 0]);
    expect(await take('gm', done.id)).toEqual({ ok: true, said: 'Orc is back on the map.' });
    expect(await list()).toEqual(before);
    expect(order()).toEqual(['bob', 'orc', 'hound']);
    expect(await prisma.activeEffect.findUnique({ where: { id: effect.id } })).toMatchObject({ remainingRounds: 10, targetTokenId: 'orc' });
    expect(await take('gm', done.id, true)).toMatchObject({ ok: true });
    expect([await token('orc'), order()]).toEqual([undefined, ['bob', 'hound']]);
  });

  it('an added token goes, unless something has come onto it since', async () => {
    const add = () => http.gm.post(url()).set(from('gm')).send({ name: 'Wolf', imageUrl: '', position: { x: 2, y: 2 }, size: { width: 1, height: 1 }, type: 'npc' }).then((r) => expect(r.status).toBe(201));
    const first = await step('gm', add);
    expect(first.label).toBe('Wolf added');
    expect(await take('gm', first.id)).toMatchObject({ ok: true });
    expect((await list()).map((t) => t.name)).not.toContain('Wolf');
    const second = await step('gm', add);
    const wolf = (await list()).find((t) => t.name === 'Wolf')!;
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: wolf.id, appliedById: ids.gm, effect: { name: 'Bless', source: { kind: 'spell', name: 'Bless' }, modifiers: [] } } });
    expect(await take('gm', second.id)).toEqual({ ok: false, error: 'Wolf has changed since.', gone: true });
    expect(await token(wolf.id)).toBeDefined();
  });

  it('hidden and shown; without the page\'s own socket a request leaves no step', async () => {
    const done = await step('gm', () => edit('gm', 'orc', { visible: false }));
    expect(done.label).toBe('Orc hidden');
    expect(await take('gm', done.id)).toMatchObject({ ok: true });
    expect((await token('orc'))!.visible).toBe(true);
    heard.gm = [];
    expect((await http.gm.put(url('orc')).send({ visible: false })).status).toBe(200);
    expect((await http.gm.put(url('orc')).set(from('bob')).send({ visible: true })).status).toBe(200);
    await quiet();
    expect([stepsOf('gm'), stepsOf('bob')]).toEqual([[], []]);
  });

  it('a hidden creature is named to no player, neither by the step nor by taking it back', async () => {
    const done = await step('gm', () => drop('gm', 'lurker', 9));
    await take('gm', done.id);
    const gone = await step('gm', () => http.gm.delete(url('lurker')).set(from('gm')));
    await take('gm', gone.id);
    await quiet();
    for (const who of ['alice', 'bob'] as const) expect(JSON.stringify(heard[who])).not.toMatch(/lurker/i);
  });

  it('a page that loads again starts with none, and its member\'s other page keeps its own', async () => {
    const done = await step('alice', () => drop('alice', 'hound', 3, 4));
    const again = await server.connectAndAuth(await server.loginAs(ids.alice), campaignId);
    const got: string[] = [];
    again.onAny((event: string) => { got.push(event); });
    await quiet();
    expect(got).not.toContain('undo.step');
    again.disconnect();
    expect(await take('alice', done.id)).toMatchObject({ ok: true });
  });
});

describe('hit points, conditions and the order', () => {
  it('hit points and a condition set by hand on a creature, left alone once somebody changed them', async () => {
    const hurt = await step('gm', () => edit('gm', 'orc', { hp: { current: 7, max: 15, temp: 0 } }));
    expect(hurt.label).toBe('Orc: 15 to 7 hit points');
    const poisoned = await step('gm', () => edit('gm', 'orc', { conditions: ['Poisoned'] }));
    expect(poisoned.label).toBe('Orc: Poisoned added');
    await edit('gm2', 'orc', { conditions: ['Poisoned', 'Prone'] });
    // Older steps are taken back beside newer ones.
    expect(await take('gm', hurt.id)).toEqual({ ok: true, said: 'Orc is back at 15 hit points.' });
    expect(await take('gm', poisoned.id)).toMatchObject({ ok: true });
    expect(await token('orc')).toMatchObject({ hp: { current: 15 }, conditions: ['Prone'] });
    await edit('gm2', 'orc', { hp: { current: 3, max: 15, temp: 0 } });
    expect(await take('gm', hurt.id, true)).toEqual({ ok: false, error: 'Orc has changed since.', gone: true });
    expect((await token('orc'))!.hp).toMatchObject({ current: 3 });
  });

  it('hit points and a condition on a sheet, by its player and by the DM; its other edits are no step', async () => {
    const hurt = await step('bob', () => sockets.bob.emit('character.hp.update', { characterId: rogueId, delta: -8 }));
    expect(hurt.label).toBe('Brannoc: 30 to 22 hit points');
    const prone = await step('bob', async () => { expect((await http.bob.put(`/api/characters/${rogueId}`).set(from('bob')).send({ data: { ...(await sheet()), conditions: ['prone'] } })).status).toBe(200); });
    expect(await take('bob', prone.id)).toMatchObject({ ok: true });
    expect(await take('bob', hurt.id)).toMatchObject({ ok: true });
    expect(await sheet()).toMatchObject({ hp: { current: 30 } });
    expect((await sheet()).conditions ?? []).toEqual([]);
    heard.bob = [];
    expect((await http.bob.put(`/api/characters/${rogueId}`).set(from('bob')).send({ data: { ...(await sheet()), alignment: 'Neutral' } })).status).toBe(200);
    await quiet();
    expect(stepsOf('bob')).toEqual([]);
  });

  it('an effect put on and one ended by hand', async () => {
    const apply = { targets: [{ tokenId: 'orc' }], effect: { name: 'Web', source: { kind: 'manual', name: 'Web' }, modifiers: [{ kind: 'condition', condition: 'restrained' }] } };
    const on = await step('gm', async () => expect(await sockets.gm.timeout(5000).emitWithAck('effect.apply', apply)).toMatchObject({ ok: true }));
    expect(on.label).toBe('Orc: Web added');
    const row = await prisma.activeEffect.findFirstOrThrow({ where: { campaignId } });
    const off = await step('gm', () => sockets.gm.timeout(5000).emitWithAck('effect.end', { id: row.id }));
    expect(off.label).toBe('Orc: Web ended');
    expect(await take('gm', off.id)).toMatchObject({ ok: true });
    expect(await prisma.activeEffect.findUnique({ where: { id: row.id } })).toEqual(row);
    expect(await take('gm', on.id)).toMatchObject({ ok: true });
    expect([await prisma.activeEffect.count({ where: { campaignId } }), (await token('orc'))!.conditions]).toEqual([0, []]);
  });

  it('a player reads how many they are sent, and a creature of another by the name it has for them', async () => {
    const page = { campaignId, userId: ids.bob, role: 'PLAYER', socketId: sockets.bob.id! };
    const put = (...on: string[]) => step('bob', () => recordAct(page, {}, () => prisma.$transaction(on.map((targetTokenId) => prisma.activeEffect.create({ data: { campaignId, targetTokenId, effect: { name: 'Bless', source: { kind: 'spell', name: 'Bless' }, modifiers: [] } } })))));
    expect((await put('orc', 'hound', 'lurker')).label).toBe('Bless: 2 targets');
    expect((await put('orc')).label).toBe('Orc: Bless added');
    expect((await put('lurker')).label).toBe('Bless added');
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson((await list()).map((t) => (t.id === 'orc' ? { ...t, nameHidden: true } : t))) } });
    expect((await put('orc')).label).not.toMatch(/Orc/);
  });

  it('who joins, leaves and where they stand, and a turn passed on', async () => {
    setState(campaignId, { active: true, round: 1, currentTokenId: 'bob', turnId: 't1', combatants: [combatant('bob', 'player', 15), combatant('orc', 'npc', 9)] });
    const joined = await step('gm', () => sockets.gm.emit('initiative.add', { tokenId: 'hound', mapId }));
    expect(joined.label).toBe('Hound added to the initiative');
    const set = await step('gm', () => sockets.gm.emit('initiative.set', { tokenId: 'hound', mapId, value: 20 }));
    expect(order()).toEqual(['hound', 'bob', 'orc']);
    const moved = await step('gm', () => sockets.gm.emit('initiative.reorder', { orderedTokenIds: ['orc', 'hound', 'bob'] }));
    for (const s of [moved, set, joined]) expect(await take('gm', s.id)).toMatchObject({ ok: true });
    expect(order()).toEqual(['bob', 'orc']);
    const out = await step('gm', () => sockets.gm.emit('initiative.remove', { tokenId: 'orc' }));
    expect(await take('gm', out.id)).toMatchObject({ ok: true });
    expect(order()).toEqual(['bob', 'orc']);
    const next = await step('gm', () => sockets.gm.timeout(5000).emitWithAck('initiative.next', {}));
    expect(getState(campaignId).currentTokenId).toBe('orc');
    expect(await take('gm', next.id)).toMatchObject({ ok: true });
    expect(getState(campaignId)).toMatchObject({ currentTokenId: 'bob', round: 1 });
  });
});

describe('the slot of a cast that its sheet spends (castEventId)', () => {
  const caster = (expended: number) => ({ ...rogue, spellcasting: { slots: Object.fromEntries(Array.from({ length: 9 }, (_, i) => [i + 1, i === 0 ? { total: 4, expended } : { total: 0, expended: 0 }])), spells: [] } });
  const slots = async () => ((await sheet()) as unknown as ReturnType<typeof caster>).spellcasting.slots[1].expended;
  const save = (body: object) => http.bob.put(`/api/characters/${rogueId}`).set(from('bob')).send(body).then((r) => expect(r.status).toBe(200));
  const undo = (eventId: string, again = false) => sockets.gm.timeout(15000).emitWithAck('combat.undo', { eventId, ...(again && { again }) }) as Promise<Answer>;
  const apply = async (eventId: string) => expect(await sockets.gm.timeout(15000).emitWithAck('combat.apply', { eventId })).toMatchObject({ ok: true });
  /** A spell that hurts the orc, or not: the DM's Undo is there for its slot alone then. */
  const cast = async (hurts = true): Promise<string> => {
    await prisma.character.update({ where: { id: rogueId }, data: { data: toJson(caster(0)) } });
    setState(campaignId, { active: true, round: 1, currentTokenId: 'bob', combatants: [combatant('bob', 'player'), combatant('orc', 'npc')] });
    const done = await sockets.bob.timeout(15000).emitWithAck('combat.request', { kind: 'attack', mapId, actorTokenId: 'bob', targetTokenId: 'orc', roll: { expression: hurts ? '1d1+29' : '1d1-20' }, damage: { expression: '1d1+4', parts: [{ expression: '1d1+4', type: 'fire' }] }, spell: { name: 'Fire Bolt', slotLevel: 1 } }) as Answer & { eventId: string };
    expect(done).toMatchObject({ ok: true });
    await save({ data: caster(1), castEventId: done.eventId });
    await apply(done.eventId);
    return done.eventId;
  };

  it.each([['that hit', true], ['that missed', false]])('of one %s: back once with the DM\'s Undo, spent again with it, and no step of the player\'s', async (_name, hurts) => {
    const id = await cast(hurts);
    expect([await slots(), stepsOf('bob')]).toEqual([1, []]);
    expect(await undo(id)).toEqual({ ok: true });
    expect(await slots()).toBe(0);
    expect(await undo(id)).toMatchObject({ ok: false });
    expect(await undo(id, true)).toEqual({ ok: true });
    expect(await undo(id, true)).toMatchObject({ ok: false });
    expect(await slots()).toBe(1);
  });
  it('one spent since stays spent', async () => {
    const id = await cast();
    await save({ data: caster(2) });
    expect(await undo(id)).toEqual({ ok: true });
    expect(await slots()).toBe(1);
  });
  it('one a rest gave back is not given back again', async () => {
    const id = await cast();
    await save({ data: caster(0), rest: 'long' });
    await save({ data: caster(1) });
    expect(await undo(id)).toEqual({ ok: true });
    expect(await slots()).toBe(1);
  });
  it('a cast that is not this character\'s gives nothing back', async () => {
    await prisma.character.update({ where: { id: rogueId }, data: { data: toJson(caster(0)) } });
    setState(campaignId, { active: true, round: 1, currentTokenId: 'orc', combatants: [combatant('bob', 'player'), combatant('orc', 'npc')] });
    const done = await sockets.gm.timeout(15000).emitWithAck('combat.request', { kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId: 'hound', roll: { expression: '1d1+29' }, damage: { expression: '1d1+4', parts: [{ expression: '1d1+4', type: 'fire' }] } }) as Answer & { eventId: string };
    await save({ data: caster(1), castEventId: done.eventId });
    await apply(done.eventId);
    expect(await undo(done.eventId)).toEqual({ ok: true });
    expect(await slots()).toBe(1);
  });
  it('one whose save comes only after the DM took the cast back is free, and is spent with it again', async () => {
    await prisma.character.update({ where: { id: rogueId }, data: { data: toJson(caster(0)) } });
    setState(campaignId, { active: true, round: 1, currentTokenId: 'bob', combatants: [combatant('bob', 'player'), combatant('orc', 'npc')] });
    const done = await sockets.bob.timeout(15000).emitWithAck('combat.request', { kind: 'attack', mapId, actorTokenId: 'bob', targetTokenId: 'orc', roll: { expression: '1d1+29' }, damage: { expression: '1d1+4', parts: [{ expression: '1d1+4', type: 'fire' }] }, spell: { name: 'Fire Bolt', slotLevel: 1 } }) as Answer & { eventId: string };
    await apply(done.eventId);
    expect(await undo(done.eventId)).toEqual({ ok: true });
    const saved = await http.bob.put(`/api/characters/${rogueId}`).set(from('bob')).send({ data: caster(1), castEventId: done.eventId });
    expect([saved.status, await slots(), saved.body.character.data.spellcasting.slots[1].expended]).toEqual([200, 0, 0]);
    expect(await undo(done.eventId, true)).toEqual({ ok: true });
    expect(await slots()).toBe(1);
  });
});

describe('somebody else at the same moment', () => {
  const turned = () => { const state = getState(campaignId); setState(campaignId, { ...state, combatants: [...state.combatants].reverse() }); };
  beforeEach(() => { setState(campaignId, { active: true, round: 1, currentTokenId: 'bob', turnId: 't1', combatants: [combatant('bob', 'player', 15), combatant('orc', 'npc', 9)] }); });

  it.each(['gm', 'bob'] as const)('an order changed while %s set hit points is not turned back with them', async (who) => {
    const real = sheetHp.emitHitPoints;
    const sending = jest.spyOn(sheetHp, 'emitHitPoints').mockImplementationOnce(async (...args) => { turned(); return real(...args); });
    const hurt = await step(who, () => sockets[who].emit('character.hp.update', { characterId: rogueId, delta: -8 }));
    sending.mockRestore();
    expect(order()).toEqual(['orc', 'bob']);
    expect(await take(who, hurt.id)).toMatchObject({ ok: true });
    expect([order(), (await sheet()).hp.current]).toEqual([['orc', 'bob'], 30]);
  });

  it('a creature added leaves the others where somebody else put them', async () => {
    setState(campaignId, { ...getState(campaignId), combatants: [combatant('bob', 'player'), combatant('orc', 'npc')] });
    const real = initiative.addCombatant;
    const adding = jest.spyOn(initiative, 'addCombatant').mockImplementationOnce(async (...args) => { turned(); return real(...args); });
    const joined = await step('gm', () => sockets.gm.emit('initiative.add', { tokenId: 'hound', mapId }));
    adding.mockRestore();
    expect(order()).toEqual(['orc', 'bob', 'hound']);
    expect(await take('gm', joined.id)).toMatchObject({ ok: true });
    expect(order()).toEqual(['orc', 'bob']);
  });

  it('an order set by hand goes back in its sequence alone: who joined and who rolled in that moment stays', async () => {
    const real = initiative.reorderCombatants;
    const sorting = jest.spyOn(initiative, 'reorderCombatants').mockImplementationOnce(async (...args) => {
      const done = await real(...args);
      const state = getState(campaignId);
      setState(campaignId, { ...state, combatants: [...state.combatants.map((c) => (c.tokenId === 'bob' ? { ...c, initiative: 21 } : c)), combatant('hound', 'player', 2)] });
      return done;
    });
    const sorted = await step('gm', () => sockets.gm.emit('initiative.reorder', { orderedTokenIds: ['orc', 'bob'] }));
    sorting.mockRestore();
    expect(order()).toEqual(['orc', 'bob', 'hound']);
    expect(await take('gm', sorted.id)).toMatchObject({ ok: true });
    expect(getState(campaignId).combatants.map((c) => [c.tokenId, c.initiative])).toEqual([['bob', 21], ['orc', 9], ['hound', 2]]);
  });

  it('a refused act leaves no step, whatever changed meanwhile', async () => {
    const adding = jest.spyOn(initiative, 'addCombatant').mockImplementationOnce(async () => { const state = getState(campaignId); setState(campaignId, { ...state, combatants: state.combatants.map((c) => (c.tokenId === 'orc' ? { ...c, initiative: 3 } : c)) }); return { ok: false, status: 409, error: 'No' }; });
    sockets.gm.emit('initiative.add', { tokenId: 'orc', mapId });
    await quiet();
    adding.mockRestore();
    expect(stepsOf('gm')).toEqual([]);
  });

  it('a write that was rolled back leaves no step', async () => {
    const page = { campaignId, userId: ids.gm, role: 'GM', socketId: sockets.gm.id! };
    const hide = (t: Awaited<ReturnType<typeof list>>, id: string) => toJson(t.map((k) => (k.id === id ? { ...k, visible: false } : k)));
    const before = await list();
    const fail = () => prisma.$transaction(async (tx) => { await tx.map.update({ where: { id: mapId }, data: { tokens: hide(before, 'orc') } }); throw new Error('no'); }).catch(() => undefined);
    await recordAct(page, { tokenId: 'orc' }, fail);
    await quiet();
    expect(stepsOf('gm')).toEqual([]);
    // Tried again, the one that held is the step.
    const done = await step('gm', () => recordAct(page, { tokenId: 'orc' }, async () => { await fail(); await prisma.map.update({ where: { id: mapId }, data: { tokens: hide(before, 'orc') } }); }));
    expect(await take('gm', done.id)).toMatchObject({ ok: true });
    expect(await list()).toEqual(before);
  });

  it('what may be done is asked of the transaction that takes it back', async () => {
    const row = await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'orc', effect: { name: 'Bless', source: { kind: 'spell', name: 'Bless' }, modifiers: [] } } });
    const asked = await prisma.$transaction(async (tx) => {
      await tx.map.update({ where: { id: mapId }, data: { tokens: toJson((await list()).map((t) => (t.id === 'orc' ? { ...t, controlledBy: ids.alice, layer: 'spirit' } : t))) } });
      const member = { campaignId, userId: ids.alice, role: 'PLAYER' };
      const may = [await mayEnd(member, row, tx), await canActOnTokenPlane('PLAYER', { layer: 'spirit' }, campaignId, ids.alice, tx)];
      return [...may, await mayEnd(member, row), await canActOnTokenPlane('PLAYER', { layer: 'spirit' }, campaignId, ids.alice)];
    });
    expect(asked).toEqual([true, true, false, false]);
  });
});

describe('who may, and when', () => {
  it('a player who only watches now takes nothing back', async () => {
    const hurt = await step('bob', () => sockets.bob.emit('character.hp.update', { characterId: rogueId, delta: -8 }));
    const role = (to: 'PLAYER' | 'SPECTATOR') => prisma.campaignMembership.update({ where: { userId_campaignId: { userId: ids.bob, campaignId } }, data: { role: to } });
    await role('SPECTATOR');
    const answer = await take('bob', hurt.id);
    await role('PLAYER');
    expect([answer, (await sheet()).hp.current]).toEqual([{ ok: false, error: GONE, gone: true }, 22]);
  });

  it('a player\'s move goes back in the turn it was made in, or while there is still no fight; the DM\'s always', async () => {
    const fight = (turnId: string) => setState(campaignId, { active: true, round: 1, currentTokenId: 'bob', turnId, combatants: [combatant('bob', 'player', 15), combatant('orc', 'npc', 9)] });
    const before = await step('alice', () => drop('alice', 'hound', 2, 4));
    const orc = await step('gm', () => drop('gm', 'orc', 9));
    fight('t1');
    expect(await take('alice', before.id)).toEqual({ ok: false, error: 'A fight has started since.', gone: true });
    expect(await take('gm', orc.id)).toMatchObject({ ok: true });
    const within = await step('alice', () => drop('alice', 'hound', 3, 4));
    expect(await take('alice', within.id)).toMatchObject({ ok: true });
    expect(await take('alice', within.id, true)).toMatchObject({ ok: true });
    fight('t2');
    expect(await take('alice', within.id)).toEqual({ ok: false, error: 'That turn is over.', gone: true });
    clearState(campaignId);
    expect(await take('alice', within.id)).toMatchObject({ ok: false, error: 'That turn is over.' });
    expect(await at('hound')).toEqual({ x: 3, y: 4 });
  });

  it('a move taken back ends no grapple', async () => {
    const near = await step('gm', () => drop('gm', 'orc', 2));
    const grapple = await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: rogueId, sourceTokenId: 'orc', effect: GRAPPLE } });
    expect(await take('gm', near.id)).toMatchObject({ ok: true });
    await quiet();
    expect([await at('orc'), await prisma.activeEffect.count({ where: { id: grapple.id } })]).toEqual([{ x: 5, y: 1 }, 1]);
  });

  describe('a grapple and a move', () => {
    const STAYS = 'The grapple stays as it is.';
    const ENDED = 'The grapple that ended with the move does not come back.';
    const grappled = (more: object = {}) => prisma.activeEffect.create({ data: { campaignId, targetCharacterId: rogueId, sourceTokenId: 'orc', effect: GRAPPLE, ...more } });
    const count = () => prisma.activeEffect.count({ where: { campaignId } });

    it('grappled after it: said where the two are out of reach then, and with the move done again too', async () => {
      const near = await step('gm', () => drop('gm', 'orc', 2));
      await grappled();
      expect(await take('gm', near.id)).toEqual({ ok: true, said: `Orc is back where it was. ${STAYS}` });
      expect(await take('gm', near.id, true)).toEqual({ ok: true, said: 'Orc is where it was moved to.' });
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      const away = await step('gm', () => drop('gm', 'orc', 9));
      expect(await take('gm', away.id)).toEqual({ ok: true, said: 'Orc is back where it was.' });
      await grappled();
      expect(await take('gm', away.id, true)).toEqual({ ok: true, said: `Orc is where it was moved to. ${STAYS}` });
      expect(await count()).toBe(1);
    });

    it('ended by it: it does not come back, and that is said, but not to a player of what they are not shown', async () => {
      await step('gm', () => drop('gm', 'orc', 2));
      await grappled();
      const away = await step('gm', () => drop('gm', 'orc', 9));
      expect(await count()).toBe(0);
      expect(await take('gm', away.id)).toEqual({ ok: true, said: `Orc is back where it was. ${ENDED}` });
      expect(await take('gm', away.id, true)).toEqual({ ok: true, said: 'Orc is where it was moved to.' });
      expect(await take('gm', away.id)).toMatchObject({ said: expect.stringContaining(ENDED) });

      for (const [more, said] of [[{}, ` ${ENDED}`], [{ hidden: true }, ''], [{ sourceTokenId: 'lurker' }, '']] as const) {
        await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (['orc', 'lurker'].includes(t.id) ? { ...t, position: { x: 2, y: 1 } } : t))) } });
        await grappled(more);
        const own = await step('bob', () => drop('bob', 'bob', 1, 6));
        expect(await count()).toBe(0);
        expect(await take('bob', own.id)).toEqual({ ok: true, said: `Brannoc is back where it was.${said}` });
      }
    });
  });

  it('an area that follows a token goes back with its move', async () => {
    const { x: anchorX, y: anchorY } = { x: 275, y: 925 };
    const area = await prisma.mapArea.create({ data: { mapId, authorId: ids.gm, shape: 'sphere', anchorX, anchorY, sizeFt: 10, label: 'Gloom', followTokenId: 'orc' } });
    const where = async () => { const { anchorX: x, anchorY: y } = await prisma.mapArea.findUniqueOrThrow({ where: { id: area.id } }); return { x, y }; };
    const moved = await step('gm', () => drop('gm', 'orc', 9));
    await quiet();
    const there = await where();
    expect(await take('gm', moved.id)).toMatchObject({ ok: true });
    const back = await where();
    await prisma.mapArea.delete({ where: { id: area.id } });
    expect([there, back]).toEqual([{ x: 475, y: 925 }, { x: 275, y: 925 }]);
  });

  it('a player\'s move does not go back through a door locked since', async () => {
    const done = await step('alice', () => drop('alice', 'hound', 3, 4));
    await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([{ id: randomUUID(), x1: 125, y1: 0, x2: 125, y2: 1000, type: 'door-locked' }]) } });
    const answer = await take('alice', done.id);
    await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([]) } });
    expect(answer).toMatchObject({ ok: false });
    expect(await at('hound')).toEqual({ x: 3, y: 4 });
  });

  it('the steps of a member who is removed go, and those of a campaign that is deleted', async () => {
    const eve = (await createTestUser({ email: `tableundo-eve-${runId}@test.mistwarden.local`, displayName: 'Undo eve' })).id;
    await prisma.campaignMembership.create({ data: { userId: eve, campaignId, role: 'PLAYER', characterIds: [] } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson((await list()).map((t) => (t.id === 'hound' ? { ...t, controlledBy: eve } : t))) } });
    const socket = await server.connectAndAuth(await server.loginAs(eve), campaignId);
    socket.emit('token.move.start', { tokenId: 'hound', mapId });
    socket.emit('token.move.end', { tokenId: 'hound', mapId, x: 2, y: 4 });
    await quiet();
    const held = [stepsHeld(campaignId, eve)];
    expect((await http.gm.delete(`/api/campaigns/${campaignId}/members/${eve}`)).status).toBe(200);
    held.push(stepsHeld(campaignId, eve));
    socket.disconnect();

    const other = (await prisma.campaign.create({ data: { name: `Undo gone ${runId}`, ownerId: ids.gm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION', status: 'ACTIVE' } })).id;
    await prisma.campaignMembership.create({ data: { userId: ids.gm, campaignId: other, role: 'GM', characterIds: [] } });
    const hall = (await prisma.map.create({ data: { campaignId: other, name: 'Hall', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 20, height: 20, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson([]) } })).id;
    const page = await server.connectAndAuth(await server.loginAs(ids.gm), other);
    expect((await http.gm.post(`/api/campaigns/${other}/maps/${hall}/tokens`).set({ 'X-Socket-Id': page.id! }).send({ name: 'Wolf', imageUrl: '', position: { x: 2, y: 2 }, size: { width: 1, height: 1 }, type: 'npc' })).status).toBe(201);
    await quiet();
    held.push(stepsHeld(other, ids.gm));
    expect((await http.gm.delete(`/api/campaigns/${other}`)).status).toBe(200);
    held.push(stepsHeld(other, ids.gm));
    page.disconnect();
    await prisma.user.delete({ where: { id: eve } });
    expect(held).toEqual([1, 0, 1, 0]);
  });
});

describe('what hangs on a concentration', () => {
  const holds = (spell: string | null, startedAt = '2027-01-01T10:00:00.000Z') => prisma.character.update({ where: { id: rogueId }, data: { data: toJson({ ...rogue, concentration: spell && { spell, startedAt } }) } });
  const web = (more: object = {}) => prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'orc', sourceCharacterId: rogueId, concentrationOf: rogueId, appliedById: ids.gm, remainingRounds: 10, setConditions: ['restrained'], effect: { name: 'Web', source: { kind: 'spell', name: 'Web' }, modifiers: [{ kind: 'condition', condition: 'restrained' }] }, ...more } });
  const caught = async () => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson((await list()).map((t) => (t.id === 'orc' ? { ...t, conditions: ['Poisoned', 'Restrained'] } : t))) } });
  const effects = () => prisma.activeEffect.count({ where: { campaignId } });
  const end = async (id: string) => step('gm', () => sockets.gm.timeout(5000).emitWithAck('effect.end', { id }));
  beforeEach(async () => { await holds('Web'); });

  it('an effect ended by hand is back while it is held, and not once it is over or another is', async () => {
    await caught();
    const off = await end((await web()).id);
    expect(await take('gm', off.id)).toEqual({ ok: true, said: 'Web on Orc is there again.' });
    expect([await effects(), (await token('orc'))!.conditions]).toEqual([1, expect.arrayContaining(['Poisoned', expect.stringMatching(/restrained/i)])]);
    expect(await take('gm', off.id, true)).toMatchObject({ ok: true });
    for (const now of [null, 'Bless'] as const) {
      await holds(now);
      expect(await take('gm', off.id)).toEqual({ ok: false, error: 'Web cannot come back, its caster no longer concentrates on it.', gone: true });
      expect([await effects(), (await token('orc'))!.conditions]).toEqual([0, ['Poisoned']]);
    }
  });

  it('one cast anew since holds only what came of the new cast', async () => {
    const off = await end((await web()).id);
    await holds('Web', '2027-01-01T11:00:00.000Z');
    expect(await take('gm', off.id)).toMatchObject({ ok: false, gone: true });
    expect(await effects()).toBe(0);
  });

  it('a deleted token comes back without it and its conditions, the answer says so, and both ways go on working', async () => {
    await caught();
    await web();
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'orc', appliedById: ids.gm, effect: { name: 'Marked', source: { kind: 'manual', name: 'Marked' }, modifiers: [] } } });
    const gone = await step('gm', () => http.gm.delete(url('orc')).set(from('gm')));
    await holds(null);
    expect(await take('gm', gone.id)).toEqual({ ok: true, said: 'Orc is back on the map. Web was left out, its caster no longer concentrates on it.' });
    expect([await effects(), (await token('orc'))!.conditions]).toEqual([1, ['Poisoned']]);
    expect(await take('gm', gone.id, true)).toEqual({ ok: true, said: 'Orc is deleted again.' });
    expect([await effects(), await token('orc')]).toEqual([0, undefined]);
    expect(await take('gm', gone.id)).toEqual({ ok: true, said: 'Orc is back on the map.' });
  });

  it('the last creature a spell was on, deleted: it comes back beside what its caster concentrates on by now', async () => {
    const held = async () => (await sheet() as { concentration?: { spell: string } | null }).concentration?.spell ?? null;
    await holds('Hold Person');
    await web({ effect: toJson(srdSpellEffect('hold person')), setConditions: ['paralyzed'] });
    const gone = await step('gm', () => http.gm.delete(url('orc')).set(from('gm')));
    await quiet();
    expect([await token('orc'), await effects(), await held()]).toEqual([undefined, 0, null]);
    // Nothing since: all of it is back.
    expect(await take('gm', gone.id)).toEqual({ ok: true, said: 'Orc is back on the map.' });
    expect([await effects(), await held()]).toEqual([1, 'Hold Person']);
    expect(await take('gm', gone.id, true)).toMatchObject({ ok: true });
    expect(await held()).toBeNull();
    await holds('Bless');
    expect(await take('gm', gone.id)).toEqual({ ok: true, said: 'Orc is back on the map. Hold Person was left out, its caster no longer concentrates on it.' });
    expect([!!(await token('orc')), await effects(), await held()]).toEqual([true, 0, 'Bless']);
    expect(await take('gm', gone.id, true)).toEqual({ ok: true, said: 'Orc is deleted again.' });
    expect(await held()).toBe('Bless');
  });

  it('a concentration let go by its player, with another since, is not put over that one', async () => {
    const over = await step('bob', async () => { expect((await http.bob.put(`/api/characters/${rogueId}`).set(from('bob')).send({ data: { ...(await sheet()), concentration: null } })).status).toBe(200); });
    await holds('Bless');
    expect(await take('bob', over.id)).toEqual({ ok: false, error: 'Web cannot come back, its caster no longer concentrates on it.', gone: true });
    expect((await sheet() as { concentration?: { spell: string } }).concentration?.spell).toBe('Bless');
  });

  it('a summoned creature stays gone with the spell that called it, and its place in the order with it', async () => {
    const summon = { casterCharacterId: rogueId, casterTokenId: 'bob', spell: 'Web', slotLevel: 3, concentration: true, effectId: null, castAt: '2027-01-01T10:00:00.000Z' };
    const wolf = async () => { await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...tokens(), npc('wolf', 'Wolf', 9, { summon })]) } }); setState(campaignId, { active: true, round: 1, currentTokenId: 'bob', combatants: [combatant('bob', 'player'), combatant('wolf', 'npc', 3)] }); };
    const remove = () => step('gm', () => http.gm.delete(url('wolf')).set(from('gm')));
    await wolf();
    const held = await remove();
    expect(await take('gm', held.id)).toMatchObject({ ok: true });
    expect([!!(await token('wolf')), order()]).toEqual([true, ['bob', 'wolf']]);
    await wolf();
    const over = await remove();
    await holds(null);
    expect(await take('gm', over.id)).toEqual({ ok: false, error: 'Wolf cannot come back, its caster no longer concentrates on it.', gone: true });
    expect([await token('wolf'), order()]).toEqual([undefined, ['bob']]);
  });

  it('the spell of a creature without a sheet, on its player\'s own: left out by name', async () => {
    const held = (spell: string | null) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'orc' && spell ? { ...t, creatureState: { concentration: { spell, startedAt: 'a' } } } : t))) } });
    const on = () => web({ targetTokenId: null, targetCharacterId: rogueId, sourceCharacterId: null, sourceTokenId: 'orc', concentrationOf: 'orc', setConditions: [] });
    const ended = async () => {
      await held('Web');
      const { id } = await on();
      const off = await step('bob', () => sockets.bob.timeout(5000).emitWithAck('effect.end', { id }));
      await held(null);
      return take('bob', off.id);
    };
    expect(await ended()).toEqual({ ok: false, error: 'Web cannot come back, its caster no longer concentrates on it.', gone: true });
    expect(await effects()).toBe(0);
  });

  it('a player is told of it only where they may know who holds it, and what hung on it', async () => {
    const caster = (id: string, spell: string | null) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === id && spell ? { ...t, creatureState: { concentration: { spell, startedAt: 'a' } } } : t))) } });
    const page = { campaignId, userId: ids.bob, role: 'PLAYER', socketId: sockets.bob.id! };
    const SAID = (what: string) => ({ ok: false, error: `${what} cannot come back, its caster no longer concentrates on it.`, gone: true });
    const NOTHING = { ok: false, error: GONE, gone: true };
    for (const [holder, answer] of [['orc', SAID('Web')], ['lurker', NOTHING]] as const) {
      await caster(holder, 'Web');
      const { id } = await web({ targetTokenId: null, targetCharacterId: rogueId, sourceCharacterId: null, sourceTokenId: holder, concentrationOf: holder, setConditions: [] });
      const off = await step('bob', () => sockets.bob.timeout(5000).emitWithAck('effect.end', { id }));
      await caster(holder, null);
      expect([holder, await take('bob', off.id)]).toEqual([holder, answer]);
    }
    for (const [kept, answer] of [[{}, SAID('Gloom')], [{ hiddenFromPlayers: true }, NOTHING], [{ audience: 'GM' }, NOTHING]] as const) {
      await caster('orc', 'Web');
      const area = await prisma.mapArea.create({ data: { mapId, authorId: ids.gm, shape: 'sphere', anchorX: 900, anchorY: 900, sizeFt: 5, label: 'Gloom', concentrationOf: 'orc', ...kept } });
      const off = await step('bob', () => recordAct(page, {}, async () => { await prisma.mapArea.delete({ where: { id: area.id } }); }));
      await caster('orc', null);
      expect([kept, await take('bob', off.id)]).toEqual([kept, answer]);
    }
  });

  it('who may not end the effect any more is told nothing of its concentration', async () => {
    const put = (controlledBy: string | null, spell: string | null) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'hound' ? { ...t, controlledBy } : t.id === 'orc' && spell ? { ...t, creatureState: { concentration: { spell, startedAt: 'a' } } } : t))) } });
    await put(ids.alice, 'Web');
    const { id } = await web({ targetTokenId: 'hound', sourceCharacterId: null, sourceTokenId: 'orc', concentrationOf: 'orc', setConditions: [] });
    const off = await step('alice', () => sockets.alice.timeout(5000).emitWithAck('effect.end', { id }));
    await put(null, null);
    expect(await take('alice', off.id)).toEqual({ ok: false, error: GONE, gone: true });
  });

  it('an act that ended the concentration itself brings it back with all it held', async () => {
    await web();
    const over = await step('bob', async () => { expect((await http.bob.put(`/api/characters/${rogueId}`).set(from('bob')).send({ data: { ...(await sheet()), concentration: null } })).status).toBe(200); });
    expect(await effects()).toBe(0);
    expect(await take('bob', over.id)).toMatchObject({ ok: true });
    expect([await effects(), (await sheet() as { concentration?: { spell: string } }).concentration?.spell]).toEqual([1, 'Web']);
  });
});
