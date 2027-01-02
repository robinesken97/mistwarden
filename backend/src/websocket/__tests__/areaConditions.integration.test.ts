// Added for Mistwarden on 2026-12-25.
/**
 * Areas and traps that give a condition, over the socket (services/areaConditions.ts, areaZones.ts, areaTriggers.ts):
 * a GM, a wizard's player, a goblin and an ooze that can't be knocked prone or restrained.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { readTokens, toJson } from '../../utils/prisma-json';
import { tokenCentre } from '../../utils/tokenCentre';
import { onAreaTurn } from '../../services/areaZones';
import { emitCharacterUpdated } from '../utils';
import { clearState, setState } from '../initiativeState';
import type { TriggerFiredEvent } from '../../services/areaTriggers';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let gmEmail: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let wizard: string;
let gm: ClientSocket;
let player: ClientSocket;
const spells: Record<string, string> = {};

type Answer = { ok: boolean; error?: string; id?: string };
const FRAME = { width: 20, height: 20, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 };
const tok = (id: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile',
  hp: { current: 60, max: 60, temp: 0 }, ...extra,
});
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
/** How long a test waits to see that nothing appears. */
const QUIET_MS = 600;

const tokenNow = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)!;
const conditionsOf = async (id: string) => (await tokenNow(id)).conditions ?? [];
const hpOf = async (id: string) => (await tokenNow(id)).hp?.current;
/** The condition rows on a token, not the zone's own marks. */
const rowsOn = async (tokenId: string) => (await prisma.activeEffect.findMany({ where: { campaignId, targetTokenId: tokenId } }))
  .filter((r) => String((r.effect as { source?: { id?: string } }).source?.id).startsWith('cond:'));
const has = (id: string, condition: string) => eventually(() => conditionsOf(id), (c) => c.includes(condition));
const lacks = (id: string, condition: string) => eventually(() => conditionsOf(id), (c) => !c.includes(condition));

/** Tick a token's conditions by hand, as the DM does in its editor. */
async function setConditions(tokenId: string, conditions: string[]): Promise<void> {
  const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(readTokens(map.tokens).map((t) => (t.id === tokenId ? { ...t, conditions } : t))) } });
}
const savesOf = (name: string) => prisma.diceRoll.count({ where: { campaignId, purpose: { contains: `Save (${name})` } } });
/** It is `tokenId`'s turn in a fight of the goblin and the ooze, its `n`th. */
function turnOf(tokenId: 'goblin' | 'ooze', n: number): void {
  const combatants = [{ tokenId: 'goblin', name: 'goblin', initiative: 15 }, { tokenId: 'ooze', name: 'ooze', initiative: 5 }];
  setState(campaignId, { active: true, round: n, currentTokenId: tokenId, combatants, turnsBegun: { goblin: n, ooze: n }, turnId: `${tokenId}-${n}` } as never);
}
/** The turn passes to `next`, its `n`th. */
async function pass(prev: 'goblin' | 'ooze', next: 'goblin' | 'ooze', n: number): Promise<void> {
  turnOf(next, n);
  await onAreaTurn(server.io, campaignId, { prev, next, roundWrapped: next === 'goblin' });
}

/** A square on cell (10, 10) to (13, 13). */
const at = (x: number, y: number) => tokenCentre({ position: { x, y }, size: { width: 1, height: 1 } }, FRAME);
const square = (over: Record<string, unknown>) => ({
  shape: 'cube', sizeFt: 20, anchorX: at(11, 11).x + 25, anchorY: at(11, 11).y + 25, exact: true, element: 'none', ...over,
});
const place = async (over: Record<string, unknown>) => {
  const placed = await call(gm, 'area:add', { mapId, area: square({ ...(over.saveDc !== undefined && !over.saveAbility && { saveAbility: 'dex' }), ...over }) });
  expect(placed.error).toBeUndefined();
  return placed.id!;
};
async function move(tokenId: string, x: number, y: number, on = mapId): Promise<void> {
  const moved = waitForEvent(gm, 'token.moved');
  gm.emit('token.move.start', { tokenId, mapId: on });
  gm.emit('token.move.end', { tokenId, mapId: on, x, y });
  await moved;
}
const setMode = (effects: 'auto' | 'suggest' | 'manual') => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects, attackDamage: effects } } });
/** A DC no d20 here meets, and one every d20 does. */
const HARD = 30;
const EASY = 1;

beforeAll(async () => {
  const users = await Promise.all(['gm', 'player'].map((name) => createTestUser({ email: `cond-${name}-${runId}@test.mistwarden.local`, displayName: `Cond ${name}` })));
  gmEmail = users[0].email;
  [gmId, playerId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Cond ${runId}`, ownerId: gmId, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION' } })).id;
  const sheet = { characterName: 'Aldra', level: 5, hp: { current: 30, maximum: 30, temporary: 0 }, stats: { intelligence: { score: 16 } } };
  wizard = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Aldra', gameSystem: 'FIFTH_EDITION', data: toJson(sheet) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [wizard] },
  ] });
  for (const name of ['Web', 'Entangle', 'Grease', 'Black Tentacles']) {
    spells[name] = (await prisma.spellTemplate.create({ data: { name, source: 'custom', gameSystem: 'FIFTH_EDITION', campaignId, description: '' } })).id;
  }
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Cellar', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 20, gridSize: 50, annotations: [], tokens: [],
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
});

beforeEach(async () => {
  clearState(campaignId);
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.triggerCard.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await setMode('auto');
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
    tok('goblin', 2, 2, { statBlock: { abilities: { str: 10, dex: 10, con: 10 } } }),
    tok('ooze', 2, 4, { statBlock: { abilities: { str: 10, dex: 10, con: 10 }, conditionImmunities: 'prone, restrained' } }),
  ]) } });
});

afterAll(async () => {
  clearState(campaignId);
  gm?.disconnect();
  player?.disconnect();
  await server?.close();
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.triggerCard.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.spellTemplate.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
  await prisma.$disconnect();
});

describe('a zone with a condition', () => {
  it('restrains on a failed save while inside, without dice, and lets go on leaving', async () => {
    await place({ spellId: spells.Web, label: 'Web', saveDc: HARD });
    await move('goblin', 10, 10);
    await has('goblin', 'Restrained');
    await move('goblin', 2, 2);
    await lacks('goblin', 'Restrained');
    expect(await rowsOn('goblin')).toEqual([]);
  });

  it('gives nothing on a passed save', async () => {
    await place({ spellId: spells.Web, label: 'Web', saveDc: EASY });
    await move('goblin', 10, 10);
    await sleep(QUIET_MS);
    expect(await conditionsOf('goblin')).toEqual([]);
    expect(await rowsOn('goblin')).toEqual([]);
  });

  it('takes it off as the area is removed', async () => {
    const id = await place({ spellId: spells.Web, label: 'Web', saveDc: HARD });
    await move('goblin', 10, 10);
    await has('goblin', 'Restrained');
    expect(await call(gm, 'area:remove', { mapId, areaId: id })).toMatchObject({ ok: true });
    await lacks('goblin', 'Restrained');
  });

  it('respects an immunity', async () => {
    await place({ spellId: spells.Web, label: 'Web', saveDc: HARD });
    await move('ooze', 10, 10);
    await eventually(() => rowsOn('ooze'), (rows) => rows.length === 1);
    await sleep(QUIET_MS);
    expect(await conditionsOf('ooze')).toEqual([]);
  });

  it('proposes it in suggest, for the DM to accept and later end', async () => {
    await setMode('suggest');
    await place({ spellId: spells.Web, label: 'Web', saveDc: HARD });
    await move('goblin', 10, 10);
    const [row] = await eventually(() => rowsOn('goblin'), (rows) => rows.length === 1);
    expect(row.pending).toBe(true);
    expect(await conditionsOf('goblin')).toEqual([]);
    expect(await call(gm, 'effect.accept', { id: row.id })).toMatchObject({ ok: true });
    await has('goblin', 'Restrained');
    // It broke free with its action.
    expect(await call(gm, 'effect.end', { id: row.id })).toMatchObject({ ok: true });
    await lacks('goblin', 'Restrained');
  });

  it('only says it in manual', async () => {
    await setMode('manual');
    await place({ spellId: spells.Web, label: 'Web', saveDc: HARD });
    const line = waitForEvent<{ text: string }>(gm, 'effect.hook');
    await move('goblin', 10, 10);
    expect((await line).text).toBe('Web: goblin, Dexterity saving throw, DC 30: restrained on a failure.');
    expect(await rowsOn('goblin')).toEqual([]);
  });

  it('gives no second one to a creature that has the spell\'s effect from its cast', async () => {
    await prisma.activeEffect.create({ data: {
      id: randomUUID(), campaignId, targetTokenId: 'goblin',
      effect: { name: 'Web', source: { kind: 'spell', name: 'Web' }, modifiers: [{ kind: 'condition', condition: 'restrained' }] },
    } });
    await setConditions('goblin', ['Restrained']);
    await place({ spellId: spells.Web, label: 'Web', saveDc: HARD });
    await move('goblin', 10, 10);
    await sleep(QUIET_MS);
    expect(await rowsOn('goblin')).toEqual([]);
  });

  it('lets the DM decide where there is no DC (Grease without one), on appearing', async () => {
    await move('goblin', 10, 10);
    await place({ spellId: spells.Grease, label: 'Grease' });
    const [row] = await eventually(() => rowsOn('goblin'), (rows) => rows.length === 1);
    expect(row.pending).toBe(true);
  });

  it('knocks prone as Grease appears, and the area\'s end leaves it prone', async () => {
    await move('goblin', 10, 10);
    const id = await place({ spellId: spells.Grease, label: 'Grease', saveDc: HARD });
    await has('goblin', 'Prone');
    expect(await call(gm, 'area:remove', { mapId, areaId: id })).toMatchObject({ ok: true });
    await sleep(QUIET_MS);
    expect(await conditionsOf('goblin')).toContain('Prone');
  });

  it('saves against Grease at a turn\'s end, never at its start, and once a turn', async () => {
    await setMode('suggest');
    await move('goblin', 10, 10);
    await place({ spellId: spells.Grease, label: 'Grease', saveDc: EASY });
    const saves = async () => prisma.diceRoll.count({ where: { campaignId, purpose: { contains: 'Save (Grease)' } } });
    await sleep(QUIET_MS);
    const appeared = await saves();
    const combatants = [{ tokenId: 'goblin', name: 'goblin', initiative: 15 }, { tokenId: 'ooze', name: 'ooze', initiative: 5 }];
    setState(campaignId, { active: true, round: 1, currentTokenId: 'goblin', combatants, turnsBegun: { goblin: 1 }, turnId: 'one' } as never);
    await onAreaTurn(server.io, campaignId, { prev: null, next: 'goblin', roundWrapped: false });
    expect(await saves()).toBe(appeared);
    setState(campaignId, { active: true, round: 1, currentTokenId: 'ooze', combatants, turnsBegun: { goblin: 1, ooze: 1 }, turnId: 'two' } as never);
    await onAreaTurn(server.io, campaignId, { prev: 'goblin', next: 'ooze', roundWrapped: false });
    await eventually(saves, (n) => n === appeared + 1);
    // Out and in again within one turn: one save for the two entries.
    await move('goblin', 2, 2);
    await move('goblin', 10, 10);
    await eventually(saves, (n) => n === appeared + 2);
    await move('goblin', 2, 2);
    await move('goblin', 10, 10);
    await sleep(QUIET_MS);
    expect(await saves()).toBe(appeared + 2);
  });

  it('saves for Entangle only as it is cast, and holds until the area ends', async () => {
    await move('goblin', 10, 10);
    const id = await place({ spellId: spells.Entangle, label: 'Entangle', saveDc: HARD });
    await has('goblin', 'Restrained');
    await move('ooze', 11, 11);
    await sleep(QUIET_MS);
    expect(await rowsOn('ooze')).toEqual([]);
    expect(await call(gm, 'area:remove', { mapId, areaId: id })).toMatchObject({ ok: true });
    await lacks('goblin', 'Restrained');
  });

  it('deals Black Tentacles\' dice with the condition, none on a success, and at a turn\'s start to one already held', async () => {
    await place({ spellId: spells['Black Tentacles'], label: 'Black Tentacles', saveDc: EASY });
    await move('goblin', 10, 10);
    await sleep(QUIET_MS);
    expect(await hpOf('goblin')).toBe(60);
    await move('goblin', 2, 2);
    await prisma.mapArea.updateMany({ where: { mapId }, data: { saveDc: HARD } });
    await move('goblin', 10, 10);
    await has('goblin', 'Restrained');
    const entered = await eventually(() => hpOf('goblin'), (hp) => hp! < 60);
    // Already restrained: no save, the damage all the same, though this DC every roll meets.
    await prisma.mapArea.updateMany({ where: { mapId }, data: { saveDc: EASY } });
    await onAreaTurn(server.io, campaignId, { prev: null, next: 'goblin', roundWrapped: false });
    await eventually(() => hpOf('goblin'), (hp) => hp! < entered!);
  });

  it('takes it off as the caster\'s concentration ends, the DC being the caster\'s', async () => {
    const data = (await prisma.character.findUniqueOrThrow({ where: { id: wizard } })).data as Record<string, unknown>;
    await prisma.character.update({ where: { id: wizard }, data: { data: toJson({ ...data, concentration: { spell: 'Web', librarySpellId: spells.Web } }) } });
    await setMode('manual');
    await place({ spellId: spells.Web, label: 'Web', concentrationOf: wizard });
    const line = waitForEvent<{ text: string }>(gm, 'effect.hook');
    await move('goblin', 10, 10);
    // 8 + proficiency 3 + Intelligence 3 is not read without a casting ability: the sheet decides.
    expect((await line).text).toContain('restrained on a failure');
    await setMode('auto');
    await prisma.mapArea.updateMany({ where: { mapId }, data: { saveDc: HARD } });
    await move('goblin', 2, 2);
    await move('goblin', 10, 10);
    await has('goblin', 'Restrained');
    const character = await prisma.character.update({ where: { id: wizard }, data: { data: toJson(data) } });
    await emitCharacterUpdated(campaignId, character, { characterId: wizard, tokensChanged: false });
    await eventually(() => prisma.mapArea.count({ where: { mapId } }), (n) => n === 0);
    await lacks('goblin', 'Restrained');
  });
});

describe('an area a creature holds by its concentration', () => {
  const trait = (name: string, dc: number | null, list: string) => ({ name, description: `Its spellcasting ability is Intelligence${dc === null ? '' : ` (spell save DC ${dc})`}.\n\n${list}` });
  /** What the save of the goblin that walks in is made against. */
  const dcMet = async (traits: object[]) => {
    await setMode('manual');
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
      tok('goblin', 2, 2), tok('mage', 2, 6, { statBlock: { gameSystem: 'FIFTH_EDITION', traits } }),
    ]) } });
    await place({ spellId: spells.Web, label: 'Web', concentrationOf: 'mage' });
    const line = waitForEvent<{ text: string }>(gm, 'effect.hook');
    await move('goblin', 10, 10);
    return (await line).text;
  };
  it('has the save DC of its stat block', async () => {
    expect(await dcMet([trait('Spellcasting', 17, '2nd level (3 slots): web')])).toContain('DC 17');
  });
  it('has that of the list that names the spell', async () => {
    expect(await dcMet([trait('Innate Spellcasting', 11, 'At will: light'), trait('Spellcasting', 17, '2nd level (3 slots): web')])).toContain('DC 17');
  });
  it('has none of another list where the one that names the spell gives none', async () => {
    const line = await dcMet([trait('Innate Spellcasting', 11, 'At will: light'), trait('Spellcasting', null, '2nd level (3 slots): web')]);
    expect(line).toContain('the spell save DC');
    expect(line).not.toContain('DC 11');
  });
});

describe('once a turn, turn by turn', () => {
  it('saves against Grease at the end of each later turn of a creature that walked in on its own', async () => {
    await place({ spellId: spells.Grease, label: 'Grease', saveDc: EASY });
    turnOf('goblin', 1);
    await move('goblin', 10, 10);
    await eventually(() => savesOf('Grease'), (n) => n === 1);
    for (const [round, saves] of [[1, 1], [2, 2], [3, 3]]) {
      await pass('goblin', 'ooze', round);
      await eventually(() => savesOf('Grease'), (n) => n === saves);
      await pass('ooze', 'goblin', round + 1);
    }
    await sleep(QUIET_MS);
    expect(await savesOf('Grease')).toBe(3);
  });

  it('asks nothing of a creature shoved into Web on another\'s turn, and saves as its own turn starts', async () => {
    await place({ spellId: spells.Web, label: 'Web', saveDc: HARD });
    turnOf('ooze', 1);
    await move('goblin', 10, 10);
    await sleep(QUIET_MS);
    expect(await savesOf('Web')).toBe(0);
    await pass('ooze', 'goblin', 2);
    await has('goblin', 'Restrained');
  });
});

describe('a row and the creature', () => {
  it('ends a while-inside condition once the creature has no token on the map', async () => {
    const character = (await prisma.character.findUniqueOrThrow({ where: { id: wizard } }));
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([tok('aldra', 2, 2, { characterId: wizard, type: 'player' })]) } });
    await place({ spellId: spells.Web, label: 'Web', saveDc: HARD });
    await move('aldra', 10, 10);
    const rows = () => prisma.activeEffect.findMany({ where: { campaignId, targetCharacterId: wizard } });
    const conditionRows = async () => (await rows()).filter((r) => String((r.effect as { source?: { id?: string } }).source?.id).startsWith('cond:'));
    await eventually(conditionRows, (r) => r.length === 1);
    const agent = request.agent(createTestApp());
    expect((await agent.post('/api/auth/login').send({ email: gmEmail, password: TEST_PASSWORD })).status).toBe(200);
    expect((await agent.delete(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/aldra`)).status).toBe(200);
    await eventually(conditionRows, (r) => r.length === 0);
    await prisma.character.update({ where: { id: wizard }, data: { data: toJson(character.data) } });
  });

  it('does not count a row still waiting for the DM as held: Black Tentacles deals nothing by itself for it', async () => {
    await setMode('suggest');
    await place({ spellId: spells['Black Tentacles'], label: 'Black Tentacles', saveDc: HARD });
    await move('goblin', 10, 10);
    await eventually(() => rowsOn('goblin'), (rows) => rows.length === 1);
    await setMode('auto');
    await prisma.mapArea.updateMany({ where: { mapId }, data: { saveDc: EASY } });
    await onAreaTurn(server.io, campaignId, { prev: null, next: 'goblin', roundWrapped: false });
    await eventually(() => savesOf('Black Tentacles'), (n) => n === 2);
    await sleep(QUIET_MS);
    expect(await hpOf('goblin')).toBe(60);
  });

  it('asks again once the DM has unticked the condition by hand', async () => {
    await place({ spellId: spells.Web, label: 'Web', saveDc: HARD });
    await move('goblin', 10, 10);
    await has('goblin', 'Restrained');
    await setConditions('goblin', []);
    await onAreaTurn(server.io, campaignId, { prev: null, next: 'goblin', roundWrapped: false });
    await has('goblin', 'Restrained');
    expect(await rowsOn('goblin')).toHaveLength(1);
  });
});

/** SRD 5.1: Web and Entangle ask a Strength check to get free, Black Tentacles a Strength or Dexterity check, all against the caster's spell save DC. */
describe('getting out of a spell\'s area', () => {
  const rowOn = async () => (await eventually(() => rowsOn('goblin'), (rows) => rows.length === 1))[0];
  const escapeOf = (row: { effect: unknown }) => (row.effect as { escape?: { dc: number; ability?: string } }).escape;
  const tryEscape = (effectId: string) => call(gm, 'effect.escape', { effectId, tokenId: 'goblin', requestId: randomUUID() });
  /** No d20 misses it. */
  const easier = async (row: { id: string; effect: unknown }) => prisma.activeEffect.update({
    where: { id: row.id }, data: { effect: toJson({ ...(row.effect as object), escape: { ...escapeOf(row), dc: 1 } }) },
  });

  it('frees from Web with a Strength check against its DC, until its rule asks again', async () => {
    await place({ spellId: spells.Web, label: 'Web', saveDc: HARD });
    await move('goblin', 10, 10);
    await has('goblin', 'Restrained');
    const row = await rowOn();
    expect(escapeOf(row)).toMatchObject({ dc: HARD, ability: 'str' });
    expect(await tryEscape(row.id)).toMatchObject({ ok: true, free: false, dc: HARD });
    await easier(row);
    expect(await tryEscape(row.id)).toMatchObject({ ok: true, free: true });
    await lacks('goblin', 'Restrained');
    // Still inside: nothing catches it again until it starts a turn there.
    await sleep(QUIET_MS);
    expect(await rowsOn('goblin')).toEqual([]);
    await onAreaTurn(server.io, campaignId, { prev: null, next: 'goblin', roundWrapped: false });
    await has('goblin', 'Restrained');
  });

  it('gives Entangle the same check, and Grease none', async () => {
    await move('goblin', 10, 10);
    await place({ spellId: spells.Entangle, label: 'Entangle', saveDc: HARD });
    await has('goblin', 'Restrained');
    expect(escapeOf(await rowOn())).toMatchObject({ dc: HARD, ability: 'str' });
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await setConditions('goblin', []);
    await prisma.mapArea.deleteMany({ where: { mapId } });
    await place({ spellId: spells.Grease, label: 'Grease', saveDc: HARD });
    await has('goblin', 'Prone');
    expect(escapeOf(await rowOn())).toBeUndefined();
  });

  it('frees from Black Tentacles with the better of Strength and Dexterity', async () => {
    const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(readTokens(map.tokens).map((t) => (t.id === 'goblin' ? { ...t, statBlock: { abilities: { str: 10, dex: 16, con: 10 } } } : t))) } });
    await place({ spellId: spells['Black Tentacles'], label: 'Black Tentacles', saveDc: HARD });
    await move('goblin', 10, 10);
    await has('goblin', 'Restrained');
    const row = await rowOn();
    expect(escapeOf(row)).toMatchObject({ dc: HARD });
    expect(escapeOf(row)).not.toHaveProperty('ability');
    expect(await tryEscape(row.id)).toMatchObject({ ok: true, free: false });
    expect(await prisma.diceRoll.count({ where: { campaignId, purpose: { contains: 'Escape (Dexterity)' } } })).toBe(1);
  });
});

describe('who ends what', () => {
  it('lets the DM free a creature from a condition, and no player', async () => {
    await place({ spellId: spells.Web, label: 'Web', saveDc: HARD });
    await move('goblin', 10, 10);
    await has('goblin', 'Restrained');
    const [row] = await rowsOn('goblin');
    expect((await call(player, 'effect.end', { id: row.id })).ok).toBe(false);
    expect(await call(gm, 'effect.end', { id: row.id })).toMatchObject({ ok: true });
    await lacks('goblin', 'Restrained');
  });

  it('lets no player end a summoned creature\'s clock, their own summon\'s included', async () => {
    const clock = await prisma.activeEffect.create({ data: {
      id: randomUUID(), campaignId, targetTokenId: 'goblin', sourceCharacterId: wizard, appliedById: playerId, remainingRounds: 600,
      effect: { name: 'Conjure Animals', source: { kind: 'spell', name: 'Conjure Animals', id: 'summon:goblin' }, modifiers: [] },
    } });
    expect(await call(player, 'effect.end', { id: clock.id })).toEqual({ ok: false, error: 'You cannot end that effect' });
    expect(await prisma.activeEffect.count({ where: { id: clock.id } })).toBe(1);
  });
});

describe('a creature that leaves the map', () => {
  const conditionRows = async () => (await prisma.activeEffect.findMany({ where: { campaignId, targetCharacterId: wizard } }))
    .filter((r) => String((r.effect as { source?: { id?: string } }).source?.id).startsWith('cond:'));
  const sheetConditionsNow = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: wizard } })).data as { conditions?: string[] }).conditions?.map((c) => c.toLowerCase()) ?? [];
  const aldra = () => toJson([tok('aldra', 2, 2, { characterId: wizard, type: 'player' })]);
  const newMap = async (tokens: ReturnType<typeof toJson>) => (await prisma.map.create({ data: {
    campaignId, name: 'Other', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 20, gridSize: 50, annotations: [], tokens,
  } })).id;
  async function dm() {
    const agent = request.agent(createTestApp());
    expect((await agent.post('/api/auth/login').send({ email: gmEmail, password: TEST_PASSWORD })).status).toBe(200);
    return agent;
  }
  let sheetBefore: unknown;
  beforeAll(async () => { sheetBefore = (await prisma.character.findUniqueOrThrow({ where: { id: wizard } })).data; });
  afterEach(async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
    await prisma.map.deleteMany({ where: { campaignId, id: { not: mapId } } });
    await prisma.character.update({ where: { id: wizard }, data: { data: toJson(sheetBefore) } });
  });

  it('loses a while-inside condition as the DM moves it to another map', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: aldra() } });
    await place({ spellId: spells.Web, label: 'Web', saveDc: HARD });
    await move('aldra', 10, 10);
    await eventually(sheetConditionsNow, (c) => c.includes('restrained'));
    const other = await newMap(toJson([]));
    const res = await (await dm()).post(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/move`).send({ tokenIds: ['aldra'], targetMapId: other });
    expect(res.status).toBe(200);
    await eventually(conditionRows, (r) => r.length === 0);
    await eventually(sheetConditionsNow, (c) => !c.includes('restrained'));
  });

  it('loses it as the map with the area is deleted', async () => {
    const other = await newMap(aldra());
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: other } });
    expect(await call(gm, 'area:add', { mapId: other, area: square({ spellId: spells.Web, label: 'Web', saveAbility: 'dex', saveDc: HARD }) })).toMatchObject({ ok: true });
    await move('aldra', 10, 10, other);
    await eventually(sheetConditionsNow, (c) => c.includes('restrained'));
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
    expect((await (await dm()).delete(`/api/campaigns/${campaignId}/maps/${other}`)).status).toBe(200);
    await eventually(conditionRows, (r) => r.length === 0);
    await eventually(sheetConditionsNow, (c) => !c.includes('restrained'));
  });
});

describe('Web and the initiative order', () => {
  it('asks a creature that is not in it, which has no turn of its own', async () => {
    await place({ spellId: spells.Web, label: 'Web', saveDc: HARD });
    setState(campaignId, { active: true, round: 1, currentTokenId: 'ooze', combatants: [{ tokenId: 'ooze', name: 'ooze', initiative: 5 }], turnsBegun: { ooze: 1 }, turnId: 'one' } as never);
    await move('goblin', 10, 10);
    await has('goblin', 'Restrained');
  });
});

describe('a trap with a condition', () => {
  const trap = (over: Record<string, unknown> = {}) => place({
    label: 'Needle Trap', kind: 'trigger', sizeFt: 5, anchorX: at(10, 10).x, anchorY: at(10, 10).y, exact: false,
    saveAbility: 'con', saveDc: HARD, condition: 'poisoned', conditionLasts: 'rounds', conditionRounds: 600, ...over,
  });
  async function spring(choice: 'resolve' | 'skip' = 'resolve'): Promise<TriggerFiredEvent> {
    const fired = waitForEvent<TriggerFiredEvent>(gm, 'trigger.fired');
    await move('goblin', 10, 10);
    const card = await fired;
    expect(await call(gm, 'trigger.resolve', { id: card.id, choice })).toMatchObject({ ok: true });
    return card;
  }

  it('poisons for its rounds on Resolve, though the once-only trap is gone', async () => {
    await trap();
    expect(await spring()).toMatchObject({ condition: 'poisoned', dice: null });
    await has('goblin', 'Poisoned');
    expect((await rowsOn('goblin'))[0]).toMatchObject({ remainingRounds: 600, clockTokenId: 'goblin' });
    await move('goblin', 2, 2);
    await sleep(QUIET_MS);
    expect(await conditionsOf('goblin')).toContain('Poisoned');
  });

  it('carries the repeat save where a save ends it', async () => {
    await trap({ conditionLasts: 'save', conditionSave: 'con' });
    await spring();
    await has('goblin', 'Poisoned');
    expect((await rowsOn('goblin'))[0].effect).toMatchObject({ hooks: [{ at: 'turnEnd', of: 'target', action: { save: { ability: 'con', dc: HARD }, onSuccess: 'end' } }] });
  });

  it('as a glyph with dice deals them and gives the condition', async () => {
    await trap({ damage: '5d8', damageType: 'thunder', burstFt: 20 });
    await spring();
    await has('goblin', 'Poisoned');
    await eventually(() => hpOf('goblin'), (hp) => hp! < 60);
  });

  it('proposes in suggest and only says in manual; Skip gives nothing', async () => {
    await setMode('suggest');
    await trap();
    await spring();
    const [row] = await eventually(() => rowsOn('goblin'), (rows) => rows.length === 1);
    expect(row.pending).toBe(true);

    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await move('goblin', 2, 2);
    await setMode('manual');
    await trap();
    const line = waitForEvent<{ text: string }>(gm, 'effect.hook');
    await spring();
    expect((await line).text).toContain('poisoned on a failure');
    expect(await rowsOn('goblin')).toEqual([]);

    await move('goblin', 2, 2);
    await setMode('auto');
    await trap();
    await spring('skip');
    await sleep(QUIET_MS);
    expect(await rowsOn('goblin')).toEqual([]);
  });

  it('hidden until it went off: its condition is told once the trap is shown, its dice and save never; of one the players were not shown, nothing', async () => {
    const tell = async (over: Record<string, unknown>) => {
      // No painted fog: the player is sent the goblin.
      await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: false } });
      const heard: string[] = [];
      const listen = (event: string, payload: unknown) => { if (event !== 'areas:state') heard.push(JSON.stringify([event, payload])); };
      player.onAny(listen);
      await trap({ hiddenFromPlayers: true, ...over });
      await spring();
      await has('goblin', 'Poisoned');
      await sleep(QUIET_MS);
      player.offAny(listen);
      await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: true } });
      return { heard: heard.join('\n'), row: (await rowsOn('goblin'))[0], marked: (await tokenNow('goblin')).hiddenConditions ?? [] };
    };
    const shown = await tell({ onceOnly: false });
    expect(shown.row.hidden).toBe(false);
    expect(shown.marked).toEqual([]);
    expect(shown.heard).toMatch(/Poisoned/);
    // Neither the roll nor the DC of the save goes to anyone but the DM.
    expect(shown.heard).not.toMatch(/dice\.rolled|"dc":30|DC 30/);

    await prisma.mapArea.deleteMany({ where: { mapId } });
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await setConditions('goblin', []);
    await move('goblin', 2, 2);
    const gone = await tell({ onceOnly: true });
    expect(gone.row.hidden).toBe(true);
    expect(gone.heard).not.toMatch(/Poisoned|Needle Trap/);
  });
});
