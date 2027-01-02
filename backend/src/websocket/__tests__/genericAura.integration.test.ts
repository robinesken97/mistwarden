// Added for Mistwarden on 2026-12-18.
/**
 * The generic aura over the socket and the services (services/areaZones.ts,
 * effects/aura.ts): a GM, a cleric's player, an ally character, and tokens.
 *
 * - Per grant: an effect in force on the cleric that gives a generic aura
 *   puts the grant on the creatures in its radius as an area row, on none out
 *   of it, and the rows end with the effect.
 * - It follows its holder and its targets as they move.
 * - It ends with its source: the effect ended by hand, its concentration
 *   broken, its holder at 0 hit points.
 * - `zeroHpRegain` heals a creature at 0 hit points as its turn starts, and
 *   none above it; `healPrompt` is said to the holder.
 * - Damage, temporary hit points and speed at a creature's turn, on a sheet and on a token, and initiative; its owner is told
 *   nothing of them while the holder is hidden.
 * - An aura that waits for a state begins and ends with it, however the
 *   state begins and ends.
 * - Aura of Devotion (SRD 5.1, Oath of Devotion) on a 7th-level paladin's
 *   sheet: its allies within 10 feet can't be charmed.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { hashPassword } from '../../services/auth';
import { toJson } from '../../utils/prisma-json';
import { zonesAfterCharacter, zonesAfterConditions, featureAuraId, syncZones } from '../../services/areaZones';
import { clearEffectConditions, endConcentration, type EndedRow } from '../../services/effects';
import { onTurnChange, passTime, runHook } from '../../services/effectClock';
import { PRACTICE_STAT_BLOCKS } from '../../services/practiceCampaign';
import { rollInitiative, sendInitiativeState } from '../../services/initiative';
import type { InitiativeAsk } from '../../services/initiativeAsks';
import { clearState, setState } from '../initiativeState';
import { endStatesOfUnconscious } from '../../services/unconsciousStates';
import { stateEffect } from '../../utils/rules/effects/states';
import { SRD_FEATURES } from '../../utils/rules/effects/srdFeatures';
import { readEffects, type AuraGrants, type Effect } from '../../utils/rules/effects/model';
import { getSocketInstance } from '../utils';

jest.setTimeout(60000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let clericChar: string;
let allyChar: string;
let paladinChar: string;
let gm: ClientSocket;
const open: ClientSocket[] = [];

type Answer = { ok: boolean; error?: string; applied?: string[] };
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
const cleric = `cleric-${runId}`;
const allyTok = `ally-${runId}`;
const near = `near-${runId}`;
const far = `far-${runId}`;
const foe = `foe-${runId}`;
const paladin = `paladin-${runId}`;
const tok = (id: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', ...extra,
});
const stats = { strength: { score: 10 }, dexterity: { score: 10 }, constitution: { score: 12 }, intelligence: { score: 10 }, wisdom: { score: 16 }, charisma: { score: 14 } };
const clericSheet = (current = 30) => ({ characterName: 'Ilse', level: 5, proficiencyBonus: 3, stats, concentration: true, hp: { current, maximum: 30, temporary: 0 } });
const allySheet = (current = 20) => ({ characterName: 'Odo', level: 5, proficiencyBonus: 3, stats, hp: { current, maximum: 20, temporary: 0 } });
const paladinSheet = (level: number) => ({ characterName: 'Brann', level, proficiencyBonus: 3, classes: [{ name: 'Paladin', level }], features: [{ name: 'Aura of Devotion' }], stats, hp: { current: 50, maximum: 50, temporary: 0 } });

const areaRows = () => prisma.activeEffect.findMany({ where: { campaignId, effect: { path: ['source', 'kind'], equals: 'area' } } });
const rowsOn = async (who: { tokenId?: string; characterId?: string }) => (await areaRows()).filter((r) => (who.tokenId ? r.targetTokenId === who.tokenId : r.targetCharacterId === who.characterId));
const effectOf = (row: { effect: unknown }): Effect => readEffects([row.effect])![0];
const ring = (grants: AuraGrants, reach?: 'allies' | 'enemies' | 'all') => ({
  name: 'Warding Ring', source: { kind: 'spell', name: 'Warding Ring' },
  modifiers: [{ kind: 'aura', feet: 10, grants, ...(reach && { reach }) }],
});
/** Put the aura on the cleric, held by its concentration; the zones are worked out as it goes into force. */
async function cast(grants: AuraGrants, reach?: 'allies' | 'enemies' | 'all'): Promise<string> {
  const answer = await call(gm, 'effect.apply', { targets: [{ characterId: clericChar }], effect: ring(grants, reach), sourceCharacterId: clericChar, concentration: true });
  expect(answer).toMatchObject({ ok: true });
  return answer.applied![0];
}
async function move(tokenId: string, x: number, y: number): Promise<void> {
  const moved = waitForEvent(gm, 'token.moved');
  gm.emit('token.move.start', { tokenId, mapId });
  gm.emit('token.move.end', { tokenId, mapId, x, y });
  await moved;
}

beforeAll(async () => {
  const users = await Promise.all(['gm', 'player'].map((name) =>
    prisma.user.create({ data: { email: `aura-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Aura ${name}` } })));
  [gmId, playerId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Aura ${runId}`, ownerId: gmId, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION' } })).id;
  clericChar = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Ilse', gameSystem: 'FIFTH_EDITION', data: toJson(clericSheet()) } })).id;
  allyChar = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Odo', gameSystem: 'FIFTH_EDITION', data: toJson(allySheet()) } })).id;
  paladinChar = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Brann', gameSystem: 'FIFTH_EDITION', data: toJson(paladinSheet(7)) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [clericChar, allyChar, paladinChar] },
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Chapel', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 30, height: 30, gridSize: 50, fogEnabled: false, annotations: [], tokens: [],
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId, automation: { effects: 'auto' } } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  open.push(gm);
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.character.update({ where: { id: clericChar }, data: { data: toJson(clericSheet()) } });
  await prisma.character.update({ where: { id: allyChar }, data: { data: toJson(allySheet()) } });
  await prisma.character.update({ where: { id: paladinChar }, data: { data: toJson(paladinSheet(7)) } });
  // The cleric at (2,2); its ally character and a friendly NPC 5 feet off; a friendly NPC 40 feet off; a foe 5 feet off.
  // The paladin is on the map only for Aura of Devotion: it is its own aura's holder.
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
    tok(cleric, 2, 2, { characterId: clericChar, controlledBy: playerId, type: 'player' }),
    tok(allyTok, 3, 2, { characterId: allyChar, controlledBy: playerId, type: 'player' }),
    tok(near, 2, 1, { disposition: 'friendly' }),
    tok(far, 10, 2, { disposition: 'friendly' }),
    tok(foe, 2, 3, { disposition: 'hostile', hp: { current: 7, max: 7, temp: 0 } }),
  ]) } });
});

afterAll(async () => {
  for (const socket of open) socket.disconnect();
  await server?.close();
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.campaignMembership.deleteMany({ where: { campaignId } });
  await prisma.campaign.delete({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
});

describe('each grant: in the radius, out of it, and ended with its source', () => {
  const cases: Array<[string, AuraGrants, Partial<Effect>]> = [
    ['resist', { resist: ['necrotic'] }, { modifiers: [{ kind: 'resist', damage: ['necrotic'], level: 'resistance' }] }],
    ['conditionImmunity', { conditionImmunity: ['frightened'] }, { modifiers: [{ kind: 'conditionImmunity', conditions: ['frightened'] }] }],
    ['saveAdvantage all', { saveAdvantage: 'all' }, { modifiers: [{ kind: 'roll', on: { kind: 'save' }, mode: 'adv' }] }],
    ['saveAdvantage spells', { saveAdvantage: 'spells' }, { modifiers: [{ kind: 'roll', on: { kind: 'save' }, mode: 'adv', when: ['vsSpell'] }] }],
    ['saveAdvantage conditions', { saveAdvantage: ['paralyzed'] }, { modifiers: [{ kind: 'roll', on: { kind: 'save' }, mode: 'adv', when: ['vsParalyzed'] }] }],
    ['weaponDie', { weaponDie: { dice: { count: 1, sides: 4 }, type: 'radiant' } }, { modifiers: [{ kind: 'rider', rider: { dice: { count: 1, sides: 4 }, type: 'radiant' } }] }],
    ['zeroHpRegain', { zeroHpRegain: 1 }, { modifiers: [], hooks: [{ at: 'turnStart', of: 'target', action: { heal: 1 }, atZeroHp: true }] }],
    ['hpMaxKept', { hpMaxKept: true }, { modifiers: [{ kind: 'hpMaxKept' }] }],
    ['healPrompt', { healPrompt: { dice: { count: 2, sides: 6 }, action: 'bonus' } }, { modifiers: [] }],
  ];

  it.each(cases)('%s', async (_label, grants, expected) => {
    const id = await cast(grants);
    const onAlly = await eventually(() => rowsOn({ characterId: allyChar }), (r) => r.length === 1);
    expect(effectOf(onAlly[0])).toMatchObject({ name: 'Warding Ring', source: { kind: 'area', id: featureAuraId(mapId, cleric, 'g-warding-ring') }, ...expected });
    expect(onAlly[0].sourceTokenId).toBe(cleric);
    expect(await rowsOn({ tokenId: near })).toHaveLength(1);
    expect(await rowsOn({ characterId: clericChar })).toHaveLength(1);
    // Out of the radius, and on the other side: none.
    expect(await rowsOn({ tokenId: far })).toEqual([]);
    expect(await rowsOn({ tokenId: foe })).toEqual([]);
    expect(await call(gm, 'effect.end', { id })).toMatchObject({ ok: true });
    await eventually(areaRows, (rows) => rows.length === 0);
  });
});

describe('whom it reaches, and as they move', () => {
  it('reaches enemies alone with reach enemies, and all with reach all', async () => {
    const id = await cast({ saveAdvantage: 'all' }, 'enemies');
    await eventually(() => rowsOn({ tokenId: foe }), (r) => r.length === 1);
    expect(await rowsOn({ characterId: allyChar })).toEqual([]);
    expect(await rowsOn({ characterId: clericChar })).toEqual([]);
    await call(gm, 'effect.end', { id });
    await eventually(areaRows, (rows) => rows.length === 0);
    await cast({ saveAdvantage: 'all' }, 'all');
    await eventually(areaRows, (rows) => rows.length === 4);
    expect(await rowsOn({ tokenId: far })).toEqual([]);
  });

  it('meets a creature that walks in, leaves one that walks out, and follows its holder', async () => {
    await cast({ resist: ['fire'] });
    await eventually(() => rowsOn({ characterId: allyChar }), (r) => r.length === 1);
    await move(far, 3, 3);
    await eventually(() => rowsOn({ tokenId: far }), (r) => r.length === 1);
    await move(far, 12, 12);
    await eventually(() => rowsOn({ tokenId: far }), (r) => r.length === 0);
    // The cleric walks off: the aura goes with it, off those it left; on itself still.
    await move(cleric, 12, 2);
    await eventually(() => rowsOn({ characterId: allyChar }), (r) => r.length === 0);
    expect(await rowsOn({ tokenId: near })).toEqual([]);
    expect(await rowsOn({ characterId: clericChar })).toHaveLength(1);
  });
});

describe('it ends with its source', () => {
  it('as the concentration that holds it is broken', async () => {
    await cast({ resist: ['fire'] });
    await eventually(() => rowsOn({ characterId: allyChar }), (r) => r.length === 1);
    const ended: EndedRow[] = [];
    expect(await endConcentration(campaignId, clericChar, undefined, ended)).toBe(1);
    await clearEffectConditions(ended);
    expect(await areaRows()).toEqual([]);
  });

  it('while its holder is at 0 hit points, and back as it comes to', async () => {
    await cast({ resist: ['fire'] });
    await eventually(() => rowsOn({ characterId: allyChar }), (r) => r.length === 1);
    await prisma.character.update({ where: { id: clericChar }, data: { data: toJson(clericSheet(0)) } });
    await zonesAfterCharacter(getSocketInstance(), campaignId, clericChar);
    expect(await areaRows()).toEqual([]);
    await prisma.character.update({ where: { id: clericChar }, data: { data: toJson(clericSheet(5)) } });
    await zonesAfterCharacter(getSocketInstance(), campaignId, clericChar);
    expect(await rowsOn({ characterId: allyChar })).toHaveLength(1);
  });
});

describe('an aura that waits for a state', () => {
  const VOW: Effect = {
    name: 'Test Vow', source: { kind: 'feature', name: 'Test Vow' },
    state: { key: 'test-vow', duration: { rounds: 10 }, ends: ['unconscious'] },
    modifiers: [{ kind: 'aura', feet: 10, grants: { resist: ['fire'] }, when: ['state:test-vow'] }],
  };
  const sworn = (extra: Record<string, unknown> = {}) => ({ ...clericSheet(), featuresAndTraits: [{ name: 'Test Vow', description: '', effects: [VOW] }], ...extra });
  const save = (sheet: Record<string, unknown>) => prisma.character.update({ where: { id: clericChar }, data: { data: toJson(sheet) } });
  const onAlly = (n: number) => eventually(() => rowsOn({ characterId: allyChar }), (r) => r.length === n);
  const swear = async (effect: unknown = stateEffect(VOW), extra: Record<string, unknown> = {}): Promise<string> => {
    const answer = await call(gm, 'effect.apply', { targets: [{ characterId: clericChar }], effect, sourceCharacterId: clericChar, ...extra });
    expect(answer).toMatchObject({ ok: true });
    return answer.applied![0];
  };

  beforeEach(async () => { await save(sworn()); });

  it('is not there while the state is off, starts for everyone in reach with it, and ends with it by hand', async () => {
    await syncZones(server.io, campaignId, mapId);
    expect(await areaRows()).toEqual([]);
    const id = await swear();
    await onAlly(1);
    expect(await rowsOn({ tokenId: near })).toHaveLength(1);
    expect(await rowsOn({ tokenId: far })).toEqual([]);
    expect(await rowsOn({ tokenId: foe })).toEqual([]);
    expect(await call(gm, 'effect.end', { id })).toMatchObject({ ok: true });
    await onAlly(0);
    expect(await areaRows()).toEqual([]);
  });

  it('meets a creature that walks in while the state is on', async () => {
    await swear();
    await onAlly(1);
    await move(far, 3, 3);
    await eventually(() => rowsOn({ tokenId: far }), (r) => r.length === 1);
  });

  it('ends as the state runs out', async () => {
    await swear();
    await onAlly(1);
    await passTime(server.io, campaignId, { minutes: 1 });
    await onAlly(0);
  });

  it('ends as the spell that gave the state is dispelled', async () => {
    const id = await swear({ name: 'Test Glow', source: { kind: 'spell', name: 'Test Glow' }, modifiers: [], duration: { rounds: 100 }, spellLevel: 1, inState: { key: 'test-vow' } });
    await onAlly(1);
    expect(await call(gm, 'effect.dispel', { id, slotLevel: 3 })).toMatchObject({ ok: true, ended: true });
    await onAlly(0);
  });

  it('ends as its bearer falls unconscious, and does not come back with the hit points', async () => {
    await swear();
    await onAlly(1);
    await save(sworn({ hp: { current: 0, maximum: 30, temporary: 0 } }));
    await endStatesOfUnconscious(server.io, campaignId, { characterId: clericChar });
    await onAlly(0);
    await save(sworn());
    await zonesAfterCharacter(getSocketInstance(), campaignId, clericChar);
    expect(await areaRows()).toEqual([]);
  });

  it('starts as a proposed state is accepted, not before', async () => {
    const row = await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: clericChar, appliedById: playerId, pending: true, effect: toJson(stateEffect(VOW)) } });
    await syncZones(server.io, campaignId, mapId);
    expect(await areaRows()).toEqual([]);
    expect(await call(gm, 'effect.accept', { id: row.id })).toMatchObject({ ok: true });
    await onAlly(1);
  });

  it('follows a state kept by name on the sheet', async () => {
    const on = sworn({ activeEffects: [{ id: 'h', name: 'Test Vow', until: 'manual' }] });
    await save(on);
    await zonesAfterCharacter(getSocketInstance(), campaignId, clericChar);
    expect(await rowsOn({ characterId: allyChar })).toHaveLength(1);
    await save(sworn());
    await zonesAfterCharacter(getSocketInstance(), campaignId, clericChar);
    expect(await areaRows()).toEqual([]);
  });

  it('a token without a sheet: an effect on it that waits, and another that carries the state', async () => {
    const waiting = await call(gm, 'effect.apply', { targets: [{ tokenId: near }], effect: { ...ring({ resist: ['cold'] }), modifiers: [{ kind: 'aura', feet: 10, grants: { resist: ['cold'] }, when: ['state:test-vow'] }] } });
    expect(waiting).toMatchObject({ ok: true });
    expect(await areaRows()).toEqual([]);
    const on = await call(gm, 'effect.apply', { targets: [{ tokenId: near }], effect: { name: 'Test Glow', source: { kind: 'manual', name: 'Test Glow' }, modifiers: [], inState: { key: 'test-vow' } } });
    await onAlly(1);
    expect(await call(gm, 'effect.end', { id: on.applied![0] })).toMatchObject({ ok: true });
    await onAlly(0);
  });

  it('leaves Aura of Protection as it is while a state comes and goes', async () => {
    const both = { ...sworn(), classes: [{ name: 'Paladin', level: 6 }], features: [{ name: 'Aura of Protection' }] };
    await save(both);
    await syncZones(server.io, campaignId, mapId);
    const before = await onAlly(1);
    const id = await swear();
    await onAlly(2);
    await call(gm, 'effect.end', { id });
    expect((await onAlly(1))[0].id).toBe(before[0].id);
  });
});

describe('the hooks', () => {
  it('zeroHpRegain heals a creature at 0 hit points as its turn starts, and none above it', async () => {
    await cast({ zeroHpRegain: 1 });
    const [row] = await eventually(() => rowsOn({ characterId: allyChar }), (r) => r.length === 1);
    const effect = effectOf(row);
    const hp = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: allyChar } })).data as { hp: { current: number } }).hp.current;
    await prisma.character.update({ where: { id: allyChar }, data: { data: toJson(allySheet(5)) } });
    await runHook(getSocketInstance(), campaignId, { row, effect, hook: effect.hooks![0] });
    expect(await hp()).toBe(5);
    await prisma.character.update({ where: { id: allyChar }, data: { data: toJson(allySheet(0)) } });
    await runHook(getSocketInstance(), campaignId, { row, effect, hook: effect.hooks![0] });
    expect(await hp()).toBe(1);
  });

  it('healPrompt is on the holder\'s own row, and said to the DM as its turn starts', async () => {
    await cast({ healPrompt: { dice: { count: 2, sides: 6 }, action: 'bonus' } });
    const [own] = await eventually(() => rowsOn({ characterId: clericChar }), (r) => r.length === 1);
    const effect = effectOf(own);
    expect(effect.hooks).toEqual([{ at: 'turnStart', of: 'target', action: { prompt: 'As a bonus action, one creature in the aura can regain 2d6 hit points.' } }]);
    expect(effectOf((await rowsOn({ characterId: allyChar }))[0]).hooks).toBeUndefined();
    const said = waitForEvent<{ text: string }>(gm, 'effect.hook');
    await runHook(getSocketInstance(), campaignId, { row: own, effect, hook: effect.hooks![0] });
    expect((await said).text).toBe('Warding Ring: As a bonus action, one creature in the aura can regain 2d6 hit points.');
  });
});

describe('at a creature\'s turn, and as it rolls initiative', () => {
  const sheetOf = async (id: string) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as unknown as { hp: { current: number; temporary: number } };
  const tokensNow = async () => (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as unknown as Array<Record<string, unknown> & { id: string; hp?: { current: number } }>;
  const edit = async (id: string, change: Record<string, unknown>) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson((await tokensNow()).map((t) => (t.id === id ? { ...t, ...change } : t))) } });
  const turn = (prev: string | null, next: string | null) => onTurnChange(server.io, campaignId, { prev, next, roundWrapped: false });
  /** A hostile creature 5 feet from the ally character gives the aura: a foe of the party. */
  const dread = async (grants: AuraGrants) => {
    expect(await call(gm, 'effect.apply', { targets: [{ tokenId: foe }], effect: { ...ring(grants, 'enemies'), name: 'Test Dread' } })).toMatchObject({ ok: true });
    await eventually(() => rowsOn({ characterId: allyChar }), (r) => r.length === 1);
  };
  const fight = () => setState(campaignId, { active: true, round: 1, currentTokenId: foe, turnId: 't1', combatants: [[foe, null], [allyTok, allyChar], [near, null]].map(([tokenId, characterId]) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc', disposition: null, characterId })) } as never);
  let player: ClientSocket;
  const heard: string[] = [];
  beforeAll(async () => {
    player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
    player.onAny((event: string, payload: unknown) => { heard.push(JSON.stringify([event, payload])); });
    open.push(player);
  });
  beforeEach(async () => {
    fight();
    await prisma.diceRoll.deleteMany({ where: { campaignId } });
    await edit(near, { hp: { current: 9, max: 9, temp: 0 } });
    heard.length = 0;
  });
  afterAll(() => clearState(campaignId));
  const DAMAGE: AuraGrants = { turns: [{ at: 'turnStart', damage: { count: 1, sides: 4 }, type: 'fire' }] };

  it('deals its damage to a sheet and to a token as their turns start, and to nobody else', async () => {
    await dread(DAMAGE);
    await turn(foe, allyTok);
    const { current } = (await sheetOf(allyChar)).hp;
    expect(current).toBeLessThan(20);
    expect((await tokensNow()).find((t) => t.id === near)!.hp!.current).toBe(9);
    await turn(allyTok, near);
    expect((await tokensNow()).find((t) => t.id === near)!.hp!.current).toBeLessThan(9);
    expect((await sheetOf(allyChar)).hp.current).toBe(current);
    expect((await tokensNow()).find((t) => t.id === foe)!.hp!.current).toBe(7);
    // Its holder in sight, the character's player reads what it was.
    expect(heard.join()).toMatch(/Test Dread: takes \d+ fire damage/);
  });

  describe('damage dealt back for it', () => {
    const PSYCHIC: AuraGrants = { turns: [{ at: 'turnStart', damage: 6, type: 'psychic' }] };
    const WARD = { name: 'Bitter Ward', source: { kind: 'feature', name: 'Bitter Ward' }, modifiers: [{ kind: 'reflect', on: 'damage', types: ['psychic'], amount: 'same', type: 'psychic' }] };
    const back = (list: string[]) => list.filter((t) => t.includes('Bitter Ward') && !t.startsWith('["effects.state"'));
    const heardByGm: string[] = [];
    const hear = (p: { text: string }) => { heardByGm.push(p.text); };
    const foeHp = async () => (await tokensNow()).find((t) => t.id === foe)!.hp!.current;
    beforeEach(async () => {
      await prisma.character.update({ where: { id: allyChar }, data: { data: toJson({ ...allySheet(), featuresAndTraits: [{ name: 'Bitter Ward', effects: [WARD] }] }) } });
      await edit(foe, { hp: { current: 40, max: 40, temp: 0 } });
      heardByGm.length = 0;
      gm.on('effect.hook', hear);
    });
    afterEach(() => { gm.off('effect.hook', hear); });

    it('comes to the aura\'s holder once, and is not dealt back again', async () => {
      await prisma.activeEffect.create({ data: { campaignId, targetTokenId: foe, effect: toJson(WARD) } });
      await dread(PSYCHIC);
      await turn(foe, allyTok);
      await eventually(foeHp, (hp) => hp !== 40);
      await sleep(300);
      expect(await foeHp()).toBe(34);
      expect((await sheetOf(allyChar)).hp.current).toBe(14);
      expect(back(heard)).toEqual([expect.stringContaining('Bitter Ward: the attacker takes 6 psychic damage')]);
    });

    it('is nothing for other damage', async () => {
      await dread({ turns: [{ at: 'turnStart', damage: 6, type: 'fire' }] });
      await turn(foe, allyTok);
      await sleep(300);
      expect([await foeHp(), (await sheetOf(allyChar)).hp.current]).toEqual([40, 14]);
    });

    it('is dealt and told to the DM alone where the player does not know of the holder', async () => {
      await edit(foe, { visible: false });
      await dread(PSYCHIC);
      await turn(foe, allyTok);
      await eventually(foeHp, (hp) => hp === 34);
      await eventually(async () => back(heardByGm), (l) => l.length > 0);
      expect(back(heardByGm)).toEqual([expect.stringContaining('takes 6 psychic damage back from')]);
      expect(back(heard)).toEqual([]);
    });

    it.each([['a lit map', true], ['a dark square', false]])('on a map with lighting is told to the owner by whether the holder is in sight: %s', async (_what, globalIllumination) => {
      await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: true, globalIllumination } });
      try {
        await dread(PSYCHIC);
        await turn(foe, allyTok);
        await eventually(foeHp, (hp) => hp === 34);
        await eventually(async () => back(heardByGm), (l) => l.length > 0);
        await sleep(200);
        expect(back(heard)).toEqual(globalIllumination ? [expect.stringContaining('Bitter Ward: the attacker takes 6 psychic damage')] : []);
        expect(back(heardByGm)).toEqual([expect.stringContaining(globalIllumination ? 'the attacker takes 6' : 'takes 6 psychic damage back from')]);
      } finally {
        await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false, globalIllumination: false } });
      }
    });

    it('is measured on the map shown where both stand on another too', async () => {
      const near5 = { ...WARD, modifiers: [{ ...WARD.modifiers[0], feet: 5 }] };
      await prisma.character.update({ where: { id: allyChar }, data: { data: toJson({ ...allySheet(), featuresAndTraits: [{ name: 'Bitter Ward', effects: [near5] }] }) } });
      const apart = [tok(`c2-${runId}`, 2, 2, { characterId: clericChar }), tok(`a2-${runId}`, 20, 20, { characterId: allyChar })];
      const other = await prisma.map.create({ data: { campaignId, name: 'Cellar', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 30, height: 30, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson(apart) } });
      try {
        // Written last, the map shown is read last.
        await edit(foe, { rotation: 1 });
        const effect = { name: 'Dull Ache', source: { kind: 'spell', name: 'Dull Ache' }, modifiers: [], hooks: [{ at: 'turnStart', of: 'target', action: { damage: 6, type: 'psychic' } }] } as unknown as Effect;
        const row = await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: allyChar, sourceCharacterId: clericChar, effect: toJson(effect) } });
        await runHook(getSocketInstance(), campaignId, { row, effect, hook: effect.hooks![0] });
        expect([(await sheetOf(allyChar)).hp.current, (await sheetOf(clericChar)).hp.current]).toEqual([14, 24]);
      } finally {
        await prisma.map.delete({ where: { id: other.id } });
      }
    });

    it('of a hidden effect is the DM\'s to apply, and the player hears nothing', async () => {
      const effect = { name: 'Quiet Ache', source: { kind: 'spell', name: 'Quiet Ache' }, modifiers: [], hooks: [{ at: 'turnStart', of: 'target', action: { damage: 6, type: 'psychic' } }] } as unknown as Effect;
      const row = await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: allyChar, sourceTokenId: foe, hidden: true, effect: toJson(effect) } });
      await runHook(getSocketInstance(), campaignId, { row, effect, hook: effect.hooks![0] });
      expect((await sheetOf(allyChar)).hp.current).toBe(14);
      expect(await foeHp()).toBe(40);
      expect(back(heardByGm)).toEqual([expect.stringContaining('apply it by hand')]);
      await sleep(200);
      expect(back(heard)).toEqual([]);
      // Shown, it is dealt; put on by nobody, there is nobody to deal it to.
      await runHook(getSocketInstance(), campaignId, { row: { ...row, hidden: false }, effect, hook: effect.hooks![0] });
      expect(await foeHp()).toBe(34);
      await runHook(getSocketInstance(), campaignId, { row: { ...row, hidden: false, sourceTokenId: null }, effect, hook: effect.hooks![0] });
      expect([await foeHp(), (await sheetOf(allyChar)).hp.current]).toEqual([34, 2]);
    });
  });

  it('waits for a condition where the grants say so: on who has it, from whichever source, and as long as it does', async () => {
    const waits = { ...ring({ speed: 0, onlyIf: 'frightened' }, 'all'), name: 'Leaden Fear' };
    expect(await call(gm, 'effect.apply', { targets: [{ characterId: clericChar }], effect: waits, sourceCharacterId: clericChar })).toMatchObject({ ok: true });
    expect(await areaRows()).toEqual([]);
    // Another effect frightens the token, then ends.
    const fear = { name: 'Test Fear', source: { kind: 'spell', name: 'Test Fear' }, modifiers: [{ kind: 'condition', condition: 'frightened' }] };
    const put = await call(gm, 'effect.apply', { targets: [{ tokenId: foe }], effect: fear });
    const [row] = await eventually(() => rowsOn({ tokenId: foe }), (r) => r.length === 1);
    expect([effectOf(row).modifiers, row.hidden]).toEqual([[{ kind: 'speedScale', factor: 0 }], false]);
    expect(await areaRows()).toHaveLength(1);
    await call(gm, 'effect.end', { id: put.applied![0] });
    await eventually(areaRows, (r) => r.length === 0);
    // One only the DM sees leaves a row only the DM sees; shown, the row is shown.
    const secret = await call(gm, 'effect.apply', { targets: [{ tokenId: foe }], effect: fear, hidden: true });
    expect(secret).toMatchObject({ ok: true });
    expect((await eventually(() => rowsOn({ tokenId: foe }), (r) => r.length === 1))[0].hidden).toBe(true);
    await call(gm, 'effect.end', { id: secret.applied![0] });
    await eventually(areaRows, (r) => r.length === 0);
    // On a sheet, by hand.
    await prisma.character.update({ where: { id: allyChar }, data: { data: toJson({ ...allySheet(), conditions: ['frightened'], hiddenConditions: ['frightened'] }) } });
    await zonesAfterCharacter(getSocketInstance(), campaignId, allyChar);
    expect((await rowsOn({ characterId: allyChar })).map((r) => r.hidden)).toEqual([true]);
    await prisma.character.update({ where: { id: allyChar }, data: { data: toJson({ ...allySheet(), conditions: ['frightened'] }) } });
    await zonesAfterCharacter(getSocketInstance(), campaignId, allyChar);
    expect((await rowsOn({ characterId: allyChar })).map((r) => r.hidden)).toEqual([false]);
  });

  describe('limits on whom it acts', () => {
    const foeRows = (n: number) => eventually(() => rowsOn({ tokenId: foe }), (r) => r.length === n);
    const setFoe = async (change: Record<string, unknown>) => {
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson((await tokensNow()).map((t) => (t.id === foe ? { ...t, ...change } : t))) } });
      await zonesAfterConditions(getSocketInstance(), campaignId, mapId);
    };
    const scare = (source: object, hidden = false) => call(gm, 'effect.apply', {
      targets: [{ tokenId: foe }], effect: { name: `Fear of ${JSON.stringify(source)}`, source: { kind: 'spell', name: 'Test Fear' }, modifiers: [{ kind: 'condition', condition: 'frightened' }] }, ...source, hidden,
    });

    it('only on who is frightened of its holder: not of another, nor of nobody known', async () => {
      await cast({ speed: 0, onlyIf: { condition: 'frightened', ofHolder: true } }, 'enemies');
      const other = await scare({ sourceTokenId: near });
      expect(other).toMatchObject({ ok: true });
      await eventually(tokensNow, (t) => JSON.stringify(t.find((x) => x.id === foe)?.conditions) === '["Frightened"]');
      await sleep(200);
      expect(await rowsOn({ tokenId: foe })).toEqual([]);
      // A second fear, of the holder by its character: the condition stays as it was, the aura begins, and ends with that fear alone.
      const own = await scare({ sourceCharacterId: clericChar });
      expect((await foeRows(1))[0].hidden).toBe(false);
      await call(gm, 'effect.end', { id: own.applied![0] });
      await foeRows(0);
      expect((await tokensNow()).find((t) => t.id === foe)?.conditions).toEqual(['Frightened']);
      // Known to the DM alone that it is the holder: so is the row.
      await scare({ sourceTokenId: cleric }, true);
      expect((await foeRows(1))[0].hidden).toBe(true);
    });

    it('by the DM\'s word on a fear ticked by hand, set and taken back', async () => {
      await cast({ speed: 0, onlyIf: { condition: 'frightened', ofHolder: true } }, 'enemies');
      await setFoe({ conditions: ['Frightened'] });
      expect(await rowsOn({ tokenId: foe })).toEqual([]);
      expect(await call(gm, 'condition.source', { tokenId: foe, condition: 'frightened', sourceTokenId: cleric })).toMatchObject({ ok: true });
      expect((await foeRows(1))[0].hidden).toBe(false);
      expect(await call(gm, 'condition.source', { tokenId: foe, condition: 'frightened', sourceTokenId: null })).toMatchObject({ ok: true });
      await foeRows(0);
    });

    it('not on who is immune to fear, and only while it is: by stat block, by an effect, by a rage', async () => {
      await cast({ attackOthersDisadvantage: true, spares: { immuneTo: 'frightened' } }, 'all');
      expect(effectOf((await foeRows(1))[0]).modifiers).toEqual([{ kind: 'roll', on: { kind: 'attack' }, mode: 'dis', when: ['notVsMarker'] }]);
      await setFoe({ statBlock: { conditionImmunities: 'charmed, frightened' } });
      await foeRows(0);
      await setFoe({ statBlock: { conditionImmunities: 'charmed' } });
      await foeRows(1);
      const brave = await call(gm, 'effect.apply', { targets: [{ tokenId: foe }], effect: { name: 'Test Courage', source: { kind: 'spell', name: 'Test Courage' }, modifiers: [{ kind: 'conditionImmunity', conditions: ['frightened'] }] } });
      await foeRows(0);
      await call(gm, 'effect.end', { id: brave.applied![0] });
      await foeRows(1);
      // A sheet whose feature makes it immune while it rages.
      const berserker = (raging: boolean) => toJson({
        ...allySheet(), featuresAndTraits: [{ name: 'Mindless Rage', description: '' }], activeEffects: raging ? [{ name: 'Rage' }] : [],
      });
      for (const raging of [false, true]) {
        await prisma.character.update({ where: { id: allyChar }, data: { data: berserker(raging) } });
        await zonesAfterCharacter(getSocketInstance(), campaignId, allyChar);
        expect(await rowsOn({ characterId: allyChar })).toHaveLength(raging ? 0 : 1);
      }
    });

    const immune = (name: string, hidden = false) => call(gm, 'effect.apply', {
      targets: [{ tokenId: foe }], hidden, effect: { name, source: { kind: 'spell', name }, modifiers: [{ kind: 'conditionImmunity', conditions: ['frightened'] }] },
    });

    it('still on who is immune by what the DM alone knows of, and by what all know of not, as that is hidden and shown', async () => {
      await cast({ attackOthersDisadvantage: true, spares: { immuneTo: 'frightened' } }, 'all');
      const secret = await immune('Secret Courage', true);
      expect(secret).toMatchObject({ ok: true });
      await sleep(300);
      expect((await rowsOn({ tokenId: foe })).map((r) => r.hidden)).toEqual([false]);
      const known = await immune('Test Courage');
      await foeRows(0);
      await call(gm, 'effect.end', { id: known.applied![0] });
      await foeRows(1);
      expect(await call(gm, 'effect.hide', { id: secret.applied![0], hidden: false })).toMatchObject({ ok: true });
      await foeRows(0);
      expect(await call(gm, 'effect.hide', { id: secret.applied![0], hidden: true })).toMatchObject({ ok: true });
      await foeRows(1);
    });

    it('with a row only the DM sees once the holder\'s fear is hidden, another\'s shown', async () => {
      await cast({ speed: 0, onlyIf: { condition: 'frightened', ofHolder: true } }, 'enemies');
      await scare({ sourceTokenId: near });
      const own = await scare({ sourceTokenId: cleric });
      expect((await foeRows(1))[0].hidden).toBe(false);
      for (const hidden of [true, false]) {
        expect(await call(gm, 'effect.hide', { id: own.applied![0], hidden })).toMatchObject({ ok: true });
        await eventually(() => rowsOn({ tokenId: foe }), (r) => r.length === 1 && r[0].hidden === hidden);
      }
    });

    it('never by the immunity it gives itself, nor one of its name: its rows stay', async () => {
      const grants: AuraGrants = { conditionImmunity: ['frightened'], spares: { immuneTo: 'frightened' } };
      await cast(grants, 'all');
      await call(gm, 'effect.apply', { targets: [{ tokenId: near }], effect: ring(grants, 'all') });
      const ids = async () => (await rowsOn({ tokenId: foe })).map((r) => r.id).sort();
      await foeRows(2);
      const before = await ids();
      for (let i = 0; i < 2; i += 1) {
        await syncZones(getSocketInstance(), campaignId, mapId);
        expect(await ids()).toEqual(before);
      }
    });

    it('by a stat block the DM edits, at once', async () => {
      await cast({ attackOthersDisadvantage: true, spares: { immuneTo: 'frightened' } }, 'all');
      const { email } = await prisma.user.update({ where: { id: gmId }, data: { passwordHash: await hashPassword(TEST_PASSWORD) } });
      const agent = request.agent(createTestApp());
      await agent.post('/api/auth/login').send({ email, password: TEST_PASSWORD }).expect(200);
      for (const [conditionImmunities, rows] of [['charmed, frightened', 0], ['charmed', 1]] as const) {
        await agent.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/${foe}`).send({ statBlock: { ...PRACTICE_STAT_BLOCKS.Wolf, conditionImmunities } }).expect(200);
        expect(await rowsOn({ tokenId: foe })).toHaveLength(rows);
      }
    });

    it('not on who neither sees nor hears, unless the DM alone knows of it', async () => {
      await cast({ attackOthersDisadvantage: true, spares: { unaware: true } }, 'enemies');
      for (const [change, rows] of [
        [{ conditions: ['Blinded'] }, 1], [{ conditions: ['Deafened'] }, 1], [{ conditions: ['Blinded', 'Deafened'] }, 0],
        [{ conditions: ['Blinded', 'Deafened'], hiddenConditions: ['Deafened'] }, 1],
      ] as const) {
        await setFoe({ hiddenConditions: [], ...change });
        await foeRows(rows);
      }
    });
  });

  it('with effects on suggest only says the damage a player\'s own aura deals to another\'s creature; the DM\'s own and the SRD\'s act', async () => {
    const BURN = ring({ turns: [{ at: 'turnStart', damage: 3, type: 'fire' }] }, 'all');
    const onCleric = async (socket: ClientSocket) => {
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      expect(await call(socket, 'effect.apply', { targets: [{ characterId: clericChar }], effect: BURN, sourceCharacterId: clericChar })).toMatchObject({ ok: true });
      await eventually(() => rowsOn({ tokenId: near }), (r) => r.length === 1);
    };
    const hp = async (id: string) => (await tokensNow()).find((t) => t.id === id)!.hp!.current;
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'suggest' } } });
    try {
      await onCleric(player);
      const said = waitForEvent<{ text: string }>(gm, 'effect.hook');
      await turn(allyTok, near);
      expect((await said).text).toBe('Warding Ring: takes 3 fire damage (apply it by hand)');
      expect(await hp(near)).toBe(9);
      // On a player's character it acts as before.
      await turn(near, allyTok);
      expect((await sheetOf(allyChar)).hp.current).toBe(17);

      await onCleric(gm);
      await turn(allyTok, near);
      expect(await hp(near)).toBe(6);

      // Holy Nimbus (SRD 5.1), switched on by the paladin's own player.
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      await prisma.character.update({ where: { id: paladinChar }, data: { data: toJson({ ...paladinSheet(20), classes: [{ name: 'Paladin', subclass: 'Oath of Devotion', level: 20 }], features: [{ name: 'Holy Nimbus' }] }) } });
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...(await tokensNow()), tok(paladin, 3, 3, { characterId: paladinChar, controlledBy: playerId, type: 'player' })]) } });
      const nimbus = SRD_FEATURES['subclass:oath of devotion:holy nimbus'].effects![0];
      expect(await call(player, 'effect.apply', { targets: [{ characterId: paladinChar }], effect: stateEffect(nimbus), sourceCharacterId: paladinChar })).toMatchObject({ ok: true });
      await eventually(() => rowsOn({ tokenId: foe }), (r) => r.length === 1);
      await turn(allyTok, foe);
      expect(await hp(foe)).toBeLessThan(7);
    } finally {
      await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto' } } });
    }
  });

  it('tells the player nothing of it while the holder is hidden: neither name, reason nor line, only the hit points', async () => {
    await edit(foe, { visible: false });
    await dread({ ...DAMAGE, saveDisadvantage: 'all', attackedAdvantage: true });
    await turn(foe, allyTok);
    expect((await sheetOf(allyChar)).hp.current).toBeLessThan(20);
    player.emit('effects.request_state');
    await eventually(async () => heard.some((h) => h.startsWith('["effects.state"')), Boolean);
    expect(heard.join()).not.toMatch(/Test Dread|test-dread|"effect\.hook"|"name":"Aura"|fromAuraSide/);
    expect(heard.join()).not.toContain(foe);
  });

  /** The painted fog over the foe, which stands at (2, 3). */
  const underFog = async (run: () => Promise<void>) => {
    const revealed = new Array(900).fill(true);
    revealed[(29 - 3) * 30 + 2] = false;
    await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: true, fogData: toJson({ fogCols: 30, fogRows: 30, cellPx: 50, revealed }) } });
    try {
      await run();
    } finally {
      await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: false } });
    }
  };

  it('tells the player as little while the holder lies under the map\'s manual fog', async () => {
    await underFog(async () => {
      await dread(DAMAGE);
      heard.length = 0;
      await turn(foe, allyTok);
      expect((await sheetOf(allyChar)).hp.current).toBeLessThan(20);
      await sleep(300);
      expect(heard.filter((h) => h.startsWith('["effect.hook"'))).toEqual([]);
      expect(heard.filter((h) => h.startsWith('["effects.state"')).join()).not.toMatch(/Test Dread/);
    });
  });

  it('asks a save of who starts its turn there, the DM\'s alone to know of while the holder lies under the fog', async () => {
    await underFog(async () => {
      await dread({ save: { ability: 'wis', dc: 30, gives: 'frightened' } });
      heard.length = 0;
      await turn(foe, allyTok);
      const put = (await prisma.activeEffect.findMany({ where: { campaignId, targetCharacterId: allyChar } })).filter((r) => effectOf(r).source.kind === 'feature');
      expect(put.map((r) => [effectOf(r).name, r.hidden])).toEqual([['Test Dread', true]]);
      await sleep(300);
      expect(heard.join()).not.toMatch(/Test Dread/);
    });
  });

  it('names a row\'s source as its holder is hidden and shown', async () => {
    await dread({ resist: ['cold'], speed: 0 });
    const named = async () => effectOf((await rowsOn({ characterId: allyChar }))[0]).source.name;
    expect(await named()).toBe('Test Dread');
    await edit(foe, { visible: false });
    await syncZones(server.io, campaignId, mapId);
    expect(await named()).toBe('Aura');
    await edit(foe, { visible: true });
    await syncZones(server.io, campaignId, mapId);
    expect(await named()).toBe('Test Dread');
  });

  it('gives temporary hit points as a turn ends', async () => {
    await cast({ turns: [{ at: 'turnEnd', tempHp: { proficiency: true } }] });
    await eventually(() => rowsOn({ characterId: allyChar }), (r) => r.length === 1);
    await turn(foe, allyTok);
    expect((await sheetOf(allyChar)).hp.temporary).toBe(0);
    await turn(allyTok, near);
    expect((await sheetOf(allyChar)).hp.temporary).toBe(3);
  });

  it('gives speed to who starts its turn there, to the end of that turn, also once it has left', async () => {
    await cast({ speed: { turnStart: 10 } });
    await eventually(() => rowsOn({ characterId: allyChar }), (r) => r.length === 1);
    const bonus = () => prisma.activeEffect.findMany({ where: { campaignId, targetCharacterId: allyChar, effect: { path: ['name'], equals: 'Speed bonus' } } });
    expect(await bonus()).toEqual([]);
    await turn(foe, allyTok);
    expect((await bonus()).map((r) => effectOf(r).modifiers)).toEqual([[{ kind: 'bonus', target: 'speed.walk', amount: 10 }]]);
    await move(allyTok, 12, 12);
    await eventually(() => rowsOn({ characterId: allyChar }), (r) => r.length === 0);
    expect(await bonus()).toHaveLength(1);
    await turn(allyTok, near);
    expect(await bonus()).toEqual([]);
  });

  it('counts on initiative; the roll is a secret one while some player is not sent the holder', async () => {
    const rolled = async () => {
      await prisma.diceRoll.deleteMany({ where: { campaignId } });
      expect(await rollInitiative(server.io, { campaignId, userId: gmId, role: 'GM' }, { tokenId: allyTok, mapId }, null)).toMatchObject({ ok: true });
      const [row] = await prisma.diceRoll.findMany({ where: { campaignId } });
      return [row.expression, row.secret];
    };
    const [plain] = await rolled();
    await dread({ initiative: -2 });
    expect(await rolled()).toEqual([`${plain}-2`, false]);
    await edit(foe, { visible: false });
    expect(await rolled()).toEqual([`${plain}-2`, true]);
  });

  it('is in the bonus its player is told before the roll, but not while some player is not sent the holder', async () => {
    await edit(allyTok, { controlledBy: playerId });
    const told = async () => {
      setState(campaignId, { active: false, round: 0, currentTokenId: null, asked: [allyTok], combatants: [{ tokenId: allyTok, mapId, name: 'Odo', imageUrl: '', initiative: null, hp: null, type: 'player', disposition: null, characterId: allyChar }] } as never);
      const heard: Array<[string, InitiativeAsk]> = [];
      await sendInitiativeState(server.io, campaignId, [{ userId: playerId, role: 'PLAYER', campaignId, emit: (event: string, ask: InitiativeAsk) => heard.push([event, ask]) } as never]);
      return heard.filter(([event]) => event === 'initiative.ask').map(([, ask]) => ask.tokens);
    };
    expect(await told()).toEqual([[{ tokenId: allyTok, mapId, bonus: 0 }]]);
    await dread({ initiative: -2 });
    expect(await told()).toEqual([[{ tokenId: allyTok, mapId, bonus: -2 }]]);
    await edit(foe, { visible: false });
    expect(await told()).toEqual([[{ tokenId: allyTok, mapId, bonus: 0 }]]);
  });
});

describe('Aura of Devotion (SRD 5.1, Oath of Devotion)', () => {
  it('a 7th-level paladin\'s allies within 10 feet can\'t be charmed; a foe and one farther are not covered', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
      tok(paladin, 2, 2, { characterId: paladinChar, controlledBy: playerId, type: 'player' }),
      tok(near, 3, 2, { disposition: 'friendly' }),
      tok(far, 10, 2, { disposition: 'friendly' }),
      tok(foe, 2, 3, { disposition: 'hostile' }),
    ]) } });
    await syncZones(getSocketInstance(), campaignId, mapId);
    const devotion = (rows: Array<{ effect: unknown }>) => rows.map(effectOf).filter((e) => e.name === 'Aura of Devotion');
    expect(devotion(await rowsOn({ tokenId: near }))).toEqual([expect.objectContaining({ modifiers: [{ kind: 'conditionImmunity', conditions: ['charmed'] }] })]);
    expect(devotion(await rowsOn({ characterId: paladinChar }))).toHaveLength(1);
    expect(devotion(await rowsOn({ tokenId: far }))).toEqual([]);
    expect(devotion(await rowsOn({ tokenId: foe }))).toEqual([]);
  });
});
