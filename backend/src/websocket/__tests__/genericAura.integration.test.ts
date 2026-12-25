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
 * - An aura that waits for a state begins and ends with it, however the
 *   state begins and ends.
 * - Aura of Devotion (SRD 5.1, Oath of Devotion) on a 7th-level paladin's
 *   sheet: its allies within 10 feet can't be charmed.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { aurasAfterCharacter, featureAuraId, syncZones } from '../../services/areaZones';
import { clearEffectConditions, endConcentration, type EndedRow } from '../../services/effects';
import { passTime, runHook } from '../../services/effectClock';
import { endStatesOfUnconscious } from '../../services/unconsciousStates';
import { stateEffect } from '../../utils/rules/effects/states';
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
    campaignId, name: 'Chapel', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 30, height: 30, gridSize: 50, annotations: [], tokens: [],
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
    await aurasAfterCharacter(getSocketInstance(), campaignId, clericChar, clericSheet(0));
    expect(await areaRows()).toEqual([]);
    await prisma.character.update({ where: { id: clericChar }, data: { data: toJson(clericSheet(5)) } });
    await aurasAfterCharacter(getSocketInstance(), campaignId, clericChar, clericSheet(5));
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
    await aurasAfterCharacter(getSocketInstance(), campaignId, clericChar, sworn());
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
    await aurasAfterCharacter(getSocketInstance(), campaignId, clericChar, on);
    expect(await rowsOn({ characterId: allyChar })).toHaveLength(1);
    await save(sworn());
    await aurasAfterCharacter(getSocketInstance(), campaignId, clericChar, sworn());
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
